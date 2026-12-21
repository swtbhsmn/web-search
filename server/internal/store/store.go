// Package store keeps users, sessions, API keys and usage in Postgres.
package store

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed schema.sql
var schema string

// Errors callers can match with errors.Is.
var (
	ErrNotFound   = errors.New("not found")
	ErrEmailTaken = errors.New("email already registered")
)

// Store is a Postgres-backed account store. It is safe for concurrent use.
type Store struct {
	pool *pgxpool.Pool
}

// Open connects to databaseURL, checks the connection and applies the schema.
func Open(ctx context.Context, databaseURL string) (*Store, error) {
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return nil, fmt.Errorf("store: connect: %w", err)
	}
	s := &Store{pool: pool}
	if err := s.migrate(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return s, nil
}

// migrate applies the schema under an advisory lock, so several replicas
// starting at once do not race each other.
func (s *Store) migrate(ctx context.Context) error {
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return fmt.Errorf("store: connect: %w", err)
	}
	defer conn.Release()
	const lockID = 0x6f70656e73 // arbitrary constant ("opens" in ASCII)
	if _, err := conn.Exec(ctx, "SELECT pg_advisory_lock($1)", lockID); err != nil {
		return fmt.Errorf("store: lock schema: %w", err)
	}
	defer conn.Exec(context.WithoutCancel(ctx), "SELECT pg_advisory_unlock($1)", lockID)
	if _, err := conn.Exec(ctx, schema); err != nil {
		return fmt.Errorf("store: apply schema: %w", err)
	}
	return nil
}

// Close releases all connections.
func (s *Store) Close() { s.pool.Close() }

// Ping checks that the database answers.
func (s *Store) Ping(ctx context.Context) error { return s.pool.Ping(ctx) }

// ---- users ----

// User is an account, without its password hash.
type User struct {
	ID        int64     `json:"id"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"created_at"`
}

// CountUsers returns the number of accounts.
func (s *Store) CountUsers(ctx context.Context) (int, error) {
	var n int
	if err := s.pool.QueryRow(ctx, "SELECT count(*) FROM users").Scan(&n); err != nil {
		return 0, fmt.Errorf("store: count users: %w", err)
	}
	return n, nil
}

// CreateUser adds an account. email must already be normalised (lowercase).
func (s *Store) CreateUser(ctx context.Context, email, name, passwordHash string) (User, error) {
	u := User{Email: email, Name: name}
	err := s.pool.QueryRow(ctx,
		`INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, created_at`,
		email, name, passwordHash).Scan(&u.ID, &u.CreatedAt)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" { // unique_violation
		return User{}, ErrEmailTaken
	}
	if err != nil {
		return User{}, fmt.Errorf("store: create user: %w", err)
	}
	return u, nil
}

// UserByEmail returns the account and its password hash.
func (s *Store) UserByEmail(ctx context.Context, email string) (User, string, error) {
	var u User
	var hash string
	err := s.pool.QueryRow(ctx,
		`SELECT id, email, name, created_at, password_hash FROM users WHERE email = $1`, email).
		Scan(&u.ID, &u.Email, &u.Name, &u.CreatedAt, &hash)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, "", ErrNotFound
	}
	if err != nil {
		return User{}, "", fmt.Errorf("store: user by email: %w", err)
	}
	return u, hash, nil
}

// UpdateUserName changes an account's display name.
func (s *Store) UpdateUserName(ctx context.Context, userID int64, name string) error {
	if _, err := s.pool.Exec(ctx, `UPDATE users SET name = $2 WHERE id = $1`, userID, name); err != nil {
		return fmt.Errorf("store: update name: %w", err)
	}
	return nil
}

// UpdatePassword stores a new password hash and ends every session of the
// user except the one identified by keepSession.
func (s *Store) UpdatePassword(ctx context.Context, userID int64, passwordHash string, keepSession []byte) error {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE users SET password_hash = $2 WHERE id = $1`, userID, passwordHash); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2`, userID, keepSession)
		return err
	})
	if err != nil {
		return fmt.Errorf("store: update password: %w", err)
	}
	return nil
}

// ---- sessions ----

// CreateSession stores a session and removes the user's expired ones.
func (s *Store) CreateSession(ctx context.Context, userID int64, tokenHash []byte, expires time.Time) error {
	if _, err := s.pool.Exec(ctx,
		`DELETE FROM sessions WHERE user_id = $1 AND expires_at < now()`, userID); err != nil {
		return fmt.Errorf("store: clean sessions: %w", err)
	}
	if _, err := s.pool.Exec(ctx,
		`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`,
		tokenHash, userID, expires); err != nil {
		return fmt.Errorf("store: create session: %w", err)
	}
	return nil
}

