import { Box, Typography } from "@mui/material";
import { Search } from "lucide-react";
import { Link as RouterLink } from "react-router-dom";
import { brand } from "../brand";

export function Logo({ dark = false, to = "/" }: { dark?: boolean; to?: string }) {
  return (
    <Box component={RouterLink} to={to}
      sx={{ display: "inline-flex", alignItems: "center", gap: 1, textDecoration: "none", color: dark ? "#fff" : "text.primary" }}>
      <Box component="span" sx={{ display: "grid", color: dark ? "#60a5fa" : "primary.main" }}>
        <Search size={26} strokeWidth={2.75} />
      </Box>
      <Typography component="span" sx={{ fontWeight: 800, fontSize: 19, letterSpacing: "-0.02em" }}>
        {brand.name}
      </Typography>
    </Box>
  );
}
