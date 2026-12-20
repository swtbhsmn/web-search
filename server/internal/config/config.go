// Package config loads the service configuration from environment variables.
package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// DefaultUserAgent is a browser-like User-Agent: many sites block obvious bots.
const DefaultUserAgent = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 " +
	"(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

// MinKeyLength is the shortest API key accepted: short keys can be guessed.
const MinKeyLength = 16

// Config holds every tunable of the service.
type Config struct {
	APIKeys          []string      // static keys; required unless DatabaseURL is set
	DatabaseURL      string        // Postgres: accounts, per-user API keys, usage
	AllowSignup      bool          // let anyone create an account (the first is always allowed)
	CookieSecure     bool          // mark session cookies Secure (set behind HTTPS)
	WebDir           string        // built web UI to serve at /, if set
	TrustProxy       bool          // take the client IP from X-Real-IP (only behind a reverse proxy)
	RateLimit        int           // requests per minute per API key; 0 = unlimited
	AllowPrivateURLs bool          // let page fetches reach private/internal IPs
	SearxngURL       string        // base URL of the SearXNG instance
	Bind             string        // listen address
	RequestTimeout   time.Duration // total time budget of one API request
	FetchTimeout     time.Duration // per-page fetch timeout
	FetchConcurrency int           // max pages fetched in parallel per request
	MaxPageBytes     int64         // max bytes read from one page
	CacheSize        int           // page cache entries
	CacheTTL         time.Duration // page cache TTL
	ChunkSize        int           // target chunk size in runes
	UserAgent        string
	LLMBaseURL       string // OpenAI-compatible base URL, e.g. http://ollama:11434/v1
	LLMAPIKey        string
	LLMModel         string
}

// Load reads the configuration from the environment, applying defaults.
func Load() (Config, error) {
	c := Config{
		SearxngURL:  strings.TrimRight(env("SEARXNG_URL", "http://searxng:8080"), "/"),
		Bind:        env("BIND", ":8000"),
		CacheSize:   2000,
		UserAgent:   env("USER_AGENT", DefaultUserAgent),
		LLMBaseURL:  strings.TrimRight(os.Getenv("LLM_BASE_URL"), "/"),
		LLMAPIKey:   os.Getenv("LLM_API_KEY"),
		LLMModel:    os.Getenv("LLM_MODEL"),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		WebDir:      os.Getenv("WEB_DIR"),
	}
	for _, k := range strings.Split(os.Getenv("API_KEYS"), ",") {
		if k = strings.TrimSpace(k); k == "" {
			continue
		}
		if len(k) < MinKeyLength {
			return c, fmt.Errorf("config: every API key must be at least %d characters (generate one with: openssl rand -hex 32)", MinKeyLength)
		}
		c.APIKeys = append(c.APIKeys, k)
	}
	if len(c.APIKeys) == 0 && c.DatabaseURL == "" {
		return c, errors.New("config: set API_KEYS or DATABASE_URL (generate a key with: openssl rand -hex 32)")
	}

	var err error
	if c.AllowSignup, err = strconv.ParseBool(env("ALLOW_SIGNUP", "false")); err != nil {
		return c, fmt.Errorf("config: ALLOW_SIGNUP: %w", err)
	}
	if c.TrustProxy, err = strconv.ParseBool(env("TRUST_PROXY", "false")); err != nil {
		return c, fmt.Errorf("config: TRUST_PROXY: %w", err)
	}
	if c.CookieSecure, err = strconv.ParseBool(env("COOKIE_SECURE", "false")); err != nil {
		return c, fmt.Errorf("config: COOKIE_SECURE: %w", err)
	}
	if c.AllowPrivateURLs, err = strconv.ParseBool(env("ALLOW_PRIVATE_URLS", "false")); err != nil {
		return c, fmt.Errorf("config: ALLOW_PRIVATE_URLS: %w", err)
	}
	if c.RateLimit, err = strconv.Atoi(env("RATE_LIMIT", "60")); err != nil || c.RateLimit < 0 {
		return c, fmt.Errorf("config: RATE_LIMIT=%q is not a non-negative integer", os.Getenv("RATE_LIMIT"))
	}
	if c.RequestTimeout, err = duration("REQUEST_TIMEOUT", 90*time.Second); err != nil {
		return c, err
	}
	if c.FetchTimeout, err = duration("FETCH_TIMEOUT", 8*time.Second); err != nil {
		return c, err
	}
	if c.CacheTTL, err = duration("CACHE_TTL", 15*time.Minute); err != nil {
		return c, err
	}
	if c.FetchConcurrency, err = positiveInt("FETCH_CONCURRENCY", 16); err != nil {
		return c, err
	}
	if c.ChunkSize, err = positiveInt("CHUNK_SIZE", 600); err != nil {
		return c, err
	}
	maxBytes, err := positiveInt("MAX_PAGE_BYTES", 3<<20)
	if err != nil {
		return c, err
	}
	c.MaxPageBytes = int64(maxBytes)
	return c, nil
}

func env(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

// duration accepts Go durations ("8s", "15m") or a plain number of seconds.
func duration(key string, def time.Duration) (time.Duration, error) {
	v := env(key, "")
	if v == "" {
		return def, nil
	}
	if n, err := strconv.ParseFloat(v, 64); err == nil && n > 0 {
		return time.Duration(n * float64(time.Second)), nil
	}
	d, err := time.ParseDuration(v)
	if err != nil || d <= 0 {
		return 0, fmt.Errorf("config: %s=%q is not a positive duration", key, v)
	}
	return d, nil
}

func positiveInt(key string, def int) (int, error) {
	v := env(key, "")
	if v == "" {
		return def, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("config: %s=%q is not a positive integer", key, v)
	}
	return n, nil
}
