import { Alert, Box, Button, Card, CardContent, CircularProgress, Stack, Typography } from "@mui/material";
import { useCallback, useEffect, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import { api, errorMessage, type RequestEvent, type RequestsPage } from "../api";
import { RequestsTable } from "./RequestsTable";

/** Every recorded API call, loaded a page at a time. */
export default function Requests() {
  const [requests, setRequests] = useState<RequestEvent[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (before: number | null) => {
    setLoading(true);
    setError("");
    try {
      const page = await api<RequestsPage>(`/api/requests${before ? `?before=${before}` : ""}`);
      setRequests((old) => (before ? [...old, ...page.requests] : page.requests));
      setNext(page.next);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(null); }, [load]);

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4">Requests</Typography>
        <Typography color="textSecondary">Every search and extract call made with your account, newest first.</Typography>
      </Box>
      {error && <Alert severity="error" action={<Button onClick={() => load(next)}>Retry</Button>}>{error}</Alert>}
      <Card>
        <CardContent sx={{ p: 2.5 }}>
          {requests.length > 0 && <RequestsTable requests={requests} />}
          {!loading && !error && requests.length === 0 && (
            <Typography color="textSecondary" sx={{ py: 4, textAlign: "center" }}>
              No requests yet. Try one in the <RouterLink to="/dashboard/playground">playground</RouterLink>.
            </Typography>
          )}
          <Box sx={{ textAlign: "center", mt: loading || next ? 2 : 0 }}>
            {loading ? <CircularProgress size={26} /> : next && <Button variant="outlined" onClick={() => load(next)}>Load more</Button>}
          </Box>
        </CardContent>
      </Card>
    </Stack>
  );
}
