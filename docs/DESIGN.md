# High-level design

This document explains how the service works: its parts, how a request flows through them, and
why it is built this way. For setup and API usage, see the [README](../README.md).

## 1. What it does

The service gives AI agents and RAG pipelines one HTTP API for web search and page reading:

- **`POST /search`** finds pages for a query and returns them ranked, each with the text most
  relevant to the query. Optionally it adds images, the full page text and an LLM answer with citations.
- **`POST /extract`** returns the main content of given URLs as markdown or plain text.
- **`GET /health`** reports whether the search backend is up and whether answers are enabled.

It runs on your own hardware and does not need a paid search API. Search results come from
SearXNG, a self-hosted metasearch engine that queries public engines such as Yahoo, Mojeek and DuckDuckGo.

## 2. Architecture

```mermaid
flowchart LR
    client["Client<br/>(agent, RAG pipeline, curl)"]
    browser["Browser<br/>(landing page, dashboard)"]

    subgraph compose["docker compose"]
        nginx["web container :8080 (published as :8000)<br/>nginx: React UI + reverse proxy"]
        subgraph api["api container :8000 (internal)"]
            mw["Request logging<br/>+ security headers"]
            auth["Auth: API key or session<br/>+ rate limit per key/user"]
            acct["Accounts API<br/>/api/auth, /api/keys, /api/usage"]
            h["Handlers<br/>internal/api"]
            rank["Ranking<br/>internal/rank"]
            ext["Page extractor<br/>internal/extract"]
            cache[("Page cache<br/>LRU, 2000 entries, 15 min")]
            sx["SearXNG client<br/>internal/searx"]
            llm["Answer client<br/>internal/answer"]
            bc["Backend HTTP client<br/>trusted: SearXNG, LLM"]
            wc["Web HTTP client<br/>blocks private IPs (SSRF guard)"]
        end
        searxng["searxng container :8080<br/>(not published)"]
        pg[("postgres<br/>users, sessions,<br/>api_keys, usage_events")]
    end

    engines["Public search engines"]
    web["Web pages"]
    model["OpenAI-compatible LLM<br/>(optional)"]

    client -->|"JSON + Bearer key"| nginx
    browser -->|"HTML/JS + session cookie"| nginx
    nginx -->|"/search /extract /mcp /api/* /swagger"| mw
    mw --> auth --> h
    mw --> acct
    auth --> pg
    acct --> pg
    h -.->|usage, in background| pg
    h --> sx
    h --> ext
    h --> rank
    h --> llm
    ext <--> cache
    sx --> bc
    llm --> bc
    ext --> wc
    bc --> searxng --> engines
    bc --> model
    wc --> web
```

### Components

| Package (under `server/`) | Responsibility |
|---|---|
| `cmd/opensearch` | Loads the config, starts the HTTP server, and shuts down gracefully on SIGINT/SIGTERM (waits `REQUEST_TIMEOUT` + 10 s for in-flight requests). |
| `internal/config` | Reads every setting from environment variables and applies defaults. An invalid value stops startup with a clear error. |
| `internal/api` | Routes, request validation, authentication (static keys, user keys, sessions), rate limiting, security headers, the accounts API, the search pipeline, the OpenAPI spec and Swagger UI. |
| `internal/auth` | bcrypt password hashing, random session tokens and API keys, SHA-256 token hashing. |
| `internal/store` | Postgres access: users, sessions, API keys and usage. Applies `schema.sql` on start under an advisory lock. |
| `web/` | React single-page app (Vite, MUI, lucide-react) and the nginx image that serves it and proxies the API. |
| `internal/searx` | Calls the SearXNG JSON API (`/search?format=json`) and its `/healthz` endpoint. Caches non-empty answers for 5 minutes and logs engines that fail. |
| `internal/extract` | Builds the HTTP clients, including the SSRF guard. Downloads a page, decodes its charset, extracts the main content with readability, converts it to markdown or text, and caches the result. |
| `internal/rank` | Splits text into chunks, scores them with BM25, and blends scores into one result score. |
| `internal/answer` | Sends the top results to an OpenAI-compatible `/chat/completions` endpoint and returns a cited answer. |

