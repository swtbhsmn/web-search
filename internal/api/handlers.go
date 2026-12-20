// Package api implements the Tavily-compatible HTTP endpoints.
package api

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/sync/errgroup"

	"opensearch/internal/answer"
	"opensearch/internal/config"
	"opensearch/internal/extract"
	"opensearch/internal/rank"
	"opensearch/internal/searx"
)

// Server wires the backends to the HTTP handlers.
type Server struct {
	cfg   config.Config
	log   *slog.Logger
	searx *searx.Client
	pages *extract.Extractor
	llm   *answer.Client

	limiter *rateLimiter
}

// New builds a Server. SearXNG and the LLM are trusted backends that often
// live on a private network, so they use one client; web pages come from
// user input and use a second client that blocks non-public IPs.
func New(cfg config.Config, log *slog.Logger) *Server {
	if cfg.RequestTimeout <= 0 {
		cfg.RequestTimeout = 90 * time.Second
	}
	backends := extract.NewHTTPClient(cfg.UserAgent, true)
	web := extract.NewHTTPClient(cfg.UserAgent, cfg.AllowPrivateURLs)
	return &Server{
		cfg:     cfg,
		log:     log,
		searx:   &searx.Client{BaseURL: cfg.SearxngURL, HTTP: backends},
		pages:   extract.New(web, cfg.FetchTimeout, cfg.MaxPageBytes, cfg.CacheSize, cfg.CacheTTL),
		llm:     &answer.Client{BaseURL: cfg.LLMBaseURL, APIKey: cfg.LLMAPIKey, Model: cfg.LLMModel, HTTP: backends},
		limiter: newRateLimiter(cfg.RateLimit),
	}
}

// Handler returns the routed, request-logging HTTP handler.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /search", s.handleSearch)
	mux.HandleFunc("POST /extract", s.handleExtract)
	mux.HandleFunc("GET /health", s.handleHealth)
	mux.HandleFunc("GET /openapi.json", handleSpec)
	mux.HandleFunc("GET /docs", handleDocs)
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/docs", http.StatusFound)
	})
	return s.logRequests(securityHeaders(mux))
}

// ---- request / response types ----

// AnswerMode is include_answer: true/false or "basic"/"advanced".
// true means "basic"; false or null means no answer ("").
type AnswerMode string

func (m *AnswerMode) UnmarshalJSON(b []byte) error {
	var v any
	if err := json.Unmarshal(b, &v); err != nil {
		return fmt.Errorf("include_answer: %w", err)
	}
	switch v := v.(type) {
	case nil:
		*m = ""
	case bool:
		*m = ""
		if v {
			*m = "basic"
		}
	case string:
		if v != "basic" && v != "advanced" {
			return fmt.Errorf(`include_answer must be a boolean, "basic" or "advanced", got %q`, v)
		}
		*m = AnswerMode(v)
	default:
		return errors.New(`include_answer must be a boolean, "basic" or "advanced"`)
	}
	return nil
}

// URLList is the extract "urls" field: a single string or a list of strings.
type URLList []string

func (l *URLList) UnmarshalJSON(b []byte) error {
	if bytes.Equal(bytes.TrimSpace(b), []byte("null")) {
		*l = nil
		return nil
	}
	var one string
	if err := json.Unmarshal(b, &one); err == nil {
		*l = URLList{one}
		return nil
	}
	var many []string
	if err := json.Unmarshal(b, &many); err != nil {
		return errors.New("urls must be a string or a list of strings")
	}
	*l = many
	return nil
}

// SearchRequest is the body of POST /search.
type SearchRequest struct {
	Query             string     `json:"query"`
	SearchDepth       string     `json:"search_depth"`
	Topic             string     `json:"topic"`
	MaxResults        *int       `json:"max_results"`
	TimeRange         string     `json:"time_range"`
	IncludeAnswer     AnswerMode `json:"include_answer"`
	IncludeRawContent bool       `json:"include_raw_content"`
	IncludeImages     bool       `json:"include_images"`
	IncludeDomains    []string   `json:"include_domains"`
	ExcludeDomains    []string   `json:"exclude_domains"`
	ChunksPerSource   *int       `json:"chunks_per_source"`
	APIKey            string     `json:"api_key"`
}

