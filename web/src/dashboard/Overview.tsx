import {
  Alert, Box, Button, Card, CardContent, Grid, IconButton, Popover, Skeleton, Stack, TextField, ToggleButton,
  ToggleButtonGroup, Tooltip, Typography,
} from "@mui/material";
import {
  ArrowDown, ArrowRight, ArrowUp, Box as BoxIcon, Calendar, ChartNoAxesColumn, History, Minus, Rocket, Search, Send, Timer,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link as RouterLink } from "react-router-dom";
import { api, errorMessage, type ApiKey, type Usage, type UsageTotals } from "../api";
import { useAuth } from "../auth";
import { CodeBlock } from "../components/CodeBlock";
import { apiSnippets } from "../components/snippets";
import { formatDuration, formatNumber } from "../format";
import { DailyChart, seriesColor } from "./DailyChart";
import { RequestsTable } from "./RequestsTable";

const link = { color: "primary.main", fontWeight: 600, textDecoration: "none", "&:hover": { textDecoration: "underline" } } as const;

export default function Overview() {
  const { user } = useAuth();
  const [days, setDays] = useState(30);
  const [usage, setUsage] = useState<Usage>();
  const [keys, setKeys] = useState<ApiKey[]>();
  const [error, setError] = useState("");

  useEffect(() => {
    let stale = false; // a slower reply for a period no longer selected
    setUsage(undefined);
    setError("");
    api<Usage>(`/api/usage?days=${days}`)
      .then((u) => { if (!stale) setUsage(u); })
      .catch((e) => { if (!stale) setError(errorMessage(e)); });
    return () => { stale = true; };
  }, [days]);
  useEffect(() => {
    api<{ keys: ApiKey[] }>("/api/keys").then((r) => setKeys(r.keys)).catch(() => undefined);
  }, []);

  return (
    <Stack spacing={2.25}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "center" } }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h4" component="h1" sx={{ overflowWrap: "anywhere" }}>Welcome{user?.name ? `, ${user.name.split(" ")[0]}` : ""}</Typography>
          <Typography color="textSecondary">Your API usage at a glance.</Typography>
        </Box>
        <PeriodPicker days={days} onChange={setDays} />
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}

      {keys && keys.length === 0 && (
        <Alert severity="info" action={<Button component={RouterLink} to="/dashboard/keys" endIcon={<ArrowRight size={16} />}>Create key</Button>}>
          Create your first API key to call the API from your code. You can try queries right away in the playground.
        </Alert>
      )}

      <Stats usage={usage} days={days} />

      <Card>
        <CardContent sx={{ p: 3, pb: "12px !important" }}>
          <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1.5, mb: 2.5 }}>
            <Box sx={{ color: "primary.main", display: "grid" }}><ChartNoAxesColumn size={22} /></Box>
            <Typography variant="h6" component="h2" sx={{ flex: 1, whiteSpace: "nowrap" }}>Requests per day</Typography>
            <Stack direction="row" spacing={1.5}>
              <Legend color={seriesColor.search} label="Search" />
              <Legend color={seriesColor.extract} label="Extract" />
            </Stack>
          </Stack>
          {usage ? <DailyChart daily={usage.daily} /> : <Skeleton variant="rounded" height={216} />}
        </CardContent>
      </Card>

      <Grid container spacing={2.25}>
        <Grid size={{ xs: 12, lg: 6.5 }}>
          <Card sx={{ height: "100%" }}>
            <CardContent sx={{ p: 2.5 }}>
              <CardTitle icon={<History size={20} />} title="Recent requests" action={
                <Box component={RouterLink} to="/dashboard/requests" sx={{ ...link, fontSize: 14, display: "inline-flex", alignItems: "center", gap: 0.75 }}>
                  View all <ArrowRight size={16} />
                </Box>
              } />
              {!usage ? <Skeleton variant="rounded" height={230} /> : usage.recent.length ? <RequestsTable requests={usage.recent} /> : (
                <Typography color="textSecondary" sx={{ py: 4, textAlign: "center" }}>
                  No requests yet. Try one in the <Box component={RouterLink} to="/dashboard/playground" sx={link}>playground</Box>.
                </Typography>
              )}
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, lg: 5.5 }}>
          <Card sx={{ height: "100%" }}>
            <CardContent sx={{ p: 2.5 }}>
              <CardTitle icon={<Rocket size={20} />} title="Quick start" />
              <Typography color="textSecondary" sx={{ mb: 1.5, fontSize: 14 }}>
                Replace YOUR_API_KEY with a key from the <Box component={RouterLink} to="/dashboard/keys" sx={link}>API keys page</Box>.
              </Typography>
              <CodeBlock snippets={apiSnippets(window.location.origin, "YOUR_API_KEY", { query: "who won the last world cup?", include_answer: true })} maxHeight={260} />
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Stack>
  );
}

