import {
  Alert, Box, Button, Card, CardContent, Link, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from "@mui/material";
import { BookOpen, FileText, Globe, Link2, Newspaper, Square } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api, type ExtractResponse } from "../api";
import { CodeBlock } from "../components/CodeBlock";
import { Markdown } from "../components/Markdown";
import {
  actionButton, Examples, fileName, formCard, Hint, Loading, promptInput, Recent, Rule, segmented, TextActions, useRequest,
} from "./playgroundParts";

type Format = "markdown" | "text";
type View = "formatted" | "source" | "json";

const examples = [
  { value: "https://go.dev/blog/go1.22", label: "Read a blog post", icon: <Newspaper size={26} color="#16a34a" /> },
  { value: "https://en.wikipedia.org/wiki/Web_crawler", label: "Read a Wikipedia article", icon: <Globe size={26} color="#2563eb" /> },
  { value: "https://go.dev/doc/effective_go", label: "Read a long guide", icon: <BookOpen size={26} color="#4f46e5" /> },
];

const maxUrls = 20;

const splitUrls = (s: string) => s.split(/[\s,]+/).filter(Boolean);

export function ExtractPlayground() {
  const [urls, setUrls] = useState("");
  const [format, setFormat] = useState<Format>("markdown");
  const [view, setView] = useState<View>("formatted");
  const { busy, error, data, run, stop } = useRequest<{ resp: ExtractResponse; format: Format }>();
  const [recent, setRecent] = useState<string[]>([]);
  const list = splitUrls(urls);

  const ready = list.length > 0 && list.length <= maxUrls;

  const extract = (text: string) => {
    const targets = splitUrls(text);
    setUrls(targets.join("\n"));
    if (targets.length === 1) setRecent((r) => [targets[0], ...r.filter((u) => u !== targets[0])].slice(0, 5));
    run(async (signal) => ({ resp: await api<ExtractResponse>("/extract", "POST", { urls: targets, format }, signal), format }));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) extract(urls);
  };

  return (
    <Stack spacing={3}>
      <Card component="form" onSubmit={submit} sx={formCard}>
        <CardContent sx={{ p: { xs: 2, sm: 3 }, pb: "24px !important" }}>
          <TextField value={urls} onChange={(e) => setUrls(e.target.value)} multiline maxRows={8} fullWidth
            placeholder="Paste one or more URLs…" error={list.length > maxUrls}
            slotProps={{ htmlInput: { "aria-label": "URLs" }, input: promptInput(<Link2 size={24} color="#2563eb" />, busy || !ready) }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (!busy && ready) extract(urls);
              }
            }} />

          <Stack direction="row" sx={{ mt: 3, gap: 1.25, flexWrap: "wrap", alignItems: "center" }}>
            <ToggleButtonGroup exclusive size="small" value={format} onChange={(_, v) => v && setFormat(v)} aria-label="Format" sx={segmented}>
              <ToggleButton value="markdown">Markdown</ToggleButton>
              <ToggleButton value="text">Plain text</ToggleButton>
            </ToggleButtonGroup>
            <Rule />
            <Typography sx={{ fontSize: 14.5, color: list.length > maxUrls ? "error.main" : "text.secondary" }}>
              {list.length}/{maxUrls} URLs
            </Typography>
            {busy
              ? <Button variant="outlined" onClick={stop} sx={{ borderRadius: 99, px: 3, py: 1, ml: "auto" }} startIcon={<Square size={15} />}>Stop</Button>
              : <Button type="submit" variant="contained" sx={{ ...actionButton, ml: "auto" }} startIcon={<FileText size={17} />} disabled={!ready}>Extract</Button>}
          </Stack>
          <Hint>
            {format === "markdown" ? "Markdown keeps headings, links, lists and tables." : "Plain text drops all formatting."}
            {" "}Press Shift+Enter to add another URL.
          </Hint>
        </CardContent>
      </Card>

      {recent.length
        ? <Recent items={recent} disabled={busy} onPick={extract} />
        : !data && !busy && <Examples items={examples} onPick={extract} />}

      {busy && <Loading label="Reading pages…" />}
      {error && !busy && <Alert severity="error">{error}</Alert>}
      {data && !busy && (
        <Stack spacing={2}>
          <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1 }}>
            <Typography color="textSecondary" sx={{ flex: 1 }}>
              {data.resp.results.length} extracted, {data.resp.failed_results.length} failed, in {data.resp.response_time.toFixed(2)} s
            </Typography>
            <ToggleButtonGroup exclusive size="small" value={view} onChange={(_, v) => v && setView(v)} aria-label="View" sx={segmented}>
              <ToggleButton value="formatted">Formatted</ToggleButton>
              <ToggleButton value="source">{data.format === "markdown" ? "Markdown" : "Text"}</ToggleButton>
              <ToggleButton value="json">JSON</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          {view === "json" ? (
            <CodeBlock snippets={[{ label: "Response", code: JSON.stringify(data.resp, null, 2) }]} maxHeight={700} />
          ) : (
            <>
              {data.resp.failed_results.map((f) => (
                <Alert key={f.url} severity="warning" sx={{ overflowWrap: "anywhere" }}><b>{f.url}</b>: {f.error}</Alert>
              ))}
              {data.resp.results.map((r) => (
                <Card key={r.url}>
                  <CardContent sx={{ p: 2.5 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start", mb: 2, pb: 1.5, borderBottom: 1, borderColor: "divider" }}>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Link href={r.url} target="_blank" rel="noopener noreferrer" sx={{ fontWeight: 600, wordBreak: "break-all" }}>{r.url}</Link>
                        <Typography sx={{ fontSize: 13, color: "text.secondary" }}>{r.raw_content.length.toLocaleString()} characters</Typography>
                      </Box>
                      <TextActions text={r.raw_content} filename={fileName(r.url, data.format === "markdown" ? "md" : "txt")} />
                    </Stack>
                    {view === "source" ? (
                      <CodeBlock snippets={[{ label: data.format === "markdown" ? "Markdown" : "Text", code: r.raw_content }]} maxHeight={600} />
                    ) : (
                      <Box sx={{ maxHeight: 700, overflow: "auto" }}>
                        {data.format === "markdown"
                          ? <Markdown text={r.raw_content} baseUrl={r.url} />
                          : <Typography sx={{ whiteSpace: "pre-wrap", fontSize: 15, lineHeight: 1.7, overflowWrap: "anywhere" }}>{r.raw_content}</Typography>}
                      </Box>
                    )}
                  </CardContent>
                </Card>
              ))}
            </>
          )}
        </Stack>
      )}
    </Stack>
  );
}
