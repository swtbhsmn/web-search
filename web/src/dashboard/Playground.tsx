import {
  Alert, Box, Button, Card, CardContent, Chip, Collapse, FormControlLabel, Grid, LinearProgress, Link, MenuItem,
  Slider, Stack, Switch, Tab, Tabs, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from "@mui/material";
import { ExternalLink, FileText, Play, Search, Sparkles } from "lucide-react";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { api, errorMessage, type ExtractResponse, type SearchResponse, type SearchResult } from "../api";
import { CodeBlock } from "../components/CodeBlock";
import { apiSnippets } from "../components/snippets";
import { mono } from "../theme";

/** Try /search and /extract with the signed-in session; no API key needed. */
export default function Playground() {
  const [tab, setTab] = useState<"search" | "extract">("search");
  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4">Playground</Typography>
        <Typography color="text.secondary">
          Run real requests with your account. Calls made here appear in your usage as “Playground”.
        </Typography>
      </Box>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ borderBottom: 1, borderColor: "divider" }}>
        <Tab value="search" icon={<Search size={17} />} iconPosition="start" label="Search" sx={{ minHeight: 48 }} />
        <Tab value="extract" icon={<FileText size={17} />} iconPosition="start" label="Extract" sx={{ minHeight: 48 }} />
      </Tabs>
      {tab === "search" ? <SearchPlayground /> : <ExtractPlayground />}
    </Stack>
  );
}

// ---- search ----

const splitList = (s: string) => s.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);

function SearchPlayground() {
  const [query, setQuery] = useState("");
  const [depth, setDepth] = useState<"basic" | "advanced">("basic");
  const [topic, setTopic] = useState("general");
  const [maxResults, setMaxResults] = useState(5);
  const [chunks, setChunks] = useState(3);
  const [timeRange, setTimeRange] = useState("");
  const [answer, setAnswer] = useState<"off" | "basic" | "advanced">("off");
  const [images, setImages] = useState(false);
  const [raw, setRaw] = useState(false);
  const [include, setInclude] = useState("");
  const [exclude, setExclude] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resp, setResp] = useState<SearchResponse>();
  const [view, setView] = useState<"results" | "json">("results");

  // The exact request body, shared by the call and the code sample.
  const body = useMemo(() => {
    const b: Record<string, unknown> = { query, search_depth: depth, topic, max_results: maxResults };
    if (depth === "advanced") b.chunks_per_source = chunks;
    if (timeRange) b.time_range = timeRange;
    if (answer !== "off") b.include_answer = answer;
    if (images) b.include_images = true;
    if (raw) b.include_raw_content = true;
    if (splitList(include).length) b.include_domains = splitList(include);
    if (splitList(exclude).length) b.exclude_domains = splitList(exclude);
    return b;
  }, [query, depth, topic, maxResults, chunks, timeRange, answer, images, raw, include, exclude]);

  const run = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setError("");
    try {
      setResp(await api<SearchResponse>("/search", "POST", body));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, lg: 4 }}>
        <Card component="form" onSubmit={run}>
          <CardContent sx={{ p: 3 }}>
            <Stack spacing={2.5}>
              <TextField label="Query" value={query} onChange={(e) => setQuery(e.target.value)} multiline minRows={2}
                placeholder="What are the latest advances in solid-state batteries?" required autoFocus
                slotProps={{ htmlInput: { maxLength: 400 } }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.target as HTMLElement).closest("form")?.requestSubmit(); } }} />

              <Field label="Search depth">
                <ToggleButtonGroup exclusive fullWidth size="small" value={depth} onChange={(_, v) => v && setDepth(v)}>
                  <ToggleButton value="basic">Basic</ToggleButton>
                  <ToggleButton value="advanced">Advanced</ToggleButton>
                </ToggleButtonGroup>
                <Typography sx={{ fontSize: 12.5, color: "text.secondary", mt: 0.7 }}>
                  {depth === "basic" ? "Fast: search snippets only." : "Reads every page and returns the most relevant passages."}
                </Typography>
              </Field>

              <Stack direction="row" spacing={2}>
                <TextField select label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)} fullWidth size="small">
                  <MenuItem value="general">General</MenuItem>
                  <MenuItem value="news">News</MenuItem>
                </TextField>
                <TextField select label="Time range" value={timeRange} onChange={(e) => setTimeRange(e.target.value)} fullWidth size="small"
                  slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
                  <MenuItem value="">Any time</MenuItem>
                  <MenuItem value="day">Past day</MenuItem>
                  <MenuItem value="week">Past week</MenuItem>
                  <MenuItem value="month">Past month</MenuItem>
                  <MenuItem value="year">Past year</MenuItem>
                </TextField>
              </Stack>

              <Field label={`Max results: ${maxResults}`}>
                <Slider value={maxResults} min={1} max={20} onChange={(_, v) => setMaxResults(v as number)} />
              </Field>
              {depth === "advanced" && (
                <Field label={`Passages per result: ${chunks}`}>
                  <Slider value={chunks} min={1} max={5} marks onChange={(_, v) => setChunks(v as number)} />
                </Field>
              )}

              <TextField select label="AI answer" value={answer} onChange={(e) => setAnswer(e.target.value as typeof answer)} size="small"
                helperText="Needs an LLM configured on the server">
                <MenuItem value="off">Off</MenuItem>
                <MenuItem value="basic">Short (2-4 sentences)</MenuItem>
                <MenuItem value="advanced">Detailed (a few paragraphs)</MenuItem>
              </TextField>

              <Box>
                <FormControlLabel control={<Switch checked={images} onChange={(e) => setImages(e.target.checked)} />} label="Include images" />
                <FormControlLabel control={<Switch checked={raw} onChange={(e) => setRaw(e.target.checked)} />} label="Include full page content" />
              </Box>

              <TextField label="Only these domains" value={include} onChange={(e) => setInclude(e.target.value)} size="small"
                placeholder="arxiv.org, nature.com" />
              <TextField label="Exclude domains" value={exclude} onChange={(e) => setExclude(e.target.value)} size="small"
                placeholder="pinterest.com" />

              <Button type="submit" variant="contained" size="large" startIcon={<Play size={18} />} disabled={busy || !query.trim()}>
                {busy ? "Searching…" : "Run search"}
              </Button>
            </Stack>
          </CardContent>
        </Card>
      </Grid>

      <Grid size={{ xs: 12, lg: 8 }}>
        <Stack spacing={2}>
          {busy && <LinearProgress />}
          {error && <Alert severity="error">{error}</Alert>}
          {!resp && !busy && !error && (
            <Card><CardContent sx={{ py: 8, textAlign: "center", color: "text.secondary" }}>
              <Search size={30} />
              <Typography sx={{ mt: 1 }}>Enter a query and press <b>Run search</b>.</Typography>
            </CardContent></Card>
          )}
          {resp && (
            <>
              <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                <Typography color="text.secondary" sx={{ flex: 1 }}>
                  {resp.results.length} results in {resp.response_time.toFixed(2)} s
                </Typography>
                <ToggleButtonGroup exclusive size="small" value={view} onChange={(_, v) => v && setView(v)}>
                  <ToggleButton value="results">Results</ToggleButton>
                  <ToggleButton value="json">JSON</ToggleButton>
                </ToggleButtonGroup>
              </Stack>
              {view === "json" ? (
                <CodeBlock snippets={[{ label: "Response", code: JSON.stringify(resp, null, 2) }]} maxHeight={700} />
              ) : (
                <SearchResults resp={resp} />
              )}
            </>
          )}
          {query.trim() && (
            <Box>
              <Typography variant="h6" sx={{ mb: 1, mt: 1 }}>Use it from code</Typography>
              <CodeBlock snippets={apiSnippets(window.location.origin, "YOUR_API_KEY", body)} maxHeight={300} />
            </Box>
          )}
        </Stack>
      </Grid>
    </Grid>
  );
}

