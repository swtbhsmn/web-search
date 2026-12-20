// Package extract fetches web pages and turns them into clean markdown or text.
package extract

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"syscall"
	"time"

	htmltomarkdown "github.com/JohannesKaufmann/html-to-markdown/v2"
	"github.com/JohannesKaufmann/html-to-markdown/v2/converter"
	"github.com/go-shiori/go-readability"
	"github.com/hashicorp/golang-lru/v2/expirable"
	"golang.org/x/net/html"
	"golang.org/x/net/html/charset"
	"golang.org/x/sync/singleflight"
)

// Output formats.
const (
	Markdown = "markdown"
	Text     = "text"
)

// ErrBlockedAddress is returned when a fetch would reach a non-public IP.
var ErrBlockedAddress = errors.New("blocked non-public address")

// NewHTTPClient returns a client with a tuned transport, a fixed User-Agent
// and at most 5 redirects. Timeouts come from request contexts.
//
// With allowPrivate false, the client refuses to connect to loopback,
// private, link-local and other non-public IPs (SSRF protection). The check
// runs on the address actually dialled, so it also covers redirects and DNS
// names that resolve to internal IPs.
func NewHTTPClient(userAgent string, allowPrivate bool) *http.Client {
	dialer := &net.Dialer{Timeout: 5 * time.Second, KeepAlive: 30 * time.Second}
	if !allowPrivate {
		dialer.Control = func(_, address string, _ syscall.RawConn) error {
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return fmt.Errorf("%w: %s", ErrBlockedAddress, address)
			}
			if ip, err := netip.ParseAddr(host); err != nil || !IsPublic(ip) {
				return fmt.Errorf("%w: %s", ErrBlockedAddress, host)
			}
			return nil
		}
	}

	t := http.DefaultTransport.(*http.Transport).Clone()
	t.MaxIdleConns = 256
	t.MaxIdleConnsPerHost = 16
	t.IdleConnTimeout = 90 * time.Second
	t.TLSHandshakeTimeout = 5 * time.Second
	t.DialContext = dialer.DialContext

	return &http.Client{
		Transport: uaTransport{base: t, ua: userAgent},
		CheckRedirect: func(_ *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return errors.New("stopped after 5 redirects")
			}
			return nil
		},
	}
}

// nonPublic lists special-purpose ranges that IsGlobalUnicast does not exclude.
var nonPublic = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),      // "this" network
	netip.MustParsePrefix("100.64.0.0/10"),  // carrier-grade NAT
	netip.MustParsePrefix("192.0.0.0/24"),   // IETF protocol assignments
	netip.MustParsePrefix("198.18.0.0/15"),  // benchmarking
	netip.MustParsePrefix("240.0.0.0/4"),    // reserved
	netip.MustParsePrefix("64:ff9b:1::/48"), // local-use NAT64
	netip.MustParsePrefix("2001:db8::/32"),  // documentation
}