// Result is one search hit.
type Result struct {
	Title         string  `json:"title"`
	URL           string  `json:"url"`
	Content       string  `json:"content"`
	Score         float64 `json:"score"`
	RawContent    *string `json:"raw_content,omitempty"`
	PublishedDate string  `json:"published_date,omitempty"`
}

// SearchResponse is the body returned by POST /search.
type SearchResponse struct {
	Query        string   `json:"query"`
	Answer       *string  `json:"answer"`
	Images       []string `json:"images"`
	Results      []Result `json:"results"`
	ResponseTime float64  `json:"response_time"`
}

// ExtractRequest is the body of POST /extract.
type ExtractRequest struct {
	URLs   URLList `json:"urls"`
	Format string  `json:"format"`
	APIKey string  `json:"api_key"`
}

// ExtractResult is one successfully extracted page.
type ExtractResult struct {
	URL        string `json:"url"`
	RawContent string `json:"raw_content"`
}

// FailedResult is one URL that could not be extracted.
type FailedResult struct {
	URL   string `json:"url"`
	Error string `json:"error"`
}

// ExtractResponse is the body returned by POST /extract.
type ExtractResponse struct {
	Results       []ExtractResult `json:"results"`
	FailedResults []FailedResult  `json:"failed_results"`
	ResponseTime  float64         `json:"response_time"`
}

var timeRanges = map[string]string{
	"day": "day", "d": "day", "week": "week", "w": "week",
	"month": "month", "m": "month", "year": "year", "y": "year",
}

// searchParams is a validated SearchRequest with every default applied.
// Only (SearchRequest).params builds one, so search never sees raw input.
type searchParams struct {
	query           string
	advanced        bool   // search_depth == "advanced"
	category        string // SearXNG category: "general" or "news"
	timeRange       string // "", "day", "week", "month" or "year"
	maxResults      int
	chunksPerSource int
	answer          AnswerMode
	rawContent      bool
	images          bool
	include         []string // bare hosts, see normDomains
	exclude         []string
}

// params validates the request and returns it with defaults applied.
func (q SearchRequest) params() (searchParams, error) {
	p := searchParams{
		query:      strings.TrimSpace(q.Query),
		answer:     q.IncludeAnswer,
		rawContent: q.IncludeRawContent,
		images:     q.IncludeImages,
		include:    normDomains(q.IncludeDomains),
		exclude:    normDomains(q.ExcludeDomains),
	}
	if n := utf8.RuneCountInString(p.query); n < 1 || n > 400 {
		return p, errors.New("query must be 1-400 characters")
	}
	switch q.SearchDepth {
	case "", "basic":
	case "advanced":
		p.advanced = true
	default:
		return p, errors.New(`search_depth must be "basic" or "advanced"`)
	}
	switch q.Topic {
	case "", "general":
		p.category = "general"
	case "news":
		p.category = "news"
	default:
		return p, errors.New(`topic must be "general" or "news"`)
	}
	if q.TimeRange != "" {
		tr, ok := timeRanges[strings.ToLower(q.TimeRange)]
		if !ok {
			return p, errors.New(`time_range must be one of day, week, month, year (or d, w, m, y)`)
		}
		p.timeRange = tr
	}
	var err error
	if p.maxResults, err = intRange(q.MaxResults, "max_results", 5, 1, 20); err != nil {
		return p, err
	}
	if p.chunksPerSource, err = intRange(q.ChunksPerSource, "chunks_per_source", 3, 1, 5); err != nil {
		return p, err
	}
	return p, nil
}

// intRange returns *v, or def when v is nil, and checks lo <= value <= hi.
func intRange(v *int, name string, def, lo, hi int) (int, error) {
	if v == nil {
		return def, nil
	}
	if *v < lo || *v > hi {
		return 0, fmt.Errorf("%s must be between %d and %d", name, lo, hi)
	}
	return *v, nil
}

