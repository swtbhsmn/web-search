package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"opensearch/internal/config"
	"opensearch/internal/store"
)

const (
	relevantPara = "Goroutines are lightweight threads managed by the Go runtime. " +
		"Channels connect goroutines so they can communicate without explicit locks. " +
		"A send on an unbuffered channel blocks until another goroutine receives, which makes " +
		"channels a natural synchronisation point. Using goroutines and channels together lets " +
		"you build pipelines, fan-out workers and fan-in collectors with very little code, " +
		"and the select statement waits on several channels at once."
	unrelatedPara = "Sourdough bread starts with a starter of flour and water left to ferment " +
		"for several days. Bakers feed the starter daily, mix it with more flour, water and salt, " +
		"then let the dough rise slowly overnight. A very hot oven and a covered pot produce the " +
		"crisp crust and open crumb that make a good loaf, and rye or whole wheat flour changes " +
		"the flavour noticeably. Let the loaf cool fully before slicing it."
	gardenPara = "Tomatoes grow best in full sun with deep, regular watering and rich soil. " +
		"Stake or cage the plants early, pinch out side shoots on cordon varieties and feed them " +
		"with a potash-rich fertiliser once the first fruits set. Harvest when the fruit is " +
		"evenly coloured and slightly soft, and keep leaves dry to avoid blight in damp summers. " +
		"Rotating beds each year also keeps soil-borne diseases under control."
)

// page wraps paragraphs in a realistic layout with a menu and a footer.
func page(title string, paras ...string) string {
	return `<!doctype html><html><head><title>` + title + `</title></head><body>
<header><nav class="menu"><a href="/">Home</a> <a href="/pricing">Pricing Plans</a> <a href="/contact">Contact Us</a></nav></header>
<main><article><h1>` + title + `</h1><p>` + strings.Join(paras, "</p><p>") + `</p></article></main>
<footer id="footer"><p>Copyright 2026 Example Corp. Subscribe to our newsletter.</p></footer>
</body></html>`
}

// fakeBackend serves SearXNG (general + images), web pages and an LLM.
type fakeBackend struct {
	*httptest.Server
	mu        sync.Mutex
	lastQuery string
}

func (f *fakeBackend) loopback() string  { return f.URL } // 127.0.0.1
func (f *fakeBackend) localhost() string { return strings.Replace(f.URL, "127.0.0.1", "localhost", 1) }

func (f *fakeBackend) query() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.lastQuery
}

func newFakeBackend(t *testing.T) *fakeBackend {
	f := &fakeBackend{}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("OK")) })
	mux.HandleFunc("GET /search", func(w http.ResponseWriter, r *http.Request) {
		type res map[string]string
		var results []res
		if r.URL.Query().Get("categories") == "images" {
			for _, src := range []string{"a", "b", "a", "c", "d", "e", "f", "g"} {
				results = append(results, res{"img_src": "https://img.example/" + src + ".png"})
			}
		} else {
			f.mu.Lock()
			f.lastQuery = r.URL.Query().Get("q")
			f.mu.Unlock()
			results = []res{
				{"url": f.loopback() + "/pages/go", "title": "Go concurrency", "content": "A guide to Go."},
				{"url": f.localhost() + "/pages/other", "title": "Garden notes", "content": "Growing tomatoes."},
				{"url": f.loopback() + "/pages/go/#intro", "title": "Duplicate", "content": "dup"},
				{"url": f.localhost() + "/pages/missing", "title": "Gone", "content": "Missing page."},
			}
		}
		json.NewEncoder(w).Encode(map[string]any{"results": results})
	})
	mux.HandleFunc("GET /pages/go", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write([]byte(page("Go concurrency", unrelatedPara, relevantPara, gardenPara)))
	})
	mux.HandleFunc("GET /pages/other", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		w.Write([]byte(page("Garden notes", gardenPara, unrelatedPara)))
	})
	mux.HandleFunc("POST /v1/chat/completions", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Model    string                     `json:"model"`
			Messages []struct{ Content string } `json:"messages"`
		}
		json.NewDecoder(r.Body).Decode(&req)
		if req.Model != "test-model" || len(req.Messages) != 2 || !strings.Contains(req.Messages[1].Content, "[1]") {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		w.Write([]byte(`{"choices":[{"message":{"content":"Goroutines talk over channels [1]."}}]}`))
	})
	f.Server = httptest.NewServer(mux) // /pages/missing falls through to 404
	t.Cleanup(f.Close)
	return f
}

