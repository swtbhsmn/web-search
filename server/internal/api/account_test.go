package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"opensearch/internal/config"
	"opensearch/internal/store"
)

// openTestDB connects to TEST_DATABASE_URL inside a fresh schema that is
// dropped afterwards, so tests never touch existing tables. Without the
// variable, database tests are skipped.
func openTestDB(t *testing.T) *store.Store {
	t.Helper()
	db, _ := openTestDBURL(t)
	return db
}

// openTestDBURL also returns the connection string, for tests that run SQL.
func openTestDBURL(t *testing.T) (*store.Store, string) {
	t.Helper()
	base := os.Getenv("TEST_DATABASE_URL")
	if base == "" {
		t.Skip("set TEST_DATABASE_URL to run database tests")
	}
	ctx := context.Background()
	schema := fmt.Sprintf("test_%d", time.Now().UnixNano())
	admin, err := pgx.Connect(ctx, base)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		admin.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
		admin.Close(context.Background())
	})

	sep := "?"
	if strings.Contains(base, "?") {
		sep = "&"
	}
	dbURL := base + sep + "search_path=" + schema
	db, err := store.Open(ctx, dbURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	return db, dbURL
}

// browser is an HTTP client with a cookie jar, like a signed-in tab.
type browser struct {
	t    *testing.T
	base string
	c    *http.Client
}

func newBrowser(t *testing.T, base string) *browser {
	jar, _ := cookiejar.New(nil)
	return &browser{t: t, base: base, c: &http.Client{Jar: jar}}
}