// ---- handlers ----

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	var req SearchRequest
	if !decode(w, r, &req) || !s.allowed(w, r, req.APIKey) {
		return
	}
	params, err := req.params()
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	// Every request has a hard time budget, so it always ends before the
	// server's write timeout and shutdown deadline (see cmd/opensearch).
	ctx, cancel := context.WithTimeout(r.Context(), s.cfg.RequestTimeout)
	defer cancel()
	resp, err := s.search(ctx, params)
	if err != nil {
		s.log.Error("search failed", "query", params.query, "err", err)
		status := http.StatusBadGateway
		if errors.Is(err, context.DeadlineExceeded) {
			status = http.StatusGatewayTimeout
		}
		writeError(w, status, "search backend failed: "+err.Error())
		return
	}
	resp.ResponseTime = secondsSince(start)
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleExtract(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	var req ExtractRequest
	if !decode(w, r, &req) || !s.allowed(w, r, req.APIKey) {
		return
	}
	switch {
	case len(req.URLs) == 0:
		writeError(w, http.StatusBadRequest, "urls is required")
		return
	case len(req.URLs) > 20:
		writeError(w, http.StatusBadRequest, "at most 20 urls are allowed")
		return
	}
	if req.Format == "" {
		req.Format = extract.Markdown
	}
	if req.Format != extract.Markdown && req.Format != extract.Text {
		writeError(w, http.StatusBadRequest, `format must be "markdown" or "text"`)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), s.cfg.RequestTimeout)
	defer cancel()
	contents := make([]string, len(req.URLs))
	errs := make([]error, len(req.URLs))
	var g errgroup.Group
	g.SetLimit(s.cfg.FetchConcurrency)
	for i, u := range req.URLs {
		g.Go(func() error {
			contents[i], errs[i] = s.pages.Fetch(ctx, strings.TrimSpace(u), req.Format)
			return nil // failures are reported per URL
		})
	}
	_ = g.Wait()

	resp := ExtractResponse{Results: []ExtractResult{}, FailedResults: []FailedResult{}}
	for i, u := range req.URLs {
		if errs[i] != nil {
			resp.FailedResults = append(resp.FailedResults, FailedResult{URL: u, Error: errs[i].Error()})
		} else {
			resp.Results = append(resp.Results, ExtractResult{URL: u, RawContent: contents[i]})
		}
	}
	resp.ResponseTime = secondsSince(start)
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	up := s.searx.Healthy(ctx)
	status := http.StatusOK
	if !up {
		status = http.StatusServiceUnavailable
	}
	writeJSON(w, status, map[string]bool{"ok": up, "searxng": up, "llm": s.llm.Enabled()})
}

// ---- search pipeline ----

// fetchState records what happened to a candidate's page.
type fetchState int

const (
	notFetched  fetchState = iota // page not needed (basic, no raw content)
	fetched                       // page holds the extracted content
	fetchFailed                   // fetch or extraction failed; err says why
)

// candidate is a result being ranked, plus the outcome of its page fetch.
type candidate struct {
	Result
	state fetchState
	page  string
	err   error
}

