package api

import (
	"errors"
	"fmt"
	"net/http"
	"net/mail"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"opensearch/internal/auth"
	"opensearch/internal/store"
)

const (
	sessionCookie  = "os_session"
	sessionTTL     = 30 * 24 * time.Hour
	maxKeysPerUser = 20
	maxNameLength  = 100
	nameTooLong    = "Name must be at most 100 characters."
	requestsPage   = 50 // calls per page of GET /api/requests
)

// accountRoutes registers the web UI's JSON API under /api/. Without a
// database only /api/auth/config exists, so the UI can say accounts are off.
func (s *Server) accountRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/auth/config", s.handleAuthConfig)
	if s.db == nil {
		return
	}
	mux.HandleFunc("POST /api/auth/signup", s.handleSignup)
	mux.HandleFunc("POST /api/auth/signin", s.handleSignin)
	mux.HandleFunc("POST /api/auth/signout", s.handleSignout)
	mux.HandleFunc("GET /api/auth/me", s.requireUser(s.handleMe))
	mux.HandleFunc("PATCH /api/auth/me", s.requireUser(s.handleUpdateMe))
	mux.HandleFunc("POST /api/auth/password", s.requireUser(s.handleChangePassword))
	mux.HandleFunc("GET /api/keys", s.requireUser(s.handleListKeys))
	mux.HandleFunc("POST /api/keys", s.requireUser(s.handleCreateKey))
	mux.HandleFunc("DELETE /api/keys/{id}", s.requireUser(s.handleRevokeKey))
	mux.HandleFunc("GET /api/usage", s.requireUser(s.handleUsage))
	mux.HandleFunc("GET /api/requests", s.requireUser(s.handleRequests))
}

// ---- sessions ----

// sameOrigin rejects requests a browser sent from another site (CSRF).
// Browsers send Origin on every POST/DELETE and Sec-Fetch-Site on modern
// versions; non-browser clients send neither and are not at risk.
func sameOrigin(r *http.Request) bool {
	if r.Header.Get("Sec-Fetch-Site") == "cross-site" {
		return false
	}
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	u, err := url.Parse(origin)
	return err == nil && strings.EqualFold(u.Host, r.Host)
}

// sessionUser returns the signed-in user of a same-origin request.
func (s *Server) sessionUser(r *http.Request) (store.User, bool) {
	if s.db == nil || !sameOrigin(r) {
		return store.User{}, false
	}
	c, err := r.Cookie(sessionCookie)
	if err != nil || c.Value == "" {
		return store.User{}, false
	}
	u, err := s.db.SessionUser(r.Context(), auth.HashToken(c.Value))
	if err != nil {
		if !errors.Is(err, store.ErrNotFound) {
			s.log.Error("session lookup failed", "err", err)
		}
		return store.User{}, false
	}
	return u, true
}

// requireUser runs h only for a signed-in, same-origin request.
func (s *Server) requireUser(h func(http.ResponseWriter, *http.Request, store.User)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u, ok := s.sessionUser(r)
		if !ok {
			writeError(w, http.StatusUnauthorized, "Not signed in.")
			return
		}
		h(w, r, u)
	}
}

// startSession creates a session and sets its cookie.
func (s *Server) startSession(w http.ResponseWriter, r *http.Request, u store.User) error {
	token, hash, err := auth.NewToken("")
	if err != nil {
		return err
	}
	expires := time.Now().Add(sessionTTL)
	if err := s.db.CreateSession(r.Context(), u.ID, hash, expires); err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: token, Path: "/", Expires: expires,
		HttpOnly: true,                 // not readable from JavaScript
		Secure:   s.cfg.CookieSecure,   // HTTPS only, when deployed behind TLS
		SameSite: http.SameSiteLaxMode, // not sent on cross-site POSTs
	})
	return nil
}

// authAttemptAllowed limits sign-in and sign-up attempts per client IP.
func (s *Server) authAttemptAllowed(w http.ResponseWriter, r *http.Request) bool {
	if !sameOrigin(r) {
		writeError(w, http.StatusForbidden, "Cross-site request refused.")
		return false
	}
	ip := s.clientIP(r)
	if rateLimited(w, s.authLimiter, ip) {
		s.log.Warn("auth attempts rate limited", "remote", ip)
		return false
	}
	return true
}

// ---- auth handlers ----

func (s *Server) signupEnabled(r *http.Request) bool {
	if s.db == nil {
		return false
	}
	if s.cfg.AllowSignup {
		return true
	}
	n, err := s.db.CountUsers(r.Context())
	return err == nil && n == 0 // the first account can always be created
}