// IsPublic reports whether ip is a public unicast address.
func IsPublic(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return false // loopback, link-local, multicast, RFC 1918, fc00::/7 ...
	}
	for _, p := range nonPublic {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

// uaTransport sets the User-Agent on requests that do not have one.
type uaTransport struct {
	base http.RoundTripper
	ua   string
}

func (t uaTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.Header.Get("User-Agent") == "" {
		r = r.Clone(r.Context()) // a RoundTripper must not modify its input
		r.Header.Set("User-Agent", t.ua)
	}
	return t.base.RoundTrip(r)
}

// Extractor downloads pages and extracts their main content, with a cache.
type Extractor struct {
	http     *http.Client
	timeout  time.Duration
	maxBytes int64
	cache    *expirable.LRU[string, string]
	inflight singleflight.Group // one download per cache key at a time
}

// New builds an Extractor. The cache key is format + URL.
func New(client *http.Client, timeout time.Duration, maxBytes int64, cacheSize int, ttl time.Duration) *Extractor {
	return &Extractor{
		http:     client,
		timeout:  timeout,
		maxBytes: maxBytes,
		cache:    expirable.NewLRU[string, string](cacheSize, nil, ttl),
	}
}

// Fetch returns the main content of rawURL in the given format.
//
// A page moves through: absent -> downloading -> cached -> expired. Callers
// that ask for a page while it is downloading wait for that download instead
// of starting another one. The download is detached from any single caller's
// context (it has its own timeout), so one caller giving up does not fail
// the others; each caller still stops waiting when its own context ends.
func (e *Extractor) Fetch(ctx context.Context, rawURL, format string) (string, error) {
	key := format + "|" + rawURL
	if v, ok := e.cache.Get(key); ok {
		return v, nil
	}

	ch := e.inflight.DoChan(key, func() (any, error) {
		if v, ok := e.cache.Get(key); ok { // filled while we were queued
			return v, nil
		}
		out, err := e.download(context.WithoutCancel(ctx), rawURL, format)
		if err == nil {
			e.cache.Add(key, out) // failures are not cached
		}
		return out, err
	})
	select {
	case <-ctx.Done():
		return "", fmt.Errorf("fetch: %w", ctx.Err())
	case res := <-ch:
		if res.Err != nil {
			return "", res.Err
		}
		return res.Val.(string), nil
	}
}

// download fetches rawURL and extracts its main content, without caching.
func (e *Extractor) download(ctx context.Context, rawURL, format string) (string, error) {
	u, err := url.Parse(rawURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", fmt.Errorf("invalid URL %q", rawURL)
	}

	ctx, cancel := context.WithTimeout(ctx, e.timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", fmt.Errorf("build request: %w", err)
	}
	req.Header.Set("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5")
	req.Header.Set("Accept-Language", "en-US,en;q=0.8")

	resp, err := e.http.Do(req)
	if err != nil {
		return "", fmt.Errorf("fetch: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	ct := resp.Header.Get("Content-Type")
	if mt, _, _ := mime.ParseMediaType(ct); ct != "" && !strings.Contains(mt, "html") {
		return "", fmt.Errorf("unsupported content type %q", mt)
	}

	// Decode the charset to UTF-8 and never read more than maxBytes.
	body, err := charset.NewReader(io.LimitReader(resp.Body, e.maxBytes), ct)
	if err != nil {
		return "", fmt.Errorf("decode charset: %w", err)
	}
	article, err := readability.FromReader(body, resp.Request.URL) // final URL, after redirects
	if err != nil {
		return "", fmt.Errorf("readability: %w", err)
	}
	if article.Node == nil {
		return "", errors.New("no main content found")
	}

	var out string
	if format == Text {
		out = nodeText(article.Node)
	} else {
		md, err := htmltomarkdown.ConvertNode(article.Node,
			converter.WithDomain(resp.Request.URL.Scheme+"://"+resp.Request.URL.Host))
		if err != nil {
			return "", fmt.Errorf("convert to markdown: %w", err)
		}
		out = strings.TrimSpace(string(md))
	}
	if out == "" {
		return "", errors.New("no main content found")
	}
	return out, nil
}

// blockTags start a new paragraph in plain-text output.
var blockTags = map[string]bool{
	"p": true, "div": true, "section": true, "article": true, "br": true,
	"h1": true, "h2": true, "h3": true, "h4": true, "h5": true, "h6": true,
	"li": true, "ul": true, "ol": true, "tr": true, "table": true,
	"pre": true, "blockquote": true, "figure": true, "header": true,
}

// nodeText renders an HTML tree as plain text, one blank line between blocks.
func nodeText(root *html.Node) string {
	var b strings.Builder
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		switch {
		case n.Type == html.TextNode:
			b.WriteString(n.Data)
			return
		case n.Type == html.ElementNode && (n.Data == "script" || n.Data == "style"):
			return
		}
		block := n.Type == html.ElementNode && blockTags[n.Data]
		if block {
			b.WriteString("\n\n")
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
		if block {
			b.WriteString("\n\n")
		}
	}
	walk(root)

	// Collapse whitespace inside lines and squeeze runs of blank lines.
	var paras []string
	for _, p := range strings.Split(b.String(), "\n\n") {
		if p = strings.Join(strings.Fields(p), " "); p != "" {
			paras = append(paras, p)
		}
	}
	return strings.Join(paras, "\n\n")
}
