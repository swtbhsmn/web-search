import { IconButton, Tooltip } from "@mui/material";
import { Check, Copy } from "lucide-react";
import { useState } from "react";

export function CopyButton({ text, light = false, size = 16 }: { text: string; light?: boolean; size?: number }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <Tooltip title={copied ? "Copied" : "Copy"}>
      <IconButton size="small" onClick={copy} aria-label="Copy"
        sx={{ color: light ? "rgba(255,255,255,.7)" : "text.secondary", "&:hover": { color: light ? "#fff" : "text.primary" } }}>
        {copied ? <Check size={size} /> : <Copy size={size} />}
      </IconButton>
    </Tooltip>
  );
}