func newTestAPI(t *testing.T, keys ...string) (http.Handler, *fakeBackend) {
	return newTestAPIWith(t, func(c *config.Config) { c.APIKeys = keys })
}

// newTestAPIWith builds the API against a fresh fake backend. The fake web
// pages live on 127.0.0.1, so private URLs are allowed unless edit says otherwise.
func newTestAPIWith(t *testing.T, edit func(*config.Config)) (http.Handler, *fakeBackend) {
	return newTestAPIFull(t, nil, edit)
}

// newTestAPIFull is newTestAPIWith with an optional database.
func newTestAPIFull(t *testing.T, db *store.Store, edit func(*config.Config)) (http.Handler, *fakeBackend) {
	f := newFakeBackend(t)
	cfg := config.Config{
		AllowPrivateURLs: true, SearxngURL: f.URL, FetchTimeout: 5 * time.Second,
		FetchConcurrency: 4, MaxPageBytes: 3 << 20, CacheSize: 100, CacheTTL: time.Minute,
		ChunkSize: 600, UserAgent: "test-agent",
		LLMBaseURL: f.URL + "/v1", LLMModel: "test-model",
	}
	edit(&cfg)
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	return New(cfg, log, db).Handler(), f
}

func call(t *testing.T, h http.Handler, method, path, body string, header map[string]string) (int, []byte) {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	for k, v := range header {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec.Code, rec.Body.Bytes()
}

func search(t *testing.T, h http.Handler, body string) SearchResponse {
	t.Helper()
	code, out := call(t, h, "POST", "/search", body, nil)
	if code != http.StatusOK {
		t.Fatalf("status %d: %s", code, out)
	}
	var resp SearchResponse
	if err := json.Unmarshal(out, &resp); err != nil {
		t.Fatal(err)
	}
	return resp
}

func host(t *testing.T, raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	return u.Hostname()
}

func TestAuth(t *testing.T) {
	h, _ := newTestAPI(t, "k1", "secret")
	body := `{"query":"go"}`
	cases := []struct {
		name, body string
		header     map[string]string
		want       int
	}{
		{"no key", body, nil, 401},
		{"bad header key", body, map[string]string{"Authorization": "Bearer nope"}, 401},
		{"bad body key", `{"query":"go","api_key":"nope"}`, nil, 401},
		{"good header key", body, map[string]string{"Authorization": "Bearer secret"}, 200},
		{"good body key", `{"query":"go","api_key":"k1"}`, nil, 200},
	}
	for _, c := range cases {
		code, out := call(t, h, "POST", "/search", c.body, c.header)
		if code != c.want {
			t.Errorf("%s: status %d, want %d (%s)", c.name, code, c.want, out)
		}
		if c.want == 401 && !bytes.Contains(out, []byte(`"detail"`)) {
			t.Errorf("%s: 401 body should carry detail: %s", c.name, out)
		}
	}
	if code, _ := call(t, h, "POST", "/extract", `{"urls":"http://x"}`, nil); code != 401 {
		t.Errorf("extract without key: status %d", code)
	}
}

func TestBasicSearchDedupesAndScores(t *testing.T) {
	h, _ := newTestAPI(t)
	resp := search(t, h, `{"query":"go concurrency"}`)
	if len(resp.Results) != 3 {
		t.Fatalf("want 3 deduped results, got %d: %+v", len(resp.Results), resp.Results)
	}
	if resp.Answer != nil || resp.Images == nil || len(resp.Images) != 0 {
		t.Errorf("answer should be null and images empty: %+v", resp)
	}
	for i, r := range resp.Results {
		if r.Score <= 0 || r.Score > 1 {
			t.Errorf("score out of range: %v", r.Score)
		}
		if i > 0 && r.Score > resp.Results[i-1].Score {
			t.Errorf("results not sorted by score")
		}
		if r.RawContent != nil {
			t.Errorf("raw_content not requested")
		}
	}
}

func TestExcludeDomains(t *testing.T) {
	h, _ := newTestAPI(t)
	resp := search(t, h, `{"query":"go","exclude_domains":["127.0.0.1"]}`)
	if len(resp.Results) == 0 {
		t.Fatal("no results left")
	}
	for _, r := range resp.Results {
		if host(t, r.URL) != "localhost" {
			t.Errorf("excluded domain returned: %s", r.URL)
		}
	}
}

func TestIncludeDomains(t *testing.T) {
	h, f := newTestAPI(t)
	resp := search(t, h, `{"query":"go","include_domains":["https://www.localhost/"]}`)
	for _, r := range resp.Results {
		if host(t, r.URL) != "localhost" {
			t.Errorf("result outside include_domains: %s", r.URL)
		}
	}
	if q := f.query(); q != "go site:localhost" {
		t.Errorf("searx query = %q", q)
	}
}

func TestImages(t *testing.T) {
	h, _ := newTestAPI(t)
	resp := search(t, h, `{"query":"go","include_images":true}`)
	want := []string{"a", "b", "c", "d", "e"}
	if len(resp.Images) != len(want) {
		t.Fatalf("images = %v", resp.Images)
	}
	for i, w := range want {
		if resp.Images[i] != "https://img.example/"+w+".png" {
			t.Errorf("image %d = %s", i, resp.Images[i])
		}
	}
}

func TestAdvancedPicksRelevantChunk(t *testing.T) {
	h, f := newTestAPI(t)
	resp := search(t, h, `{"query":"goroutines channels","search_depth":"advanced","chunks_per_source":1}`)
	var got *Result
	for i := range resp.Results {
		if resp.Results[i].URL == f.loopback()+"/pages/go" {
			got = &resp.Results[i]
		}
	}
	if got == nil {
		t.Fatalf("go page missing: %+v", resp.Results)
	}
	if !strings.Contains(got.Content, "Channels connect goroutines") {
		t.Errorf("relevant chunk not chosen: %q", got.Content)
	}
	if strings.Contains(got.Content, "Sourdough") || strings.Contains(got.Content, "Tomatoes") {
		t.Errorf("unrelated paragraph kept: %q", got.Content)
	}
	if resp.Results[0].URL != got.URL {
		t.Errorf("relevant page should rank first, got %s", resp.Results[0].URL)
	}
}

func TestRawContentDropsBoilerplate(t *testing.T) {
	h, f := newTestAPI(t)
	resp := search(t, h, `{"query":"goroutines","include_raw_content":true}`)
	for _, r := range resp.Results {
		if r.URL != f.loopback()+"/pages/go" {
			continue
		}
		if r.RawContent == nil {
			t.Fatal("raw_content missing")
		}
		raw := *r.RawContent
		if !strings.Contains(raw, "Channels connect goroutines") || !strings.Contains(raw, "Sourdough") {
			t.Errorf("article text missing: %q", raw)
		}
		for _, junk := range []string{"Pricing Plans", "Contact Us", "Copyright 2026", "newsletter"} {
			if strings.Contains(raw, junk) {
				t.Errorf("boilerplate %q kept in raw_content", junk)
			}
		}
		if r.Content != "A guide to Go." {
			t.Errorf("basic mode should keep the snippet, got %q", r.Content)
		}
		return
	}
	t.Fatal("go page missing")
}

func TestAnswer(t *testing.T) {
	h, _ := newTestAPI(t)
	resp := search(t, h, `{"query":"goroutines","include_answer":true}`)
	if resp.Answer == nil || !strings.Contains(*resp.Answer, "[1]") {
		t.Fatalf("answer = %v", resp.Answer)
	}
}

func TestExtract(t *testing.T) {
	h, f := newTestAPI(t)
	good, bad := f.loopback()+"/pages/go", f.localhost()+"/pages/missing"
	code, out := call(t, h, "POST", "/extract", `{"urls":["`+good+`","`+bad+`"],"format":"text"}`, nil)
	if code != 200 {
		t.Fatalf("status %d: %s", code, out)
	}
	var resp ExtractResponse
	if err := json.Unmarshal(out, &resp); err != nil {
		t.Fatal(err)
	}
	if len(resp.Results) != 1 || resp.Results[0].URL != good ||
		!strings.Contains(resp.Results[0].RawContent, "Channels connect goroutines") {
		t.Errorf("results = %+v", resp.Results)
	}
	if len(resp.FailedResults) != 1 || resp.FailedResults[0].URL != bad ||
		!strings.Contains(resp.FailedResults[0].Error, "404") {
		t.Errorf("failed_results = %+v", resp.FailedResults)
	}

	// A single string is accepted too.
	if code, out := call(t, h, "POST", "/extract", `{"urls":"`+good+`"}`, nil); code != 200 ||
		!bytes.Contains(out, []byte("Goroutines are lightweight")) {
		t.Errorf("single url: %d %s", code, out)
	}
}

func TestValidation(t *testing.T) {
	h, _ := newTestAPI(t)
	for _, body := range []string{
		`{}`,
		`{"query":"go","max_results":0}`,
		`{"query":"go","max_results":21}`,
		`{"query":"go","chunks_per_source":6}`,
		`{"query":"go","search_depth":"deep"}`,
		`{"query":"go","time_range":"decade"}`,
		`{"query":"go","include_answer":"maybe"}`,
		`{"query":"` + strings.Repeat("x", 401) + `"}`,
		`not json`,
	} {
		if code, out := call(t, h, "POST", "/search", body, nil); code != 400 {
			t.Errorf("%.40s: status %d (%s)", body, code, out)
		}
	}
	if code, _ := call(t, h, "POST", "/extract", `{"urls":[]}`, nil); code != 400 {
		t.Errorf("empty urls: status %d", code)
	}
}

func TestAnswerModeUnmarshal(t *testing.T) {
	for in, want := range map[string]AnswerMode{
		`true`: "basic", `false`: "", `null`: "", `"basic"`: "basic", `"advanced"`: "advanced",
	} {
		var m AnswerMode
		if err := json.Unmarshal([]byte(in), &m); err != nil || m != want {
			t.Errorf("%s -> %q, %v", in, m, err)
		}
	}
}

func TestHealthAndDocs(t *testing.T) {
	h, _ := newTestAPI(t)
	code, out := call(t, h, "GET", "/health", "", nil)
	if code != 200 || string(bytes.TrimSpace(out)) != `{"llm":true,"ok":true,"searxng":true}` {
		t.Errorf("health: %d %s", code, out)
	}

	code, out = call(t, h, "GET", "/openapi.json", "", nil)
	var spec struct {
		OpenAPI string         `json:"openapi"`
		Paths   map[string]any `json:"paths"`
	}
	if code != 200 || json.Unmarshal(out, &spec) != nil || spec.OpenAPI == "" {
		t.Fatalf("spec: %d", code)
	}
	for _, p := range []string{"/search", "/extract", "/health"} {
		if spec.Paths[p] == nil {
			t.Errorf("spec is missing %s", p)
		}
	}

	if code, out := call(t, h, "GET", "/swagger", "", nil); code != 200 || !bytes.Contains(out, []byte("swagger-ui")) {
		t.Errorf("docs: %d", code)
	}
}

func TestPrivateURLsBlocked(t *testing.T) {
	h, f := newTestAPIWith(t, func(c *config.Config) { c.AllowPrivateURLs = false })
	code, out := call(t, h, "POST", "/extract", `{"urls":"`+f.loopback()+`/pages/go"}`, nil)
	var resp ExtractResponse
	if code != 200 || json.Unmarshal(out, &resp) != nil {
		t.Fatalf("status %d: %s", code, out)
	}
	if len(resp.Results) != 0 || len(resp.FailedResults) != 1 ||
		!strings.Contains(resp.FailedResults[0].Error, "blocked non-public address") {
		t.Fatalf("loopback fetch should be blocked: %s", out)
	}

	// SearXNG is a trusted backend: it stays reachable on a private address.
	if resp := search(t, h, `{"query":"go"}`); len(resp.Results) == 0 {
		t.Error("search through private SearXNG should still work")
	}
}

func TestRateLimit(t *testing.T) {
	h, _ := newTestAPIWith(t, func(c *config.Config) {
		c.APIKeys = []string{"key-one-0123456789", "key-two-0123456789"}
		c.RateLimit = 2
	})
	auth := func(k string) map[string]string { return map[string]string{"Authorization": "Bearer " + k} }
	for i := range 2 {
		if code, out := call(t, h, "POST", "/search", `{"query":"go"}`, auth("key-one-0123456789")); code != 200 {
			t.Fatalf("request %d: %d %s", i, code, out)
		}
	}
	req := httptest.NewRequest("POST", "/search", strings.NewReader(`{"query":"go"}`))
	req.Header.Set("Authorization", "Bearer key-one-0123456789")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 429 || rec.Header().Get("Retry-After") == "" {
		t.Fatalf("third request: %d, Retry-After %q", rec.Code, rec.Header().Get("Retry-After"))
	}
	// Limits are per key: the other key is unaffected.
	if code, _ := call(t, h, "POST", "/search", `{"query":"go"}`, auth("key-two-0123456789")); code != 200 {
		t.Errorf("second key limited too: %d", code)
	}
}

func TestSecurityHeaders(t *testing.T) {
	h, _ := newTestAPI(t, "a-long-enough-test-key")
	req := httptest.NewRequest("POST", "/search", strings.NewReader(`{"query":"go"}`))
	req.Header.Set("Authorization", "bearer a-long-enough-test-key") // scheme is case-insensitive
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("status %d", rec.Code)
	}
	for k, v := range map[string]string{
		"X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
		"Referrer-Policy": "no-referrer", "Cache-Control": "no-store",
	} {
		if got := rec.Header().Get(k); got != v {
			t.Errorf("%s = %q, want %q", k, got, v)
		}
	}
	code, _ := call(t, h, "GET", "/health", "", nil)
	if code != 200 {
		t.Errorf("health should not need a key: %d", code)
	}
}

