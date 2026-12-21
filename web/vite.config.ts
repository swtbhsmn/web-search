import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development Vite proxies API paths to the Go API so the browser sees one
// origin (session cookies and the CSRF origin check work). The API compares the
// Origin header with Host, so Host must reach it unchanged: changeOrigin is off.
// `make dev` sets API_PROXY_TARGET to the api container; `make dev-web` uses the
// API on the host. (Read through globalThis: the tsconfig has no Node types.)
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env;
const target = env?.API_PROXY_TARGET ?? "http://localhost:8000";
const api = { target, changeOrigin: false };

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": api,
      "/search": api,
      "/extract": api,
      "/mcp": api,
      "/.well-known": api,
      "/health": api,
      "/swagger": api,
      "/openapi.json": api,
    },
  },
});
