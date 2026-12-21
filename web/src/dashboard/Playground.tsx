import { Box, Stack, Tab, Tabs, Typography } from "@mui/material";
import { FileText, Play, Search, Sparkle } from "lucide-react";
import { useState } from "react";
import { ExtractPlayground } from "./ExtractPlayground";
import { SearchPlayground } from "./SearchPlayground";

/** Try /search and /extract with the signed-in session; no API key needed. */
export default function Playground() {
  const [tab, setTab] = useState<"search" | "extract">("search");
  return (
    <Stack spacing={3}>
      <Box sx={{ position: "relative" }}>
        <Swoosh />
        <Stack direction="row" sx={{ position: "relative", alignItems: "center", gap: { xs: 2, sm: 3.5 }, pt: 1, pb: 3, px: { sm: 2.5 } }}>
          <Box aria-hidden sx={{ display: "grid", placeItems: "center", flexShrink: 0, width: { xs: 56, sm: 76 }, height: { xs: 56, sm: 76 },
            borderRadius: "20px", bgcolor: "#eceffe", color: "#4f3df5", boxShadow: "0 4px 18px rgba(79,61,245,.18), inset 0 1px 0 #fff" }}>
            <Play size={34} fill="currentColor" />
          </Box>
          <Box>
            <Typography variant="h4" component="h1" sx={{ fontSize: { xs: 30, sm: 42 }, fontWeight: 800, lineHeight: 1.15 }}>Playground</Typography>
            <Typography color="textSecondary" sx={{ mt: 0.5 }}>
              Run real requests with your account. Calls made here appear in your usage as “Playground”.
            </Typography>
          </Box>
        </Stack>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ borderBottom: 1, borderColor: "#dde3f3", "& .MuiTab-root": { minHeight: 52, px: 3, fontSize: 16, gap: 0.75 } }}>
          <Tab value="search" icon={<Search size={20} />} iconPosition="start" label="Search" />
          <Tab value="extract" icon={<FileText size={20} />} iconPosition="start" label="Extract" />
        </Tabs>
      </Box>
      {/* Both stay mounted, so switching tabs keeps their input and results. */}
      <Box hidden={tab !== "search"}><SearchPlayground /></Box>
      <Box hidden={tab !== "extract"}><ExtractPlayground /></Box>
    </Stack>
  );
}

/** Decoration at the right of the header. */
function Swoosh() {
  return (
    <Box aria-hidden sx={{ position: "absolute", right: 0, top: -24, bottom: 0, width: 460, opacity: 0.8,
      maskImage: "linear-gradient(to left, transparent, #000 14%)", display: { xs: "none", lg: "block" }, pointerEvents: "none" }}>
      <svg width="100%" height="100%" viewBox="0 0 460 220" preserveAspectRatio="none">
        <defs>
          <linearGradient id="swoosh-a" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#c7d2fe" stopOpacity=".1" /><stop offset="1" stopColor="#bfd4ff" stopOpacity=".75" /></linearGradient>
          <linearGradient id="swoosh-b" x1="1" y1="0" x2="0.2" y2="1"><stop offset="0" stopColor="#a5b4fc" stopOpacity=".5" /><stop offset="1" stopColor="#c7d2fe" stopOpacity="0" /></linearGradient>
        </defs>
        <path d="M0 220C170 210 190 0 330 0H440Q462 2 458 20C420 90 340 215 150 220Z" fill="url(#swoosh-a)" />
        <path d="M150 220C340 215 420 90 458 20V220Z" fill="url(#swoosh-b)" />
      </svg>
      <Box sx={{ position: "absolute", right: 32, bottom: 40, color: "#4f5ef0" }}><Sparkle size={30} strokeWidth={1.75} /></Box>
    </Box>
  );
}