func TestParamsDefaults(t *testing.T) {
	p, err := SearchRequest{Query: "  go  ", TimeRange: "W", ExcludeDomains: []string{"www.Example.com"}}.params()
	if err != nil {
		t.Fatal(err)
	}
	want := searchParams{
		query: "go", category: "general", timeRange: "week", maxResults: 5, chunksPerSource: 3,
		exclude: []string{"example.com"},
	}
	if fmt.Sprintf("%+v", p) != fmt.Sprintf("%+v", want) {
		t.Errorf("params = %+v\nwant     %+v", p, want)
	}
	if p, _ := (SearchRequest{Query: "go", SearchDepth: "advanced", Topic: "news"}).params(); !p.advanced || p.category != "news" {
		t.Errorf("advanced/news not applied: %+v", p)
	}
}

func TestFailedPageKeepsSnippet(t *testing.T) {
	h, f := newTestAPI(t)
	resp := search(t, h, `{"query":"missing page","search_depth":"advanced","include_raw_content":true}`)
	for _, r := range resp.Results {
		if r.URL == f.localhost()+"/pages/missing" {
			if r.Content != "Missing page." || r.RawContent != nil {
				t.Errorf("failed page should keep its snippet and have no raw_content: %+v", r)
			}
			return
		}
	}
	t.Fatal("missing page dropped from results")
}

