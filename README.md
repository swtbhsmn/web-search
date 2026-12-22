# Quickeefly: a self-hosted web search API for AI agents

A small Go service that gives AI agents and RAG pipelines a web search API. It runs on your own
hardware and needs no external API keys. Search results come from a self-hosted
[SearXNG](https://github.com/searxng/searxng) instance. Pages are fetched in parallel, reduced to
their main content with readability, converted to markdown, chunked and ranked with BM25.

- `POST /search`: ranked results with snippets (`basic`) or the most relevant page chunks (`advanced`),
  plus optional images, raw page content and an LLM answer with citations
- `POST /extract`: clean markdown or text from up to 20 URLs
- `GET /health`: `{ok, searxng, llm}`
- `GET /openapi.json`: the OpenAPI 3 spec (`GET /swagger` serves an optional explorer for it)
- **Documentation** at `/docs`: a quickstart, the full API reference, error codes, rate limits and
  a guide for AI agents
- **Web UI** at `/`: a landing page, sign-up and sign-in, and a dashboard where users create API
  keys, see their usage and try queries in a playground (React, MUI, lucide-react)

## Quick start

```bash
make up        # creates .env with generated secrets, then builds and starts everything
make health    # {"database":true,"llm":false,"ok":true,"searxng":true}
```

`make up` runs `make setup` first. That copies `.env.example` to `.env` and generates
`POSTGRES_PASSWORD` and `SEARXNG_SECRET`. It never prints the secrets and never changes a value that
is already set. Edit `.env` for anything else, such as `PORT`, `ALLOW_SIGNUP` or the `LLM_*` settings.
Run `make` on its own to list every command.

1. Open <http://localhost:8000> and click **Get started** to create your account. The first account
   can always sign up. After that, sign-up is closed unless you set `ALLOW_SIGNUP=true`.
2. In the dashboard, open **API keys**, then **Create key**, and copy the key. It is shown only once.
3. Call the API with it:

```bash
export OPENSEARCH_API_KEY=os_...
```

You can also try queries in the dashboard's **Playground** without a key. The full API reference is at
<http://localhost:8000/docs>.

Compose starts four services. Only nginx is published:

| service    | exposed          | notes                                                         |
|------------|------------------|---------------------------------------------------------------|
| `web`      | `:8000` (`PORT`) | nginx (non-root): serves the UI and proxies the API on one origin |
| `api`      | no               | the Go service: a ~11 MB distroless image, runs as non-root    |
| `postgres` | no               | accounts, sessions, API keys, usage (`pgdata` volume)         |
| `searxng`  | no               | metasearch backend, JSON API enabled, limiter off             |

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

### MCP (Claude Code, Cursor, VS Code, n8n, ...)

`/mcp` is an MCP server over streamable HTTP with two tools: `web_search` and `read_pages`. It takes
the same API keys as the REST API, and each tool call counts towards the rate limit and usage.

```bash
claude mcp add --transport http quickeefly http://localhost:8000/mcp \
  --header "Authorization: Bearer $OPENSEARCH_API_KEY"
```

Setup for other apps is on the docs page (`/docs#mcp`). Apps that only support OAuth sign-in cannot
connect. Apps on other machines need the site on a public HTTPS address.

## How search works

For the full high-level design, with architecture and workflow diagrams, see [docs/DESIGN.md](docs/DESIGN.md).

1. **Search.** The service queries SearXNG with `categories=general`, or `news` when `topic` is `news`. It asks for
   twice `max_results` so re-ranking has room, and also fetches page 2 when `max_results > 8`.
   Non-empty answers are cached for 5 minutes, so repeated queries don't make the engines block this
   server. Which engines SearXNG uses is set in [searxng/settings.yml](searxng/settings.yml); the API logs
   `search engines failed` when one stops answering.
2. **Filter.** URLs are deduplicated. `include_domains` adds `site:` operators to the query,
   and both domain lists are then checked against each result. Subdomains match, and `www.` is ignored.
3. **Fetch** (`advanced` or `include_raw_content`). All result pages are fetched in parallel (16 at a time, 8 s
   timeout, at most 3 MB each, HTML only). [go-readability](https://github.com/go-shiori/go-readability)
   strips menus and footers, and [html-to-markdown](https://github.com/JohannesKaufmann/html-to-markdown)
   converts the rest. Extracted pages are cached in an LRU (2000 entries, 15 min TTL).
4. **Chunk** (`advanced`). Link targets, images and footnote marks are removed (link text stays). Each page is split into ~600-character chunks along paragraph breaks.
   The top `chunks_per_source` chunks by BM25 are kept, in document order, and joined with `\n...\n`.
5. **Score.** `score = 0.4 × rank prior (1.0 → 0.5) + 0.6 × (1 − e^(−BM25/5))`, rounded to 4 decimals,
   where BM25 is computed over all candidates. Results are sorted by score.
6. **Extras.** Images come from a parallel SearXNG image search (top 5 unique URLs).
   `include_answer` sends the top 8 results to an LLM, which must cite them as `[1]`, `[2]`.

## Configuration

All settings are environment variables. With compose, put them in `.env`.

| variable            | default                 | description                                             |
|---------------------|-------------------------|---------------------------------------------------------|
| `DATABASE_URL`      | set by compose          | Postgres URL. Turns on accounts, the dashboard and per-user API keys |
| `POSTGRES_PASSWORD` | **required** (compose)  | password of the bundled Postgres                        |
| `API_KEYS`          | *(empty)*               | optional static keys, each ≥ 16 characters, for scripts. Required when there is no database |
| `ALLOW_SIGNUP`      | `false`                 | let anyone create an account (the first account is always allowed) |
| `COOKIE_SECURE`     | `false`                 | set `true` when the site is served over HTTPS           |
| `TRUST_PROXY`       | `false` (`true` in compose) | read the client IP from nginx's `X-Real-IP` header. Only behind a proxy |
| `WEB_DIR`           |                         | serve a built UI from this folder without nginx (e.g. `web/dist`) |
| `PORT`              | `8000`                  | compose only: host port nginx is published on           |
| `RATE_LIMIT`        | `60`                    | requests per minute per API key or signed-in user (`0` = unlimited) |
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

- **API key required.** `/search` and `/extract` need a key: one a user created in the dashboard, or
  a static key from `API_KEYS`. The dashboard playground uses the signed-in session instead.
  User keys are 256-bit random values. Only their SHA-256 is stored, the full key is shown once,
  and a revoked key stops working at once. Static keys are compared in constant time. No key is ever
  written to logs. `/health`, `/docs`, `/swagger` and `/openapi.json` stay public: they hold no data.
- **Accounts.** Passwords are hashed with bcrypt (cost 12). Sign-in takes the same time whether or not
  the email exists, and attempts are limited to 10 per minute per IP. Sessions are random tokens
  stored only as hashes. They are sent in an `HttpOnly`, `SameSite=Lax` cookie (and `Secure` with
  `COOKIE_SECURE=true`) and expire after 30 days. Signing out deletes the session on the server.
  Sign-up is closed after the first account unless `ALLOW_SIGNUP=true`.
- **CSRF.** Cookie-authenticated requests from another site are refused: the API checks `Origin` and
  `Sec-Fetch-Site`, and the cookie is `SameSite=Lax`.
- **Web UI.** nginx sends a strict Content-Security-Policy (only this site's scripts),
  `X-Frame-Options: DENY`, `nosniff` and a Permissions-Policy, and hides its version.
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
- **Network and container.** Only nginx is published. The API, Postgres and SearXNG are reachable
  only inside compose. nginx and the API run as non-root, and the API image has no shell.
- **Use HTTPS in production.** nginx speaks plain HTTP, so keys and session cookies would be sent
  in clear text. Put a TLS proxy in front (Caddy, Traefik, nginx-proxy-manager) and set
  `COOKIE_SECURE=true`.

## Development

### Everything in Docker, with live reload

```bash
make dev       # builds and starts the dev stack in the foreground; Ctrl-C stops it
```

Open <http://localhost:5173>. The dev stack is a separate Compose project (`opensearch-dev`) with its
own containers and database, so it can run next to `make up`. On a fresh dev database the first
sign-up becomes the admin account.

- **UI**: the Vite dev server, with `web/` bind-mounted. Edits show up immediately (HMR). Vite
  proxies `/api`, `/search`, `/extract`, `/health`, `/swagger` and `/openapi.json` to the api
  container and keeps the `Host` header, so session cookies and the CSRF origin check behave as
  they do behind nginx.
- **API**: [air](https://github.com/air-verse/air) runs the Go server with `server/` bind-mounted.
  A change to any `.go`, `.sql` or `.json` file rebuilds and restarts it in about a second. Go
  module and build caches live in volumes, so restarts stay fast.
- Postgres and SearXNG are also published, on `127.0.0.1:5433` and `127.0.0.1:8888`.

| command            | what it does                                                       |
|--------------------|--------------------------------------------------------------------|
| `make dev`         | start the dev stack in the foreground                              |
| `make dev-up`      | the same, in the background                                        |
| `make dev-logs`    | follow its logs (`make dev-logs s=api` for one service)            |
| `make dev-ps`      | service status                                                     |
| `make dev-down`    | stop it; the dev database is kept                                  |
| `make dev-reset`   | stop it and delete the dev database and Go caches                  |
| `make db-shell dev=1` | psql into the dev database                                      |

Ports can be changed in `.env` with `DEV_WEB_PORT`, `DEV_POSTGRES_PORT` and `DEV_SEARXNG_PORT`.
After changing `web/package.json`, run `make dev` again: it rebuilds the image and refreshes
`node_modules`.

### On the host

| command         | what it does                                                                 |
|-----------------|------------------------------------------------------------------------------|
| `make test`     | Go tests that need no database. An httptest server fakes SearXNG, the pages and the LLM |
| `make test-db`  | all Go tests, against a throwaway Postgres container that is removed afterwards |
| `make check`    | `go vet`, the tests and a type-checked UI build                              |
| `make dev-deps` | starts Postgres and SearXNG, published on `127.0.0.1:5433` and `127.0.0.1:8888` only |
| `make dev-api`  | runs the API on the host at `127.0.0.1:8000`, using those                    |
| `make dev-web`  | runs the UI with hot reload on `:5173`. Vite proxies API calls to `:8000`    |
| `make fmt`      | formats the Go code                                                          |

To run the Go server and Vite on the host instead of in Docker, run `make dev-deps` once. Then run
`make dev-api` and `make dev-web` in two terminals, and open <http://localhost:5173>. Don't run
this alongside `make dev`, because both use ports 5173, 5433 and 8888.

The dependencies require Go 1.26. Older Go versions download that toolchain automatically
(`GOTOOLCHAIN=auto`).

```
Makefile                      common commands (make help)
docker-compose.yml            the four services
docker-compose.dev.yml        dev override: Vite + air with bind mounts, localhost-only ports
.env.example                  settings template; scripts/setup-env.sh turns it into .env
server/                       Go backend (module "opensearch"), Dockerfile, Dockerfile.dev + .air.toml
  cmd/opensearch/main.go      server, graceful shutdown
  internal/config             environment variables
  internal/searx              SearXNG JSON client
  internal/extract            HTTP clients (SSRF guard), fetch, readability, markdown/text, cache
  internal/rank               chunking, BM25, scoring
  internal/answer             OpenAI-compatible answer generation
  internal/api                handlers, auth, accounts API, OpenAPI spec + Swagger UI
  internal/auth               password hashing, random tokens and API keys
  internal/store              Postgres: users, sessions, API keys, usage (schema.sql)
searxng/settings.yml          SearXNG config (JSON format on, limiter off)
web/                          React UI (Vite, MUI, lucide-react) and its nginx image
  src/pages                   landing, documentation, sign-in / sign-up
  src/dashboard               overview, API keys, playground
  nginx/                      nginx config: static UI, API proxy, security headers
```
