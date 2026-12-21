import { Box, Link, Typography } from "@mui/material";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { mono } from "../theme";

/** Rendering more than this at once makes the page sluggish. */
const maxRendered = 60_000;

interface Props {
  text: string;
  /** Address of the page the text came from; its relative links are resolved against it. */
  baseUrl?: string;
  /** Turns citations such as [2] into buttons, for numbers up to `sources`. */
  sources?: number;
  onCite?: (n: number) => void;
}

const citeHref = /^#source-(\d+)$/;

/** Shows untrusted Markdown. HTML in it is shown as text, never run. */
export function Markdown({ text, baseUrl, sources = 0, onCite }: Props) {
  const cut = text.length > maxRendered;
  let source = cut ? text.slice(0, maxRendered) : text;
  if (onCite) {
    source = source.replace(/\[(\d+)\](?![(:])/g, (whole, n) =>
      Number(n) >= 1 && Number(n) <= sources ? `[${n}](#source-${n})` : whole);
  }

  const resolve = (url: string) => {
    if (onCite && citeHref.test(url)) return url;
    try {
      const u = new URL(url, baseUrl);
      return ["http:", "https:", "mailto:"].includes(u.protocol) ? u.href : "";
    } catch {
      return "";
    }
  };

  return (
    <Box sx={styles}>
      <ReactMarkdown
        remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
        urlTransform={resolve}
        components={{
          a: ({ href, children }) => {
            const cite = onCite && href?.match(citeHref);
            if (cite) {
              const n = Number(cite[1]);
              return (
                <Box component="button" type="button" onClick={() => onCite(n)} aria-label={`Go to source ${n}`} sx={citation}>
                  {n}
                </Box>
              );
            }
            return href ? <Link href={href} target="_blank" rel="noopener noreferrer">{children}</Link> : <>{children}</>;
          },
          img: ({ src, alt }) => src
            ? <img src={src} alt={alt ?? ""} loading="lazy" referrerPolicy="no-referrer"
                onError={(e) => { e.currentTarget.style.display = "none"; }} />
            : null,
        }}
      >
        {source}
      </ReactMarkdown>
      {cut && (
        <Typography sx={{ mt: 2, fontSize: 13, color: "text.secondary" }}>
          This page is long, so only the first part is shown. Copy or download it to get all of it.
        </Typography>
      )}
    </Box>
  );
}

const citation = {
  border: 0, cursor: "pointer", font: "inherit", fontSize: 11.5, fontWeight: 700, lineHeight: "18px", minWidth: 18, height: 18,
  px: 0.5, mx: 0.25, borderRadius: "6px", color: "primary.main", bgcolor: "rgba(37,99,235,.12)", verticalAlign: "2px",
  "&:hover": { bgcolor: "primary.main", color: "#fff" },
};

const styles = {
  fontSize: 15, lineHeight: 1.7, overflowWrap: "anywhere",
  "& > :first-of-type": { mt: 0 },
  "& > :last-child": { mb: 0 },
  "& p, & ul, & ol, & table, & pre, & blockquote": { my: 1.5 },
  "& h1, & h2, & h3, & h4, & h5, & h6": { mt: 2.5, mb: 1, lineHeight: 1.35, fontWeight: 700 },
  "& h1": { fontSize: 22 }, "& h2": { fontSize: 19 }, "& h3": { fontSize: 17 }, "& h4, & h5, & h6": { fontSize: 15 },
  "& ul, & ol": { pl: 3 },
  "& li": { my: 0.4 },
  "& img": { maxWidth: "100%", maxHeight: 360, borderRadius: "8px" },
  "& hr": { border: 0, borderTop: 1, borderColor: "divider", my: 2.5 },
  "& blockquote": { mx: 0, pl: 2, borderLeft: 3, borderColor: "divider", color: "text.secondary" },
  "& code": { fontFamily: mono, fontSize: "0.88em", bgcolor: "#eef2f9", px: 0.6, py: 0.2, borderRadius: "5px" },
  "& pre": { p: 2, bgcolor: "#0b1122", color: "#e2e8f0", borderRadius: "10px", overflowX: "auto", fontSize: 13.5, lineHeight: 1.6 },
  "& pre code": { bgcolor: "transparent", p: 0, overflowWrap: "normal" },
  "& table": { display: "block", overflowX: "auto", borderCollapse: "collapse", fontSize: 14 },
  "& th, & td": { border: 1, borderColor: "divider", px: 1.25, py: 0.75, textAlign: "left", overflowWrap: "normal" },
  "& th": { bgcolor: "background.default" },
} as const;
