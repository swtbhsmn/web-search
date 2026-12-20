import { Box, Button, Container, Grid, Paper, Stack, Typography } from "@mui/material";
import {
  ArrowRight, BookOpen, Building2, ChartNoAxesColumn, Check, CodeXml, Globe, Lock, Package, Search,
  ShieldCheck, SlidersHorizontal, Sparkles, Zap,
} from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { Link as RouterLink, useLocation } from "react-router-dom";
import { useAuth } from "../auth";
import { brand, plans } from "../brand";
import { CodeBlock } from "../components/CodeBlock";
import { Logo } from "../components/Logo";
import { SiteHeader } from "../components/SiteHeader";

const sampleResponse = `{
  "query": "latest AI news",
  "results": [
    {
      "title": "The week in AI: new models and benchmarks",
      "url": "https://example.com/ai-weekly",
      "content": "Three labs released new reasoning models this week...",
      "score": 0.9132
    }
  ],
  "response_time": 1.42
}`;

// Headline facts. Keep them true for your deployment.
const stats: { icon: ReactNode; color: string; big: string; small: string }[] = [
  { icon: <Zap />, color: "#2563eb", big: "1 call", small: "Search, read & rank" },
  { icon: <ShieldCheck />, color: "#16a34a", big: "20 URLs", small: "Per extract request" },
  { icon: <ChartNoAxesColumn />, color: "#2563eb", big: "Open source", small: "No per-query fees" },
  { icon: <Lock />, color: "#0f172a", big: "Secure by default", small: "Keys, rate limits, SSRF guard" },
];

const features: { icon: ReactNode; color: string; title: string; body: string }[] = [
  { icon: <Search />, color: "#2563eb", title: "Real-time Web Search", body: "Live results from many engines at once." },
  { icon: <Zap />, color: "#2563eb", title: "Fast & Reliable API", body: "Parallel fetching, caching and time limits." },
  { icon: <Package />, color: "#2563eb", title: "Clean Page Extraction", body: "Turn URLs into clean markdown or text." },
  { icon: <SlidersHorizontal />, color: "#7c3aed", title: "Advanced Filters", body: "Refine results by date, domain and topic." },
  { icon: <ShieldCheck />, color: "#16a34a", title: "Developer Friendly", body: "Simple JSON API and an OpenAPI spec." },
  { icon: <ChartNoAxesColumn />, color: "#2563eb", title: "Scale with Confidence", body: "API keys, rate limits and usage tracking." },
];

const steps = [
  { title: "Search", body: "Your query goes to a self-hosted metasearch engine that queries many public engines at once." },
  { title: "Read", body: "Result pages are fetched in parallel, cleaned up and split into passages." },
  { title: "Rank", body: "Passages and results are scored against your query." },
];

// The illustrative results in the hero's search preview.
const previewResults: { letter: string; color: string; source: string; text: string; art: ReactNode; artBg: string }[] = [
  { letter: "A", color: "#2563eb", source: "AI Weekly",
    text: "The week in AI: three labs released new reasoning and multimodal models ...",
    art: <Sparkles />, artBg: "radial-gradient(circle at 30% 40%, #60a5fa, #1e3a8a 55%, #0b1122)" },
  { letter: "T", color: "#7c3aed", source: "Tech Journal",
    text: "The latest developments in AI and what's next for the industry ...",
    art: <Building2 />, artBg: "linear-gradient(160deg, #dbeafe, #93c5fd 60%, #64748b)" },
  { letter: "W", color: "#16a34a", source: "Wikipedia",
    text: "Artificial intelligence — Recent advances ...",
    art: <Globe />, artBg: "radial-gradient(circle at 40% 35%, #93c5fd, #2563eb 55%, #1e3a8a)" },
];

const pill = { borderRadius: 99, px: 3, py: 1.25, fontSize: 16 } as const;
const blueBtn = { ...pill, bgcolor: "#2563eb", "&:hover": { bgcolor: "#1d4ed8" } } as const;

