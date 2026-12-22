// Package searx is a minimal client for the SearXNG JSON API.
package searx

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/hashicorp/golang-lru/v2/expirable"
)

// Client talks to one SearXNG instance.
type Client struct {
	BaseURL string
	HTTP    *http.Client
	Log     *slog.Logger // optional: warns when search engines fail

	// Optional: recent results by query. Search engines answer repeated
	// queries from one IP with CAPTCHAs, so asking them less keeps them working.
	cache *expirable.LRU[string, []Result]
}

// NewClient returns a client that caches non-empty results for ttl.
func NewClient(baseURL string, hc *http.Client, log *slog.Logger, size int, ttl time.Duration) *Client {
	return &Client{BaseURL: baseURL, HTTP: hc, Log: log, cache: expirable.NewLRU[string, []Result](size, nil, ttl)}
}

// Params are the search options this service uses.
type Params struct {
	Query      string
	Categories string // "general", "news", "images"
	TimeRange  string // "", "day", "week", "month", "year"
	Page       int    // 1-based
}

// Result is one SearXNG hit. Only the fields we use are decoded.
type Result struct {
	URL           string `json:"url"`
	Title         string `json:"title"`
	Content       string `json:"content"`
	PublishedDate string `json:"publishedDate"`
	ImgSrc        string `json:"img_src"`
}

// Search runs a query and returns the results in SearXNG's rank order.
func (c *Client) Search(ctx context.Context, p Params) ([]Result, error) {
	q := url.Values{"q": {p.Query}, "format": {"json"}}
	if p.Categories != "" {
		q.Set("categories", p.Categories)
	}
	if p.TimeRange != "" {
		q.Set("time_range", p.TimeRange)
	}
	if p.Page > 1 {
		q.Set("pageno", strconv.Itoa(p.Page))
	}

	key := q.Encode()
	if c.cache != nil {
		if res, ok := c.cache.Get(key); ok {
			return res, nil
		}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.BaseURL+"/search?"+key, nil)
	if err != nil {
		return nil, fmt.Errorf("searx: build request: %w", err)
	}
	req.Header.Set("Accept", "application/json")
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return nil, fmt.Errorf("searx: request: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("searx: status %d: %s", resp.StatusCode, body)
	}

	var out struct {
		Results      []Result `json:"results"`
		Unresponsive [][2]any `json:"unresponsive_engines"` // [name, reason]
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, fmt.Errorf("searx: decode response: %w", err)
	}
	if len(out.Unresponsive) > 0 && c.Log != nil {
		failed := make([]string, len(out.Unresponsive))
		for i, e := range out.Unresponsive {
			failed[i] = fmt.Sprintf("%v: %v", e[0], e[1])
		}
		c.Log.Warn("search engines failed", "query", p.Query, "results", len(out.Results), "engines", failed)
	}
	if c.cache != nil && len(out.Results) > 0 {
		c.cache.Add(key, out.Results)
	}
	return out.Results, nil
}

// Healthy reports whether the instance answers its /healthz endpoint.
func (c *Client) Healthy(ctx context.Context) bool {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.BaseURL+"/healthz", nil)
	if err != nil {
		return false
	}
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return false
	}
	resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}