// do sends a request and decodes a JSON reply into out (if not nil).
func (b *browser) do(method, path, body string, header map[string]string, out any) int {
	b.t.Helper()
	req, _ := http.NewRequest(method, b.base+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range header {
		req.Header.Set(k, v)
	}
	resp, err := b.c.Do(req)
	if err != nil {
		b.t.Fatal(err)
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if out != nil && len(data) > 0 {
		if err := json.Unmarshal(data, out); err != nil {
			b.t.Fatalf("%s %s: %v: %s", method, path, err, data)
		}
	}
	return resp.StatusCode
}

func newAccountServer(t *testing.T, edit func(*config.Config)) string {
	db := openTestDB(t)
	h, _ := newTestAPIFull(t, db, edit)
	ts := httptest.NewServer(h)
	t.Cleanup(ts.Close)
	return ts.URL
}

func TestAccountFlow(t *testing.T) {
	base := newAccountServer(t, func(*config.Config) {})
	b := newBrowser(t, base)

	var cfg map[string]bool
	b.do("GET", "/api/auth/config", "", nil, &cfg)
	if !cfg["accounts"] || !cfg["signup_enabled"] {
		t.Fatalf("first user should be able to sign up: %v", cfg)
	}

	// Validation.
	if code := b.do("POST", "/api/auth/signup", `{"email":"nope","password":"long-enough-pw"}`, nil, nil); code != 400 {
		t.Errorf("bad email: %d", code)
	}
	if code := b.do("POST", "/api/auth/signup", `{"email":"a@b.co","password":"short"}`, nil, nil); code != 400 {
		t.Errorf("short password: %d", code)
	}

	// Sign up: creates the account and signs in.
	var me struct{ User store.User }
	if code := b.do("POST", "/api/auth/signup",
		`{"name":"Ada","email":" Ada@Example.com ","password":"correct horse"}`, nil, &me); code != 201 {
		t.Fatalf("signup: %d", code)
	}
	if me.User.Email != "ada@example.com" || me.User.Name != "Ada" {
		t.Errorf("user = %+v", me.User)
	}

	// After the first account, sign-up is closed (ALLOW_SIGNUP is false).
	b.do("GET", "/api/auth/config", "", nil, &cfg)
	if cfg["signup_enabled"] {
		t.Error("sign-up should close after the first account")
	}
	if code := newBrowser(t, base).do("POST", "/api/auth/signup",
		`{"email":"eve@example.com","password":"another password"}`, nil, nil); code != 403 {
		t.Errorf("second signup: %d, want 403", code)
	}

	// Create an API key; the secret is shown once.
	var created struct {
		Key    store.APIKey
		Secret string
	}
	if code := b.do("POST", "/api/keys", `{"name":"ci"}`, nil, &created); code != 201 {
		t.Fatalf("create key: %d", code)
	}
	if !strings.HasPrefix(created.Secret, "os_") || !strings.HasPrefix(created.Secret, created.Key.Prefix) {
		t.Fatalf("secret %q / prefix %q", created.Secret, created.Key.Prefix)
	}
	var list struct{ Keys []store.APIKey }
	b.do("GET", "/api/keys", "", nil, &list)
	if len(list.Keys) != 1 || list.Keys[0].Name != "ci" {
		t.Fatalf("keys = %+v", list.Keys)
	}

	// The key works without any cookie; the browser session works too.
	api := newBrowser(t, base)
	bearer := map[string]string{"Authorization": "Bearer " + created.Secret}
	if code := api.do("POST", "/search", `{"query":"go"}`, bearer, nil); code != 200 {
		t.Fatalf("search with user key: %d", code)
	}
	if code := b.do("POST", "/search", `{"query":"go"}`, nil, nil); code != 200 {
		t.Fatalf("search with session: %d", code)
	}

	// Usage is recorded in the background: wait for both calls.
	var usage store.Usage
	for deadline := time.Now().Add(3 * time.Second); time.Now().Before(deadline); time.Sleep(50 * time.Millisecond) {
		b.do("GET", "/api/usage?days=7", "", nil, &usage)
		if usage.Total == 2 {
			break
		}
	}
	if usage.Total != 2 || usage.Search != 2 || len(usage.Daily) != 7 || len(usage.Recent) != 2 {
		t.Fatalf("usage = %+v", usage)
	}
	var names []string
	for _, e := range usage.Recent {
		if e.KeyName == nil {
			names = append(names, "playground")
		} else {
			names = append(names, *e.KeyName)
		}
	}
	if strings.Join(names, ",") != "playground,ci" {
		t.Errorf("recent callers = %v", names)
	}

	// Cross-site requests with the cookie are refused (CSRF).
	evil := map[string]string{"Origin": "https://evil.example"}
	if code := b.do("POST", "/api/keys", `{"name":"x"}`, evil, nil); code != 401 {
		t.Errorf("cross-site key creation: %d", code)
	}
	if code := b.do("POST", "/search", `{"query":"go"}`, evil, nil); code != 401 {
		t.Errorf("cross-site search with cookie: %d", code)
	}

	// Revoked keys stop working at once.
	if code := b.do("DELETE", fmt.Sprintf("/api/keys/%d", created.Key.ID), "", nil, nil); code != 204 {
		t.Fatalf("revoke: %d", code)
	}
	if code := api.do("POST", "/search", `{"query":"go"}`, bearer, nil); code != 401 {
		t.Errorf("revoked key: %d", code)
	}
	if code := b.do("DELETE", fmt.Sprintf("/api/keys/%d", created.Key.ID), "", nil, nil); code != 404 {
		t.Errorf("revoke twice: %d", code)
	}

	// Sign out ends the session on the server, not just in the browser.
	u, _ := http.NewRequest("GET", base, nil)
	oldCookies := b.c.Jar.Cookies(u.URL)
	if code := b.do("POST", "/api/auth/signout", "", nil, nil); code != 200 {
		t.Fatalf("signout: %d", code)
	}
	if code := b.do("GET", "/api/auth/me", "", nil, nil); code != 401 {
		t.Errorf("me after signout: %d", code)
	}
	replay := newBrowser(t, base)
	replay.c.Jar.SetCookies(u.URL, oldCookies)
	if code := replay.do("GET", "/api/auth/me", "", nil, nil); code != 401 {
		t.Errorf("replayed session cookie: %d", code)
	}

	// Sign in again.
	if code := b.do("POST", "/api/auth/signin", `{"email":"ada@example.com","password":"wrong password"}`, nil, nil); code != 401 {
		t.Errorf("wrong password: %d", code)
	}
	if code := b.do("POST", "/api/auth/signin", `{"email":"ADA@example.com","password":"correct horse"}`, nil, &me); code != 200 {
		t.Fatalf("signin: %d", code)
	}
	if code := b.do("GET", "/api/auth/me", "", nil, nil); code != 200 {
		t.Errorf("me after signin: %d", code)
	}
}

func TestSettings(t *testing.T) {
	base := newAccountServer(t, func(*config.Config) {})
	b, other := newBrowser(t, base), newBrowser(t, base)
	b.do("POST", "/api/auth/signup", `{"name":"Ada","email":"ada@example.com","password":"correct horse"}`, nil, nil)
	if code := other.do("POST", "/api/auth/signin", `{"email":"ada@example.com","password":"correct horse"}`, nil, nil); code != 200 {
		t.Fatalf("second browser: %d", code)
	}

	var me struct{ User store.User }
	if code := b.do("PATCH", "/api/auth/me", `{"name":" Ada L "}`, nil, &me); code != 200 || me.User.Name != "Ada L" {
		t.Errorf("rename: %d %+v", code, me.User)
	}
	if b.do("GET", "/api/auth/me", "", nil, &me); me.User.Name != "Ada L" {
		t.Errorf("name not saved: %+v", me.User)
	}
	if code := b.do("PATCH", "/api/auth/me", `{"name":"x"}`, map[string]string{"Origin": "https://evil.example"}, nil); code != 401 {
		t.Errorf("cross-site rename: %d", code)
	}

	if code := b.do("POST", "/api/auth/password", `{"current_password":"wrong","new_password":"battery staple"}`, nil, nil); code != 403 {
		t.Errorf("wrong current password: %d", code)
	}
	if code := b.do("POST", "/api/auth/password", `{"current_password":"correct horse","new_password":"short"}`, nil, nil); code != 400 {
		t.Errorf("short new password: %d", code)
	}
	if code := b.do("POST", "/api/auth/password", `{"current_password":"correct horse","new_password":"battery staple"}`, nil, nil); code != 204 {
		t.Fatalf("change password: %d", code)
	}
	if code := b.do("GET", "/api/auth/me", "", nil, nil); code != 200 {
		t.Errorf("this browser should stay signed in: %d", code)
	}
	if code := other.do("GET", "/api/auth/me", "", nil, nil); code != 401 {
		t.Errorf("other browsers should be signed out: %d", code)
	}
	if code := other.do("POST", "/api/auth/signin", `{"email":"ada@example.com","password":"battery staple"}`, nil, nil); code != 200 {
		t.Errorf("sign in with the new password: %d", code)
	}
}

func TestUsagePeriodsAndRequests(t *testing.T) {
	db, dbURL := openTestDBURL(t)
	h, _ := newTestAPIFull(t, db, func(*config.Config) {})
	ts := httptest.NewServer(h)
	t.Cleanup(ts.Close)
	b := newBrowser(t, ts.URL)
	var me struct{ User store.User }
	b.do("POST", "/api/auth/signup", `{"email":"ada@example.com","password":"correct horse"}`, nil, &me)

	ctx := context.Background()
	// 60 calls now, 3 calls (one failed) in the previous 7 days, 1 before that.
	for range 60 {
		if err := db.LogUsage(ctx, me.User.ID, nil, "search", 200, 100); err != nil {
			t.Fatal(err)
		}
	}
	conn, err := pgx.Connect(ctx, dbURL)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close(ctx)
	insert := func(daysAgo, status int) {
		t.Helper()
		if _, err := conn.Exec(ctx, `INSERT INTO usage_events (user_id, endpoint, status, duration_ms, created_at)
			VALUES ($1, 'extract', $2, 300, $3)`, me.User.ID, status, time.Now().AddDate(0, 0, -daysAgo).Add(-time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	insert(7, 200)
	insert(8, 502)
	insert(10, 200)
	insert(20, 200)

	var u store.Usage
	if code := b.do("GET", "/api/usage?days=7", "", nil, &u); code != 200 {
		t.Fatalf("usage: %d", code)
	}
	if want := (store.UsageTotals{Total: 60, Search: 60, AvgLatencyMS: 100}); u.UsageTotals != want {
		t.Errorf("this period = %+v, want %+v", u.UsageTotals, want)
	}
	if want := (store.UsageTotals{Total: 3, Extract: 3, Errors: 1, AvgLatencyMS: 300}); u.Previous != want {
		t.Errorf("previous period = %+v, want %+v", u.Previous, want)
	}
	sum := 0
	for _, d := range u.Daily {
		sum += d.Search + d.Extract
	}
	if len(u.Daily) != 7 || sum != u.Total {
		t.Errorf("chart has %d days adding up to %d, total is %d", len(u.Daily), sum, u.Total)
	}

	var page struct {
		Requests []store.Event
		Next     *int64
	}
	b.do("GET", "/api/requests", "", nil, &page)
	if len(page.Requests) != 50 || page.Next == nil {
		t.Fatalf("first page: %d requests, next %v", len(page.Requests), page.Next)
	}
	path := fmt.Sprintf("/api/requests?before=%d", *page.Next)
	page.Requests, page.Next = nil, nil
	b.do("GET", path, "", nil, &page)
	if len(page.Requests) != 14 || page.Next != nil {
		t.Errorf("second page: %d requests, next %v", len(page.Requests), page.Next)
	}
	if code := b.do("GET", "/api/requests?before=x", "", nil, nil); code != 400 {
		t.Errorf("bad before: %d", code)
	}
}

func TestSessionCookieFlags(t *testing.T) {
	base := newAccountServer(t, func(c *config.Config) { c.CookieSecure = true })
	resp, err := http.Post(base+"/api/auth/signup", "application/json",
		strings.NewReader(`{"email":"a@example.com","password":"long enough"}`))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	cookies := resp.Cookies()
	if len(cookies) != 1 {
		t.Fatalf("cookies = %v", cookies)
	}
	c := cookies[0]
	if !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteLaxMode || c.Name != sessionCookie {
		t.Errorf("cookie flags: %+v", c)
	}
}

func TestSigninAttemptsRateLimited(t *testing.T) {
	base := newAccountServer(t, func(*config.Config) {})
	b := newBrowser(t, base)
	codes := map[int]int{}
	for range 12 {
		codes[b.do("POST", "/api/auth/signin", `{"email":"x@example.com","password":"guess-guess"}`, nil, nil)]++
	}
	if codes[401] != 10 || codes[429] != 2 {
		t.Fatalf("status counts = %v, want 10×401 then 429", codes)
	}
}

func TestHealthReportsDatabase(t *testing.T) {
	base := newAccountServer(t, func(*config.Config) {})
	var body map[string]bool
	if code := newBrowser(t, base).do("GET", "/health", "", nil, &body); code != 200 || !body["database"] || !body["ok"] {
		t.Fatalf("health: %d %v", code, body)
	}
}

// TestWebUI needs no database: it checks the single-page app is served.
func TestWebUI(t *testing.T) {
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "assets"), 0o755)
	os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html><div id=root></div>"), 0o644)
	os.WriteFile(filepath.Join(dir, "assets", "app-123.js"), []byte("console.log(1)"), 0o644)
	h, _ := newTestAPIWith(t, func(c *config.Config) { c.WebDir = dir })

	for _, p := range []string{"/", "/dashboard/keys", "/signin"} {
		req := httptest.NewRequest("GET", p, nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != 200 || !strings.Contains(rec.Body.String(), "id=root") {
			t.Errorf("%s: %d %q", p, rec.Code, rec.Body.String())
		}
		if !strings.Contains(rec.Header().Get("Content-Security-Policy"), "script-src 'self'") {
			t.Errorf("%s: missing CSP", p)
		}
	}

	req := httptest.NewRequest("GET", "/assets/app-123.js", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Body.String() != "console.log(1)" || !strings.Contains(rec.Header().Get("Cache-Control"), "immutable") {
		t.Errorf("asset: %q, cache %q", rec.Body.String(), rec.Header().Get("Cache-Control"))
	}

	// API paths never fall through to the app.
	if code, out := call(t, h, "GET", "/api/nope", "", nil); code != 404 || !strings.Contains(string(out), "detail") {
		t.Errorf("/api/nope: %d %s", code, out)
	}
	var cfg map[string]bool
	_, out := call(t, h, "GET", "/api/auth/config", "", nil)
	if json.Unmarshal(out, &cfg) != nil || cfg["accounts"] {
		t.Errorf("auth config without database: %s", out)
	}
}
