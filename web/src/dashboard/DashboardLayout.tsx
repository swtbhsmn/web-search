import {
  AppBar, Avatar, Box, ButtonBase, Divider, Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText,
  Menu, MenuItem, Toolbar, Typography, useMediaQuery, useTheme,
} from "@mui/material";
import { BookOpen, ChevronDown, KeyRound, LayoutGrid, LogOut, Menu as MenuIcon, Play, Settings } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link as RouterLink, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { brand } from "../brand";
import { Logo } from "../components/Logo";
import { initials } from "../format";
import { SidebarFooter } from "./SidebarFooter";

const drawerWidth = 248;

const nav: { to: string; label: string; icon: ReactNode; end?: boolean; newTab?: boolean }[] = [
  { to: "/dashboard", label: "Overview", icon: <LayoutGrid size={20} />, end: true },
  { to: "/dashboard/keys", label: "API Keys", icon: <KeyRound size={20} /> },
  { to: "/dashboard/playground", label: "Playground", icon: <Play size={20} /> },
  { to: brand.docsUrl, label: "API Reference", icon: <BookOpen size={20} />, newTab: true },
  { to: "/dashboard/settings", label: "Settings", icon: <Settings size={20} /> },
];

export default function DashboardLayout() {
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up("md"));
  const [open, setOpen] = useState(false);

  const drawer = (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <Box sx={{ px: 3, pt: 2.5, pb: 1.5 }}><Logo to="/" /></Box>
      <List component="nav" aria-label="Dashboard" sx={{ px: 2, py: 1.5, flex: 1 }}>
        {nav.map((n) => (
          <ListItemButton key={n.to} component={NavLink} to={n.to} end={n.end} onClick={() => setOpen(false)}
            {...(n.newTab && { target: "_blank", rel: "noopener", "aria-label": `${n.label} (opens in a new tab)` })}
            sx={{ borderRadius: "10px", mb: 0.75, px: 1.5, color: "#334155",
              "&.active": { bgcolor: "rgba(37,99,235,.1)", color: "primary.main", boxShadow: "inset 3px 0 0 #2563eb" } }}>
            <ListItemIcon sx={{ minWidth: 38, color: "inherit" }}>{n.icon}</ListItemIcon>
            <ListItemText primary={n.label} slotProps={{ primary: { sx: { fontWeight: 500, fontSize: 15 } } }} />
          </ListItemButton>
        ))}
      </List>
      <SidebarFooter />
    </Box>
  );

  return (
    <Box sx={{ display: "flex", minHeight: "100vh" }}>
      <Drawer variant={desktop ? "permanent" : "temporary"} open={desktop || open} onClose={() => setOpen(false)}
        sx={{ width: { md: drawerWidth }, flexShrink: 0, "& .MuiDrawer-paper": { width: drawerWidth, boxSizing: "border-box", borderColor: "#eaeff7" } }}>
        {drawer}
      </Drawer>

      <Box sx={{ flex: 1, minWidth: 0 }}>
        <AppBar position="sticky" color="inherit" elevation={0}
          sx={{ borderBottom: 1, borderColor: "#eaeff7", bgcolor: "rgba(245,247,252,.88)", backdropFilter: "blur(8px)" }}>
          <Toolbar variant="dense" sx={{ minHeight: 56 }}>
            {!desktop && (
              <IconButton edge="start" onClick={() => setOpen(true)} sx={{ mr: 1 }} aria-label="Open menu"><MenuIcon size={20} /></IconButton>
            )}
            <Box sx={{ flex: 1 }} />
            <UserMenu />
          </Toolbar>
        </AppBar>
        <Box component="main" sx={{ px: { xs: 2, md: 4 }, py: 3, maxWidth: 1440, mx: "auto" }}>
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
      <ButtonBase onClick={(e) => setAnchor(e.currentTarget)} aria-label="Account menu" aria-haspopup="menu"
        sx={{ gap: 1, p: 0.5, borderRadius: 99, color: "text.secondary", "&:focus-visible": { outline: "2px solid #2563eb" } }}>
        <Avatar sx={{ width: 34, height: 34, fontSize: 14, fontWeight: 600, bgcolor: "primary.main" }}>
          {initials(user.name, user.email)}
        </Avatar>
        <ChevronDown size={18} />
      </ButtonBase>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }}>
        <Box sx={{ px: 2, py: 1.2, minWidth: 220 }}>
          <Typography sx={{ fontWeight: 600 }}>{user.name || "Your account"}</Typography>
          <Typography color="textSecondary" sx={{ fontSize: 14 }}>{user.email}</Typography>
        </Box>
        <Divider />
        <MenuItem component={RouterLink} to="/dashboard/settings" onClick={() => setAnchor(null)} sx={{ gap: 1.5, mt: 0.5 }}>
          <Settings size={17} /> Settings
        </MenuItem>
        <MenuItem onClick={doSignOut} sx={{ gap: 1.5 }}>
          <LogOut size={17} /> Sign out
        </MenuItem>
      </Menu>
    </>
  );
}