Outbound calls use **two `http.Client`s**. The backend client talks to SearXNG and the LLM, which
are trusted and usually on a private network. The web client fetches pages from user-supplied URLs
and refuses to connect to non-public IPs (see [section 7](#7-security)). Both pool and reuse
connections and share the same User-Agent and redirect policy. Timeouts are set per call through `context`, not on the client: 8 s per page, 60 s for the
LLM and 3 s for the health check.

## 3. Request workflows

### 3.1 Common steps for every POST

```mermaid
flowchart TD
    A[Request arrives] --> B[Log method, path, status, duration]
    B --> C{"Decode JSON body<br/>(max 1 MiB)"}
    C -->|invalid| E400["400 {detail}"]
    C -->|ok| K{"Valid key in<br/>Bearer header or api_key?"}
    K -->|no| E401["401 {detail}<br/>+ WWW-Authenticate, logged"]
    K -->|yes| RL{"Key under its<br/>rate limit?"}
    RL -->|no| E429["429 {detail}<br/>+ Retry-After"]
    RL -->|yes| V[Validate fields, apply defaults]
    V -->|invalid| E400
    V -->|ok| P[Run the endpoint]
```

Keys are compared in constant time, so response timing does not leak them. The rate limiter
tracks each key by its position in `API_KEYS`, so the key itself is never stored in the limiter
or written to logs.

### 3.2 `POST /search`

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant H as Handler
    participant S as SearXNG
    participant X as Extractor + cache
    participant W as Web pages
    participant R as Ranking
    participant L as LLM

    C->>H: POST /search {query, ...}
    H->>H: validate and set defaults

    opt include_images
        H-)S: image search (runs in parallel)
    end

    par page 1
        H->>S: search, page 1
    and page 2 (only if max_results > 8)
        H->>S: search, page 2
    end
    S-->>H: raw results

    H->>H: dedupe URLs, apply domain filters,<br/>keep 2 × max_results candidates

    opt advanced or include_raw_content
        loop each candidate, up to 16 at a time
            H->>X: Fetch(url, markdown)
            alt in cache
                X-->>H: cached text
            else not cached
                X->>W: GET (8 s timeout, max 3 MB, HTML only)
                W-->>X: HTML
                X->>X: readability → markdown → cache
                X-->>H: page text, or an error
            end
        end
    end

    opt advanced
        H->>R: chunk each page, pick top chunks_per_source by BM25
        R-->>H: content = chunks joined by "\n...\n"
    end

    H->>R: BM25 over all candidates + rank prior
    R-->>H: scores
    H->>H: sort by score, keep max_results

    opt include_answer and LLM configured
        H->>L: top 8 results as numbered sources
        L-->>H: answer citing [1], [2] ...
    end

    S--)H: image results (top 5 unique)
    H-->>C: {query, answer, images, results, response_time}
