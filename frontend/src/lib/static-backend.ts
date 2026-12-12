/**
 * In-browser stand-in for the /api routes, used only by the static demo build
 * (NEXT_PUBLIC_STATIC_DEMO=1) that is served from Firebase Hosting, which has no
 * server. It runs the same mock and validation as src/app/api/*, then answers
 * like those routes would.
 */
import { ApiError } from "./api-client";
import { CheckRequest, Lang, TripRequest } from "./contract";
import type { CheckResponse, ErrorResponse, OverviewResponse, TripResponse } from "./contract";
import { mockCheck, mockOverview, mockTrip } from "./mock-backend";

type Result<T> = { ok: true; data: T } | { ok: false; status: number; body: ErrorResponse };

const delay = () => new Promise((r) => setTimeout(r, 900));

async function unwrap<T>(r: Result<T>): Promise<T> {
  await delay();
  if (!r.ok) throw new ApiError(r.body, r.status);
  return r.data;
}

export function overview(lang: Lang): Promise<OverviewResponse> {
  const safe = Lang.safeParse(lang).success ? lang : "en";
  return unwrap(mockOverview(safe));
}

export async function check(raw: unknown): Promise<CheckResponse> {
  const body = CheckRequest.safeParse(raw);
  if (!body.success) {
    const empty = body.error.issues.some((i) => i.path[0] === "location");
    throw new ApiError({ error: empty ? "empty_query" : "bad_request", message: "Enter a place to check.", details: body.error.issues }, 422);
  }
  return unwrap(mockCheck(body.data));
}

export async function trip(raw: unknown): Promise<TripResponse> {
  const body = TripRequest.safeParse(raw);
  if (!body.success) {
    const empty = body.error.issues.some((i) => i.path[0] === "from" || i.path[0] === "to");
    throw new ApiError({ error: empty ? "empty_query" : "bad_request", message: "Enter a starting point and a destination.", details: body.error.issues }, 422);
  }
  return unwrap(mockTrip(body.data));
}