// ---- period ----

const presets = [7, 30, 90];
const dayMs = 86_400_000;

/** Quick periods, plus a calendar to start on any of the last 90 days. */
function PeriodPicker({ days, onChange }: { days: number; onChange: (days: number) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const today = Math.floor(Date.now() / dayMs); // days are counted in UTC, like the chart
  const iso = (day: number) => new Date(day * dayMs).toISOString().slice(0, 10);
  const custom = !presets.includes(days);
  const pick = (value: string) => {
    const n = today - Math.floor(Date.parse(value) / dayMs) + 1;
    if (n >= 1 && n <= 90) onChange(n); // ignores half-typed dates
  };
  const selected = { "&.Mui-selected, &.Mui-selected:hover": { bgcolor: "rgba(37,99,235,.12)", color: "primary.main" } };
  return (
    <Stack direction="row" spacing={0.75}>
      <ToggleButtonGroup exclusive value={custom ? null : days} onChange={(_, v) => v && onChange(v)} aria-label="Period" sx={{ bgcolor: "background.paper" }}>
        {presets.map((d) => (
          <ToggleButton key={d} value={d} sx={{ px: 2, py: 1, fontSize: 14, fontWeight: 500, textTransform: "none", color: "#334155", borderColor: "divider", ...selected }}>
            {d} days
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Tooltip title="Choose a start date">
        <IconButton onClick={(e) => setAnchor(e.currentTarget)} aria-label="Choose a start date"
          sx={{ width: 46, border: 1, borderColor: "divider", borderRadius: "10px", color: custom ? "primary.main" : "#334155",
            bgcolor: custom ? "rgba(37,99,235,.12)" : "background.paper" }}>
          <Calendar size={18} />
        </IconButton>
      </Tooltip>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }}>
        <Box sx={{ p: 2.5 }}>
          <TextField key={days} type="date" size="small" label="Show usage since" defaultValue={iso(today - days + 1)} onChange={(e) => pick(e.target.value)}
            helperText="Up to 90 days back (UTC)" slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: iso(today - 89), max: iso(today) } }} />
        </Box>
      </Popover>
    </Stack>
  );
}

// ---- stat cards ----

