import {
  Alert, Box, Button, Card, CardContent, Chip, Collapse, Divider, FormControlLabel, Grid, InputAdornment, Link, MenuItem, Slider, Stack, Switch,
  TextField, ToggleButton, ToggleButtonGroup, Typography,
} from "@mui/material";
import {
  BatteryFull, BookOpen, ChartColumn, ChevronDown, Clock, ExternalLink, FileCode, MessageSquareMore, Search,
  SlidersHorizontal, Sparkles, Square,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, type ExtractResponse, type SearchResponse, type SearchResult } from "../api";
import { CodeBlock } from "../components/CodeBlock";
import { Markdown } from "../components/Markdown";
import { apiSnippets } from "../components/snippets";
import {
  actionButton, Examples, Field, fileName, formCard, Hint, Loading, promptInput, Recent, Rule, segmented, TextActions, useRequest,
} from "./playgroundParts";

type View = "formatted" | "markdown" | "json" | "code";

const examples = [
  { value: "What are the latest advances in solid-state batteries?", icon: <BatteryFull size={26} color="#16a34a" /> },
  { value: "How does retrieval augmented generation work?", icon: <ChartColumn size={26} color="#2563eb" /> },
  { value: "What is new in the Go programming language?", icon: <FileCode size={26} color="#4f46e5" /> },
];

const select = { "& .MuiSelect-icon": { color: "#0f172a", top: "calc(50% - 9px)", right: 12 },
   "& .MuiOutlinedInput-root": { borderRadius: "14px", height: 46, bgcolor: "#fff", boxShadow: "0 2px 8px rgba(59,72,180,.08)" },
  "& .MuiOutlinedInput-notchedOutline": { borderColor: "#e3e8f6" } };

/** Two dropdowns per row on phones. */
const half = "calc(50% - 5px)";

const Chevron = (props: { className?: string }) => <ChevronDown className={props.className} size={18} />;

const startIcon = (icon: ReactNode) => ({ startAdornment: <InputAdornment position="start" sx={{ mr: 1, color: "#475569" }}>{icon}</InputAdornment> });

const splitList = (s: string) => s.split(/[\s,]+/).filter(Boolean);

/** Passages the server picked from one page are joined with this. */
const passageBreak = "\n...\n";