```

Step by step:

1. **Query building.** With `include_domains`, `site:` operators are added to the query
   (`site:a.com OR site:b.com`). `topic: "news"` switches the SearXNG category to `news`.
   `time_range` short forms (`d`, `w`, `m`, `y`) become `day`, `week`, `month`, `year`.
2. **Over-fetching.** The service keeps up to **2 × `max_results`** candidates, so re-ranking can
   promote better results from lower in the list. When `max_results > 8`, a second results page is
   fetched in parallel.
3. **Cleaning.** URLs are deduplicated, ignoring the scheme, the fragment and a trailing slash.
   The domain filters are then checked on every result, because engines do not always honour
   `site:`. A domain matches itself and its subdomains, and `www.` is ignored.
4. **Page fetching.** This happens only when it is needed, in `advanced` mode or with
   `include_raw_content`. Up to 16 pages download at a time. A page that fails keeps its search
   snippet, so one bad site never fails the request.
5. **Chunk selection** (`advanced`). See [section 4](#4-ranking).
6. **Scoring and sorting.** See [section 4](#4-ranking).
7. **Answer.** Only when `include_answer` is set and `LLM_BASE_URL` and `LLM_MODEL` are both
   configured. If the LLM fails, `answer` is `null` and the results are still returned.
8. **Images.** These run as a separate SearXNG search in a goroutine that starts at step 1, so they add
   almost no latency.

### 3.3 `POST /extract`

```mermaid
sequenceDiagram
    participant C as Client
    participant H as Handler
    participant X as Extractor + cache
    participant W as Web pages

    C->>H: POST /extract {urls, format}
    H->>H: accept a string or a list, 1-20 URLs,<br/>format markdown (default) or text
    par every URL, up to 16 at a time
        H->>X: Fetch(url, format)
        X->>W: GET (if not cached)
        W-->>X: HTML / error
        X-->>H: content or error
    end
    H-->>C: {results, failed_results, response_time}
```

Results keep the order of the input URLs. Each failure is reported in `failed_results` with its
reason (`HTTP 404`, `unsupported content type`, a timeout and so on). The request itself still
returns 200.

### MCP: `POST /mcp`

`internal/api/mcp.go` offers search and extract to AI apps over the Model Context Protocol
(streamable HTTP, official Go SDK), as the tools `web_search` and `read_pages`.

- **No sessions.** Every request carries its API key and gets a plain JSON reply, so the API stays
  stateless. `GET /mcp` answers 405.
- **Same rules as REST.** The tools call the same validation, search pipeline and SSRF-guarded page
  extractor. The rate limit counts tool calls, not protocol messages. Usage is recorded as `search`
  or `extract`.
- **Output for models.** Results are Markdown text, not JSON. `read_pages` returns 50,000 characters in
  total by default, and says when a page was cut.
- **Short by default.** The server's instructions ask the model to search once per question with
  `max_results` 2, to call `read_pages` only when the user asks, to answer in under 100 words and not to
  search for the date or time. `web_search` uses 2 results when the model sets none.
- **API keys only.** `/.well-known/` answers 404, which tells MCP apps there is no OAuth here.

### 3.4 Sign-up, sign-in and API keys (web UI)

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant N as nginx
    participant A as API
    participant P as Postgres

    B->>N: GET / (landing page)
    N-->>B: index.html + JS (served by nginx)
    B->>N: POST /api/auth/signup {name, email, password}
    N->>A: proxied (Host and X-Real-IP kept)
    A->>A: same origin? under 10 attempts/min for this IP?<br/>sign-up open (first user, or ALLOW_SIGNUP)?
    A->>P: INSERT user (bcrypt hash)
    A->>P: INSERT session (SHA-256 of a random token)
    A-->>B: 201 + Set-Cookie os_session (HttpOnly, SameSite=Lax)
    B->>N: POST /api/keys {name} + cookie
    N->>A: proxied
    A->>P: INSERT api_key (SHA-256 of os_<random>)
    A-->>B: the key: shown once, never stored
    Note over B: the agent now calls /search with "Authorization: Bearer os_..."
    B->>N: POST /api/auth/signout
    N->>A: proxied
    A->>P: DELETE session
    A-->>B: cookie cleared
```

Every API request is authenticated in this order:

1. **A static key** from `API_KEYS`, compared in constant time.
2. **A user key** (`os_…`), found by its SHA-256 among unrevoked keys. Its `last_used_at` is updated.
3. **The session cookie**, but only for same-origin requests. This is how the dashboard playground
   calls `/search`.

Calls made with a user key or a session are recorded in `usage_events` after the response is sent,
and the Overview page summarises them.

### 3.5 `GET /health`