function SearchResults({ resp }: { resp: SearchResponse }) {
  return (
    <Stack spacing={2}>
      {resp.answer && (
        <Card sx={{ borderColor: "primary.light", bgcolor: "rgba(79,70,229,.03)" }}>
          <CardContent sx={{ p: 2.5 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1, color: "primary.main" }}>
              <Sparkles size={18} /><Typography sx={{ fontWeight: 700 }}>Answer</Typography>
            </Stack>
            <Typography sx={{ whiteSpace: "pre-wrap", lineHeight: 1.7 }}>{resp.answer}</Typography>
          </CardContent>
        </Card>
      )}
      {resp.images.length > 0 && (
        <Stack direction="row" spacing={1.5} sx={{ overflowX: "auto", pb: 1 }}>
          {resp.images.map((src) => (
            <Box key={src} component="a" href={src} target="_blank" rel="noopener noreferrer" sx={{ flexShrink: 0 }}>
              <Box component="img" src={src} alt="" loading="lazy" referrerPolicy="no-referrer"
                sx={{ height: 120, width: 170, objectFit: "cover", borderRadius: 2, border: 1, borderColor: "divider", display: "block" }} />
            </Box>
          ))}
        </Stack>
      )}
      {resp.results.length === 0 && <Alert severity="info">No results. Try a different query or fewer filters.</Alert>}
      {resp.results.map((r, i) => <ResultCard key={r.url} r={r} n={i + 1} />)}
    </Stack>
  );
}

