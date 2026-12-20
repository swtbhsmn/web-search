import {
  AppBar, Avatar, Box, Divider, Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText,
  Menu, MenuItem, Toolbar, Typography, useMediaQuery, useTheme,
} from "@mui/material";
import { BookOpen, ExternalLink, FlaskConical, KeyRound, LayoutDashboard, LogOut, Menu as MenuIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { brand } from "../brand";
import { Logo } from "../components/Logo";
import { initials } from "../format";

const drawerWidth = 248;

const nav: { to: string; label: string; icon: ReactNode; end?: boolean }[] = [
  { to: "/dashboard", label: "Overview", icon: <LayoutDashboard size={19} />, end: true },
  { to: "/dashboard/keys", label: "API keys", icon: <KeyRound size={19} /> },
  { to: "/dashboard/playground", label: "Playground", icon: <FlaskConical size={19} /> },
];

export default function DashboardLayout() {
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up("md"));
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const title = [...nav].reverse().find((n) => pathname.startsWith(n.to))?.label ?? "Dashboard";

  const drawer = (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <Box sx={{ px: 2.5, py: 2.2 }}><Logo to="/" /></Box>
      <Divider />
      <List sx={{ px: 1.5, py: 2, flex: 1 }}>
        {nav.map((n) => (
          <ListItemButton key={n.to} component={NavLink} to={n.to} end={n.end} onClick={() => setOpen(false)}
            sx={{ borderRadius: 2, mb: 0.5, color: "text.secondary",
              "&.active": { bgcolor: "rgba(79,70,229,.08)", color: "primary.main", "& .MuiListItemIcon-root": { color: "primary.main" } } }}>
            <ListItemIcon sx={{ minWidth: 36, color: "inherit" }}>{n.icon}</ListItemIcon>
            <ListItemText primary={n.label} slotProps={{ primary: { sx: { fontWeight: 600, fontSize: 15 } } }} />
          </ListItemButton>
        ))}
        <ListItemButton component="a" href={brand.docsUrl} target="_blank" rel="noopener"
          sx={{ borderRadius: 2, color: "text.secondary" }}>
          <ListItemIcon sx={{ minWidth: 36, color: "inherit" }}><BookOpen size={19} /></ListItemIcon>
          <ListItemText primary="API reference" slotProps={{ primary: { sx: { fontWeight: 600, fontSize: 15 } } }} />
          <ExternalLink size={14} />
        </ListItemButton>
      </List>
    </Box>
  );

  return (
    <Box sx={{ display: "flex", minHeight: "100vh" }}>
      <Drawer variant={desktop ? "permanent" : "temporary"} open={desktop || open} onClose={() => setOpen(false)}
        sx={{ width: { md: drawerWidth }, flexShrink: 0, "& .MuiDrawer-paper": { width: drawerWidth, boxSizing: "border-box", borderColor: "divider" } }}>
        {drawer}
      </Drawer>

      <Box sx={{ flex: 1, minWidth: 0 }}>
        <AppBar position="sticky" color="inherit" elevation={0}
          sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "rgba(255,255,255,.85)", backdropFilter: "blur(8px)" }}>
          <Toolbar>
            {!desktop && (
              <IconButton edge="start" onClick={() => setOpen(true)} sx={{ mr: 1 }} aria-label="Open menu"><MenuIcon size={20} /></IconButton>
            )}
            <Typography variant="h6" sx={{ flex: 1 }}>{title}</Typography>
            <UserMenu />
          </Toolbar>
        </AppBar>
        <Box component="main" sx={{ p: { xs: 2, md: 4 }, maxWidth: 1280 }}>
          <Outlet />
        </Box>
      </Box>
    </Box>
  );
}

function UserMenu() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!user) return null;

  const doSignOut = async () => {
    setAnchor(null);
    // Leave the dashboard first: once signed out, its guard would send us to /signin.
    navigate("/", { replace: true });
    await signOut();
  };

  return (
    <>
      <IconButton onClick={(e) => setAnchor(e.currentTarget)} aria-label="Account menu">
        <Avatar sx={{ width: 34, height: 34, fontSize: 14, fontWeight: 700, bgcolor: "primary.main" }}>
          {initials(user.name, user.email)}
        </Avatar>
      </IconButton>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }}>
        <Box sx={{ px: 2, py: 1.2, minWidth: 220 }}>
          <Typography sx={{ fontWeight: 600 }}>{user.name || "Your account"}</Typography>
          <Typography color="text.secondary" sx={{ fontSize: 14 }}>{user.email}</Typography>
        </Box>
        <Divider />
        <MenuItem onClick={doSignOut} sx={{ gap: 1.5, mt: 0.5 }}>
          <LogOut size={17} /> Sign out
        </MenuItem>
      </Menu>
    </>
  );
}
