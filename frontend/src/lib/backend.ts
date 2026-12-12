import "server-only";
import type { ZodType } from "zod";
import { ErrorResponse } from "./contract";

/**
 * Forwards a request to the real backend when BACKEND_URL is set, otherwise
 * runs the mock. Every backend answer is validated against the contract so
 * mismatches show up as a clear `contract_violation` instead of a broken UI.
 *
 *   BACKEND_URL=https://api.example.com   → POST {BACKEND_URL}/check, /trip; GET /overview
 *   BACKEND_API_KEY=...                   → sent as Authorization: Bearer … (optional)
 *   BACKEND_TIMEOUT_MS=15000              → give up after this long (default 15 s)
 *   BACKEND_TRIP_TIMEOUT_MS=60000         → same, for /trip (the full hazard check can take ~40 s)
 */
type MockResult = { ok: true; data: unknown } | { ok: false; status: number; body: ErrorResponse };

export async function callBackend<T>(opts: {
  path: string; // "/check"
  method: "GET" | "POST";
  body?: unknown;
  query?: Record<string, string>;
  schema: ZodType<T>;
  mock: () => MockResult;
  timeoutMs?: number; // overrides BACKEND_TIMEOUT_MS for this call
}): Promise<Response> {
  const base = process.env.BACKEND_URL?.replace(/\/$/, "");
  if (!base) {
    const r = opts.mock();
    // Small delay so the loading checklist is visible in the demo.
    await new Promise((res) => setTimeout(res, 900));
    return r.ok ? Response.json(r.data, { headers: { "x-rfa-source": "mock" } }) : Response.json(r.body, { status: r.status, headers: { "x-rfa-source": "mock" } });
  }

  const url = new URL(base + opts.path);
  Object.entries(opts.query ?? {}).forEach(([k, v]) => url.searchParams.set(k, v));
  const timeout = opts.timeoutMs ?? Number(process.env.BACKEND_TIMEOUT_MS ?? 15000);

  let res: globalThis.Response;
  try {
    res = await fetch(url, {
      method: opts.method,
      headers: {
        "content-type": "application/json",
        ...(process.env.BACKEND_API_KEY ? { authorization: `Bearer ${process.env.BACKEND_API_KEY}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(timeout),
      cache: "no-store",
    });
  } catch (e) {
    return err(502, "upstream_unavailable", `Backend did not respond (${(e as Error).name}).`);
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return err(502, "contract_violation", `Backend returned ${res.status} with a body that isn't JSON.`);
  }

  if (!res.ok) {
    const parsed = ErrorResponse.safeParse(json);
    if (parsed.success) return Response.json(parsed.data, { status: res.status });
    return err(502, "contract_violation", `Backend returned ${res.status} with an error body that doesn't match the contract.`, parsed.error.issues);
  }

  const parsed = opts.schema.safeParse(json);
  if (!parsed.success) {
    console.error("[contract_violation]", opts.path, parsed.error.issues);
    return err(502, "contract_violation", `Backend response for ${opts.path} doesn't match the contract. See details.`, parsed.error.issues);
  }
  return Response.json(parsed.data, { headers: { "x-rfa-source": "backend" } });
}

function err(status: number, error: ErrorResponse["error"], message: string, details?: unknown) {
  return Response.json({ error, message, details } satisfies ErrorResponse, { status });
}
