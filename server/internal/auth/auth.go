// Package auth holds password hashing and random token helpers.
package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"

	"golang.org/x/crypto/bcrypt"
)

// KeyPrefix starts every API key, so keys are easy to recognise (and to
// find with secret scanners) and cannot be confused with session tokens.
const KeyPrefix = "os_"

// bcryptCost is the work factor for password hashes.
const bcryptCost = 12

// MinPasswordLength and MaxPasswordLength bound passwords. bcrypt ignores
// everything past 72 bytes, so longer passwords are rejected, not truncated.
const (
	MinPasswordLength = 8
	MaxPasswordLength = 72
)

// dummyHash is compared against when an email is unknown, so a failed
// sign-in takes the same time whether or not the account exists.
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("timing-equaliser"), bcryptCost)

// HashPassword returns a bcrypt hash of pw.
func HashPassword(pw string) (string, error) {
	if len(pw) < MinPasswordLength || len(pw) > MaxPasswordLength {
		return "", fmt.Errorf("password must be %d-%d characters", MinPasswordLength, MaxPasswordLength)
	}
	h, err := bcrypt.GenerateFromPassword([]byte(pw), bcryptCost)
	if err != nil {
		return "", fmt.Errorf("hash password: %w", err)
	}
	return string(h), nil
}

// CheckPassword reports whether pw matches hash. Pass an empty hash for an
// unknown user: the comparison still runs, against a dummy hash.
func CheckPassword(hash, pw string) bool {
	if hash == "" {
		_ = bcrypt.CompareHashAndPassword(dummyHash, []byte(pw))
		return false
	}
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(pw)) == nil
}

// NewToken returns prefix + 32 random bytes (base64url) and its SHA-256.
// Only the hash is stored; the token itself is shown to its owner once.
func NewToken(prefix string) (token string, hash []byte, err error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", nil, fmt.Errorf("random token: %w", err)
	}
	token = prefix + base64.RawURLEncoding.EncodeToString(b)
	return token, HashToken(token), nil
}

// HashToken returns the SHA-256 of a token, the form stored in the database.
// Tokens are 256-bit random values, so a fast hash is enough (no bcrypt).
func HashToken(token string) []byte {
	h := sha256.Sum256([]byte(token))
	return h[:]
}

// ErrInvalidCredentials is returned for a wrong email or password.
var ErrInvalidCredentials = errors.New("invalid email or password")