const errorRate = (t: UsageTotals) => (t.total ? (t.errors / t.total) * 100 : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Percentage change, or undefined when there is nothing to compare with. */
function change(now: number, before: number): number | undefined {
  if (!before) return now ? undefined : 0;
  return Math.round(((now - before) / before) * 100);
}

function Stats({ usage: u, days }: { usage?: Usage; days: number }) {
  const p = u?.previous;
  const both = !!u?.total && !!p?.total; // rates and averages need calls in both periods
  const period = `previous ${days === 1 ? "day" : `${days} days`}`;
  return (
    <Box sx={{ display: "grid", gap: 1.75, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "repeat(3, 1fr)" },
      "@media (min-width: 1400px)": { gridTemplateColumns: "repeat(5, 1fr)" } }}>
      <Stat icon={<Send />} color="#2563eb" label="Requests" period={period}
        value={u && formatNumber(u.total)} delta={u && p && change(u.total, p.total)} />
      <Stat icon={<Search />} color="#6d28d9" label="Searches" period={period}
        value={u && formatNumber(u.search)} delta={u && p && change(u.search, p.search)} />
      <Stat icon={<BoxIcon />} color="#15803d" label="Extracts" period={period}
        value={u && formatNumber(u.extract)} delta={u && p && change(u.extract, p.extract)} />
      <Stat icon={<TriangleAlert />} color="#c2410c" label="Error rate" period={period} lowerIsBetter unit=" pts"
        value={u && (u.total ? `${round1(errorRate(u))}%` : "–")} delta={both ? round1(errorRate(u) - errorRate(p)) : undefined} />
      <Stat icon={<Timer />} color="#4338ca" label="Avg latency" period={period} lowerIsBetter
        value={u && (u.total ? formatDuration(u.avg_latency_ms) : "–")} delta={both ? change(u.avg_latency_ms, p.avg_latency_ms) : undefined} />
    </Box>
  );
}

function Stat({ icon, color, label, value, delta, period, unit = "%", lowerIsBetter = false }: {
  icon: ReactNode; color: string; label: string; period: string;
  /** undefined while loading */
  value?: string;
  /** undefined when the earlier period has nothing to compare with */
  delta?: number;
  unit?: string; lowerIsBetter?: boolean;
}) {
  const Arrow = !delta ? Minus : delta > 0 ? ArrowUp : ArrowDown;
  const deltaColor = !delta ? "text.secondary" : delta > 0 !== lowerIsBetter ? "#15803d" : "#b91c1c";
  return (
    <Card>
      <CardContent sx={{ p: 2, pb: "14px !important", display: "flex", gap: 1.75 }}>
        <Box sx={{ flexShrink: 0, width: 48, height: 48, borderRadius: "50%", bgcolor: `${color}1c`, color, display: "grid", placeItems: "center" }}>{icon}</Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: 14.5, color: "#334155", mt: 0.5 }}>{label}</Typography>
          {value === undefined ? <Skeleton width={90} height={64} /> : (
            <>
              <Stack direction="row" sx={{ alignItems: "baseline", justifyContent: "space-between", gap: 1 }}>
                <Typography sx={{ fontSize: 28, fontWeight: 700, letterSpacing: "-.02em", whiteSpace: "nowrap" }}>{value}</Typography>
                {delta !== undefined && (
                  <Stack direction="row" spacing={0.4} sx={{ alignItems: "center", color: deltaColor, fontSize: 14, fontWeight: 500, whiteSpace: "nowrap" }}>
                    <Arrow size={15} aria-label={!delta ? "no change" : delta > 0 ? "up" : "down"} />
                    <span>{Math.abs(delta).toLocaleString()}{unit}</span>
                  </Stack>
                )}
              </Stack>
              <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>{delta === undefined ? "no earlier data" : `vs ${period}`}</Typography>
            </>
          )}
        </Box>
      </CardContent>
    </Card>
  );
}

// ---- small pieces ----

function CardTitle({ icon, title, action }: { icon: ReactNode; title: string; action?: ReactNode }) {
  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", mb: 1.5 }}>
      <Box sx={{ width: 34, height: 34, borderRadius: "50%", bgcolor: "rgba(37,99,235,.08)", color: "primary.main", display: "grid", placeItems: "center" }}>{icon}</Box>
      <Typography variant="h6" component="h2" sx={{ flex: 1 }}>{title}</Typography>
      {action}
    </Stack>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <Stack direction="row" spacing={0.9} sx={{ alignItems: "center", ml: 1 }}>
      <Box sx={{ width: 11, height: 11, borderRadius: "50%", bgcolor: color }} />
      <Typography sx={{ fontSize: 14, color: "text.secondary" }}>{label}</Typography>
    </Stack>
  );
}