The handler calls SearXNG's `/healthz` with a 3 s timeout. It returns 200 with `ok: true` when
SearXNG answers (and Postgres, when configured), and 503 with `ok: false` when it does not. `llm` shows whether an LLM is
configured. It does not call the LLM.

## 4. Ranking

### Page extraction pipeline

```mermaid
flowchart LR
    A["HTTP GET<br/>8 s, ≤ 5 redirects"] --> B{"status < 400<br/>and HTML?"}
    B -->|no| F[error]
    B -->|yes| C["Read ≤ 3 MB<br/>decode charset to UTF-8"]
    C --> D["go-readability<br/>keeps the article,<br/>drops menus, footers, ads"]
    D --> E{format}
    E -->|markdown| M[html-to-markdown]
    E -->|text| T[plain text, blank line between blocks]
    M --> K[("cache key: format + URL")]
    T --> K
```

### Chunking

The page text is split on blank lines into paragraphs. Paragraphs are packed greedily into chunks
of at most `CHUNK_SIZE` (600) characters. A paragraph longer than that is cut at whitespace where
possible, or hard-cut otherwise. Lengths are counted in runes, so multi-byte characters are never
split.

### BM25

BM25 scores how well a text matches the query, taking into account term frequency, how rare each term is,
and text length. It is implemented in `server/internal/rank` with these settings:

- `k1 = 1.5`, `b = 0.75`
- `idf = ln((N − df + 0.5) / (df + 0.5) + 1)`, which is always positive
- Tokens are lowercased letter and digit runs with common stopwords removed.

It is used twice:

| Use | Corpus | Purpose |
|---|---|---|
| Chunk selection (`advanced`) | the chunks of one page | keep the top `chunks_per_source` chunks, shown in their original page order |
| Result scoring | title + content of every candidate | how relevant each result is compared with the others |

### Final score

```
prior     = 1.0 − 0.5 × rank / (n − 1)      # SearXNG order: 1.0 for the first, 0.5 for the last
relevance = 1 − e^(−BM25 / 5)               # squashes BM25 into 0..1
score     = round(0.4 × prior + 0.6 × relevance, 4)
```

The prior keeps the search engines' judgement. BM25 relevance lets a lower-ranked result
whose content better matches the query move up.

## 5. Concurrency and limits

| Mechanism | Value | Where |
|---|---|---|
| Total time per request | 90 s (`REQUEST_TIMEOUT`) | `context.WithTimeout` in each handler; 504 when exceeded |
| Parallel page fetches per request | 16 (`FETCH_CONCURRENCY`) | `errgroup` with `SetLimit` |
| Per-page timeout | 8 s (`FETCH_TIMEOUT`) | `context.WithTimeout` |
| Max bytes per page | 3 MB (`MAX_PAGE_BYTES`) | `io.LimitReader` |
| Redirects | 5 | `http.Client.CheckRedirect` |
| Request body | 1 MiB | `http.MaxBytesReader` |
| LLM timeout | 60 s | `context.WithTimeout` |
| Server timeouts | read 30 s, write `REQUEST_TIMEOUT` + 15 s, idle 120 s | `http.Server` |
| Page cache | 2000 entries, 15 min (`CACHE_TTL`) | `expirable.LRU` |
| Requests per key | 60 per minute (`RATE_LIMIT`) | token bucket, `golang.org/x/time/rate` |
| Request headers | 64 KiB | `http.Server.MaxHeaderBytes` |

The cache is shared between `/search` and `/extract`. Repeated or overlapping queries, which
agents often send, skip the network entirely for pages already seen. Failed fetches are not cached.

Each page moves through **absent → downloading → cached → expired**. While a page is downloading,
other requests that need the same URL and format wait for that download (`singleflight`) instead of
starting their own. The download has its own timeout and is detached from the request that started
it, so one client giving up does not fail the others. Each waiting request still stops as soon as
its own context ends.

## 6. Failure handling

