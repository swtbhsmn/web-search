import { Box, CircularProgress, CssBaseline, ThemeProvider } from "@mui/material";
import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth";
import { RequireAuth } from "./components/RequireAuth";
import Landing from "./pages/Landing";
import NotFound from "./pages/NotFound";
import { theme } from "./theme";

// The landing page loads first; the rest is fetched when first visited.
const AuthPage = lazy(() => import("./pages/AuthPage"));
const DashboardLayout = lazy(() => import("./dashboard/DashboardLayout"));
const Overview = lazy(() => import("./dashboard/Overview"));
const ApiKeys = lazy(() => import("./dashboard/ApiKeys"));
const Requests = lazy(() => import("./dashboard/Requests"));
const Settings = lazy(() => import("./dashboard/Settings"));
const Playground = lazy(() => import("./dashboard/Playground"));
const Docs = lazy(() => import("./pages/Docs"));

const loading = (
  <Box sx={{ display: "grid", placeItems: "center", minHeight: "60vh" }}><CircularProgress /></Box>
);

export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={loading}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/docs" element={<Docs />} />
            <Route path="/signin" element={<AuthPage mode="signin" />} />
            <Route path="/signup" element={<AuthPage mode="signup" />} />
            <Route path="/dashboard" element={<RequireAuth><DashboardLayout /></RequireAuth>}>
              <Route index element={<Suspense fallback={loading}><Overview /></Suspense>} />
              <Route path="keys" element={<Suspense fallback={loading}><ApiKeys /></Suspense>} />
              <Route path="requests" element={<Suspense fallback={loading}><Requests /></Suspense>} />
              <Route path="settings" element={<Suspense fallback={loading}><Settings /></Suspense>} />
              <Route path="playground" element={<Suspense fallback={loading}><Playground /></Suspense>} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
