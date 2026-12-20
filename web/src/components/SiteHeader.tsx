import { Box, Button, Container, Stack } from "@mui/material";
import { ArrowRight } from "lucide-react";
import { Link as RouterLink } from "react-router-dom";
import { useAuth } from "../auth";
import { brand } from "../brand";
import { Logo } from "./Logo";

const navLink = {
  color: "text.primary", textDecoration: "none", fontSize: 15, fontWeight: 500, py: 0.75,
  display: "inline-flex", alignItems: "center", gap: 0.5, borderBottom: "2px solid transparent",
  "&:hover": { color: "primary.main" },
} as const;

const activeLink = { ...navLink, color: "primary.main", borderBottomColor: "primary.main" } as const;

/** The public site's sticky top bar, shared by the landing page and the docs. */
export function SiteHeader({ active }: { active: "home" | "docs" }) {
  const { user } = useAuth();
  return (
    <Box sx={{ bgcolor: "rgba(255,255,255,.85)", backdropFilter: "blur(8px)", borderBottom: 1, borderColor: "divider",
      position: "sticky", top: 0, zIndex: 10 }}>
      <Container maxWidth="lg">
        <Stack direction="row" sx={{ alignItems: "center", py: 1.75 }}>
          <Logo />
          <Stack direction="row" spacing={4} sx={{ ml: 9, display: { xs: "none", md: "flex" } }}>
            <Box component={RouterLink} to="/" sx={active === "home" ? activeLink : navLink}>Home</Box>
            <Box component={RouterLink} to={brand.docsUrl} sx={active === "docs" ? activeLink : navLink}>Docs</Box>
            <Box component={RouterLink} to="/#pricing" sx={navLink}>Pricing</Box>
          </Stack>
          <Box sx={{ flex: 1 }} />
          <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
            {!user && (
              <Box component={RouterLink} to="/signin" sx={{ ...navLink, display: { xs: "none", sm: "inline-flex" } }}>Sign in</Box>
            )}
            <Button component={RouterLink} to={user ? "/dashboard" : "/signup"} variant="contained" endIcon={<ArrowRight size={16} />}
              sx={{ borderRadius: 99, px: 2.25, bgcolor: "#2563eb", "&:hover": { bgcolor: "#1d4ed8" } }}>
              {user ? "Dashboard" : "Get API Key"}
            </Button>
          </Stack>
        </Stack>
      </Container>
    </Box>
  );
}
