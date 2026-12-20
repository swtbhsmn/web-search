// Typed client for the Go API. Requests are same-origin, so the session
// cookie is sent automatically and passes the server's CSRF origin check.

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = typeof data?.detail === "string" ? data.detail : res.statusText;
    throw new ApiError(res.status, detail || `Request failed (${res.status})`);
  }
  return data as T;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ---- types mirrored from the Go server ----

export interface User {
  id: number;
  email: string;
  name: string;
  created_at: string;
}

export interface AuthConfig {
  accounts: boolean;
  signup_enabled: boolean;
}

export interface ApiKey {
  id: number;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
}

export interface Usage {
  days: number;
  total: number;
  search: number;
  extract: number;
  errors: number;
  avg_latency_ms: number;
  daily: { day: string; search: number; extract: number }[];
  recent: {
    endpoint: string;
    status: number;
    duration_ms: number;
    key_name: string | null;
    created_at: string;
  }[];
}

export interface SearchResult {
  title: string;
  url: string;
  content: string;
  score: number;
  raw_content?: string;
  published_date?: string;
}

export interface SearchResponse {
  query: string;
  answer: string | null;
  images: string[];
  results: SearchResult[];
  response_time: number;
}

export interface ExtractResponse {
  results: { url: string; raw_content: string }[];
  failed_results: { url: string; error: string }[];
  response_time: number;
}