| Failure | Behaviour |
|---|---|
| SearXNG page 1 fails | `502 {"detail": "search backend failed: ..."}` |
| SearXNG page 2 fails | logged, results from page 1 are used |
| Image search fails | logged, `images: []` |
| A page fails to fetch or extract | the result keeps its snippet and has no `raw_content` (search), with one warning per search listing every failed URL and its reason. In `/extract` the URL goes into `failed_results`. |
| Request runs out of time (`REQUEST_TIMEOUT`) | the work in progress is cancelled. Search returns 504, or keeps its results with `answer: null` if only the LLM step was cut short. Extract reports the unfinished URLs in `failed_results`. |
| LLM fails or times out | logged, `answer: null` |
| Client disconnects | the request context is cancelled, which stops in-flight fetches |
| SIGINT / SIGTERM | the server stops accepting requests and waits up to `REQUEST_TIMEOUT` + 10 s. Every request is capped at `REQUEST_TIMEOUT`, so none is cut off. Compose sets `stop_grace_period: 2m`, so Docker doesn't kill the process first; its default is 10 s. |

## 7. Security

```mermaid
flowchart TD
    R[Incoming request] --> H[Security headers set]
    H --> P{"Public route?<br/>/health, /swagger, /openapi.json"}
    P -->|yes| OK[Serve]
    P -->|no| K{Valid API key?}
    K -->|no| U[401, logged with client address]
    K -->|yes| L{Under rate limit?}
    L -->|no| T[429 + Retry-After]
    L -->|yes| S[Search / extract]
    S --> F{"Fetch page:<br/>dialled IP public?"}
    F -->|no| B["Blocked:<br/>result keeps snippet / failed_results"]
    F -->|yes| W[Fetch from the web]
```

| Threat | Protection |
|---|---|
| Unauthorised use | API key required on every `POST`. Startup fails without `API_KEYS`, and keys must be at least 16 characters. Accepted in `Authorization: Bearer` (scheme case-insensitive) or `api_key` in the body. |
| Stolen database | passwords are bcrypt (cost 12); session tokens and API keys are stored only as SHA-256 hashes of 256-bit random values |
| Password guessing | 10 sign-in/sign-up attempts per minute per client IP; sign-in runs bcrypt even for unknown emails, so timing does not reveal which accounts exist |
| CSRF on cookie-authenticated calls | `SameSite=Lax` cookie, plus the API refuses cookie auth when `Origin` is another site or `Sec-Fetch-Site` is `cross-site` |
| Session theft through scripts | `HttpOnly` cookie; the UI's CSP allows only this origin's scripts |
| Open redirect after sign-in | `?next=` only accepts paths inside the app |
| Open sign-up on a public server | only the first account can sign up unless `ALLOW_SIGNUP=true` |
| Key guessing via timing | every configured key is compared with `subtle.ConstantTimeCompare` |
| Key leaks in logs | keys are never logged. The limiter and logs identify a key only by its position (`key:0`, `key:1`). |
| Abuse or runaway agents | token-bucket rate limit per key (`RATE_LIMIT`, default 60/min), 429 with `Retry-After` |
| SSRF: making the server fetch internal services or cloud metadata | the web client's dialer rejects loopback, RFC 1918, link-local (169.254.169.254), CGNAT, unique-local IPv6, multicast and reserved IPs. It checks the IP actually dialled, so redirects, DNS names that resolve inside and DNS rebinding are covered. `ALLOW_PRIVATE_URLS=true` turns this off. |
| Large or slow requests | 1 MiB body, 64 KiB headers, read, write and idle server timeouts, 3 MB per fetched page |
| Browser attacks on responses | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` |
| Exposed backend | SearXNG is only on the internal compose network. Only port 8000 is published. |
| Container escape impact | static binary, distroless image, no shell, non-root user |

`/health`, `/swagger` and `/openapi.json` are public on purpose (`/docs` is a page of the web UI). They expose no data, and Swagger UI must
load the spec before you can enter a key with **Authorize**.

The service speaks plain HTTP. In production, put it behind a TLS reverse proxy so keys are not
sent in clear text.

## 8. Deployment

```mermaid
flowchart LR
    U[Browsers and API clients] -->|":8000 (PORT)"| W["web<br/>nginx-unprivileged<br/>React build + proxy"]
    W -->|"api:8000<br/>internal network"| A["api<br/>Go binary, distroless, ~11 MB"]
    A -->|"postgres:5432"| P[("postgres 17<br/>volume pgdata")]
    A -->|"http://searxng:8080"| S["searxng<br/>settings.yml: JSON on, limiter off"]
    S --> I[(Internet)]
    A --> I
