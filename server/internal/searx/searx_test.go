package searx

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestSearchCachesResults(t *testing.T) {
	var calls atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Query().Get("q") == "nothing" {
			fmt.Fprint(w, `{"results":[],"unresponsive_engines":[["duckduckgo","CAPTCHA"]]}`)
			return
		}
		fmt.Fprint(w, `{"results":[{"url":"https://a.example","title":"A"}]}`)
	}))
	defer ts.Close()
	c := NewClient(ts.URL, ts.Client(), nil, 10, time.Minute)
	ctx := context.Background()

	for range 2 {
		res, err := c.Search(ctx, Params{Query: "go"})
		if err != nil || len(res) != 1 || res[0].Title != "A" {
			t.Fatalf("search = %v, %v", res, err)
		}
	}
	if n := calls.Load(); n != 1 {
		t.Errorf("repeated query reached SearXNG %d times, want 1", n)
	}
	if _, err := c.Search(ctx, Params{Query: "go", Page: 2}); err != nil || calls.Load() != 2 {
		t.Errorf("another page must not come from the cache: calls %d, %v", calls.Load(), err)
	}
	// Empty answers usually mean blocked engines: ask again next time.
	c.Search(ctx, Params{Query: "nothing"})
	c.Search(ctx, Params{Query: "nothing"})
	if n := calls.Load(); n != 4 {
		t.Errorf("empty results were cached: %d calls, want 4", n)
	}
}
