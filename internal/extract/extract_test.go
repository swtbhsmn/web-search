package extract

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestIsPublic(t *testing.T) {
	for addr, want := range map[string]bool{
		"8.8.8.8": true, "2606:4700:4700::1111": true,
		"127.0.0.1": false, "10.1.2.3": false, "172.16.0.1": false, "192.168.1.1": false,
		"169.254.169.254": false, // cloud metadata endpoint
		"100.64.0.1":      false, "0.0.0.0": false, "::1": false, "fe80::1": false,
		"fd00::1": false, "::ffff:127.0.0.1": false, "224.0.0.1": false,
	} {
		if got := IsPublic(netip.MustParseAddr(addr)); got != want {
			t.Errorf("IsPublic(%s) = %v, want %v", addr, got, want)
		}
	}
}

// newCountingServer serves one slow HTML page and counts the downloads.
func newCountingServer(t *testing.T, delay time.Duration) (*httptest.Server, *atomic.Int32) {
	var hits atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		hits.Add(1)
		time.Sleep(delay)
		w.Header().Set("Content-Type", "text/html")
		w.Write([]byte(`<html><body><article><p>` + strings.Repeat("Concurrent fetches share one download. ", 30) + `</p></article></body></html>`))
	}))
	t.Cleanup(ts.Close)
	return ts, &hits
}

func TestConcurrentFetchesShareOneDownload(t *testing.T) {
	ts, hits := newCountingServer(t, 200*time.Millisecond)
	e := New(NewHTTPClient("test", true), 5*time.Second, 1<<20, 10, time.Minute)

	var wg sync.WaitGroup
	errs := make(chan error, 10)
	for range 10 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := e.Fetch(context.Background(), ts.URL, Markdown); err != nil {
				errs <- err
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
	if n := hits.Load(); n != 1 {
		t.Fatalf("10 concurrent fetches made %d downloads, want 1", n)
	}
	// Now cached: no new download.
	if _, err := e.Fetch(context.Background(), ts.URL, Markdown); err != nil || hits.Load() != 1 {
		t.Fatalf("cached fetch: err=%v downloads=%d", err, hits.Load())
	}
}

func TestCancelledCallerDoesNotFailOthers(t *testing.T) {
	ts, hits := newCountingServer(t, 300*time.Millisecond)
	e := New(NewHTTPClient("test", true), 5*time.Second, 1<<20, 10, time.Minute)

	// The first caller starts the download, then gives up early.
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	firstErr := make(chan error, 1)
	go func() { _, err := e.Fetch(ctx, ts.URL, Markdown); firstErr <- err }()
	time.Sleep(20 * time.Millisecond)

	// A second caller joins the same download and must still succeed.
	out, err := e.Fetch(context.Background(), ts.URL, Markdown)
	if err != nil || !strings.Contains(out, "share one download") {
		t.Fatalf("second caller: %v", err)
	}
	if err := <-firstErr; !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("first caller should time out, got %v", err)
	}
	if hits.Load() != 1 {
		t.Errorf("downloads = %d, want 1", hits.Load())
	}
}
