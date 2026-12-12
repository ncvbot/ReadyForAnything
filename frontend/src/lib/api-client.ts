import type { CheckRequest, CheckResponse, ErrorResponse, Lang, OverviewResponse, TripRequest, TripResponse } from "./contract";

export class ApiError extends Error {
  constructor(public body: ErrorResponse, public status: number) {
    super(body.message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  } catch {
    throw new ApiError({ error: "upstream_unavailable", message: "Network error" }, 0);
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new ApiError(json ?? { error: "upstream_unavailable", message: `HTTP ${res.status}` }, res.status);
  return json as T;
}

// Static demo build (Firebase Hosting, no server): run the mock in the browser.
const STATIC_DEMO = process.env.NEXT_PUBLIC_STATIC_DEMO === "1";
// Live trip check (Cloud Function "trip", functions/index.js). Set at build time by the deploy workflow.
const TRIP_API = process.env.NEXT_PUBLIC_TRIP_API_URL;

// Something always shows: if the live check is down (network error or 5xx), fall back to the sample data.
// User errors (4xx: place not found, outside SoCal) still show as errors.
async function live<T>(call: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429) throw e;
    console.warn("Live check unavailable, showing sample data", e);
    return fallback();
  }
}
const demo = () => import("./static-backend");

export const api = STATIC_DEMO ? {
  // Live SoCal overview (weather.gov + CAL FIRE) when the live check is on; sample data if it's down.
  overview: async (lang: Lang) =>
    TRIP_API ? live(() => request<OverviewResponse>(TRIP_API), async () => (await demo()).overview(lang)) : (await demo()).overview(lang),
  check: async (body: CheckRequest) =>
    TRIP_API ? live(() => request<CheckResponse>(TRIP_API, { method: "POST", body: JSON.stringify(body) }), async () => (await demo()).check(body)) : (await demo()).check(body),
  trip: async (body: Omit<TripRequest, "nearby_radius_miles"> & { nearby_radius_miles?: number }) =>
    TRIP_API
      ? live(
          () => request<TripResponse>(TRIP_API, { method: "POST", body: JSON.stringify({ nearby_radius_miles: 10, ...body }) }),
          async () => (await demo()).trip({ nearby_radius_miles: 10, ...body }),
        )
      : (await demo()).trip({ nearby_radius_miles: 10, ...body }),
} : {
  overview: (lang: Lang) => request<OverviewResponse>(`/api/overview?lang=${lang}`),
  check: (body: CheckRequest) => request<CheckResponse>("/api/check", { method: "POST", body: JSON.stringify(body) }),
  trip: (body: Omit<TripRequest, "nearby_radius_miles"> & { nearby_radius_miles?: number }) =>
    request<TripResponse>("/api/trip", { method: "POST", body: JSON.stringify(body) }),
};
