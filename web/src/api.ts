// Typed client for the Go API. Requests are same-origin, so the session
// cookie is sent automatically and passes the server's CSRF origin check.

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    method,
    signal,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch((e) => {
    if (signal?.aborted) throw e;
    return {};
  });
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

export interface UsageTotals {
  total: number;
  search: number;
  extract: number;
  errors: number;
  avg_latency_ms: number;
}

/** Calls over the last `days` UTC days, today included. */
export interface Usage extends UsageTotals {
  days: number;
  /** The same length of time, `days` days earlier. */
  previous: UsageTotals;
  daily: { day: string; search: number; extract: number }[];
  recent: RequestEvent[];
}

export interface RequestEvent {
  id: number;
  endpoint: string;
  status: number;
  duration_ms: number;
  /** null for calls made in the playground. */
  key_name: string | null;
  created_at: string;
}

export interface RequestsPage {
  requests: RequestEvent[];
  /** Pass as `before` to get the next page; null on the last one. */
  next: number | null;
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