func (s *Server) handleAuthConfig(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]bool{
		"accounts":       s.db != nil,
		"signup_enabled": s.signupEnabled(r),
	})
}

var passwordLength = fmt.Sprintf("Password must be %d-%d characters.", auth.MinPasswordLength, auth.MaxPasswordLength)

type credentials struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

// normEmail lowercases an address and checks it is a plain address.
func normEmail(raw string) (string, bool) {
	e := strings.ToLower(strings.TrimSpace(raw))
	a, err := mail.ParseAddress(e)
	return e, err == nil && a.Address == e && len(e) <= 254
}

func (s *Server) handleSignup(w http.ResponseWriter, r *http.Request) {
	if !s.authAttemptAllowed(w, r) {
		return
	}
	var c credentials
	if !decode(w, r, &c) {
		return
	}
	if !s.signupEnabled(r) {
		writeError(w, http.StatusForbidden, "Sign-up is disabled. Ask an administrator for an account.")
		return
	}
	email, ok := normEmail(c.Email)
	name := strings.TrimSpace(c.Name)
	switch {
	case !ok:
		writeError(w, http.StatusBadRequest, "Enter a valid email address.")
		return
	case utf8.RuneCountInString(name) > maxNameLength:
		writeError(w, http.StatusBadRequest, nameTooLong)
		return
	}
	hash, err := auth.HashPassword(c.Password)
	if err != nil {
		writeError(w, http.StatusBadRequest, passwordLength)
		return
	}
	u, err := s.db.CreateUser(r.Context(), email, name, hash)
	if errors.Is(err, store.ErrEmailTaken) {
		writeError(w, http.StatusConflict, "An account with this email already exists.")
		return
	}
	if err == nil {
		err = s.startSession(w, r, u)
	}
	if err != nil {
		s.log.Error("signup failed", "err", err)
		writeError(w, http.StatusInternalServerError, "Could not create the account.")
		return
	}
	s.log.Info("user signed up", "user_id", u.ID)
	writeJSON(w, http.StatusCreated, map[string]any{"user": u})
}

func (s *Server) handleSignin(w http.ResponseWriter, r *http.Request) {
	if !s.authAttemptAllowed(w, r) {
		return
	}
	var c credentials
	if !decode(w, r, &c) {
		return
	}
	email, _ := normEmail(c.Email)
	u, hash, err := s.db.UserByEmail(r.Context(), email)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		s.log.Error("signin lookup failed", "err", err)
		writeError(w, http.StatusInternalServerError, "Could not sign in.")
		return
	}
	// Runs bcrypt even for unknown emails, so timing does not reveal accounts.
	if !auth.CheckPassword(hash, c.Password) {
		s.log.Warn("failed sign-in", "remote", s.clientIP(r))
		writeError(w, http.StatusUnauthorized, "Invalid email or password.")
		return
	}
	if err := s.startSession(w, r, u); err != nil {
		s.log.Error("signin failed", "err", err)
		writeError(w, http.StatusInternalServerError, "Could not sign in.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": u})
}

func (s *Server) handleSignout(w http.ResponseWriter, r *http.Request) {
	if !sameOrigin(r) {
		writeError(w, http.StatusForbidden, "Cross-site request refused.")
		return
	}
	if c, err := r.Cookie(sessionCookie); err == nil && c.Value != "" {
		if err := s.db.DeleteSession(r.Context(), auth.HashToken(c.Value)); err != nil {
			s.log.Error("signout failed", "err", err)
		}
	}
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: "", Path: "/", MaxAge: -1,
		HttpOnly: true, Secure: s.cfg.CookieSecure, SameSite: http.SameSiteLaxMode,
	})
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleMe(w http.ResponseWriter, _ *http.Request, u store.User) {
	writeJSON(w, http.StatusOK, map[string]any{"user": u})
}

func (s *Server) handleUpdateMe(w http.ResponseWriter, r *http.Request, u store.User) {
	var req struct {
		Name string `json:"name"`
	}
	if !decode(w, r, &req) {
		return
	}
	u.Name = strings.TrimSpace(req.Name)
	if utf8.RuneCountInString(u.Name) > maxNameLength {
		writeError(w, http.StatusBadRequest, nameTooLong)
		return
	}
	if err := s.db.UpdateUserName(r.Context(), u.ID, u.Name); err != nil {
		s.log.Error("update name failed", "err", err)
		writeError(w, http.StatusInternalServerError, "Could not save your name.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": u})
}