func (s *Server) search(ctx context.Context, p searchParams) (*SearchResponse, error) {
	// Images are an independent SearXNG query: run it alongside everything else.
	images := make(chan []string, 1)
	if p.images {
		go func() { images <- s.images(ctx, p.query, p.timeRange) }()
	} else {
		images <- []string{}
	}

	query := p.query
	if len(p.include) > 0 {
		sites := make([]string, len(p.include))
		for i, d := range p.include {
			sites[i] = "site:" + d
		}
		query += " " + strings.Join(sites, " OR ")
	}

	// Ask for twice as many candidates as needed so re-ranking has room.
	pages := 1
	if p.maxResults > 8 {
		pages = 2
	}
	raw := make([][]searx.Result, pages)
	g, gctx := errgroup.WithContext(ctx)
	for page := range pages {
		g.Go(func() error {
			res, err := s.searx.Search(gctx, searx.Params{
				Query: query, Categories: p.category, TimeRange: p.timeRange, Page: page + 1,
			})
			if err != nil && page > 0 { // extra pages are best effort
				s.log.Warn("searx page failed", "page", page+1, "err", err)
				return nil
			}
			raw[page] = res
			return err
		})
	}
	if err := g.Wait(); err != nil {
		return nil, err
	}

	// Dedupe and filter by domain, keeping SearXNG's order.
	want := 2 * p.maxResults
	seen := map[string]bool{}
	var cands []*candidate
collect:
	for _, page := range raw {
		for _, r := range page {
			if len(cands) == want {
				break collect
			}
			key, host, ok := urlKey(r.URL)
			if !ok || seen[key] || matchDomain(host, p.exclude) ||
				(len(p.include) > 0 && !matchDomain(host, p.include)) {
				continue
			}
			seen[key] = true
			cands = append(cands, &candidate{Result: Result{
				Title: r.Title, URL: r.URL, Content: r.Content, PublishedDate: r.PublishedDate,
			}})
		}
	}

	// Fetch pages concurrently when their content is needed.
	if p.advanced || p.rawContent {
		var fg errgroup.Group
		fg.SetLimit(s.cfg.FetchConcurrency)
		for _, c := range cands {
			fg.Go(func() error {
				c.page, c.err = s.pages.Fetch(ctx, c.URL, extract.Markdown)
				c.state = fetched
				if c.err != nil {
					c.state = fetchFailed
				}
				return nil // a failed page falls back to its snippet
			})
		}
		_ = fg.Wait()
		s.logFetchFailures(p.query, cands)
	}

	// Pick content, then score: rank prior + BM25 over all candidates.
	docs := make([]string, len(cands))
	for i, c := range cands {
		if c.state == fetched {
			if p.advanced {
				chunks := rank.TopChunks(p.query, rank.Chunk(c.page, s.cfg.ChunkSize), p.chunksPerSource)
				c.Content = strings.Join(chunks, "\n...\n")
			}
			if p.rawContent {
				c.RawContent = &c.page
			}
		}
		docs[i] = c.Title + "\n" + c.Content
	}
	bm := rank.BM25(p.query, docs)
	for i, c := range cands {
		c.Score = rank.Score(rank.Prior(i, len(cands)), bm[i])
	}
	sort.SliceStable(cands, func(a, b int) bool { return cands[a].Score > cands[b].Score })
	if len(cands) > p.maxResults {
		cands = cands[:p.maxResults]
	}

	resp := &SearchResponse{Query: p.query, Results: make([]Result, len(cands))}
	for i, c := range cands {
		resp.Results[i] = c.Result
	}

	if p.answer != "" && s.llm.Enabled() {
		var srcs []answer.Source
		for _, r := range resp.Results[:min(8, len(resp.Results))] {
			srcs = append(srcs, answer.Source{Title: r.Title, URL: r.URL, Content: r.Content})
		}
		if a, err := s.llm.Generate(ctx, p.query, srcs, p.answer == "advanced"); err != nil {
			s.log.Warn("answer generation failed", "err", err)
		} else {
			resp.Answer = &a
		}
	}
	resp.Images = <-images
	return resp, nil
}

// logFetchFailures writes one warning per search that lost pages, listing
// each failed URL with its reason, so silent fallbacks to snippets show up.
func (s *Server) logFetchFailures(query string, cands []*candidate) {
	var failed []string
	for _, c := range cands {
		if c.state == fetchFailed {
			failed = append(failed, c.URL+": "+c.err.Error())
		}
	}
	if len(failed) > 0 {
		s.log.Warn("page fetches failed, using snippets", "query", query,
			"failed", len(failed), "of", len(cands), "errors", failed)
	}
}

// images returns the top 5 unique image URLs for query.
func (s *Server) images(ctx context.Context, query, timeRange string) []string {
	out := []string{}
	res, err := s.searx.Search(ctx, searx.Params{Query: query, Categories: "images", TimeRange: timeRange})
	if err != nil {
		s.log.Warn("image search failed", "err", err)
		return out
	}
	seen := map[string]bool{}
	for _, r := range res {
		src := r.ImgSrc
		if strings.HasPrefix(src, "//") {
			src = "https:" + src
		}
		if src == "" || seen[src] {
			continue
		}
		seen[src] = true
		if out = append(out, src); len(out) == 5 {
			break
		}
	}
	return out
}

