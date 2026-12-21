package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"opensearch/internal/config"
	"opensearch/internal/store"
)

type bearer string

func (b bearer) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+string(b))
	return http.DefaultTransport.RoundTrip(r)
}

// connectMCP opens a session with the official client, as an AI app would.
func connectMCP(t *testing.T, base, key string) (*mcp.ClientSession, error) {
	t.Helper()
	c := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	t.Cleanup(cancel)
	cs, err := c.Connect(ctx, &mcp.StreamableClientTransport{
		Endpoint: base + "/mcp", HTTPClient: &http.Client{Transport: bearer(key)}, MaxRetries: -1,
	}, nil)
	if err == nil {
		t.Cleanup(func() { cs.Close() })
	}
	return cs, err
}

func callTool(t *testing.T, cs *mcp.ClientSession, name string, args any) (text string, failed bool) {
	t.Helper()
	res, err := cs.CallTool(context.Background(), &mcp.CallToolParams{Name: name, Arguments: args})
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	for _, c := range res.Content {
		if tc, ok := c.(*mcp.TextContent); ok {
			text += tc.Text
		}
	}
	return text, res.IsError
}

func newMCPServer(t *testing.T, edit func(*config.Config)) (string, *fakeBackend) {
	h, f := newTestAPIWith(t, edit)
	ts := httptest.NewServer(h)
	t.Cleanup(ts.Close)
	return ts.URL, f
}

