package config

import (
	"strings"
	"testing"
)

func TestAPIKeysRequired(t *testing.T) {
	t.Setenv("API_KEYS", "")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "API_KEYS is required") {
		t.Fatalf("want missing-key error, got %v", err)
	}

	t.Setenv("API_KEYS", "short")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "at least 16") {
		t.Fatalf("want short-key error, got %v", err)
	}

	t.Setenv("API_KEYS", " 0123456789abcdef , fedcba9876543210 ")
	c, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if len(c.APIKeys) != 2 || c.RateLimit != 60 || c.AllowPrivateURLs {
		t.Fatalf("unexpected config: keys=%d rate=%d private=%v", len(c.APIKeys), c.RateLimit, c.AllowPrivateURLs)
	}
}

func TestSecuritySettings(t *testing.T) {
	t.Setenv("API_KEYS", "0123456789abcdef")
	t.Setenv("RATE_LIMIT", "0")
	t.Setenv("ALLOW_PRIVATE_URLS", "true")
	c, err := Load()
	if err != nil || c.RateLimit != 0 || !c.AllowPrivateURLs {
		t.Fatalf("got %+v, %v", c, err)
	}
	t.Setenv("RATE_LIMIT", "-1")
	if _, err := Load(); err == nil {
		t.Fatal("negative RATE_LIMIT accepted")
	}
}
