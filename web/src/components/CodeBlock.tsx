import { Box, Tab, Tabs } from "@mui/material";
import { useState, type ReactNode } from "react";
import { mono } from "../theme";
import { CopyButton } from "./CopyButton";

export interface Snippet {
  label: string;
  code: string;
}

interface Props {
  snippets: Snippet[];
  maxHeight?: number;
  /** Draw a window title bar (traffic-light dots), with an optional title and badge. */
  chrome?: boolean;
  title?: string;
  badge?: string;
  /** Index of the tab shown first. */
  initialTab?: number;
}

/** A dark code panel with optional language tabs, syntax colours and a copy button. */
export function CodeBlock({ snippets, maxHeight = 420, chrome = false, title, badge, initialTab = 0 }: Props) {
  const [tab, setTab] = useState(initialTab);
  const current = snippets[Math.min(tab, snippets.length - 1)];
  const tabs = snippets.length > 1 && (
    <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ minHeight: 40, flex: 1,
      "& .MuiTab-root": { minHeight: 40, color: "rgba(255,255,255,.55)", fontSize: 13, px: 1.5, minWidth: 0 },
      "& .Mui-selected": { color: "#fff !important" },
      "& .MuiTabs-indicator": { bgcolor: "#60a5fa" } }}>
      {snippets.map((s) => <Tab key={s.label} label={s.label} />)}
    </Tabs>
  );
  const bar = { display: "flex", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,.08)", pl: 1, pr: 0.5, minHeight: 40 };

  return (
    <Box sx={{ bgcolor: "#0b1122", borderRadius: "12px", border: "1px solid rgba(255,255,255,.1)", overflow: "hidden" }}>
      {chrome ? (
        <>
          <Box sx={{ ...bar, pl: 2, gap: 1.5, borderBottom: snippets.length > 1 ? 0 : bar.borderBottom }}>
            <Box sx={{ display: "flex", gap: 0.9 }}>
              {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
                <Box key={c} sx={{ width: 12, height: 12, borderRadius: "50%", bgcolor: c }} />
              ))}
            </Box>
            <Box sx={{ flex: 1, color: "rgba(255,255,255,.75)", fontSize: 13 }}>
              {title ?? (snippets.length > 1 ? "" : current.label)}
            </Box>
            {badge && (
              <Box sx={{ fontSize: 11, fontWeight: 700, px: 1, py: 0.25, borderRadius: 10, bgcolor: "rgba(34,197,94,.18)", color: "#4ade80" }}>
                {badge}
              </Box>
            )}
            <CopyButton text={current.code} light />
          </Box>
          {tabs && <Box sx={{ ...bar, pl: 1.5 }}>{tabs}</Box>}
        </>
      ) : (
        <Box sx={bar}>
          {tabs || <Box sx={{ flex: 1, color: "rgba(255,255,255,.55)", fontSize: 13, px: 1 }}>{current.label}</Box>}
          <CopyButton text={current.code} light />
        </Box>
      )}
      <Box component="pre" sx={{ m: 0, p: 2.25, color: "#e2e8f0", fontFamily: mono, fontSize: 13, lineHeight: 1.7,
        overflow: "auto", maxHeight, whiteSpace: "pre" }}>
        {highlight(current.code)}
      </Box>
    </Box>
  );
}

// A tiny highlighter for the samples shown here (JSON, Python, JS, shell):
// strings, object keys, a few keywords and numbers. Not a full tokenizer.
const token = /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')(\s*:)?|\b(import|from|const|let|await|async|for|in|of|print|return|def|new|curl)\b|\b(true|false|null|True|False|None)\b|(?<![\w.])(\d+(?:\.\d+)?)\b/g;

const colors = { key: "#7dd3fc", string: "#fcd34d", keyword: "#f472b6", literal: "#c4b5fd", number: "#fdba74" };

function highlight(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of code.matchAll(token)) {
    const i = m.index ?? 0;
    if (i > last) out.push(code.slice(last, i));
    const [whole, str, colon, keyword, literal, num] = m;
    if (str !== undefined) {
      out.push(<span key={i} style={{ color: colon ? colors.key : colors.string }}>{str}</span>);
      if (colon) out.push(colon);
    } else {
      const color = keyword ? colors.keyword : literal ? colors.literal : num ? colors.number : undefined;
      out.push(<span key={i} style={{ color }}>{whole}</span>);
    }
    last = i + whole.length;
  }
  if (last < code.length) out.push(code.slice(last));
  return out;
}
