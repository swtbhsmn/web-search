import {
  Box, ButtonBase, Card, CardContent, Chip, Grid, IconButton, InputAdornment, LinearProgress, Skeleton, Stack, Tooltip, Typography,
} from "@mui/material";
import { ArrowRight, Download, History, Info, Send } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorMessage } from "../api";
import { CopyButton } from "../components/CopyButton";
import { actionGradient } from "../theme";

/** Runs one cancellable request at a time and keeps its last result. */
export function useRequest<T>() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<T>();
  const current = useRef<AbortController>(null);
  useEffect(() => () => current.current?.abort(), []);

  const run = async (call: (signal: AbortSignal) => Promise<T>) => {
    current.current?.abort();
    const ctl = new AbortController();
    current.current = ctl;
    setBusy(true);
    setError("");
    try {
      const result = await call(ctl.signal);
      if (!ctl.signal.aborted) setData(result);
    } catch (e) {
      if (!ctl.signal.aborted) {
        setData(undefined);
        setError(errorMessage(e));
      }
    } finally {
      if (current.current === ctl) setBusy(false);
    }
  };
  return { busy, error, data, run, stop: () => current.current?.abort() };
}

/** Looks shared by the search and extract forms. */
export const formCard = { borderRadius: "18px", borderColor: "#e9edf8", boxShadow: "0 6px 24px rgba(59,72,180,.09)" };

export const segmented = {
  p: 0.6, gap: 0.5, borderRadius: "14px", bgcolor: "#fff", border: "1px solid #e9edf8", boxShadow: "0 2px 8px rgba(59,72,180,.08)",
  "& .MuiToggleButton-root": { border: 0, borderRadius: "10px !important", px: 1.75, py: 0.75, m: 0, fontSize: 14, lineHeight: 1.5, color: "#334155" },
  "& .MuiToggleButton-root.Mui-selected, & .MuiToggleButton-root.Mui-selected:hover": { bgcolor: "#dfe7ff", color: "#0f172a" },
};

export const actionButton = {
  borderRadius: 99, px: 3, py: 1.1, background: actionGradient,
  "&.Mui-disabled": { background: "#e0e4fd", color: "#7f86c9" },
};

/** Slot props for the big input at the top of each form: an icon in front, a send button behind. */
export const promptInput = (icon: ReactNode, disabled: boolean) => ({
  sx: { fontSize: 18, borderRadius: "16px", py: 1.25, pr: 1.25, minHeight: 68, "&:not(.Mui-focused) .MuiOutlinedInput-notchedOutline": { borderColor: "#7ba4f7" } },
  startAdornment: <InputAdornment position="start">{icon}</InputAdornment>,
  endAdornment: (
    <InputAdornment position="end">
      <IconButton type="submit" aria-label="Send" disabled={disabled}
        sx={{ width: 46, height: 44, borderRadius: "13px", color: "#fff", background: actionGradient, "&.Mui-disabled": { color: "#fff", opacity: 0.55 } }}>
        <Send size={20} fill="currentColor" />
      </IconButton>
    </InputAdornment>
  ),
});

/** A thin vertical line between groups of controls. */
export const Rule = () => <Box aria-hidden sx={{ width: "1px", height: 28, bgcolor: "#d5dbeb", display: { xs: "none", lg: "block" } }} />;

/** A line of help under the controls. */
export function Hint({ children }: { children: ReactNode }) {
  return (
    <Typography component="div" sx={{ display: "flex", gap: 1.25, fontSize: 14.5, color: "text.secondary", mt: 2.25 }}>
      <Box component="span" sx={{ flexShrink: 0, height: 20, mt: "1px" }}><Info size={20} /></Box>
      <span>{children}</span>
    </Typography>
  );
}

/** Cards that run a sample request; `label` is shown in place of `value` when given. */
export function Examples({ items, onPick }: { items: { value: string; label?: string; icon: ReactNode }[]; onPick: (value: string) => void }) {
  return (
    <Box>
      <Typography sx={{ fontWeight: 700, mb: 1.5 }}><span aria-hidden>💡</span>&ensp;Try these examples:</Typography>
      <Grid container spacing={2}>
        {items.map((e) => (
          <Grid key={e.value} size={{ xs: 12, md: 4 }}>
            <ButtonBase onClick={() => onPick(e.value)}
              sx={{ width: "100%", height: "100%", minHeight: 72, px: 3, py: 1.5, gap: 2, borderRadius: "36px", textAlign: "left", bgcolor: "#fff",
                border: "1px solid #e9edf8", boxShadow: "0 3px 12px rgba(59,72,180,.08)", transition: "border-color .2s, box-shadow .2s",
                "&:hover, &:focus-visible": { borderColor: "#7ba4f7", boxShadow: "0 5px 18px rgba(59,72,180,.16)" } }}>
              <Box sx={{ display: "grid", flexShrink: 0 }}>{e.icon}</Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 15.5, fontWeight: 500, lineHeight: 1.4 }}>{e.label ?? e.value}</Typography>
                {e.label && <Typography noWrap color="textSecondary" sx={{ fontSize: 13 }}>{e.value.replace("https://", "")}</Typography>}
              </Box>
              <ArrowRight size={18} style={{ flexShrink: 0 }} />
            </ButtonBase>
          </Grid>
        ))}
      </Grid>
    </Box>
  );
}

export function Recent({ items, disabled, onPick }: { items: string[]; disabled: boolean; onPick: (value: string) => void }) {
  return (
    <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1, alignItems: "center" }}>
      <Typography color="textSecondary" sx={{ fontSize: 14 }}>Recent:</Typography>
      {items.map((v) => (
        <Chip key={v} label={v} variant="outlined" disabled={disabled} onClick={() => onPick(v)}
          icon={<History size={14} />} sx={{ bgcolor: "background.paper", maxWidth: "100%" }} />
      ))}
    </Stack>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box>
      <Typography sx={{ fontSize: 13, fontWeight: 600, color: "text.secondary", mb: 0.8 }}>{label}</Typography>
      {children}
    </Box>
  );
}

/** Progress bar, running time and placeholder cards. */
export function Loading({ label }: { label: string }) {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = setInterval(() => setSecs((Date.now() - start) / 1000), 100);
    return () => clearInterval(t);
  }, []);
  return (
    <Stack spacing={2}>
      <LinearProgress sx={{ borderRadius: "4px" }} />
      <Typography color="textSecondary" sx={{ fontVariantNumeric: "tabular-nums" }}>{label} {secs.toFixed(1)} s</Typography>
      {[0, 1, 2].map((i) => (
        <Card key={i}><CardContent sx={{ p: 2.5 }}>
          <Skeleton width="25%" /><Skeleton width="60%" height={30} /><Skeleton /><Skeleton width="85%" />
        </CardContent></Card>
      ))}
    </Stack>
  );
}

/** Copy and download buttons for a piece of text. */
export function TextActions({ text, filename }: { text: string; filename: string }) {
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Stack direction="row" sx={{ flexShrink: 0 }}>
      <CopyButton text={text} />
      <Tooltip title={`Download ${filename}`}>
        <IconButton size="small" onClick={download} aria-label="Download" sx={{ color: "text.secondary" }}><Download size={16} /></IconButton>
      </Tooltip>
    </Stack>
  );
}

/** "Go 1.22 is released!" -> "go-1-22-is-released.md" */
export function fileName(from: string, ext = "md"): string {
  const base = from.replace(/^https?:\/\/(www\.)?/, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${base || "response"}.${ext}`;
}