// SessionUser returns the user of an unexpired session.
func (s *Store) SessionUser(ctx context.Context, tokenHash []byte) (User, error) {
	var u User
	err := s.pool.QueryRow(ctx,
		`SELECT u.id, u.email, u.name, u.created_at
		   FROM sessions s JOIN users u ON u.id = s.user_id
		  WHERE s.token_hash = $1 AND s.expires_at > now()`, tokenHash).
		Scan(&u.ID, &u.Email, &u.Name, &u.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("store: session user: %w", err)
	}
	return u, nil
}

// DeleteSession signs a session out. Deleting a missing session is not an error.
func (s *Store) DeleteSession(ctx context.Context, tokenHash []byte) error {
	if _, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, tokenHash); err != nil {
		return fmt.Errorf("store: delete session: %w", err)
	}
	return nil
}

// ---- API keys ----

// APIKey describes a key without its secret.
type APIKey struct {
	ID         int64      `json:"id"`
	Name       string     `json:"name"`
	Prefix     string     `json:"prefix"`
	CreatedAt  time.Time  `json:"created_at"`
	LastUsedAt *time.Time `json:"last_used_at"`
}

// CountActiveKeys returns how many unrevoked keys a user has.
func (s *Store) CountActiveKeys(ctx context.Context, userID int64) (int, error) {
	var n int
	err := s.pool.QueryRow(ctx,
		`SELECT count(*) FROM api_keys WHERE user_id = $1 AND revoked_at IS NULL`, userID).Scan(&n)
	if err != nil {
		return 0, fmt.Errorf("store: count keys: %w", err)
	}
	return n, nil
}

// CreateAPIKey stores a new key for a user.
func (s *Store) CreateAPIKey(ctx context.Context, userID int64, name, prefix string, keyHash []byte) (APIKey, error) {
	k := APIKey{Name: name, Prefix: prefix}
	err := s.pool.QueryRow(ctx,
		`INSERT INTO api_keys (user_id, name, prefix, key_hash) VALUES ($1, $2, $3, $4)
		 RETURNING id, created_at`, userID, name, prefix, keyHash).Scan(&k.ID, &k.CreatedAt)
	if err != nil {
		return APIKey{}, fmt.Errorf("store: create key: %w", err)
	}
	return k, nil
}