export function SearchPlayground() {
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

  const [showOptions, setShowOptions] = useState(false);
  const [view, setView] = useState<View>("formatted");
  const [recent, setRecent] = useState<string[]>([]);
  const { busy, error, data: resp, run, stop } = useRequest<SearchResponse>();

  // The exact request body, shared by the call and the code sample.
  const bodyFor = (q: string) => {
    const b: Record<string, unknown> = { query: q, search_depth: depth, topic, max_results: maxResults };
    if (depth === "advanced") b.chunks_per_source = chunks;
    if (timeRange) b.time_range = timeRange;
    if (answer !== "off") b.include_answer = answer;
    if (images) b.include_images = true;
    if (raw) b.include_raw_content = true;
    if (splitList(include).length) b.include_domains = splitList(include);
    if (splitList(exclude).length) b.exclude_domains = splitList(exclude);
    return b;
  };

  const search = (q: string) => {
    q = q.trim();
    if (!q) return;
    setQuery(q);
    setRecent((r) => [q, ...r.filter((x) => x !== q)].slice(0, 5));
    run((signal) => api<SearchResponse>("/search", "POST", bodyFor(q), signal));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    search(query);
  };

  const extras = [maxResults !== 5, depth === "advanced" && chunks !== 3, images, raw, splitList(include).length > 0, splitList(exclude).length > 0]
    .filter(Boolean).length;

  return (
    <Stack spacing={3}>
      <Card component="form" onSubmit={submit} sx={formCard}>
        <CardContent sx={{ p: { xs: 2, sm: 3 }, pb: "24px !important" }}>
          <TextField value={query} onChange={(e) => setQuery(e.target.value)} multiline maxRows={6} fullWidth autoFocus
            placeholder="Ask anything…"
            slotProps={{ htmlInput: { maxLength: 400, "aria-label": "Query" }, input: promptInput(<Sparkles size={24} color="#2563eb" />, busy || !query.trim()) }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (!busy) search(query);
              }
            }} />

          <Stack direction="row" sx={{ mt: 3, gap: 1.25, flexWrap: "wrap", alignItems: "center" }}>
            <ToggleButtonGroup exclusive size="small" value={depth} onChange={(_, v) => v && setDepth(v)} aria-label="Search depth" sx={segmented}>
              <ToggleButton value="basic">Basic</ToggleButton>
              <ToggleButton value="advanced">Advanced</ToggleButton>
            </ToggleButtonGroup>
            <Rule />
            <TextField select label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)} size="small" sx={{ ...select, width: { xs: half, sm: 148 } }}
              slotProps={{ input: startIcon(<MessageSquareMore size={19} />), select: { IconComponent: Chevron } }}>
              <MenuItem value="general">General</MenuItem>
              <MenuItem value="news">News</MenuItem>
            </TextField>
            <TextField select label="Time range" value={timeRange} onChange={(e) => setTimeRange(e.target.value)} size="small" sx={{ ...select, width: { xs: half, sm: 156 } }}
              slotProps={{ input: startIcon(<Clock size={19} />), select: { displayEmpty: true, IconComponent: Chevron }, inputLabel: { shrink: true } }}>
              <MenuItem value="">Any time</MenuItem>
              <MenuItem value="day">Past day</MenuItem>
              <MenuItem value="week">Past week</MenuItem>
              <MenuItem value="month">Past month</MenuItem>
              <MenuItem value="year">Past year</MenuItem>
            </TextField>
            <TextField select label="AI answer" value={answer} onChange={(e) => setAnswer(e.target.value as typeof answer)} size="small" sx={{ ...select, width: { xs: half, sm: 146 } }}
              slotProps={{ input: startIcon(<Sparkles size={19} color="#2563eb" />), select: { IconComponent: Chevron } }}>
              <MenuItem value="off">Off</MenuItem>
              <MenuItem value="basic">Short</MenuItem>
              <MenuItem value="advanced">Detailed</MenuItem>
            </TextField>
            <Rule />
            <Button onClick={() => setShowOptions(!showOptions)} aria-expanded={showOptions} startIcon={<SlidersHorizontal size={16} />}>
              Options{extras > 0 && ` (${extras})`}
            </Button>
            {busy
              ? <Button variant="outlined" onClick={stop} sx={{ borderRadius: 99, px: 3, py: 1, ml: "auto" }} startIcon={<Square size={15} />}>Stop</Button>
              : <Button type="submit" variant="contained" sx={{ ...actionButton, ml: "auto" }} startIcon={<Search size={17} />} disabled={!query.trim()}>Search</Button>}
          </Stack>
          <Hint>
            {depth === "basic" ? "Basic is fast and returns search snippets." : "Advanced reads every page and returns the most relevant passages."}
            {answer !== "off" && " AI answers need an LLM configured on the server."}
          </Hint>

          <Collapse in={showOptions} unmountOnExit>
            <Divider sx={{ my: 2 }} />
            <Grid container spacing={2.5}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Field label={`Max results: ${maxResults}`}>
                  <Slider value={maxResults} min={1} max={20} onChange={(_, v) => setMaxResults(v as number)} aria-label="Max results" />
                </Field>
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Field label={depth === "advanced" ? `Passages per result: ${chunks}` : "Passages per result (Advanced only)"}>
                  <Slider value={chunks} min={1} max={5} marks disabled={depth !== "advanced"} onChange={(_, v) => setChunks(v as number)}
                    aria-label="Passages per result" />
                </Field>
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField label="Only these domains" value={include} onChange={(e) => setInclude(e.target.value)} size="small" fullWidth
                  placeholder="arxiv.org, nature.com" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField label="Exclude domains" value={exclude} onChange={(e) => setExclude(e.target.value)} size="small" fullWidth
                  placeholder="pinterest.com" />
              </Grid>
            </Grid>
            <Box sx={{ mt: 1.5 }}>
              <FormControlLabel control={<Switch checked={images} onChange={(e) => setImages(e.target.checked)} />} label="Include images" />
              <FormControlLabel control={<Switch checked={raw} onChange={(e) => setRaw(e.target.checked)} />} label="Include full page content" />
            </Box>
          </Collapse>
        </CardContent>
      </Card>

      {recent.length
        ? <Recent items={recent} disabled={busy} onPick={search} />
        : <Examples items={examples} onPick={search} />}

      {busy && <Loading label={depth === "advanced" || raw ? "Searching and reading pages…" : "Searching…"} />}
      {error && !busy && <Alert severity="error">{error}</Alert>}
      {resp && !busy && (
        <Stack spacing={2}>
          <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1 }}>
            <Typography color="textSecondary" sx={{ flex: 1, minWidth: 160 }}>
              {resp.results.length} results in {resp.response_time.toFixed(2)} s
            </Typography>
            <TextActions text={toMarkdown(resp)} filename={fileName(resp.query)} />
            <ToggleButtonGroup exclusive size="small" value={view} onChange={(_, v) => v && setView(v)} aria-label="View" sx={segmented}>
              <ToggleButton value="formatted">Formatted</ToggleButton>
              <ToggleButton value="markdown">Markdown</ToggleButton>
              <ToggleButton value="json">JSON</ToggleButton>
              <ToggleButton value="code">Code</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          {view === "formatted" && <SearchResults resp={resp} />}
          {view === "markdown" && <CodeBlock snippets={[{ label: "Markdown", code: toMarkdown(resp) }]} maxHeight={700} />}
          {view === "json" && <CodeBlock snippets={[{ label: "Response", code: JSON.stringify(resp, null, 2) }]} maxHeight={700} />}
          {view === "code" && (
            <CodeBlock snippets={apiSnippets(window.location.origin, "YOUR_API_KEY", bodyFor(query.trim() || resp.query))} maxHeight={700} />
          )}
        </Stack>
      )}
    </Stack>
  );
}

