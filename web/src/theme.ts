import { createTheme } from "@mui/material/styles";

// Blue-to-violet accent on a calm, light base. The landing hero is deep navy.
export const gradient = "linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)";
/** Fill of the main action buttons in the dashboard. */
export const actionGradient = "linear-gradient(100deg, #1668f5 0%, #4a3aff 100%)";
export const heroBackground =
  "radial-gradient(900px 520px at 85% 10%, rgba(37,99,235,.35), transparent 65%)," +
  "radial-gradient(800px 500px at 0% 0%, rgba(79,70,229,.30), transparent 60%), #050b24";

export const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: "#2563eb" },
    secondary: { main: "#7c3aed" },
    background: { default: "#f5f7fc", paper: "#ffffff" },
    text: { primary: "#0f172a", secondary: "#475569" },
    divider: "#e2e8f0",
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: '"Inter Variable", "Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
    h1: { fontWeight: 800, letterSpacing: "-0.03em" },
    h2: { fontWeight: 800, letterSpacing: "-0.02em" },
    h3: { fontWeight: 700, letterSpacing: "-0.02em" },
    h4: { fontWeight: 700, letterSpacing: "-0.01em" },
    h5: { fontWeight: 700 },
    h6: { fontWeight: 650 },
    button: { textTransform: "none", fontWeight: 600 },
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiCard: {
      defaultProps: { variant: "outlined" },
      styleOverrides: { root: { borderColor: "#e2e8f0", borderRadius: 12, boxShadow: "0 1px 3px rgba(15,23,42,.05)" } },
    },
    MuiTableCell: { styleOverrides: { head: { fontWeight: 600, color: "#475569" } } },
    MuiChip: { styleOverrides: { root: { fontWeight: 500 } } },
  },
});

export const mono = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
