import { Box, Button, Typography } from "@mui/material";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { brand } from "../brand";
import { actionGradient } from "../theme";

/** The docs card and live server status at the bottom of the sidebar. */
export function SidebarFooter() {
  return (
    <Box sx={{ px: 2, pb: 2.5, flexShrink: 0, textAlign: "center" }}>
      <Box sx={{ p: 2, borderRadius: "16px", bgcolor: "#f1f4ff", boxShadow: "0 2px 10px rgba(59,72,180,.08)" }}>
        <Box aria-hidden sx={{ fontSize: 42, lineHeight: 1.2 }}>🚀</Box>
        <Typography sx={{ fontWeight: 700, fontSize: 15, mt: 0.5 }}>Ready to build?</Typography>
        <Typography color="textSecondary" sx={{ fontSize: 13.5, mt: 0.5, mb: 1.5 }}>Explore our docs and start integrating today.</Typography>
        <Button href={brand.docsUrl} target="_blank" rel="noopener" variant="contained" fullWidth endIcon={<ArrowRight size={16} />}
          sx={{ background: actionGradient, borderRadius: "12px" }}>
          View Docs
        </Button>
      </Box>
      <Status />
    </Box>
  );
}

interface Health { ok: boolean; searxng: boolean; database?: boolean }

const checkEvery = 60_000;

/** Reports what GET /health says, rechecked every minute while the page is visible. */
function Status() {
  const [state, setState] = useState<{ label: string; color: string }>({ label: "Checking status…", color: "#94a3b8" });
  useEffect(() => {
    let live = true;
    const check = async () => {
      if (document.hidden) return;
      let next = { label: "Server unreachable", color: "#dc2626" };
      try {
        // Not api(): a 503 here still carries a body saying what is down.
        const h: Health = await (await fetch("/health", { signal: AbortSignal.timeout(10_000) })).json();
        if (h.ok) next = { label: "All Systems Online", color: "#10b981" };
        else next = { label: h.database === false ? "Database offline" : "Search offline", color: "#dc2626" };
      } catch { /* unreachable */ }
      if (live) setState(next);
    };
    check();
    const t = setInterval(check, checkEvery);
    document.addEventListener("visibilitychange", check);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return (
    <Box role="status" sx={{ display: "inline-flex", alignItems: "center", gap: 1, mt: 2, px: 1.5, py: 0.6, borderRadius: 99, bgcolor: "#f1f4f9",
      fontSize: 13, color: "text.secondary" }}>
      <Box sx={{ width: 9, height: 9, borderRadius: "50%", bgcolor: state.color }} />
      {state.label}
    </Box>
  );
}