```

- `make up` (or `docker compose up -d --build`) builds two images and starts four services:
  - the API image: multi-stage, `CGO_ENABLED=0`
  - the web image: a Node build of the React app, then nginx
- Only nginx is published. Because the UI and the API share one origin, the session cookie and the
  API's origin check work without CORS.
- nginx forwards the browser's `Host` header and sets `X-Real-IP`. The API trusts that header
  (`TRUST_PROXY=true`) because the API is not reachable any other way. nginx's proxy timeout (120 s)
  is longer than `REQUEST_TIMEOUT`, so the API, not nginx, ends slow requests.
- Postgres keeps its data in the `pgdata` volume. The API applies `schema.sql` on every start, and
  the schema is idempotent.
- Configuration comes from `.env` (see `.env.example`). Compose passes it to the containers.
- Logs are JSON lines on stdout (`log/slog`), one per request plus warnings for failed backends.

### Development stack (`make dev`)

```mermaid
flowchart LR
    B[Browser] -->|"127.0.0.1:5173"| V["web (dev)<br/>Vite dev server, HMR<br/>bind mount ./web"]
    V -->|"proxy /api /search /extract …<br/>Host kept"| A["api (dev)<br/>air: rebuild + restart on change<br/>bind mount ./server"]
    A --> P[("postgres<br/>127.0.0.1:5433")]
    A --> S["searxng<br/>127.0.0.1:8888"]
```

- `docker-compose.dev.yml` overrides the same four services and runs as its own Compose project
  (`opensearch-dev`). It has separate containers and volumes, so it never touches the production
  stack or its data.
- The web service's port list is replaced (`!override`), so the Vite dev server takes nginx's place.
  The browser still sees one origin. Vite's proxy keeps the `Host` header (`changeOrigin: false`),
  so the cookie and CSRF checks are the same as in production. `TRUST_PROXY` is off, because Vite
  sends no `X-Real-IP`.
- Air builds the binary to `/tmp/air` inside the container, and the Go caches are volumes, so
  nothing is written into the source tree. Air sends SIGINT, so every reload goes through the
  normal graceful shutdown.

## 9. Design choices

| Choice | Reason |
|---|---|
| SearXNG as the backend | free, self-hosted, combines many engines, simple JSON API |
| Standard library `net/http` routing | Go 1.22+ method and path patterns are enough; no framework to learn or update |
| BM25 written in-house | about 50 lines, needs no model or vector index, fast and predictable |
| Fetch 2 × `max_results` | gives re-ranking real choices without much extra latency |
| Two HTTP clients (backend / web) | trusted backends may be private, but user-supplied URLs must never reach internal addresses |
| Required API keys, fail at startup | a misconfigured deployment cannot accidentally run open to the network |
| nginx in front, one origin | static files served efficiently, and cookies and CSRF checks work without CORS |
| Hashed keys and sessions, keys shown once | a database leak does not expose working credentials |
| Sign-up closed after the first account | a public deployment does not hand out free API keys by default |
| In-memory LRU cache | nothing extra to run; agents often repeat queries within minutes |
| Any OpenAI-compatible LLM | works with OpenAI, Ollama, vLLM, LM Studio and others through one code path |
| Per-item failures, not request failures | agents get partial results instead of an error when one site is down |
