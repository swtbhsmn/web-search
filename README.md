# OpenSearch: a self-hosted, Tavily-compatible search API

A small Go service that gives AI agents and RAG pipelines a [Tavily](https://tavily.com)-style
web search API. It runs on your own hardware and needs no external API keys. Search results come from a
self-hosted [SearXNG](https://github.com/searxng/searxng) instance. Pages are fetched in parallel,
reduced to their main content with readability, converted to markdown, chunked and ranked with BM25.

- `POST /search`: ranked results with snippets (`basic`) or the most relevant page chunks (`advanced`),
  plus optional images, raw page content and an LLM answer with citations
- `POST /extract`: clean markdown or text from up to 20 URLs
- `GET /health`: `{ok, searxng, llm}`
- `GET /docs`: Swagger UI; `GET /openapi.json`: the OpenAPI 3 spec

Request and response fields match Tavily's, so most Tavily integrations need only a new base URL.

## Quick start

An API key is required. The service will not start without one.

```bash
cp .env.example .env
# Put a key in .env (keys must be at least 16 characters):
sed -i "s/^API_KEYS=.*/API_KEYS=$(openssl rand -hex 32)/" .env
grep API_KEYS .env            # copy this key: clients need it

docker compose up -d --build
curl localhost:8000/health    # {"llm":false,"ok":true,"searxng":true}  (no key needed)

export OPENSEARCH_API_KEY=<your key>
```

Open <http://localhost:8000/docs> to try the API in Swagger UI: click **Authorize** and paste your key.

Compose starts two services:

| service   | exposed      | notes                                              |
|-----------|--------------|----------------------------------------------------|
| `searxng` | no           | metasearch backend, JSON API enabled, limiter off  |
| `api`     | `:8000`      | this service: a ~11 MB distroless image, runs as non-root |

> SearXNG's upstream engines can time out right after a cold start. If the first query returns
> no results, try again a few seconds later.

## Usage

### curl

```bash
# Basic search: snippets only, fast
curl -s localhost:8000/search \
  -H "Authorization: Bearer $OPENSEARCH_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"query": "what is retrieval augmented generation", "max_results": 5}'

# Advanced search: fetch the pages and return the 2 most relevant chunks per result
curl -s localhost:8000/search \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $OPENSEARCH_API_KEY" \
  -d '{
        "query": "golang errgroup SetLimit",
        "search_depth": "advanced",
        "chunks_per_source": 2,
        "time_range": "year",
        "exclude_domains": ["reddit.com"],
        "include_images": true,
        "include_answer": "advanced"
      }'

# Extract the main content from URLs ("urls" may also be a single string)
curl -s localhost:8000/extract \
  -H "Authorization: Bearer $OPENSEARCH_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"urls": ["https://go.dev/blog/go1.22", "https://example.com"], "format": "markdown"}'
```

### Python

```python
import os
import requests

API = "http://localhost:8000"
HEADERS = {"Authorization": f"Bearer {os.environ['OPENSEARCH_API_KEY']}"}

resp = requests.post(f"{API}/search", headers=HEADERS, timeout=90, json={
    "query": "latest Go release features",
    "search_depth": "advanced",
    "max_results": 5,
    "include_answer": True,
})
resp.raise_for_status()
data = resp.json()

print(data["answer"])  # None unless an LLM is configured
for r in data["results"]:
    print(f'{r["score"]:.3f}  {r["title"]}\n        {r["url"]}')

pages = requests.post(f"{API}/extract", headers=HEADERS, timeout=60,
                      json={"urls": [r["url"] for r in data["results"][:3]]}).json()
for page in pages["results"]:
    print(page["url"], len(page["raw_content"]), "chars")
for failed in pages["failed_results"]:
    print("failed:", failed["url"], failed["error"])
```

### Search response

```json
{
  "query": "golang errgroup SetLimit",
  "answer": null,
  "images": [],
  "results": [
    {
      "title": "errgroup package - golang.org/x/sync/errgroup",
      "url": "https://pkg.go.dev/golang.org/x/sync/errgroup",
      "content": "…most relevant chunk…\n...\n…next chunk…",
      "score": 0.4759
    }
  ],
  "response_time": 2.41
}
```

`raw_content` (full page as markdown) is added when `include_raw_content` is true and the page could
be fetched. `published_date` is added when SearXNG reports one.

## How search works

For the full high-level design, with architecture and workflow diagrams, see [docs/DESIGN.md](docs/DESIGN.md).

1. **Search.** The service queries SearXNG with `categories=general`, or `news` when `topic` is `news`. It asks for
   twice `max_results` so re-ranking has room, and also fetches page 2 when `max_results > 8`.
2. **Filter.** URLs are deduplicated. `include_domains` adds `site:` operators to the query,
   and both domain lists are then checked against each result. Subdomains match, and `www.` is ignored.
3. **Fetch** (`advanced` or `include_raw_content`). All result pages are fetched in parallel (16 at a time, 8 s
   timeout, at most 3 MB each, HTML only). [go-readability](https://github.com/go-shiori/go-readability)
   strips menus and footers, and [html-to-markdown](https://github.com/JohannesKaufmann/html-to-markdown)
   converts the rest. Extracted pages are cached in an LRU (2000 entries, 15 min TTL).
4. **Chunk** (`advanced`). Each page is split into ~600-character chunks along paragraph breaks.
   The top `chunks_per_source` chunks by BM25 are kept, in document order, and joined with `\n...\n`.
5. **Score.** `score = 0.4 × rank prior (1.0 → 0.5) + 0.6 × (1 − e^(−BM25/5))`, rounded to 4 decimals,
   where BM25 is computed over all candidates. Results are sorted by score.
6. **Extras.** Images come from a parallel SearXNG image search (top 5 unique URLs).
   `include_answer` sends the top 8 results to an LLM, which must cite them as `[1]`, `[2]`.

## Configuration

All settings are environment variables. With compose, put them in `.env`.

| variable            | default                 | description                                             |
|---------------------|-------------------------|---------------------------------------------------------|
| `API_KEYS`          | **required**            | comma-separated keys, each ≥ 16 characters, sent as `Authorization: Bearer <key>` or `api_key` in the body |
| `RATE_LIMIT`        | `60`                    | requests per minute per key (`0` = unlimited)           |
| `ALLOW_PRIVATE_URLS`| `false`                 | let page fetches reach private/internal IPs             |
| `SEARXNG_URL`       | `http://searxng:8080`   | SearXNG base URL                                        |
| `BIND`              | `:8000`                 | listen address                                          |
| `REQUEST_TIMEOUT`   | `90s`                   | total time budget of one request (504 when exceeded); keep compose's `stop_grace_period` above it + 10 s |
| `FETCH_TIMEOUT`     | `8s`                    | per-page timeout (Go duration or seconds)               |
| `FETCH_CONCURRENCY` | `16`                    | pages fetched in parallel per request                   |
| `MAX_PAGE_BYTES`    | `3145728`               | bytes read per page                                     |
| `CACHE_TTL`         | `15m`                   | page cache TTL                                          |
| `CHUNK_SIZE`        | `600`                   | chunk size in characters                                |
| `USER_AGENT`        | Chrome-like UA          | User-Agent for page fetches                             |
| `LLM_BASE_URL`      |                         | OpenAI-compatible base URL, e.g. `https://api.openai.com/v1` or `http://host.docker.internal:11434/v1` (Ollama) |
| `LLM_API_KEY`       |                         | sent as a Bearer token if set                           |
| `LLM_MODEL`         |                         | model name; answers are enabled only when `LLM_BASE_URL` and `LLM_MODEL` are both set |
| `SEARXNG_SECRET`    | placeholder             | compose only: SearXNG's secret key                      |

Errors are JSON: `{"detail": "..."}`. The status is 400 for a bad request, 401 for a missing or
wrong key, 429 when a key goes over its rate limit (with a `Retry-After` header) and 502 when
SearXNG fails.

## Security

- **API key required.** Every `POST` endpoint needs a key. The service refuses to start without
  `API_KEYS`, and every key must be at least 16 characters. Keys are compared in constant time and
  never written to logs. Failed attempts are logged with the client address.
  `/health`, `/docs` and `/openapi.json` stay public: they hold no data.
- **Rate limiting.** Each key gets `RATE_LIMIT` requests per minute (default 60). Going over it
  returns 429 with `Retry-After`.
- **No access to internal addresses (SSRF protection).** Pages are fetched from user-supplied URLs,
  so the fetcher refuses to connect to loopback, private (10.x, 172.16-31.x, 192.168.x), link-local
  (including the 169.254.169.254 cloud metadata service), CGNAT and other non-public IPs. The check
  runs on the IP actually dialled, so redirects and DNS names pointing inside are blocked too.
  SearXNG and the LLM are trusted and may be on a private network. Set `ALLOW_PRIVATE_URLS=true` only
  if you trust every key holder.
- **Response headers.** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer` and `Cache-Control: no-store` are set on every response.
- **Limits.** The request body is capped at 1 MiB and headers at 64 KiB, and the server has read,
  write and idle timeouts.
- **Network and container.** SearXNG is not published outside compose. The API runs as a non-root
  user in a distroless image with no shell.
- **Use HTTPS in production.** The service speaks plain HTTP, so API keys would be sent in clear
  text. Put it behind a TLS reverse proxy (Caddy, nginx, Traefik) before exposing it on a network.

## Development

```bash
go test ./...     # offline: an httptest server fakes SearXNG, the web pages and the LLM
go vet ./...
SEARXNG_URL=http://localhost:8080 go run ./cmd/opensearch
```

The dependencies require Go 1.26. Older Go versions download that toolchain automatically
(`GOTOOLCHAIN=auto`).

```
cmd/opensearch/main.go        server, graceful shutdown
internal/config               environment variables
internal/searx                SearXNG JSON client
internal/extract              shared HTTP client, fetch, readability, markdown/text, cache
internal/rank                 chunking, BM25, scoring
internal/answer               OpenAI-compatible answer generation
internal/api                  handlers, request types, OpenAPI spec + Swagger UI
searxng/settings.yml          SearXNG config (JSON format on, limiter off)
```
