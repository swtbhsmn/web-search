import { Box, Container, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { Info, Link as LinkIcon, TriangleAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link as RouterLink } from "react-router-dom";
import { brand } from "../brand";
import { CodeBlock, type Snippet } from "../components/CodeBlock";
import { SiteHeader } from "../components/SiteHeader";
import { apiSnippets } from "../components/snippets";
import { mono } from "../theme";

// ---- navigation ----

const nav: { group: string; items: [id: string, label: string][] }[] = [
  { group: "Getting started", items: [["overview", "Overview"], ["quickstart", "Quickstart"], ["authentication", "Authentication"]] },
  { group: "API reference", items: [["search", "Search"], ["extract", "Extract"], ["health", "Health"], ["errors", "Errors"], ["rate-limits", "Rate limits"]] },
  { group: "Guides", items: [["search-depth", "Basic vs advanced search"], ["mcp", "Connect with MCP"], ["agents", "Using with AI agents"], ["openapi", "OpenAPI spec"]] },
];
const ids = nav.flatMap((g) => g.items.map(([id]) => id));

// ---- reference data ----

type Param = { name: string; type: string; def?: string; required?: boolean; body: ReactNode };

const searchParams: Param[] = [
  { name: "query", type: "string", required: true, body: "What to search for, 1–400 characters." },
  { name: "search_depth", type: '"basic" | "advanced"', def: '"basic"', body: <><C>basic</C> returns the search engines' snippets. <C>advanced</C> also reads every result page and returns its most relevant passages. See <A href="#search-depth">Basic vs advanced search</A>.</> },
  { name: "topic", type: '"general" | "news"', def: '"general"', body: "Search the web in general, or news sources only." },
  { name: "max_results", type: "integer", def: "5", body: "Number of results to return, 1–20." },
  { name: "time_range", type: "string", body: <>Only results from the last <C>day</C>, <C>week</C>, <C>month</C> or <C>year</C> (or <C>d</C>, <C>w</C>, <C>m</C>, <C>y</C>).</> },
  { name: "include_answer", type: 'boolean | "basic" | "advanced"', def: "false", body: <>Also return a short answer written by an LLM, citing results as [1], [2]. <C>true</C> or <C>basic</C> gives 2–4 sentences, <C>advanced</C> a few paragraphs. Needs an LLM configured on the server; otherwise <C>answer</C> is <C>null</C>.</> },
  { name: "include_raw_content", type: "boolean", def: "false", body: <>Add the full text of each page, as markdown, in <C>raw_content</C>.</> },
  { name: "include_images", type: "boolean", def: "false", body: <>Also search for images and return their URLs in <C>images</C>.</> },
  { name: "include_domains", type: "string[]", body: <>Only return results from these domains, e.g. <C>["arxiv.org", "wikipedia.org"]</C>. Subdomains are included.</> },
  { name: "exclude_domains", type: "string[]", body: "Never return results from these domains. Subdomains are included." },
  { name: "chunks_per_source", type: "integer", def: "3", body: "Advanced search only: how many passages to keep from each page, 1–5." },
  { name: "api_key", type: "string", body: <>Your API key, if you can't send the <C>Authorization</C> header.</> },
];

const searchResponse: Param[] = [
  { name: "query", type: "string", body: "The query, as searched." },
  { name: "answer", type: "string | null", body: <>The generated answer, or <C>null</C> when <C>include_answer</C> is off or no LLM is configured.</> },
  { name: "images", type: "string[]", body: <>Image URLs, when <C>include_images</C> is set. Otherwise empty.</> },
  { name: "results", type: "Result[]", body: "The results, most relevant first." },
  { name: "response_time", type: "number", body: "Time taken, in seconds." },
];

const resultFields: Param[] = [
  { name: "title", type: "string", body: "Page title." },
  { name: "url", type: "string", body: "Page URL." },
  { name: "content", type: "string", body: <>Basic search: the search engine's snippet. Advanced search: the page's most relevant passages, joined by <C>{"\"\\n...\\n\""}</C>.</> },
  { name: "score", type: "number", body: "Relevance to the query, from 0 to 1. Higher is better." },
  { name: "raw_content", type: "string", body: <>The full page as markdown. Only present when <C>include_raw_content</C> is set and the page could be read.</> },
  { name: "published_date", type: "string", body: "Publication date, when the search engine reports one." },
];

const extractParams: Param[] = [
  { name: "urls", type: "string | string[]", required: true, body: "One URL, or a list of up to 20." },
  { name: "format", type: '"markdown" | "text"', def: '"markdown"', body: "Markdown keeps headings, lists, links and tables. Text is plain paragraphs." },
  { name: "api_key", type: "string", body: <>Your API key, if you can't send the <C>Authorization</C> header.</> },
];

const extractResponse: Param[] = [
  { name: "results", type: "{ url, raw_content }[]", body: "The pages that were read, with their main content." },
  { name: "failed_results", type: "{ url, error }[]", body: "The pages that could not be read, and why." },
  { name: "response_time", type: "number", body: "Time taken, in seconds." },
];

const errors: [status: string, when: ReactNode][] = [
  ["400", <>The body is not valid JSON, is larger than 1 MB, or a parameter is missing or out of range. <C>detail</C> says which.</>],
  ["401", "The API key is missing, wrong or revoked."],
  ["429", <>Too many requests for this key. Wait the number of seconds in the <C>Retry-After</C> header, then retry.</>],
  ["502", "The search backend failed. Usually temporary: retry after a short wait."],
  ["503", <><C>/health</C> only: the search backend or the database is down.</>],
  ["504", "The request ran out of time (90 seconds by default). Try fewer results, or basic search."],
];

const mcpSnippets = (origin: string): Snippet[] => {
  const url = `${origin}/mcp`;
  const headers = { Authorization: "Bearer YOUR_API_KEY" };
  const json = (v: unknown) => JSON.stringify(v, null, 2);
  return [
    { label: "Claude Code", code: `claude mcp add --transport http quickeefly ${url} \\
  --header "Authorization: Bearer YOUR_API_KEY"` },
    { label: "Cursor (~/.cursor/mcp.json)", code: json({ mcpServers: { quickeefly: { url, headers } } }) },
    { label: "VS Code (.vscode/mcp.json)", code: json({ servers: { quickeefly: { type: "http", url, headers } } }) },
    { label: "Other apps", code: `URL:        ${url}
Transport:  Streamable HTTP
Header:     Authorization: Bearer YOUR_API_KEY` },
  ];
};

// ---- page ----

export default function Docs() {
  const origin = window.location.origin;
  const active = useActiveSection();

  const searchExample = { query: "latest research on retrieval augmented generation", search_depth: "advanced", max_results: 3, include_answer: true };
  const extractSnippets: Snippet[] = [
    { label: "cURL", code: `curl -X POST ${origin}/extract \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"urls": ["https://go.dev/doc/effective_go"], "format": "markdown"}'` },
    { label: "Python", code: `import requests

resp = requests.post(
    "${origin}/extract",
    headers={"Authorization": "Bearer YOUR_API_KEY"},
    json={"urls": ["https://go.dev/doc/effective_go"], "format": "markdown"},
    timeout=90,
)
data = resp.json()
for page in data["results"]:
    print(page["url"], len(page["raw_content"]), "characters")
for failed in data["failed_results"]:
    print("failed:", failed["url"], failed["error"])` },
    { label: "Node.js", code: `const resp = await fetch("${origin}/extract", {
  method: "POST",
  headers: {
    Authorization: "Bearer YOUR_API_KEY",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ urls: ["https://go.dev/doc/effective_go"], format: "markdown" }),
});
const { results, failed_results } = await resp.json();` },
  ];

  return (
    <Box sx={{ bgcolor: "background.paper", minHeight: "100vh" }}>
      <SiteHeader active="docs" />
      <Container maxWidth="lg" sx={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
        {/* ---- sidebar ---- */}
        <Box component="nav" aria-label="Documentation" sx={{ display: { xs: "none", md: "block" }, width: 220, flexShrink: 0,
          position: "sticky", top: 72, maxHeight: "calc(100vh - 72px)", overflowY: "auto", py: 5 }}>
          {nav.map((g) => (
            <Box key={g.group} sx={{ mb: 3 }}>
              <Typography sx={{ fontSize: 12, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "text.secondary", mb: 1 }}>
                {g.group}
              </Typography>
              {g.items.map(([id, label]) => (
                <Box key={id} component="a" href={`#${id}`}
                  sx={{ display: "block", py: 0.6, pl: 1.5, ml: -1.5, fontSize: 14, textDecoration: "none", borderLeft: 2,
                    borderColor: active === id ? "primary.main" : "transparent",
                    color: active === id ? "primary.main" : "text.primary", fontWeight: active === id ? 600 : 400,
                    "&:hover": { color: "primary.main" } }}>
                  {label}
                </Box>
              ))}
            </Box>
          ))}
        </Box>

        {/* ---- content ---- */}
        <Box component="main" sx={{ flex: 1, minWidth: 0, maxWidth: 800, py: { xs: 4, md: 6 }, pb: 12 }}>
          <Typography sx={{ color: "primary.main", fontWeight: 700, fontSize: 13, letterSpacing: ".06em", textTransform: "uppercase" }}>
            Documentation
          </Typography>
          <Typography variant="h1" sx={{ fontSize: { xs: 34, md: 42 }, mt: 1, mb: 2 }}>{brand.name} API</Typography>
          <Lead>
            A web search API for AI agents and RAG pipelines. Send a query, get back ranked results with clean,
            relevant page content that you can put straight into an LLM prompt.
          </Lead>

          {/* On phones the sidebar is hidden: a scrollable row of section links instead. */}
          <Stack component="nav" aria-label="Sections" direction="row" spacing={1}
            sx={{ display: { xs: "flex", md: "none" }, overflowX: "auto", mt: 3, pb: 1, mx: -2, px: 2 }}>
            {nav.flatMap((g) => g.items).map(([id, label]) => (
              <Box key={id} component="a" href={`#${id}`}
                sx={{ flexShrink: 0, fontSize: 13, fontWeight: 500, px: 1.5, py: 0.75, borderRadius: 99, border: 1,
                  borderColor: "divider", color: "text.primary", textDecoration: "none", whiteSpace: "nowrap" }}>
                {label}
              </Box>
            ))}
          </Stack>

          <Section id="overview" title="Overview">
            <P>The API has three endpoints. Requests and responses are JSON. AI apps can also <A href="#mcp">connect with MCP</A>, without any code.</P>
            <SimpleTable head={["Endpoint", "What it does"]} rows={[
              [<Endpoint method="POST" path="/search" />, "Search the web and get ranked results, page content, images and an optional answer."],
              [<Endpoint method="POST" path="/extract" />, "Get the main content of up to 20 web pages, as markdown or text."],
              [<Endpoint method="GET" path="/health" />, "Check that the service and its search backend are up."],
            ]} />
            <P>All requests go to this base URL:</P>
            <CodeBlock snippets={[{ label: "Base URL", code: origin }]} />
          </Section>

          <Section id="quickstart" title="Quickstart">
            <Step n={1} title="Get an API key">
              <RouterLink to="/signup">Create an account</RouterLink>, then open{" "}
              <RouterLink to="/dashboard/keys">API keys</RouterLink> in the dashboard and create a key. Copy it: it is
              shown only once.
            </Step>
            <Step n={2} title="Make your first search">
              Replace <C>YOUR_API_KEY</C> with your key and run one of these:
            </Step>
            <CodeBlock snippets={apiSnippets(origin, "YOUR_API_KEY", searchExample)} />
            <Step n={3} title="Read the results">
              You get the most relevant results first. Each one has the page's best passages in <C>content</C>, and
              there is a cited <C>answer</C> if the server has an LLM configured. You can also try queries in the{" "}
              <RouterLink to="/dashboard/playground">Playground</RouterLink> without writing code.
            </Step>
          </Section>

          <Section id="authentication" title="Authentication">
            <P>Every call to <C>/search</C>, <C>/extract</C> and <C>/mcp</C> needs an API key. Send it as a Bearer token:</P>
            <CodeBlock snippets={[{ label: "Header", code: "Authorization: Bearer os_your_api_key" }]} />
            <P>
              If your client can't set headers, put the key in the JSON body of <C>/search</C> or <C>/extract</C> as <C>"api_key"</C> instead.
            </P>
            <Bullets items={[
              <>Create and revoke keys under <RouterLink to="/dashboard/keys">API keys</RouterLink>. You can have up to 20 active keys.</>,
              "Keys start with os_. The server stores only a hash, so a lost key can't be shown again: create a new one.",
              "Revoking a key takes effect immediately.",
              <>Every call is counted on the <RouterLink to="/dashboard">Overview</RouterLink> page, per key.</>,
            ]} />
            <Note kind="warn">Keep keys secret. Call the API from your server or agent, never from code that runs in a user's browser.</Note>
          </Section>

          <Section id="search" title="Search">
            <Endpoint method="POST" path="/search" big />
            <P>Searches the web and returns ranked results. Optionally reads each page, adds an answer and finds images. Unknown fields in the request body are ignored.</P>
            <H3>Request body</H3>
            <ParamTable rows={searchParams} />
            <H3>Response</H3>
            <ParamTable rows={searchResponse} />
            <H3>Result</H3>
            <ParamTable rows={resultFields} />
            <H3>Example</H3>
            <CodeBlock snippets={[{ label: "Request", code: JSON.stringify({ query: "who maintains the Go programming language?", max_results: 2, include_answer: true }, null, 2) }]} />
            <Box sx={{ mt: 2 }} />
            <CodeBlock snippets={[{ label: "Response", code: `{
  "query": "who maintains the Go programming language?",
  "answer": "Go is developed by a team at Google together with outside contributors [1][2].",
  "images": [],
  "results": [
    {
      "title": "The Go Programming Language",
      "url": "https://go.dev/",
      "content": "Go is a programming language supported by Google...",
      "score": 0.9412
    },
    {
      "title": "Go (programming language) - Wikipedia",
      "url": "https://en.wikipedia.org/wiki/Go_(programming_language)",
      "content": "Go is a statically typed, compiled high-level programming language designed at Google...",
      "score": 0.8875
    }
  ],
  "response_time": 1.37
}` }]} />
          </Section>

          <Section id="extract" title="Extract">
            <Endpoint method="POST" path="/extract" big />
            <P>
              Reads web pages and returns their main content, without menus, ads and footers. Use it when you already
              know which pages you need.
            </P>
            <H3>Request body</H3>
            <ParamTable rows={extractParams} />
            <H3>Response</H3>
            <ParamTable rows={extractResponse} />
            <H3>Example</H3>
            <CodeBlock snippets={extractSnippets} />
            <H3>Limits</H3>
            <Bullets items={[
              "Only public http and https pages are read. Addresses on private networks, such as localhost, are refused.",
              "Only HTML pages are supported. PDFs and images end up in failed_results.",
              "By default each page may take up to 8 seconds and be up to 3 MB.",
              "Pages are cached (15 minutes by default), so repeated calls are fast.",
              "One failed page doesn't fail the request: it's listed in failed_results and the others are returned.",
            ]} />
          </Section>

          <Section id="health" title="Health">
            <Endpoint method="GET" path="/health" big />
            <P>Reports whether the service and what it depends on are up. It needs no API key.</P>
            <CodeBlock snippets={[{ label: "Response", code: `{
  "ok": true,
  "searxng": true,
  "database": true,
  "llm": false
}` }]} />
            <P>
              The status is <C>200</C> when everything is up, and <C>503</C> when the search backend or the database is
              down. <C>llm</C> says whether answers are available. It doesn't affect <C>ok</C>.
            </P>
          </Section>

          <Section id="errors" title="Errors">
            <P>Errors use standard HTTP status codes. The body always has a <C>detail</C> message:</P>
            <CodeBlock snippets={[{ label: "Error", code: `{ "detail": "max_results must be between 1 and 20" }` }]} />
            <Box sx={{ mt: 2 }} />
            <SimpleTable head={["Status", "Meaning"]} rows={errors.map(([s, w]) => [<C>{s}</C>, w])} />
            <P>
              Retry <C>429</C>, <C>502</C> and <C>504</C> with a backoff. Don't retry <C>400</C> or <C>401</C>
              without changing the request.
            </P>
          </Section>

          <Section id="rate-limits" title="Rate limits">
            <P>
              Each API key may make <b>60 requests per minute</b> by default, with short bursts of up to 60 at once.
              The server's operator can change this. Over the limit, the API answers <C>429</C> with a{" "}
              <C>Retry-After</C> header that gives the wait in seconds.
            </P>
            <CodeBlock snippets={[{ label: "Python", code: `import time, requests

def search(body, key, retries=3):
    for attempt in range(retries + 1):
        resp = requests.post("${origin}/search", json=body,
                             headers={"Authorization": f"Bearer {key}"}, timeout=90)
        if resp.status_code not in (429, 502, 504) or attempt == retries:
            resp.raise_for_status()
            return resp.json()
        time.sleep(int(resp.headers.get("Retry-After", 2 ** attempt)))` }]} />
          </Section>

          <Section id="search-depth" title="Basic vs advanced search">
            <SimpleTable head={["", "basic", "advanced"]} rows={[
              ["What you get in content", "The search engine's snippet", "The page's most relevant passages"],
              ["Pages read", "None, unless include_raw_content is set", "Every result, in parallel"],
              ["Typical time", "1–2 seconds", "A few seconds"],
              ["Best for", "Finding links, quick facts", "RAG and answering questions"],
            ]} />
            <P>
              Advanced search splits each page into passages, scores them against your query (BM25) and keeps the
              best <C>chunks_per_source</C>. Results are then re-ranked by combining the search engine's ranking with
              how relevant their content is. A page that can't be read keeps its snippet, so you still get a result.
            </P>
            <Note>
              For an LLM prompt, advanced search with 3–5 results usually gives the best context for its size. Use{" "}
              <C>include_raw_content</C> only when you need whole pages: it can be large.
            </Note>
          </Section>

          <Section id="mcp" title="Connect with MCP">
            <P>
              {brand.name} is also an MCP server (Model Context Protocol), so AI apps can search the web and read pages by
              themselves. Create a <RouterLink to="/dashboard/keys">key</RouterLink> for each app, then add the server:
            </P>
            <CodeBlock snippets={mcpSnippets(origin)} />
            <Box sx={{ mt: 2 }} />
            <P>The app gets two tools:</P>
            <SimpleTable head={["Tool", "What it does"]} rows={[
              [<C>web_search</C>, <>Searches the web and returns the best passages of each page. Takes the same <C>query</C>, <C>search_depth</C>, <C>topic</C>, <C>time_range</C>, <C>max_results</C> and domain filters as <A href="#search">Search</A>, but <C>search_depth</C> is <C>advanced</C> and <C>max_results</C> is 2 unless set.</>],
              [<C>read_pages</C>, <>Returns up to 20 pages as Markdown. Long pages are cut to 50,000 characters, shared between the pages. Set <C>max_characters</C> to change the limit per page.</>],
            ]} />
            <Bullets items={[
              "The server tells the model to search once per question with 2 results, to read pages only when you ask, to answer in under 100 words, and not to search for the date or time. Your app's own instructions can override this.",
              "The transport is streamable HTTP. The app must be able to send the Authorization header: OAuth sign-in is not supported.",
              "Each tool call counts towards your rate limit and appears in your usage, like a normal request.",
              <>Apps that run elsewhere need this site on a public HTTPS address. <C>localhost</C> only works for apps on the same machine.</>,
            ]} />
            <Note kind="warn">Web pages can contain text that tries to give your agent orders. Review what an agent does before it acts on what it read.</Note>
          </Section>

          <Section id="agents" title="Using with AI agents">
            <P>
              If your agent supports MCP, <A href="#mcp">connect it that way</A>. Otherwise, give your agent a <C>web_search</C> tool that calls <C>/search</C>. This tool definition uses JSON Schema,
              which most LLM APIs and agent frameworks accept:
            </P>
            <CodeBlock snippets={[{ label: "Tool definition", code: JSON.stringify({
              name: "web_search",
              description: "Search the web for current information. Returns the most relevant passages from the top pages, with their URLs.",
              input_schema: {
                type: "object",
                properties: {
                  query: { type: "string", description: "What to search for" },
                  topic: { type: "string", enum: ["general", "news"] },
                  time_range: { type: "string", enum: ["day", "week", "month", "year"] },
                },
                required: ["query"],
              },
            }, null, 2) }]} />
            <Box sx={{ mt: 2 }} />
            <P>When the model calls the tool, run the search and return the results as numbered sources:</P>
            <CodeBlock snippets={[{ label: "Python", code: `import requests

def web_search(query, topic="general", time_range=None):
    body = {"query": query, "topic": topic, "search_depth": "advanced", "max_results": 5}
    if time_range:
        body["time_range"] = time_range
    resp = requests.post("${origin}/search", json=body,
                         headers={"Authorization": "Bearer YOUR_API_KEY"}, timeout=90)
    resp.raise_for_status()
    return "\\n\\n".join(
        f"[{i}] {r['title']}\\n{r['url']}\\n{r['content']}"
        for i, r in enumerate(resp.json()["results"], 1)
    )` }]} />
            <P>Tell the model to cite sources by number. You can then link each [n] back to its URL.</P>
          </Section>

          <Section id="openapi" title="OpenAPI spec">
            <P>
              A machine-readable description of the API is at <A href={brand.specUrl}><C>/openapi.json</C></A>
              (OpenAPI 3). Use it to generate a client, import the API into Postman or Insomnia, or load it as tools
              in an agent framework that reads OpenAPI.
            </P>
          </Section>
        </Box>
      </Container>
    </Box>
  );
}

// ---- building blocks ----

/** Highlights the sidebar entry of the section currently at the top of the screen. */
function useActiveSection() {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    const els = ids.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const onScroll = () => {
      let current = ids[0];
      for (const el of els) {
        if (el.getBoundingClientRect().top <= 120) current = el.id;
      }
      setActive(current);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return active;
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <Box component="section" id={id} sx={{ scrollMarginTop: 88, pt: 6, mt: 6, borderTop: 1, borderColor: "divider",
      "&:hover .anchor": { opacity: 1 } }}>
      <Typography variant="h2" sx={{ fontSize: 28, mb: 2, display: "flex", alignItems: "center", gap: 1 }}>
        {title}
        <Box component="a" href={`#${id}`} className="anchor" aria-label={`Link to ${title}`}
          sx={{ opacity: 0, color: "text.secondary", display: "grid", transition: "opacity .15s" }}>
          <LinkIcon size={18} />
        </Box>
      </Typography>
      {children}
    </Box>
  );
}

function H3({ children }: { children: ReactNode }) {
  return <Typography variant="h3" sx={{ fontSize: 18, mt: 4, mb: 1.5 }}>{children}</Typography>;
}

function Lead({ children }: { children: ReactNode }) {
  return <Typography color="text.secondary" sx={{ fontSize: 18, lineHeight: 1.65 }}>{children}</Typography>;
}

function P({ children }: { children: ReactNode }) {
  return (
    <Typography component="p" sx={{ fontSize: 15.5, lineHeight: 1.75, my: 1.75,
      "& a": { color: "primary.main", fontWeight: 500 } }}>
      {children}
    </Typography>
  );
}

/** Inline code. */
function C({ children }: { children: ReactNode }) {
  return (
    <Box component="code" sx={{ fontFamily: mono, fontSize: "0.86em", bgcolor: "#eef2f9", color: "#0f172a",
      px: 0.6, py: 0.15, borderRadius: 1, whiteSpace: "nowrap" }}>
      {children}
    </Box>
  );
}

function A({ href, children }: { href: string; children: ReactNode }) {
  const external = href.startsWith("http");
  return (
    <Box component="a" href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      sx={{ color: "primary.main", fontWeight: 500 }}>
      {children}
    </Box>
  );
}

function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <Box component="ul" sx={{ pl: 2.5, my: 1.5, "& li": { fontSize: 15.5, lineHeight: 1.7, mb: 0.75 },
      "& a": { color: "primary.main", fontWeight: 500 } }}>
      {items.map((it, i) => <li key={i}>{it}</li>)}
    </Box>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <Stack direction="row" spacing={2} sx={{ my: 2.5 }}>
      <Box sx={{ flexShrink: 0, width: 28, height: 28, borderRadius: "50%", bgcolor: "#2563eb", color: "#fff", fontSize: 14,
        fontWeight: 700, display: "grid", placeItems: "center" }}>{n}</Box>
      <Box sx={{ "& a": { color: "primary.main", fontWeight: 500 } }}>
        <Typography sx={{ fontWeight: 650, mb: 0.25 }}>{title}</Typography>
        <Typography sx={{ fontSize: 15.5, lineHeight: 1.7 }}>{children}</Typography>
      </Box>
    </Stack>
  );
}

function Note({ kind = "info", children }: { kind?: "info" | "warn"; children: ReactNode }) {
  const warn = kind === "warn";
  return (
    <Stack direction="row" spacing={1.5} sx={{ my: 2.5, p: 2, borderRadius: 2, border: 1,
      borderColor: warn ? "#fde68a" : "#bfdbfe", bgcolor: warn ? "#fffbeb" : "#eff6ff" }}>
      <Box sx={{ color: warn ? "#b45309" : "primary.main", display: "grid", pt: 0.25 }}>
        {warn ? <TriangleAlert size={18} /> : <Info size={18} />}
      </Box>
      <Typography sx={{ fontSize: 15, lineHeight: 1.65 }}>{children}</Typography>
    </Stack>
  );
}

function Endpoint({ method, path, big = false }: { method: string; path: string; big?: boolean }) {
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 1, ...(big && { mb: 1, p: 1, pr: 1.5, borderRadius: 2, bgcolor: "#f1f5f9" }) }}>
      <Box component="span" sx={{ fontSize: 11, fontWeight: 800, px: 0.9, py: 0.3, borderRadius: 1, color: "#fff",
        bgcolor: method === "GET" ? "#16a34a" : "#2563eb" }}>{method}</Box>
      <Box component="span" sx={{ fontFamily: mono, fontWeight: 600, fontSize: big ? 15 : 14 }}>{path}</Box>
    </Box>
  );
}