/** The whole response as one Markdown document. */
function toMarkdown(resp: SearchResponse): string {
  const parts = [`# ${resp.query}`];
  if (resp.answer) parts.push("## Answer", resp.answer);
  parts.push("## Sources");
  resp.results.forEach((r, i) => {
    const title = (r.title || r.url).replace(/([\\[\]])/g, "\\$1");
    parts.push(`### ${i + 1}. [${title}](<${r.url}>)`, r.content.replaceAll(passageBreak, "\n\n…\n\n"));
  });
  return parts.join("\n\n") + "\n";
}

function SearchResults({ resp }: { resp: SearchResponse }) {
  const [cited, setCited] = useState(0);
  const cards = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    if (!cited) return;
    const t = setTimeout(() => setCited(0), 2000);
    return () => clearTimeout(t);
  }, [cited]);
  const showSource = (n: number) => {
    cards.current[n]?.scrollIntoView({ behavior: "smooth", block: "center" });
    setCited(n);
  };

  return (
    <Stack spacing={2}>
      {resp.answer && (
        <Card sx={{ borderColor: "primary.light", bgcolor: "#f8faff" }}>
          <CardContent sx={{ p: 2.5 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1, color: "primary.main" }}>
              <Sparkles size={18} /><Typography sx={{ fontWeight: 700 }}>Answer</Typography>
            </Stack>
            <Markdown text={resp.answer} sources={resp.results.length} onCite={showSource} />
          </CardContent>
        </Card>
      )}
      {resp.images.length > 0 && (
        <Stack direction="row" spacing={1.5} sx={{ overflowX: "auto", pb: 1 }}>
          {resp.images.map((src) => (
            <Box key={src} component="a" href={src} target="_blank" rel="noopener noreferrer" sx={{ flexShrink: 0 }}>
              <Box component="img" src={src} alt="" loading="lazy" referrerPolicy="no-referrer"
                sx={{ height: 120, width: 170, objectFit: "cover", borderRadius: "10px", border: 1, borderColor: "divider", display: "block" }} />
            </Box>
          ))}
        </Stack>
      )}
      {resp.results.length === 0 && <Alert severity="info">No results. Try a different query or fewer filters.</Alert>}
      {resp.results.map((r, i) => (
        <Box key={r.url} ref={(el: HTMLDivElement | null) => { cards.current[i + 1] = el; }}>
          <ResultCard r={r} n={i + 1} highlight={cited === i + 1} />
        </Box>
      ))}
    </Stack>
  );
}

