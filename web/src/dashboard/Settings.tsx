import { Alert, Box, Button, Card, CardContent, Stack, TextField, Typography } from "@mui/material";
import { useState, type FormEvent, type ReactNode } from "react";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";

export default function Settings() {
  const { user, updateName } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");

  return (
    <Stack spacing={3} sx={{ maxWidth: 640 }}>
      <Box>
        <Typography variant="h4">Settings</Typography>
        <Typography color="textSecondary">Your profile and password.</Typography>
      </Box>
      <FormCard title="Profile" submit="Save" done="Your name was saved." disabled={name.trim() === (user?.name ?? "")}
        onSubmit={() => updateName(name)}>
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" slotProps={{ htmlInput: { maxLength: 100 } }} />
        <TextField label="Email" value={user?.email ?? ""} disabled helperText="The email address can't be changed." />
      </FormCard>
      <FormCard title="Password" submit="Change password" done="Password changed. Other browsers were signed out." disabled={!current || !next}
        onSubmit={async () => {
          await api("/api/auth/password", "POST", { current_password: current, new_password: next });
          setCurrent("");
          setNext("");
        }}>
        <TextField label="Current password" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        <TextField label="New password" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password"
          helperText="8 to 72 characters. API keys keep working." slotProps={{ htmlInput: { minLength: 8, maxLength: 72 } }} />
      </FormCard>
    </Stack>
  );
}

/** A card with fields, one submit button, and the result of the last submit. */
function FormCard({ title, submit, done, disabled, onSubmit, children }: {
  title: string; submit: string; done: string; disabled: boolean; onSubmit: () => Promise<void>; children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string }>();
  const run = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResult(undefined);
    try {
      await onSubmit();
      setResult({ ok: true, text: done });
    } catch (err) {
      setResult({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card component="form" onSubmit={run}>
      <CardContent sx={{ p: 3 }}>
        <Stack spacing={2.5}>
          <Typography variant="h6">{title}</Typography>
          {result && <Alert severity={result.ok ? "success" : "error"}>{result.text}</Alert>}
          {children}
          <Box><Button type="submit" variant="contained" disabled={busy || disabled}>{submit}</Button></Box>
        </Stack>
      </CardContent>
    </Card>
  );
}
