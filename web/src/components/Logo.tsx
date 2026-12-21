import { Box, Typography } from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import { brand } from "../brand";

/** The paper plane; public/favicon.svg draws the same shape. */
function Plane({ dark }: { dark: boolean }) {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M30 3 2 13.5l7.5 4z" fill={dark ? "#93c5fd" : "#3b8bff"} />
      <path d="M30 3 9.5 17.5 11 27l4.8-5.6z" fill={dark ? "#3b82f6" : "#1d4ed8"} />
      <path d="M30 3 13.8 19.6 24.5 28z" fill={dark ? "#60a5fa" : "#2563eb"} />
    </svg>
  );
}

export function Logo({ dark = false, to = "/" }: { dark?: boolean; to?: string }) {
  return (
    <Box component={RouterLink} to={to}
      sx={{ display: "inline-flex", alignItems: "center", gap: 1, textDecoration: "none", color: dark ? "#fff" : "text.primary" }}>
      <Plane dark={dark} />
      <Typography component="span" sx={{ fontWeight: 800, fontSize: 20, letterSpacing: "-0.02em" }}>
        {brand.name}
      </Typography>
    </Box>
  );
}
