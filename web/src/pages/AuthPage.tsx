import { Alert, Box, Button, Card, CardContent, IconButton, InputAdornment, Link, Stack, TextField, Typography } from "@mui/material";
import { Eye, EyeOff, Lock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link as RouterLink, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { errorMessage } from "../api";
import { useAuth } from "../auth";
import { Logo } from "../components/Logo";
import { heroBackground } from "../theme";

/** Sign-in and sign-up share one layout; mode picks the fields and action. */
export default function AuthPage({ mode }: { mode: "signin" | "signup" }) {
  const { user, config, signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={next} replace />;

  const signup = mode === "signup";
  const accountsOff = config && !config.accounts;
  const signupClosed = signup && config && config.accounts && !config.signup_enabled;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (signup) await signUp(name, email, password);
      else await signIn(email, password);
      navigate(next, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: "100vh", display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
      <Box sx={{ display: "flex", flexDirection: "column", p: { xs: 3, md: 6 } }}>
        <Logo />
        <Box sx={{ flex: 1, display: "grid", placeItems: "center", py: 6 }}>
          <Card sx={{ width: "100%", maxWidth: 420, borderWidth: { xs: 0, sm: 1 } }}>
            <CardContent sx={{ p: { xs: 1, sm: 4 } }}>
              <Typography variant="h4" sx={{ mb: 1 }}>{signup ? "Create your account" : "Welcome back"}</Typography>
              <Typography color="text.secondary" sx={{ mb: 3 }}>
                {signup ? "Get an API key and start searching in a minute." : "Sign in to manage your API keys and usage."}
              </Typography>

              {accountsOff && (
                <Alert severity="info" sx={{ mb: 2 }}>
                  Accounts are turned off on this server (no database configured). Use a key from <code>API_KEYS</code>.
                </Alert>
              )}
              {signupClosed && (
                <Alert severity="info" sx={{ mb: 2 }}>
                  Sign-up is closed on this server. Ask an administrator to create your account, or{" "}
                  <Link component={RouterLink} to="/signin">sign in</Link>.
                </Alert>
              )}
              {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

              <Stack component="form" onSubmit={submit} spacing={2}>
                {signup && (
                  <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" fullWidth />
                )}
                <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email" required fullWidth autoFocus />
                <TextField label="Password" type={show ? "text" : "password"} value={password}
                  onChange={(e) => setPassword(e.target.value)} required fullWidth
                  autoComplete={signup ? "new-password" : "current-password"}
                  helperText={signup ? "At least 8 characters" : undefined}
                  slotProps={{
                    htmlInput: { minLength: signup ? 8 : undefined, maxLength: 72 },
                    input: {
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton onClick={() => setShow(!show)} edge="end" aria-label={show ? "Hide password" : "Show password"}>
                            {show ? <EyeOff size={18} /> : <Eye size={18} />}
                          </IconButton>
                        </InputAdornment>
                      ),
                    },
                  }} />
                <Button type="submit" variant="contained" size="large" disabled={busy || accountsOff || signupClosed}>
                  {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}
                </Button>
              </Stack>

              <Typography color="text.secondary" sx={{ mt: 3, textAlign: "center", fontSize: 14 }}>
                {signup ? "Already have an account? " : "New here? "}
                <Link component={RouterLink} to={(signup ? "/signin" : "/signup") + (next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : "")}>
                  {signup ? "Sign in" : "Create an account"}
                </Link>
              </Typography>
            </CardContent>
          </Card>
        </Box>
      </Box>

      <Box sx={{ display: { xs: "none", md: "flex" }, background: heroBackground, color: "#fff", p: 8, flexDirection: "column", justifyContent: "center" }}>
        <Lock size={32} color="#67e8f9" />
        <Typography variant="h3" sx={{ mt: 3, mb: 2, maxWidth: 460 }}>Your search API, on your own servers.</Typography>
        <Typography sx={{ color: "rgba(255,255,255,.7)", fontSize: 18, maxWidth: 460, lineHeight: 1.6 }}>
          Create API keys for your agents, watch usage in real time and try queries in the playground.
        </Typography>
      </Box>
    </Box>
  );
}

/** Only allow redirects to paths in this app, never to another site. */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}
