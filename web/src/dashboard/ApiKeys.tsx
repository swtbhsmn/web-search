import {
  Alert, Box, Button, Card, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Skeleton, Stack,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography,
} from "@mui/material";
import { KeyRound, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api, errorMessage, type ApiKey } from "../api";
import { CopyButton } from "../components/CopyButton";
import { formatDate, timeAgo } from "../format";
import { mono } from "../theme";

export default function ApiKeys() {
  const [keys, setKeys] = useState<ApiKey[]>();
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);

  const load = () => api<{ keys: ApiKey[] }>("/api/keys").then((r) => setKeys(r.keys)).catch((e) => setError(errorMessage(e)));
  useEffect(() => { load(); }, []);

  const revoke = async () => {
    if (!revoking) return;
    try {
      await api(`/api/keys/${revoking.id}`, "DELETE");
      setKeys((ks) => ks?.filter((k) => k.id !== revoking.id));
    } catch (e) {
      setError(errorMessage(e));
    }
    setRevoking(null);
  };

  return (
    <Stack spacing={3}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "center" } }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h4">API keys</Typography>
          <Typography color="text.secondary">
            Send a key as <code>Authorization: Bearer &lt;key&gt;</code>. Keep keys secret: anyone with a key can use your quota.
          </Typography>
        </Box>
        <Button variant="contained" startIcon={<Plus size={18} />} onClick={() => setCreating(true)}>Create key</Button>
      </Stack>

      {error && <Alert severity="error" onClose={() => setError("")}>{error}</Alert>}

      <Card>
        {keys === undefined ? (
          <Box sx={{ p: 3 }}><Skeleton height={40} /><Skeleton height={40} /></Box>
        ) : keys.length === 0 ? (
          <Stack spacing={1.5} sx={{ alignItems: "center", py: 8, px: 3, textAlign: "center" }}>
            <Box sx={{ width: 52, height: 52, borderRadius: "50%", bgcolor: "rgba(79,70,229,.08)", color: "primary.main", display: "grid", placeItems: "center" }}>
              <KeyRound size={24} />
            </Box>
            <Typography variant="h6">No API keys yet</Typography>
            <Typography color="text.secondary">Create a key to call the API from your agent or app.</Typography>
            <Button variant="outlined" startIcon={<Plus size={18} />} onClick={() => setCreating(true)}>Create your first key</Button>
          </Stack>
        ) : (
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell><TableCell>Key</TableCell><TableCell>Created</TableCell>
                  <TableCell>Last used</TableCell><TableCell align="right" />
                </TableRow>
              </TableHead>
              <TableBody>
                {keys.map((k) => (
                  <TableRow key={k.id} hover>
                    <TableCell sx={{ fontWeight: 600 }}>{k.name}</TableCell>
                    <TableCell sx={{ fontFamily: mono, color: "text.secondary" }}>{k.prefix}••••••••</TableCell>
                    <TableCell>{formatDate(k.created_at)}</TableCell>
                    <TableCell sx={{ color: k.last_used_at ? "text.primary" : "text.secondary" }}>{timeAgo(k.last_used_at)}</TableCell>
                    <TableCell align="right">
                      <Tooltip title="Revoke key">
                        <IconButton onClick={() => setRevoking(k)} aria-label={`Revoke ${k.name}`} sx={{ "&:hover": { color: "error.main" } }}>
                          <Trash2 size={18} />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      <CreateKeyDialog open={creating} onClose={() => setCreating(false)} onCreated={(k) => setKeys((ks) => [k, ...(ks ?? [])])} />

      <Dialog open={!!revoking} onClose={() => setRevoking(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Revoke “{revoking?.name}”?</DialogTitle>
        <DialogContent>
          <Typography color="text.secondary">
            Requests using this key will fail immediately. This cannot be undone.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setRevoking(null)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={revoke}>Revoke key</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

function CreateKeyDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (k: ApiKey) => void }) {
  const [name, setName] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const close = () => {
    onClose();
    // Reset after the closing animation, so the secret is never shown again.
    setTimeout(() => { setName(""); setSecret(""); setError(""); }, 200);
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ key: ApiKey; secret: string }>("/api/keys", "POST", { name });
      setSecret(r.secret);
      onCreated(r.key);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={secret ? undefined : close} maxWidth="sm" fullWidth>
      {secret ? (
        <>
          <DialogTitle>Your new API key</DialogTitle>
          <DialogContent>
            <Alert severity="warning" icon={<TriangleAlert size={20} />} sx={{ mb: 2 }}>
              Copy this key now. For your security it is not stored and will not be shown again.
            </Alert>
            <Stack direction="row" sx={{ alignItems: "center", bgcolor: "#0d1324", borderRadius: 2, pl: 2, pr: 1, py: 1 }}>
              <Typography sx={{ fontFamily: mono, fontSize: 14, color: "#e2e8f0", flex: 1, wordBreak: "break-all" }}>{secret}</Typography>
              <CopyButton text={secret} light size={18} />
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button variant="contained" onClick={close}>I've copied it</Button>
          </DialogActions>
        </>
      ) : (
        <Box component="form" onSubmit={create}>
          <DialogTitle>Create API key</DialogTitle>
          <DialogContent>
            <Typography color="text.secondary" sx={{ mb: 2 }}>Give the key a name so you can recognise it later, such as the app or agent that uses it.</Typography>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            <TextField label="Key name" placeholder="e.g. research-agent" value={name} onChange={(e) => setName(e.target.value)}
              fullWidth autoFocus slotProps={{ htmlInput: { maxLength: 64 } }} />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={close}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={busy}>{busy ? "Creating…" : "Create key"}</Button>
          </DialogActions>
        </Box>
      )}
    </Dialog>
  );
}
