package handlers

import (
	"net"
	"net/http"
	"sync"
	"time"
)

// rateLimiter is a fixed-window counter keyed by client IP. It exists for the
// one public endpoint that reads the database without a session, so that
// endpoint cannot be used to sweep the whole nickname space cheaply.
type rateLimiter struct {
	mu     sync.Mutex
	seen   map[string]*rateWindow
	limit  int
	period time.Duration
}

type rateWindow struct {
	count int
	start time.Time
}

func NewRateLimiter(limit int, period time.Duration) *rateLimiter {
	return &rateLimiter{seen: map[string]*rateWindow{}, limit: limit, period: period}
}

func (rl *rateLimiter) allow(key string) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	w, ok := rl.seen[key]
	if !ok || now.Sub(w.start) >= rl.period {
		// Sweep expired entries on the way past, so a long uptime with many
		// distinct clients cannot grow the map without bound.
		if len(rl.seen) > 4096 {
			for k, v := range rl.seen {
				if now.Sub(v.start) >= rl.period {
					delete(rl.seen, k)
				}
			}
		}
		rl.seen[key] = &rateWindow{count: 1, start: now}
		return true
	}
	if w.count >= rl.limit {
		return false
	}
	w.count++
	return true
}

// clientIP deliberately ignores X-Forwarded-For: nothing in front of this
// server sets it, so trusting it would let a caller spoof a fresh identity
// per request and skip the limit entirely.
func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