// handleChangePassword needs the current password, so an unattended browser is
// not enough to take over an account. Other browsers are signed out.
func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request, u store.User) {
	if !s.authAttemptAllowed(w, r) {
		return
	}
	var req struct {
		Current string `json:"current_password"`
		New     string `json:"new_password"`
	}
	if !decode(w, r, &req) {
		return
	}
	_, hash, err := s.db.UserByEmail(r.Context(), u.Email)
	if err != nil {
		s.log.Error("password lookup failed", "err", err)
		writeError(w, http.StatusInternalServerError, "Could not change the password.")
		return
	}
	if !auth.CheckPassword(hash, req.Current) {
		writeError(w, http.StatusForbidden, "The current password is wrong.")
		return
	}
	newHash, err := auth.HashPassword(req.New)
	if err != nil {
		writeError(w, http.StatusBadRequest, passwordLength)
		return
	}
	c, err := r.Cookie(sessionCookie)
	if err == nil {
		err = s.db.UpdatePassword(r.Context(), u.ID, newHash, auth.HashToken(c.Value))
	}
	if err != nil {
		s.log.Error("change password failed", "err", err)
		writeError(w, http.StatusInternalServerError, "Could not change the password.")
		return
	}
	s.log.Info("password changed", "user_id", u.ID)
	w.WriteHeader(http.StatusNoContent)
}

// ---- API keys ----

func (s *Server) handleListKeys(w http.ResponseWriter, r *http.Request, u store.User) {
	keys, err := s.db.ListAPIKeys(r.Context(), u.ID)
	if err != nil {
		s.log.Error("list keys failed", "err", err)
		writeError(w, http.StatusInternalServerError, "Could not load keys.")
		return
	}
	if keys == nil {
		keys = []store.APIKey{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"keys": keys})
}

func (s *Server) handleCreateKey(w http.ResponseWriter, r *http.Request, u store.User) {
	var req struct {
		Name string `json:"name"`
	}
	if !decode(w, r, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = "Default key"
	}
	if utf8.RuneCountInString(name) > 64 {
		writeError(w, http.StatusBadRequest, "Key name must be at most 64 characters.")
		return
	}
	if n, err := s.db.CountActiveKeys(r.Context(), u.ID); err != nil || n >= maxKeysPerUser {
		writeError(w, http.StatusConflict, fmt.Sprintf("You can have at most %d active keys.", maxKeysPerUser))
		return
	}
	secret, hash, err := auth.NewToken(auth.KeyPrefix)
	var key store.APIKey
	if err == nil {
		key, err = s.db.CreateAPIKey(r.Context(), u.ID, name, secret[:len(auth.KeyPrefix)+6], hash)
	}
	if err != nil {
		s.log.Error("create key failed", "err", err)
		writeError(w, http.StatusInternalServerError, "Could not create the key.")
		return
	}
	// The secret is returned once and never stored: only its hash is.
	writeJSON(w, http.StatusCreated, map[string]any{"key": key, "secret": secret})
}

func (s *Server) handleRevokeKey(w http.ResponseWriter, r *http.Request, u store.User) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "Invalid key id.")
		return
	}
	switch err := s.db.RevokeAPIKey(r.Context(), u.ID, id); {
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "Key not found.")
	case err != nil:
		s.log.Error("revoke key failed", "err", err)
		writeError(w, http.StatusInternalServerError, "Could not revoke the key.")
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

// ---- usage ----

func (s *Server) handleUsage(w http.ResponseWriter, r *http.Request, u store.User) {
	days := 30
	if v := r.URL.Query().Get("days"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 90 {
			writeError(w, http.StatusBadRequest, "days must be between 1 and 90.")
			return
		}
		days = n
	}
	usage, err := s.db.UsageSummary(r.Context(), u.ID, days)
	if err != nil {
		s.log.Error("usage failed", "err", err)
		writeError(w, http.StatusInternalServerError, "Could not load usage.")
		return
	}
	writeJSON(w, http.StatusOK, usage)
}

// handleRequests lists the user's calls, newest first, a page at a time.
// next is the before value of the following page, or null on the last one.
func (s *Server) handleRequests(w http.ResponseWriter, r *http.Request, u store.User) {
	var before int64
	if v := r.URL.Query().Get("before"); v != "" {
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil || n < 1 {
			writeError(w, http.StatusBadRequest, "before must be a positive request id.")
			return
		}
		before = n
	}
	events, err := s.db.ListEvents(r.Context(), u.ID, before, requestsPage+1) // one extra: is there more?
	if err != nil {
		s.log.Error("list requests failed", "err", err)
		writeError(w, http.StatusInternalServerError, "Could not load requests.")
		return
	}
	var next *int64
	if len(events) > requestsPage {
		events = events[:requestsPage]
		next = &events[requestsPage-1].ID
	}
	writeJSON(w, http.StatusOK, map[string]any{"requests": events, "next": next})
}