export default function Landing() {
  const { user } = useAuth();
  const { hash } = useLocation();
  // Arriving from another page via /#pricing: scroll to that section.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);
  const cta = user ? { to: "/dashboard", label: "Open dashboard" } : { to: "/signup", label: "Get API Key" };

  return (
    <Box sx={{ bgcolor: "#f5f8ff", overflowX: "hidden" }}>
      <SiteHeader active="home" />

      {/* ---- hero ---- */}
      <Box id="top" sx={{ position: "relative" }}>
        <Blobs />
        <Container maxWidth="lg" sx={{ position: "relative" }}>
          <Grid container spacing={6} sx={{ alignItems: "center", pt: { xs: 5, md: 7 }, pb: { xs: 5, md: 6 } }}>
            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="h1" sx={{ fontSize: { xs: 33, sm: 50, md: 52, lg: 56 }, lineHeight: 1.06, mb: 3 }}>
                Web Search built for
                <Box component="span" sx={{ display: "block", color: "primary.main" }}>AI Agents</Box>
              </Typography>
              <Typography sx={{ fontSize: { xs: 17, md: 18 }, color: "text.primary", mb: 4, maxWidth: 520, lineHeight: 1.6 }}>
                Get fast, accurate and up-to-date search results with a simple API. Power your AI agents,
                RAG pipelines and applications with real-time web data.
              </Typography>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <Button component={RouterLink} to={cta.to} variant="contained" endIcon={<ArrowRight size={18} />} sx={blueBtn}>
                  {user ? "Open dashboard" : "Get Started"}
                </Button>
                <Button component={RouterLink} to={brand.docsUrl} variant="outlined" startIcon={<BookOpen size={18} />}
                  sx={{ ...pill, color: "text.primary", borderColor: "#cbd5e1", bgcolor: "#fff", "&:hover": { borderColor: "text.primary", bgcolor: "#fff" } }}>
                  Read the Docs
                </Button>
              </Stack>
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <SearchPreview />
            </Grid>
          </Grid>

          {/* ---- stats strip ---- */}
          <Paper elevation={0} sx={{ borderRadius: 3, border: 1, borderColor: "divider", bgcolor: "rgba(255,255,255,.7)", px: { xs: 2, md: 4 }, py: 2.75, mb: { xs: 6, md: 8 } }}>
            <Grid container spacing={2}>
              {stats.map((s, i) => (
                <Grid key={s.big} size={{ xs: 6, md: 3 }}
                  sx={{ display: "flex", justifyContent: "center", borderLeft: { md: i ? 1 : 0 }, borderColor: { md: "divider" } }}>
                  <Stack direction="row" spacing={1.75} sx={{ alignItems: "center" }}>
                    <Box sx={{ color: s.color, display: "grid" }}>{s.icon}</Box>
                    <Box>
                      <Typography sx={{ fontWeight: 600, fontSize: 17 }}>{s.big}</Typography>
                      <Typography color="text.secondary" sx={{ fontSize: 13 }}>{s.small}</Typography>
                    </Box>
                  </Stack>
                </Grid>
              ))}
            </Grid>
          </Paper>
        </Container>
      </Box>

      {/* ---- features ---- */}
      <Container maxWidth="lg" id="features" sx={{ pb: { xs: 8, md: 9 } }}>
        <Grid container spacing={5} sx={{ alignItems: "center" }}>
          <Grid size={{ xs: 12, md: 5 }}>
            <Eyebrow>Features</Eyebrow>
            <Typography variant="h2" sx={{ fontSize: { xs: 30, md: 34 }, lineHeight: 1.15, mt: 1.5, mb: 2.5 }}>
              Everything an agent needs to use the web
            </Typography>
            <Typography color="text.secondary" sx={{ fontSize: 16, lineHeight: 1.65, mb: 3 }}>
              Search, read and rank in one request, instead of stitching together a search API, a scraper and a re-ranker.
            </Typography>
            <Box component="a" href={brand.docsUrl}
              sx={{ color: "primary.main", fontWeight: 600, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 0.75,
                "&:hover": { gap: 1.25 }, transition: "gap .2s" }}>
              Explore all features <ArrowRight size={17} />
            </Box>
          </Grid>
          <Grid size={{ xs: 12, md: 7 }}>
            <Grid container spacing={1.5}>
              {features.map((f) => (
                <Grid key={f.title} size={{ xs: 12, sm: 6, md: 4 }}>
                  <Paper elevation={0} sx={{ height: "100%", p: 2, borderRadius: 2, border: 1, borderColor: "divider", transition: "all .2s",
                    "&:hover": { borderColor: "primary.main", boxShadow: "0 8px 24px rgba(37,99,235,.08)", "& h3": { color: "primary.main" } } }}>
                    <Box sx={{ color: f.color, display: "grid", mb: 1.5, "& svg": { width: 22, height: 22 } }}>{f.icon}</Box>
                    <Typography component="h3" sx={{ fontWeight: 650, fontSize: 15, mb: 0.5, transition: "color .2s" }}>{f.title}</Typography>
                    <Typography color="text.secondary" sx={{ fontSize: 13.5, lineHeight: 1.5 }}>{f.body}</Typography>
                  </Paper>
                </Grid>
              ))}
            </Grid>
          </Grid>
        </Grid>
      </Container>

      {/* ---- how it works ---- */}
      <Box id="how" sx={{ bgcolor: "#eaf1fd", borderTop: 1, borderBottom: 1, borderColor: "#dbe6fa" }}>
        <Container maxWidth="lg" sx={{ py: { xs: 7, md: 8 } }}>
          <Grid container spacing={6} sx={{ alignItems: "center" }}>
            <Grid size={{ xs: 12, md: 5 }}>
              <Eyebrow>How it works</Eyebrow>
              <Typography variant="h2" sx={{ fontSize: { xs: 30, md: 34 }, lineHeight: 1.15, mt: 1.5, mb: 2 }}>
                From query to context in one call
              </Typography>
              <Typography color="text.secondary" sx={{ fontSize: 16, lineHeight: 1.6, mb: 3 }}>
                Each search runs a short pipeline. You get the result in a single JSON response.
              </Typography>
              <Stack spacing={2}>
                {steps.map((s, i) => (
                  <Stack key={s.title} direction="row" spacing={2} sx={{ alignItems: "flex-start" }}>
                    <Box sx={{ flexShrink: 0, width: 24, height: 24, borderRadius: "50%", bgcolor: "#2563eb", color: "#fff", fontSize: 13,
                      fontWeight: 700, display: "grid", placeItems: "center", mt: 0.25 }}>{i + 1}</Box>
                    <Box>
                      <Typography sx={{ fontWeight: 650 }}>{s.title}</Typography>
                      <Typography color="text.secondary" sx={{ fontSize: 14 }}>{s.body}</Typography>
                    </Box>
                  </Stack>
                ))}
              </Stack>
            </Grid>
            <Grid size={{ xs: 12, md: 7 }}>
              <Box sx={{ boxShadow: "0 24px 60px rgba(15,23,42,.25)", borderRadius: 2 }}>
                <CodeBlock chrome title="" badge="JSON" snippets={[{ label: "Response", code: sampleResponse }]} />
              </Box>
            </Grid>
          </Grid>
        </Container>
      </Box>

      {/* ---- plans ---- */}
      <Container maxWidth="lg" id="pricing" sx={{ py: { xs: 7, md: 8 } }}>
        <Box sx={{ textAlign: "center", mb: 5 }}>
          <Eyebrow>Plans</Eyebrow>
          <Typography variant="h2" sx={{ fontSize: { xs: 28, md: 32 }, mt: 1, mb: 1 }}>A small, predictable API</Typography>
          <Typography color="text.secondary">Simple pricing. No hidden fees. Just great search results for your AI applications.</Typography>
        </Box>
        <Grid container spacing={2.5} sx={{ alignItems: "stretch" }}>
          {plans.map((p, i) => (
            <Grid key={p.name} size={{ xs: 12, md: 4 }}>
              <Paper elevation={0} sx={{ position: "relative", height: "100%", p: 3, borderRadius: 3, border: p.highlight ? 2 : 1,
                borderColor: p.highlight ? "primary.main" : "divider", bgcolor: p.highlight ? "#f8fbff" : "background.paper" }}>
                {p.highlight && (
                  <Box sx={{ position: "absolute", top: -14, left: "50%", transform: "translateX(-50%)", bgcolor: "#2563eb", color: "#fff",
                    fontSize: 13, fontWeight: 600, px: 1.75, py: 0.4, borderRadius: 99, whiteSpace: "nowrap" }}>
                    Most Popular
                  </Box>
                )}
                <Typography sx={{ fontWeight: 700, fontSize: 19, color: i < 2 ? "primary.main" : "text.primary" }}>{p.name}</Typography>
                <Typography color="text.secondary" sx={{ fontSize: 14, mb: 2 }}>{p.blurb}</Typography>
                <Typography sx={{ fontSize: 26, fontWeight: 800, mb: 1.5 }}>
                  {p.price}<Box component="span" sx={{ fontSize: 15, fontWeight: 400, color: "text.secondary" }}> / month</Box>
                </Typography>
                <Stack spacing={0.75}>
                  {p.features.map((f) => (
                    <Stack key={f} direction="row" spacing={1} sx={{ alignItems: "center", fontSize: 14, color: "text.secondary" }}>
                      <Check size={16} color="#2563eb" strokeWidth={2.75} /><span>{f}</span>
                    </Stack>
                  ))}
                </Stack>
              </Paper>
            </Grid>
          ))}
        </Grid>
      </Container>

      {/* ---- call to action ---- */}
      <Container maxWidth="lg" sx={{ pb: { xs: 7, md: 8 } }}>
        <Box sx={{ borderRadius: 4, color: "#fff", px: { xs: 3, md: 5 }, py: { xs: 4, md: 4 },
          background: "radial-gradient(500px 200px at 10% 50%, rgba(37,99,235,.25), transparent 70%), #0f1b3d" }}>
          <Stack direction={{ xs: "column", md: "row" }} spacing={3.5} sx={{ alignItems: "center", textAlign: { xs: "center", md: "left" } }}>
            <Box sx={{ flexShrink: 0, width: 64, height: 64, borderRadius: "50%", display: "grid", placeItems: "center",
              border: "1px solid rgba(96,165,250,.4)", bgcolor: "rgba(37,99,235,.15)", color: "#60a5fa" }}>
              <CodeXml size={30} />
            </Box>
            <Box sx={{ flex: 1 }}>
              <Typography variant="h3" sx={{ fontSize: { xs: 24, md: 28 }, mb: 0.75 }}>Give your agent the web</Typography>
              <Typography sx={{ color: "rgba(255,255,255,.8)" }}>
                Start using our Search API today and unlock the power of real-time information.
              </Typography>
            </Box>
            <Button component={RouterLink} to={cta.to} variant="contained" endIcon={<ArrowRight size={18} />} sx={blueBtn}>
              {cta.label}
            </Button>
          </Stack>
        </Box>
      </Container>

      {/* ---- footer ---- */}
      <Box component="footer" sx={{ borderTop: 1, borderColor: "divider", bgcolor: "background.paper" }}>
        <Container maxWidth="lg">
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: "center", py: 4 }}>
            <Logo />
            <Typography color="text.secondary" sx={{ flex: 1, fontSize: 14 }}>{brand.tagline}</Typography>
            <Stack direction="row" spacing={3}>
              <FooterLink href={brand.docsUrl}>API docs</FooterLink>
              <FooterLink href={brand.specUrl}>OpenAPI spec</FooterLink>
              <FooterLink href="/health">Status</FooterLink>
            </Stack>
          </Stack>
        </Container>
      </Box>
    </Box>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <Typography component="div" sx={{ color: "primary.main", fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", fontSize: 13 }}>
      {children}
    </Typography>
  );
}

function FooterLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Box component="a" href={href} sx={{ color: "text.secondary", textDecoration: "none", fontSize: 14, "&:hover": { color: "text.primary" } }}>
      {children}
    </Box>
  );
}

/** A static preview of a search, in the hero. Clicking it opens the playground. */
function SearchPreview() {
  return (
    <Paper component={RouterLink} to="/dashboard/playground" elevation={0} aria-label="Try a search in the playground"
      sx={{ display: "block", textDecoration: "none", color: "inherit", maxWidth: 480, ml: { md: "auto" }, p: 2, borderRadius: 3,
        border: 1, borderColor: "#e2e8f0", boxShadow: "0 24px 60px rgba(37,99,235,.15)", transition: "transform .2s",
        "&:hover": { transform: "translateY(-3px)" } }}>
      <Stack direction="row" sx={{ alignItems: "center", border: 1, borderColor: "divider", borderRadius: 2, pl: 1.5, mb: 1.5, overflow: "hidden" }}>
        <Search size={18} color="#64748b" />
        <Typography sx={{ flex: 1, px: 1.5, fontSize: 14 }}>latest AI news</Typography>
        <Box sx={{ bgcolor: "#2563eb", color: "#fff", width: 40, height: 40, display: "grid", placeItems: "center", borderRadius: 2 }}>
          <Search size={18} />
        </Box>
      </Stack>
      <Stack spacing={1}>
        {previewResults.map((r) => (
          <Stack key={r.letter} direction="row" spacing={1.5} sx={{ alignItems: "center", p: 1.25, borderRadius: 2, bgcolor: "#f8fafc" }}>
            <Box sx={{ flexShrink: 0, alignSelf: "flex-start", width: 24, height: 24, borderRadius: 1, bgcolor: r.color, color: "#fff",
              fontSize: 13, fontWeight: 700, display: "grid", placeItems: "center" }}>{r.letter}</Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: 14, fontWeight: 600, mb: 0.25 }}>{r.source}</Typography>
              <Typography color="text.secondary" sx={{ fontSize: 12.5, lineHeight: 1.45,
                display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{r.text}</Typography>
            </Box>
            <Box aria-hidden sx={{ flexShrink: 0, width: 80, height: 50, borderRadius: 1.5, background: r.artBg, color: "rgba(255,255,255,.85)",
              display: "grid", placeItems: "center" }}>{r.art}</Box>
          </Stack>
        ))}
      </Stack>
    </Paper>
  );
}

/** Soft blue shapes behind the hero preview. Decorative only. */
function Blobs() {
  return (
    <Box aria-hidden sx={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}>
      <Box sx={{ position: "absolute", width: 520, height: 520, borderRadius: "50%", right: { xs: -260, md: 40 }, top: -120,
        background: "radial-gradient(circle, rgba(147,197,253,.7), rgba(191,219,254,.45) 55%, transparent 70%)" }} />
      <Box sx={{ position: "absolute", width: 380, height: 380, borderRadius: "50%", right: { xs: -200, md: 360 }, top: 160,
        background: "radial-gradient(circle, rgba(191,219,254,.8), transparent 68%)" }} />
    </Box>
  );
}