func TestMCPTools(t *testing.T) {
	base, f := newMCPServer(t, func(c *config.Config) { c.APIKeys = []string{"k1"} })
	cs, err := connectMCP(t, base, "k1")
	if err != nil {
		t.Fatal(err)
	}
	tools, err := cs.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, tool := range tools.Tools {
		names = append(names, tool.Name)
	}
	if got := strings.Join(names, ","); got != "read_pages,web_search" {
		t.Errorf("tools = %s", got)
	}

	text, failed := callTool(t, cs, "web_search", map[string]any{"query": "goroutines channels"})
	if failed || !strings.Contains(text, "## [1] Go concurrency\nURL: "+f.loopback()+"/pages/go") || !strings.Contains(text, "unbuffered channel") {
		t.Errorf("web_search failed=%v:\n%s", failed, text)
	}
	if n := strings.Count(text, "\n## ["); n != 1 { // the first result starts the text
		t.Errorf("default max_results: %d more results after the first, want 1", n)
	}
	if text, _ := callTool(t, cs, "web_search", map[string]any{"query": "go", "max_results": 3}); strings.Count(text, "URL: ") != 3 {
		t.Errorf("max_results 3 ignored:\n%s", text)
	}
	if init := cs.InitializeResult(); !strings.Contains(init.Instructions, "max_results to 2") {
		t.Errorf("instructions = %q", init.Instructions)
	}

	text, failed = callTool(t, cs, "read_pages", map[string]any{"urls": []string{f.loopback() + "/pages/go", f.loopback() + "/pages/missing"}})
	if failed || !strings.Contains(text, "Goroutines are lightweight") || !strings.Contains(text, "# Could not read: "+f.loopback()+"/pages/missing") {
		t.Errorf("read_pages failed=%v:\n%s", failed, text)
	}
	text, _ = callTool(t, cs, "read_pages", map[string]any{"urls": []string{f.loopback() + "/pages/go"}, "max_characters": 500})
	if !strings.Contains(text, "[Cut at 500 of ") {
		t.Errorf("long page not cut:\n%s", text)
	}
	if text, failed = callTool(t, cs, "read_pages", map[string]any{"urls": []string{f.loopback() + "/pages/missing"}}); !failed {
		t.Errorf("only failed pages should be a tool error: %s", text)
	}

	// Bad arguments must come back as an error, not crash or be ignored.
	for name, args := range map[string]map[string]any{
		"no query":     {},
		"blank query":  {"query": " "},
		"bad depth":    {"query": "go", "search_depth": "deep"},
		"many results": {"query": "go", "max_results": 21},
	} {
		res, err := cs.CallTool(context.Background(), &mcp.CallToolParams{Name: "web_search", Arguments: args})
		if err == nil && !res.IsError {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestMCPNeedsKey(t *testing.T) {
	h, _ := newTestAPI(t, "k1")
	const body = `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`
	header := map[string]string{"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
	if code, _ := call(t, h, "POST", "/mcp", body, header); code != 401 {
		t.Errorf("no key: %d", code)
	}
	header["Authorization"] = "Bearer wrong"
	if code, _ := call(t, h, "POST", "/mcp", body, header); code != 401 {
		t.Errorf("wrong key: %d", code)
	}
	header["Authorization"] = "Bearer k1"
	code, out := call(t, h, "POST", "/mcp", body, header)
	if code != 200 || !json.Valid(out) {
		t.Errorf("right key: %d %s", code, out)
	}
	if code, _ := call(t, h, "GET", "/mcp", "", header); code != 405 {
		t.Errorf("GET: %d", code)
	}
	// Browser clients: the preflight carries no key and must pass; answers must be readable.
	req := httptest.NewRequest("OPTIONS", "/mcp", nil)
	req.Header.Set("Origin", "http://localhost:6274")
	req.Header.Set("Access-Control-Request-Method", "POST")
	req.Header.Set("Access-Control-Request-Headers", "authorization,content-type")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 204 || rec.Header().Get("Access-Control-Allow-Origin") != "*" ||
		!strings.Contains(rec.Header().Get("Access-Control-Allow-Headers"), "Authorization") {
		t.Errorf("preflight: %d %v", rec.Code, rec.Header())
	}
	delete(header, "Authorization")
	req = httptest.NewRequest("POST", "/mcp", strings.NewReader(body))
	for k, v := range header {
		req.Header.Set(k, v)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 401 || rec.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Errorf("401 not readable by browser clients: %d %v", rec.Code, rec.Header())
	}
	if code, _ := call(t, h, "GET", "/.well-known/oauth-protected-resource/mcp", "", nil); code != 404 {
		t.Errorf("well-known: %d", code)
	}
}

func TestMCPBlocksPrivateURLs(t *testing.T) {
	base, f := newMCPServer(t, func(c *config.Config) { c.APIKeys = []string{"k1"}; c.AllowPrivateURLs = false })
	cs, err := connectMCP(t, base, "k1")
	if err != nil {
		t.Fatal(err)
	}
	if text, failed := callTool(t, cs, "read_pages", map[string]any{"urls": []string{f.loopback() + "/pages/go"}}); !failed {
		t.Errorf("read a private address: %s", text)
	}
}

func TestMCPRateLimitCountsToolCalls(t *testing.T) {
	base, _ := newMCPServer(t, func(c *config.Config) { c.APIKeys = []string{"k1"}; c.RateLimit = 2 })
	cs, err := connectMCP(t, base, "k1") // the handshake must not use up the limit
	if err != nil {
		t.Fatal(err)
	}
	args := map[string]any{"query": "go", "search_depth": "basic"}
	for i := range 2 {
		if text, failed := callTool(t, cs, "web_search", args); failed {
			t.Fatalf("call %d: %s", i+1, text)
		}
	}
	if text, failed := callTool(t, cs, "web_search", args); !failed || !strings.Contains(text, "rate limit exceeded, retry in") {
		t.Errorf("third call: failed=%v %s", failed, text)
	}
}

func TestMCPUsageRecorded(t *testing.T) {
	db := openTestDB(t)
	h, _ := newTestAPIFull(t, db, func(*config.Config) {})
	ts := httptest.NewServer(h)
	t.Cleanup(ts.Close)
	b := newBrowser(t, ts.URL)
	b.do("POST", "/api/auth/signup", `{"email":"ada@example.com","password":"correct horse"}`, nil, nil)
	var created struct{ Secret string }
	if code := b.do("POST", "/api/keys", `{"name":"cursor"}`, nil, &created); code != 201 {
		t.Fatalf("create key: %d", code)
	}
	cs, err := connectMCP(t, ts.URL, created.Secret)
	if err != nil {
		t.Fatal(err)
	}
	callTool(t, cs, "web_search", map[string]any{"query": "go"})

	var page struct{ Requests []store.Event }
	for deadline := time.Now().Add(3 * time.Second); len(page.Requests) == 0 && time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
		b.do("GET", "/api/requests", "", nil, &page)
	}
	if len(page.Requests) != 1 || page.Requests[0].Endpoint != "search" || page.Requests[0].KeyName == nil || *page.Requests[0].KeyName != "cursor" {
		t.Errorf("usage = %+v", page.Requests)
	}
}
