// Package searx is a minimal client for the SearXNG JSON API.
package searx

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
)

// Client talks to one SearXNG instance.
type Client struct {
	BaseURL string
	HTTP    *http.Client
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

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.BaseURL+"/search?"+q.Encode(), nil)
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
		Results []Result `json:"results"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, fmt.Errorf("searx: decode response: %w", err)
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
