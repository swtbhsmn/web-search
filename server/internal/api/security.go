package api

import (
	"math"
	"net/http"
	"strconv"
	"sync"
	"time"

	"golang.org/x/time/rate"
)

// rateLimiter gives each client (API key) a token bucket of perMinute
// requests per minute, with bursts of up to perMinute.
type rateLimiter struct {
	perMinute int
	mu        sync.Mutex
	clients   map[string]*bucket
}

type bucket struct {
	lim      *rate.Limiter
	lastSeen time.Time
}

func newRateLimiter(perMinute int) *rateLimiter {
	return &rateLimiter{perMinute: perMinute, clients: map[string]*bucket{}}
}

// allow reports whether id may make a request now; if not, it also returns
// how long to wait. A limit of 0 disables limiting.
func (l *rateLimiter) allow(id string) (bool, time.Duration) {
	if l == nil || l.perMinute <= 0 {
		return true, 0
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	now := time.Now()
	b, ok := l.clients[id]
	if !ok {
		if len(l.clients) >= 10000 { // bound memory: forget idle clients
			for k, v := range l.clients {
				if now.Sub(v.lastSeen) > 10*time.Minute {
					delete(l.clients, k)
				}
			}
		}
		b = &bucket{lim: rate.NewLimiter(rate.Limit(float64(l.perMinute)/60), l.perMinute)}
		l.clients[id] = b
	}
	b.lastSeen = now

	r := b.lim.ReserveN(now, 1)
	if d := r.DelayFrom(now); d > 0 {
		r.CancelAt(now) // give the token back: this request is rejected
		return false, d
	}
	return true, 0
}

// rateLimited answers 429 with Retry-After when id is over its limit in lim.
func rateLimited(w http.ResponseWriter, lim *rateLimiter, id string) bool {
	ok, wait := lim.allow(id)
	if ok {
		return false
	}
	w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(wait.Seconds()))))
	writeError(w, http.StatusTooManyRequests, "Rate limit exceeded, retry later.")
	return true
}

// securityHeaders sets defensive headers on every response.
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff") // no MIME sniffing
		h.Set("X-Frame-Options", "DENY")           // no clickjacking via iframes
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-store") // responses may hold private queries
		next.ServeHTTP(w, r)
	})
}