const tableSx = { my: 2, border: 1, borderColor: "divider", borderRadius: 2,
  "& td, & th": { fontSize: 14, verticalAlign: "top", py: 1.5 }, "& th": { bgcolor: "#f8fafc" },
  "& tr:last-child td": { borderBottom: 0 }, "& a": { color: "primary.main", fontWeight: 500 } };

function ParamTable({ rows }: { rows: Param[] }) {
  return (
    <TableContainer sx={tableSx}>
      <Table size="small">
        <TableBody>
          {rows.map((p) => (
            <TableRow key={p.name}>
              <TableCell sx={{ width: { sm: 220 } }}>
                <Box sx={{ fontFamily: mono, fontWeight: 600, fontSize: 13.5 }}>{p.name}</Box>
                <Box sx={{ fontFamily: mono, fontSize: 12, color: "text.secondary", mt: 0.5, wordBreak: "break-word" }}>{p.type}</Box>
                {p.required && <Box sx={{ fontSize: 11, fontWeight: 700, color: "#dc2626", mt: 0.5 }}>required</Box>}
              </TableCell>
              <TableCell sx={{ lineHeight: 1.65 }}>
                {p.body}
                {p.def && <Box sx={{ mt: 0.5, color: "text.secondary", fontSize: 13 }}>Default: <C>{p.def}</C></Box>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function SimpleTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <TableContainer sx={tableSx}>
      <Table size="small">
        <TableHead>
          <TableRow>{head.map((h, i) => <TableCell key={i}>{h}</TableCell>)}</TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={i}>{r.map((c, j) => <TableCell key={j} sx={{ lineHeight: 1.6 }}>{c}</TableCell>)}</TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