function ResultCard({ r, n, highlight }: { r: SearchResult; n: number; highlight: boolean }) {
  const [open, setOpen] = useState(false);
  const { busy, error, data, run } = useRequest<string>();
  const page = r.raw_content || data;
  const host = (() => { try { return new URL(r.url).hostname.replace(/^www\./, ""); } catch { return r.url; } })();

  const toggle = () => {
    setOpen(!open);
    if (open || page || busy) return;
    run(async (signal) => {
      const resp = await api<ExtractResponse>("/extract", "POST", { urls: [r.url], format: "markdown" }, signal);
      if (!resp.results.length) throw new Error(resp.failed_results[0]?.error || "nothing was returned");
      return resp.results[0].raw_content;
    });
  };

  return (
    <Card sx={{ transition: "border-color .3s, box-shadow .3s",
      ...(highlight && { borderColor: "primary.main", boxShadow: "0 0 0 3px rgba(37,99,235,.2)" }) }}>
      <CardContent sx={{ p: 2.5, pb: "16px !important" }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
          <Typography noWrap sx={{ fontSize: 13, color: "text.secondary" }}>
            [{n}] {host}{r.published_date && ` · ${r.published_date.slice(0, 10)}`}
          </Typography>
          <Box sx={{ flex: 1 }} />
          <Chip size="small" label={`score ${r.score.toFixed(3)}`} variant="outlined" color={r.score >= 0.6 ? "success" : "default"} />
        </Stack>
        <Link href={r.url} target="_blank" rel="noopener noreferrer" underline="hover" sx={{ fontWeight: 650, fontSize: 17, overflowWrap: "anywhere" }}>
          {r.title || r.url} <ExternalLink size={14} />
        </Link>
        <Stack divider={<Divider />} spacing={1.5} sx={{ mt: 1, maxHeight: 320, overflow: "auto" }}>
          {r.content.split(passageBreak).map((text, i) => <Markdown key={i} text={text} baseUrl={r.url} />)}
        </Stack>
        <Button size="small" onClick={toggle} aria-expanded={open} startIcon={<BookOpen size={15} />} sx={{ mt: 1, ml: -0.5 }}>
          {open ? "Hide full page" : "Read full page"}
        </Button>
        <Collapse in={open} unmountOnExit>
          <Box sx={{ mt: 1, p: 2.5, border: 1, borderColor: "divider", borderRadius: "10px", bgcolor: "#fbfcfe" }}>
            {busy && <Loading label="Reading page…" />}
            {error && <Alert severity="warning">This page could not be read: {error}</Alert>}
            {page && (
              <>
                <Stack direction="row" sx={{ alignItems: "center", mb: 1.5 }}>
                  <Typography sx={{ flex: 1, fontSize: 13, color: "text.secondary" }}>{page.length.toLocaleString()} characters</Typography>
                  <TextActions text={page} filename={fileName(r.url)} />
                </Stack>
                <Box sx={{ maxHeight: 600, overflow: "auto" }}><Markdown text={page} baseUrl={r.url} /></Box>
              </>
            )}
          </Box>
        </Collapse>
      </CardContent>
    </Card>
  );
}
