-- Schema for accounts, sessions, API keys and usage. Every statement is
-- idempotent, so it runs safely on each start.

CREATE TABLE IF NOT EXISTS users (
    id            BIGSERIAL PRIMARY KEY,
    email         TEXT        NOT NULL UNIQUE, -- stored lowercase
    name          TEXT        NOT NULL DEFAULT '',
    password_hash TEXT        NOT NULL,        -- bcrypt
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A signed-in browser. Only the SHA-256 of the cookie value is stored.
CREATE TABLE IF NOT EXISTS sessions (
    token_hash BYTEA       PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

-- Only the SHA-256 of a key is stored; prefix is shown in the UI.
CREATE TABLE IF NOT EXISTS api_keys (
    id           BIGSERIAL PRIMARY KEY,
    user_id      BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name         TEXT        NOT NULL,
    prefix       TEXT        NOT NULL,
    key_hash     BYTEA       NOT NULL UNIQUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ,
    revoked_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS api_keys_user_idx ON api_keys (user_id);

-- One row per /search or /extract call made by a user (key or playground).
CREATE TABLE IF NOT EXISTS usage_events (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    api_key_id  BIGINT      REFERENCES api_keys (id) ON DELETE SET NULL, -- NULL = playground
    endpoint    TEXT        NOT NULL,
    status      INT         NOT NULL,
    duration_ms INT         NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usage_user_time_idx ON usage_events (user_id, created_at);