// ---- helpers ----

// urlKey returns a dedupe key and the bare host (lowercase, no "www.") of an
// http(s) URL. The scheme, fragment and a trailing slash do not count.
func urlKey(raw string) (key, host string, ok bool) {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", "", false
	}
	host = bareHost(u.Hostname())
	return host + ":" + u.Port() + strings.TrimRight(u.EscapedPath(), "/") + "?" + u.RawQuery, host, true
}

func bareHost(h string) string {
	return strings.TrimPrefix(strings.TrimSuffix(strings.ToLower(h), "."), "www.")
}

// normDomains turns user input ("https://www.Example.com/x", "*.example.com")
// into bare hosts.
func normDomains(in []string) []string {
	var out []string
	for _, d := range in {
		d = strings.TrimSpace(strings.ToLower(d))
		if strings.Contains(d, "://") {
			if u, err := url.Parse(d); err == nil {
				d = u.Host
			}
		}
		d, _, _ = strings.Cut(d, "/")
		if h, _, err := net.SplitHostPort(d); err == nil {
			d = h
		}
		if d = bareHost(strings.TrimLeft(d, "*.")); d != "" {
			out = append(out, d)
		}
	}
	return out
}

// matchDomain reports whether host is one of domains or a subdomain of one.
func matchDomain(host string, domains []string) bool {
	for _, d := range domains {
		if host == d || strings.HasSuffix(host, "."+d) {
			return true
		}
	}
	return false
}

// allowed authenticates the caller, then applies its rate limit. It writes
// the 401 or 429 response itself and returns false when the request must stop.
func (s *Server) allowed(w http.ResponseWriter, r *http.Request, bodyKey string) bool {
	id, ok := s.authenticate(r, bodyKey)
	if !ok {
		s.log.Warn("unauthorized request", "remote", r.RemoteAddr, "path", r.URL.Path)
		w.Header().Set("WWW-Authenticate", `Bearer realm="opensearch"`)
		writeError(w, http.StatusUnauthorized, "Unauthorized: missing or invalid API key.")
		return false
	}
	if s.rateLimited(w, id) {
		s.log.Warn("rate limited", "client", id, "path", r.URL.Path)
		return false
	}
	return true
}

// authenticate accepts a valid key from "Authorization: Bearer <key>" or the
// body's api_key. It returns a client id for rate limiting that never
// contains the key itself. config.Load always requires keys; only tests
// build a Server without them, and then the client IP is the id.
func (s *Server) authenticate(r *http.Request, bodyKey string) (id string, ok bool) {
	if len(s.cfg.APIKeys) == 0 {
		host, _, _ := net.SplitHostPort(r.RemoteAddr)
		return "ip:" + host, true
	}
	var bearer string
	if scheme, token, found := strings.Cut(r.Header.Get("Authorization"), " "); found && strings.EqualFold(scheme, "Bearer") {
		bearer = strings.TrimSpace(token)
	}
	for _, k := range []string{bearer, bodyKey} {
		if i := s.keyIndex(k); i >= 0 {
			return fmt.Sprintf("key:%d", i), true
		}
	}
	return "", false
}

// keyIndex returns the position of k in APIKeys, or -1. Every key is
// compared in constant time, so timing does not reveal how much matched.
func (s *Server) keyIndex(k string) int {
	found := -1
	if k == "" {
		return found
	}
	for i, want := range s.cfg.APIKeys {
		if subtle.ConstantTimeCompare([]byte(k), []byte(want)) == 1 {
			found = i
		}
	}
	return found
}

// decode reads a JSON body (max 1 MiB) and answers 400 on failure.
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(v); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body: "+err.Error())
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"detail": msg})
}

func secondsSince(t time.Time) float64 {
	return math.Round(time.Since(t).Seconds()*100) / 100
}

// statusWriter records the response status for the access log.
type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

func (s *Server) logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)
		s.log.Info("request", "method", r.Method, "path", r.URL.Path,
			"status", sw.status, "duration_ms", time.Since(start).Milliseconds())
	})
}