// ListAPIKeys returns a user's unrevoked keys, newest first.
func (s *Store) ListAPIKeys(ctx context.Context, userID int64) ([]APIKey, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT id, name, prefix, created_at, last_used_at FROM api_keys
		  WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC, id DESC`, userID)
	if err != nil {
		return nil, fmt.Errorf("store: list keys: %w", err)
	}
	keys, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (APIKey, error) {
		var k APIKey
		err := r.Scan(&k.ID, &k.Name, &k.Prefix, &k.CreatedAt, &k.LastUsedAt)
		return k, err
	})
	if err != nil {
		return nil, fmt.Errorf("store: list keys: %w", err)
	}
	return keys, nil
}

// RevokeAPIKey disables one of the user's keys.
func (s *Store) RevokeAPIKey(ctx context.Context, userID, keyID int64) error {
	tag, err := s.pool.Exec(ctx,
		`UPDATE api_keys SET revoked_at = now()
		  WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`, keyID, userID)
	if err != nil {
		return fmt.Errorf("store: revoke key: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// KeyOwner returns the user and key id of an active key, and marks it used.
func (s *Store) KeyOwner(ctx context.Context, keyHash []byte) (userID, keyID int64, err error) {
	err = s.pool.QueryRow(ctx,
		`UPDATE api_keys SET last_used_at = now()
		  WHERE key_hash = $1 AND revoked_at IS NULL
		  RETURNING user_id, id`, keyHash).Scan(&userID, &keyID)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, 0, ErrNotFound
	}
	if err != nil {
		return 0, 0, fmt.Errorf("store: key owner: %w", err)
	}
	return userID, keyID, nil
}

// ---- usage ----

// LogUsage records one API call. keyID is nil for playground calls.
func (s *Store) LogUsage(ctx context.Context, userID int64, keyID *int64, endpoint string, status, durationMS int) error {
	_, err := s.pool.Exec(ctx,
		`INSERT INTO usage_events (user_id, api_key_id, endpoint, status, duration_ms)
		 VALUES ($1, $2, $3, $4, $5)`, userID, keyID, endpoint, status, durationMS)
	if err != nil {
		return fmt.Errorf("store: log usage: %w", err)
	}
	return nil
}

// DailyUsage is one day of calls.
type DailyUsage struct {
	Day     string `json:"day"` // YYYY-MM-DD, UTC
	Search  int    `json:"search"`
	Extract int    `json:"extract"`
}

// Event is one call.
type Event struct {
	ID         int64     `json:"id"`
	Endpoint   string    `json:"endpoint"`
	Status     int       `json:"status"`
	DurationMS int       `json:"duration_ms"`
	KeyName    *string   `json:"key_name"` // nil = playground
	CreatedAt  time.Time `json:"created_at"`
}

// UsageTotals adds up the calls of one period.
type UsageTotals struct {
	Total        int `json:"total"`
	Search       int `json:"search"`
	Extract      int `json:"extract"`
	Errors       int `json:"errors"`
	AvgLatencyMS int `json:"avg_latency_ms"`
}

// Usage summarises a user's calls over the last Days UTC days, today included.
type Usage struct {
	Days int `json:"days"`
	UsageTotals
	Previous UsageTotals  `json:"previous"` // the same length of time, Days days earlier
	Daily    []DailyUsage `json:"daily"`
	Recent   []Event      `json:"recent"`
}

// recentEvents is how many calls Usage.Recent holds at most.
const recentEvents = 5

// UsageSummary returns totals for this period and the one before it, a per-day
// series (zero-filled) and the most recent calls.
func (s *Store) UsageSummary(ctx context.Context, userID int64, days int) (Usage, error) {
	u := Usage{Days: days, Daily: []DailyUsage{}}
	now := time.Now().UTC()
	start := now.Truncate(24*time.Hour).AddDate(0, 0, 1-days)
	var err error
	// The open end allows for a database clock slightly ahead of ours.
	if u.UsageTotals, err = s.usageTotals(ctx, userID, start, now.AddDate(0, 0, 1)); err != nil {
		return u, err
	}
	// Today is not over yet, so the earlier period stops at the same time of day.
	if u.Previous, err = s.usageTotals(ctx, userID, start.AddDate(0, 0, -days), now.AddDate(0, 0, -days)); err != nil {
		return u, err
	}

	rows, err := s.pool.Query(ctx,
		`SELECT to_char(d, 'YYYY-MM-DD'),
		        count(e.id) FILTER (WHERE e.endpoint = 'search'),
		        count(e.id) FILTER (WHERE e.endpoint = 'extract')
		   FROM generate_series($2::timestamp, $2::timestamp + make_interval(days => $3 - 1), interval '1 day') AS d
		   LEFT JOIN usage_events e
		          ON e.user_id = $1
		         AND e.created_at >= d AT TIME ZONE 'UTC'
		         AND e.created_at < (d + interval '1 day') AT TIME ZONE 'UTC'
		  GROUP BY d ORDER BY d`, userID, start, days)
	if err != nil {
		return u, fmt.Errorf("store: usage per day: %w", err)
	}
	u.Daily, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (DailyUsage, error) {
		var d DailyUsage
		err := r.Scan(&d.Day, &d.Search, &d.Extract)
		return d, err
	})
	if err != nil {
		return u, fmt.Errorf("store: usage per day: %w", err)
	}

	u.Recent, err = s.ListEvents(ctx, userID, 0, recentEvents)
	return u, err
}

// usageTotals adds up the calls made in [from, to).
func (s *Store) usageTotals(ctx context.Context, userID int64, from, to time.Time) (UsageTotals, error) {
	var t UsageTotals
	err := s.pool.QueryRow(ctx,
		`SELECT count(*),
		        count(*) FILTER (WHERE endpoint = 'search'),
		        count(*) FILTER (WHERE endpoint = 'extract'),
		        count(*) FILTER (WHERE status >= 400),
		        coalesce(round(avg(duration_ms)), 0)::int
		   FROM usage_events
		  WHERE user_id = $1 AND created_at >= $2 AND created_at < $3`,
		userID, from, to).Scan(&t.Total, &t.Search, &t.Extract, &t.Errors, &t.AvgLatencyMS)
	if err != nil {
		return t, fmt.Errorf("store: usage totals: %w", err)
	}
	return t, nil
}

// ListEvents returns up to limit calls, newest first. Pass the last ID of a
// page as before to get the next one; 0 starts at the newest call.
func (s *Store) ListEvents(ctx context.Context, userID, before int64, limit int) ([]Event, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT e.id, e.endpoint, e.status, e.duration_ms, k.name, e.created_at
		   FROM usage_events e LEFT JOIN api_keys k ON k.id = e.api_key_id
		  WHERE e.user_id = $1 AND ($2::bigint = 0 OR e.id < $2)
		  ORDER BY e.id DESC LIMIT $3`, userID, before, limit)
	if err != nil {
		return nil, fmt.Errorf("store: list events: %w", err)
	}
	events, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (Event, error) {
		var e Event
		err := r.Scan(&e.ID, &e.Endpoint, &e.Status, &e.DurationMS, &e.KeyName, &e.CreatedAt)
		return e, err
	})
	if err != nil {
		return nil, fmt.Errorf("store: list events: %w", err)
	}
	return events, nil
}
