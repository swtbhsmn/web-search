import {
  Alert, Box, Button, Card, CardContent, Chip, Grid, Skeleton, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from "@mui/material";
import { Activity, AlertTriangle, ArrowRight, Clock, FileText, Search } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link as RouterLink } from "react-router-dom";
import { api, errorMessage, type ApiKey, type Usage } from "../api";
import { useAuth } from "../auth";
import { CodeBlock } from "../components/CodeBlock";
import { apiSnippets } from "../components/snippets";
import { formatNumber, timeAgo } from "../format";

export default function Overview() {
  const { user } = useAuth();
  const [days, setDays] = useState(30);
  const [usage, setUsage] = useState<Usage>();
  const [keys, setKeys] = useState<ApiKey[]>();
  const [error, setError] = useState("");

  useEffect(() => {
    setUsage(undefined);
    api<Usage>(`/api/usage?days=${days}`).then(setUsage).catch((e) => setError(errorMessage(e)));
  }, [days]);
  useEffect(() => {
    api<{ keys: ApiKey[] }>("/api/keys").then((r) => setKeys(r.keys)).catch(() => setKeys([]));
  }, []);

  const errorRate = usage && usage.total ? Math.round((usage.errors / usage.total) * 1000) / 10 : 0;

  return (
    <Stack spacing={3}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "center" } }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h4">Welcome{user?.name ? `, ${user.name.split(" ")[0]}` : ""}</Typography>
          <Typography color="text.secondary">Your API usage at a glance.</Typography>
        </Box>
        <ToggleButtonGroup size="small" exclusive value={days} onChange={(_, v) => v && setDays(v)}>
          {[7, 30, 90].map((d) => <ToggleButton key={d} value={d} sx={{ px: 2 }}>{d} days</ToggleButton>)}
        </ToggleButtonGroup>
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}

      {keys && keys.length === 0 && (
        <Alert severity="info" action={<Button component={RouterLink} to="/dashboard/keys" endIcon={<ArrowRight size={16} />}>Create key</Button>}>
          Create your first API key to call the API from your code. You can try queries right away in the playground.
        </Alert>
      )}

      <Grid container spacing={2}>
        <Stat icon={<Activity size={18} />} label="Requests" value={usage && formatNumber(usage.total)} />
        <Stat icon={<Search size={18} />} label="Searches" value={usage && formatNumber(usage.search)} />
        <Stat icon={<FileText size={18} />} label="Extracts" value={usage && formatNumber(usage.extract)} />
        <Stat icon={<AlertTriangle size={18} />} label="Error rate" value={usage && `${errorRate}%`} />
        <Stat icon={<Clock size={18} />} label="Avg latency" value={usage && (usage.total ? `${(usage.avg_latency_ms / 1000).toFixed(2)} s` : "–")} />
      </Grid>

      <Card>
        <CardContent sx={{ p: 3 }}>
          <Stack direction="row" sx={{ alignItems: "center", mb: 2 }}>
            <Typography variant="h6" sx={{ flex: 1 }}>Requests per day</Typography>
            <Legend color="primary.main" label="Search" />
            <Legend color="secondary.main" label="Extract" />
          </Stack>
          {usage ? <DailyChart daily={usage.daily} /> : <Skeleton variant="rounded" height={180} />}
        </CardContent>
      </Card>

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, lg: 7 }}>
          <Card sx={{ height: "100%" }}>
            <CardContent sx={{ p: 3, pb: "8px !important" }}>
              <Typography variant="h6" sx={{ mb: 1 }}>Recent requests</Typography>
              {usage && usage.recent.length === 0 ? (
                <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>
                  No requests yet. Try one in the <RouterLink to="/dashboard/playground">playground</RouterLink>.
                </Typography>
              ) : (
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Endpoint</TableCell><TableCell>Status</TableCell>
                        <TableCell>Latency</TableCell><TableCell>Source</TableCell><TableCell align="right">When</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {(usage?.recent ?? []).map((e, i) => (
                        <TableRow key={i}>
                          <TableCell sx={{ fontFamily: "monospace" }}>/{e.endpoint}</TableCell>
                          <TableCell>
                            <Chip size="small" label={e.status} variant="outlined"
                              color={e.status < 400 ? "success" : e.status === 429 ? "warning" : "error"} />
                          </TableCell>
                          <TableCell>{(e.duration_ms / 1000).toFixed(2)} s</TableCell>
                          <TableCell>{e.key_name ?? <Typography component="span" color="text.secondary" sx={{ fontSize: "inherit" }}>Playground</Typography>}</TableCell>
                          <TableCell align="right" sx={{ color: "text.secondary", whiteSpace: "nowrap" }}>{timeAgo(e.created_at)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, lg: 5 }}>
          <Card sx={{ height: "100%" }}>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="h6" sx={{ mb: 0.5 }}>Quick start</Typography>
              <Typography color="text.secondary" sx={{ mb: 2, fontSize: 14 }}>
                Replace <code>YOUR_API_KEY</code> with a key from the <RouterLink to="/dashboard/keys">API keys</RouterLink> page.
              </Typography>
              <CodeBlock snippets={apiSnippets(window.location.origin, "YOUR_API_KEY", { query: "who won the last world cup?", include_answer: true })} maxHeight={260} />
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Stack>
  );
}

function Stat({ icon, label, value }: { icon: ReactNode; label: string; value?: string }) {
  return (
    <Grid size={{ xs: 6, sm: 4, md: 12 / 5 }}>
      <Card>
        <CardContent sx={{ p: 2.5, pb: "20px !important" }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", color: "text.secondary", mb: 1 }}>
            {icon}<Typography sx={{ fontSize: 14, fontWeight: 500 }}>{label}</Typography>
          </Stack>
          {value === undefined ? <Skeleton width={70} height={38} /> : <Typography sx={{ fontSize: 28, fontWeight: 800 }}>{value}</Typography>}
        </CardContent>
      </Card>
    </Grid>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <Stack direction="row" spacing={0.8} sx={{ alignItems: "center", ml: 2 }}>
      <Box sx={{ width: 10, height: 10, borderRadius: "3px", bgcolor: color }} />
      <Typography sx={{ fontSize: 13, color: "text.secondary" }}>{label}</Typography>
    </Stack>
  );
}

/** A stacked bar per day: search at the bottom, extract on top. */
function DailyChart({ daily }: { daily: Usage["daily"] }) {
  const max = Math.max(1, ...daily.map((d) => d.search + d.extract));
  const labelEvery = Math.ceil(daily.length / 8);
  return (
    <Box>
      <Stack direction="row" spacing={daily.length > 40 ? 0.25 : 0.75} sx={{ alignItems: "flex-end", height: 180 }}>
        {daily.map((d) => (
          <Tooltip key={d.day} title={`${d.day}: ${d.search} search, ${d.extract} extract`} arrow>
            <Box sx={{ flex: 1, height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", cursor: "default",
              "&:hover > div": { opacity: 0.8 } }}>
              <Box sx={{ height: `${(d.extract / max) * 100}%`, bgcolor: "secondary.main", borderRadius: "3px 3px 0 0" }} />
              <Box sx={{ height: `${(d.search / max) * 100}%`, bgcolor: "primary.main",
                borderRadius: d.extract ? 0 : "3px 3px 0 0", minHeight: d.search + d.extract === 0 ? 2 : 0,
                ...(d.search + d.extract === 0 && { bgcolor: "divider" }) }} />
            </Box>
          </Tooltip>
        ))}
      </Stack>
      <Stack direction="row" spacing={daily.length > 40 ? 0.25 : 0.75} sx={{ mt: 1 }}>
        {daily.map((d, i) => (
          <Typography key={d.day} sx={{ flex: 1, fontSize: 11, color: "text.secondary", textAlign: "center", whiteSpace: "nowrap", overflow: "visible" }}>
            {i % labelEvery === 0 ? d.day.slice(5) : ""}
          </Typography>
        ))}
      </Stack>
    </Box>
  );
}