func TestRequestTimeout(t *testing.T) {
	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-time.After(2 * time.Second):
		case <-r.Context().Done():
		}
	}))
	t.Cleanup(slow.Close)
	h, _ := newTestAPIWith(t, func(c *config.Config) {
		c.SearxngURL = slow.URL
		c.RequestTimeout = 100 * time.Millisecond
	})
	start := time.Now()
	code, out := call(t, h, "POST", "/search", `{"query":"go"}`, nil)
	if code != http.StatusGatewayTimeout {
		t.Fatalf("status %d (%s), want 504", code, out)
	}
	if d := time.Since(start); d > time.Second {
		t.Errorf("request took %v; the time budget was not enforced", d)
	}
}

func TestClientIP(t *testing.T) {
	req := httptest.NewRequest("GET", "/", nil)
	req.RemoteAddr = "10.0.0.5:4321" // the proxy
	req.Header.Set("X-Real-IP", "203.0.113.7")

	direct := &Server{}
	if ip := direct.clientIP(req); ip != "10.0.0.5" {
		t.Errorf("without TrustProxy the header must be ignored, got %s", ip)
	}
	proxied := &Server{cfg: config.Config{TrustProxy: true}}
	if ip := proxied.clientIP(req); ip != "203.0.113.7" {
		t.Errorf("behind a proxy, got %s", ip)
	}
	req.Header.Del("X-Real-IP")
	if ip := proxied.clientIP(req); ip != "10.0.0.5" {
		t.Errorf("missing header falls back to RemoteAddr, got %s", ip)
	}
}
