import { Box, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip } from "@mui/material";
import type { RequestEvent } from "../api";
import { formatDuration, timeAgo } from "../format";

/** API calls, newest first. Used on the overview and the requests page. */
export function RequestsTable({ requests }: { requests: RequestEvent[] }) {
  return (
    <TableContainer>
      <Table sx={{ "& td, & th": { py: 1.1, px: 1.75, fontSize: 14, whiteSpace: "nowrap", borderColor: "#eaeff7" },
        "& th": { bgcolor: "#f5f7fc", color: "text.secondary", fontWeight: 500 } }}>
        <TableHead>
          <TableRow>
            <TableCell>Endpoint</TableCell><TableCell>Status</TableCell><TableCell>Latency</TableCell>
            <TableCell>Source</TableCell><TableCell>When</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {requests.map((r) => (
            <TableRow key={r.id}>
              <TableCell>/{r.endpoint}</TableCell>
              <TableCell><Status code={r.status} /></TableCell>
              <TableCell>{formatDuration(r.duration_ms)}</TableCell>
              <TableCell sx={{ maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis" }}>{r.key_name ?? "Playground"}</TableCell>
              <TableCell>
                <Tooltip title={new Date(r.created_at).toLocaleString()}><span>{timeAgo(r.created_at)}</span></Tooltip>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function Status({ code }: { code: number }) {
  const [color, bg, border] = code < 400 ? ["#15803d", "#dcfce7", "#bbf7d0"]
    : code === 429 ? ["#92400e", "#fef3c7", "#fde68a"] : ["#b91c1c", "#fee2e2", "#fecaca"];
  return (
    <Box component="span" sx={{ display: "inline-block", px: 1.25, py: 0.2, borderRadius: 99, fontSize: 13, fontWeight: 600,
      color, bgcolor: bg, border: `1px solid ${border}` }}>{code}</Box>
  );
}
