import { recorded } from "./recorder.js";

/**
 * GET JSON (recordable). One retry on network errors and 5xx responses, 20 s timeout.
 * `forRecording` keeps only what the caller reads, so recordings stay small; it must keep every field used.
 */
export function getJson<T>(url: string, headers: Record<string, string> = {}, forRecording?: (body: T) => T): Promise<T> {
  return recorded(`GET ${url}`, () => fetchJson<T>(url, headers), forRecording);
}

/** GET JSON without recording. Use getJson unless the caller records a smaller derived answer itself. */
export async function fetchJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
      if (res.status >= 500) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new HttpError(`HTTP ${res.status} from ${new URL(url).host}: ${body.slice(0, 200)}`, res.status);
      }
      return (await res.json()) as T;
    } catch (e) {
      lastError = e;
      if (e instanceof HttpError) throw e; // 4xx: retrying won't help
      if (attempt === 0) await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw lastError;
}

export class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Error text that is safe to print or save: message only, any API key pattern scrubbed. */
export function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.replace(/tvly-[A-Za-z0-9_-]+/g, "tvly-***");
}

/** Run fn over items with at most `limit` calls in flight, keeping order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