function ResultCard({ r, n }: { r: SearchResult; n: number }) {
  const [showRaw, setShowRaw] = useState(false);
  const host = (() => { try { return new URL(r.url).hostname.replace(/^www\./, ""); } catch { return r.url; } })();
  return (
    <Card>
      <CardContent sx={{ p: 2.5 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>[{n}] {host}</Typography>
          {r.published_date && <Typography sx={{ fontSize: 13, color: "text.secondary" }}>· {r.published_date.slice(0, 10)}</Typography>}
          <Box sx={{ flex: 1 }} />
          <Chip size="small" label={`score ${r.score.toFixed(3)}`} variant="outlined" color={r.score >= 0.6 ? "success" : "default"} />
        </Stack>
        <Link href={r.url} target="_blank" rel="noopener noreferrer" underline="hover"
          sx={{ fontWeight: 650, fontSize: 17, display: "inline-flex", alignItems: "center", gap: 0.7 }}>
          {r.title || r.url} <ExternalLink size={14} />
        </Link>
        <Typography sx={{ mt: 1, color: "text.secondary", whiteSpace: "pre-wrap", lineHeight: 1.65, fontSize: 14.5,
          maxHeight: 260, overflow: "auto" }}>
          {r.content}
        </Typography>
        {r.raw_content && (
          <>
            <Button size="small" onClick={() => setShowRaw(!showRaw)} sx={{ mt: 1, px: 0 }}>
              {showRaw ? "Hide" : "Show"} full page ({Math.round(r.raw_content.length / 1000)}k characters)
            </Button>
            <Collapse in={showRaw} unmountOnExit>
              <Box component="pre" sx={{ mt: 1, p: 2, bgcolor: "background.default", borderRadius: 2, fontFamily: mono, fontSize: 12.5,
                whiteSpace: "pre-wrap", maxHeight: 400, overflow: "auto" }}>
                {r.raw_content}
              </Box>
            </Collapse>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ---- extract ----

function ExtractPlayground() {
  const [urls, setUrls] = useState("");
  const [format, setFormat] = useState<"markdown" | "text">("markdown");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resp, setResp] = useState<ExtractResponse>();
  const list = splitList(urls);

  const run = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      setResp(await api<ExtractResponse>("/extract", "POST", { urls: list, format }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, lg: 4 }}>
        <Card component="form" onSubmit={run}>
          <CardContent sx={{ p: 3 }}>
            <Stack spacing={2.5}>
              <TextField label="URLs" value={urls} onChange={(e) => setUrls(e.target.value)} multiline minRows={5}
                placeholder={"https://go.dev/blog/go1.22\nhttps://example.com"} helperText={`${list.length}/20 URLs, one per line`}
                error={list.length > 20} required />
              <Field label="Format">
                <ToggleButtonGroup exclusive fullWidth size="small" value={format} onChange={(_, v) => v && setFormat(v)}>
                  <ToggleButton value="markdown">Markdown</ToggleButton>
                  <ToggleButton value="text">Plain text</ToggleButton>
                </ToggleButtonGroup>
              </Field>
              <Button type="submit" variant="contained" size="large" startIcon={<Play size={18} />}
                disabled={busy || list.length === 0 || list.length > 20}>
                {busy ? "Extracting…" : "Extract"}
              </Button>
            </Stack>
          </CardContent>
        </Card>
      </Grid>
      <Grid size={{ xs: 12, lg: 8 }}>
        <Stack spacing={2}>
          {busy && <LinearProgress />}
          {error && <Alert severity="error">{error}</Alert>}
          {!resp && !busy && !error && (
            <Card><CardContent sx={{ py: 8, textAlign: "center", color: "text.secondary" }}>
              <FileText size={30} />
              <Typography sx={{ mt: 1 }}>Paste one or more URLs and press <b>Extract</b>.</Typography>
            </CardContent></Card>
          )}
          {resp && (
            <>
              <Typography color="text.secondary">
                {resp.results.length} extracted, {resp.failed_results.length} failed, in {resp.response_time.toFixed(2)} s
              </Typography>
              {resp.failed_results.map((f) => (
                <Alert key={f.url} severity="warning"><b>{f.url}</b>: {f.error}</Alert>
              ))}
              {resp.results.map((r) => (
                <Card key={r.url}>
                  <CardContent sx={{ p: 2.5 }}>
                    <Link href={r.url} target="_blank" rel="noopener noreferrer" sx={{ fontWeight: 600, wordBreak: "break-all" }}>{r.url}</Link>
                    <Typography sx={{ fontSize: 13, color: "text.secondary", mb: 1 }}>{r.raw_content.length.toLocaleString()} characters</Typography>
                    <Box component="pre" sx={{ m: 0, p: 2, bgcolor: "background.default", borderRadius: 2, fontFamily: mono, fontSize: 12.5,
                      whiteSpace: "pre-wrap", maxHeight: 420, overflow: "auto" }}>
                      {r.raw_content}
                    </Box>
                  </CardContent>
                </Card>
              ))}
            </>
          )}
        </Stack>
      </Grid>
    </Grid>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box>
      <Typography sx={{ fontSize: 13, fontWeight: 600, color: "text.secondary", mb: 0.8 }}>{label}</Typography>
      {children}
    </Box>
  );
}
