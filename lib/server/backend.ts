import "server-only";
import type { User } from "@supabase/supabase-js";

const NLU_BASE_URL = (process.env.NLU_SERVICE_URL || "http://127.0.0.1:8001").replace(/\/$/, "");
const LEDGER_BASE_URL = (process.env.LEDGER_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const INTERNAL_SECRET = process.env.INTERNAL_SERVICE_SECRET || "dev-internal-secret";

export class BackendServiceError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

function buildServiceHeaders(user?: User): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Internal-Service-Token": INTERNAL_SECRET,
  };
  if (user) {
    headers["X-User-Id"] = user.id;
    if (user.email) headers["X-User-Email"] = user.email;
    const fullName =
      (user.user_metadata?.full_name as string | undefined) ||
      (user.user_metadata?.name as string | undefined) ||
      "";
    if (fullName) headers["X-User-Name"] = fullName;
  }
  return headers;
}

async function fetchJson<T>(url: string, init: RequestInit, timeoutMs = 45_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    if (text) {
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        const hint =
          res.status === 502 || res.status === 503
            ? "Backend is waking up on Render—please retry in a few seconds."
            : `Backend returned non-JSON response (HTTP ${res.status}).`;
        throw new BackendServiceError(hint, res.status || 502);
      }
    }
    if (!res.ok) {
      const msg =
        (typeof json.error === "string" && json.error) ||
        (typeof json.detail === "string" && json.detail) ||
        `Service error (${res.status})`;
      throw new BackendServiceError(msg, res.status);
    }
    return json as T;
  } catch (err) {
    if (err instanceof BackendServiceError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new BackendServiceError(
        "Assistant backend is waking up or timed out. Please retry in a few seconds.",
        504,
      );
    }
    throw new BackendServiceError(
      "Could not reach MoneyChat backend services. Check NLU/Ledger service status.",
      502,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function callNlu<T>(path: string, body: unknown, user?: User): Promise<T> {
  return fetchJson<T>(`${NLU_BASE_URL}${path}`, {
    method: "POST",
    headers: buildServiceHeaders(user),
    body: JSON.stringify(body),
  });
}

export async function callLedger<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; user?: User } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  return fetchJson<T>(`${LEDGER_BASE_URL}${path}`, {
    method,
    headers: buildServiceHeaders(options.user),
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}
