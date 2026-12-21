import { Box, Stack, Tooltip, Typography, useMediaQuery, useTheme } from "@mui/material";
import type { CSSProperties } from "react";
import type { Usage } from "../api";
import { formatDay } from "../format";

/** Checked for colour-blind separation and contrast on white. */
export const seriesColor = { search: "#2563eb", extract: "#9b7bf7" };

const visuallyHidden: CSSProperties = {
  position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap",
};

const plotHeight = 180;
const axisWidth = 40;

/** Whole-number gridlines from 0 to at least max, about four steps. */
function ticks(max: number): number[] {
  const rough = Math.max(1, max / 4);
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow);
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, i) => i * step);
}

/** Searches and extracts side by side for each day. */
export function DailyChart({ daily }: { daily: Usage["daily"] }) {
  const narrow = useMediaQuery(useTheme().breakpoints.down("sm"));
  const grid = ticks(Math.max(...daily.map((d) => Math.max(d.search, d.extract))));
  const top = grid[grid.length - 1];
  const labelEvery = Math.ceil(daily.length / (narrow ? 4 : 10));
  const gap = daily.length > 40 ? "1px" : "2px";

  const bar = (value: number, color: string) => (
    <Box sx={{ flex: "0 1 38%", maxWidth: 24, height: `${(value / top) * 100}%`, minHeight: value ? 3 : 0, bgcolor: color, borderRadius: "4px 4px 0 0" }} />
  );

  return (
    <Box>
      <Box aria-hidden sx={{ position: "relative", ml: `${axisWidth}px`, height: plotHeight, mt: 1, mb: 4 }}>
        {grid.map((t) => (
          <Box key={t} sx={{ position: "absolute", left: 0, right: 0, bottom: `${(t / top) * 100}%`, borderBottom: 1,
            borderColor: t === 0 ? "#cbd5e1" : "#eef2f8" }}>
            <Typography sx={{ position: "absolute", right: "100%", pr: 1.5, transform: "translateY(-50%)", fontSize: 12.5, color: "text.secondary" }}>
              {t.toLocaleString()}
            </Typography>
          </Box>
        ))}
        <Stack direction="row" sx={{ position: "absolute", inset: 0 }}>
          {daily.map((d, i) => (
            <Tooltip key={d.day} arrow placement="top" title={
              <>
                <b>{formatDay(d.day)}</b>
                <TooltipRow color={seriesColor.search} label="Search" value={d.search} />
                <TooltipRow color={seriesColor.extract} label="Extract" value={d.extract} />
              </>
            }>
              {/* The whole column is the hover target, so quiet days can be read too. */}
              <Box sx={{ position: "relative", flex: 1, minWidth: 0, display: "flex", gap,
                alignItems: "flex-end", justifyContent: "center", "&:hover": { bgcolor: "rgba(37,99,235,.05)" } }}>
                {bar(d.search, seriesColor.search)}
                {bar(d.extract, seriesColor.extract)}
                {(daily.length - 1 - i) % labelEvery === 0 && (
                  <Typography sx={{ position: "absolute", top: "100%", mt: 1, left: "50%", fontSize: 12.5, color: "text.secondary", whiteSpace: "nowrap",
                    // The last label would overflow the card on dense charts.
                    transform: i === daily.length - 1 && daily.length > 14 ? "translateX(-75%)" : "translateX(-50%)" }}>
                    {formatDay(d.day)}
                  </Typography>
                )}
              </Box>
            </Tooltip>
          ))}
        </Stack>
      </Box>

      {/* The same numbers for screen readers. */}
      <Box sx={{ position: "relative" }}>
        <table style={visuallyHidden}>
          <caption>Requests per day (UTC)</caption>
          <thead><tr><th>Day</th><th>Search</th><th>Extract</th></tr></thead>
          <tbody>{daily.map((d) => <tr key={d.day}><td>{d.day}</td><td>{d.search}</td><td>{d.extract}</td></tr>)}</tbody>
        </table>
      </Box>
    </Box>
  );
}

function TooltipRow({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
      <Box sx={{ width: 8, height: 8, borderRadius: "2px", bgcolor: color }} /><span>{label}: {value.toLocaleString()}</span>
    </Stack>
  );
}
