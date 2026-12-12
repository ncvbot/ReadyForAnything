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
const demo = () => import("./static-backend");

export const api = STATIC_DEMO ? {
  // No live SoCal overview yet: with the live check on, the home map starts empty instead of showing samples.
  overview: async (lang: Lang) => {
    if (TRIP_API) throw new ApiError({ error: "upstream_unavailable", message: "No live overview yet" }, 0);
    return (await demo()).overview(lang);
  },
  check: async (body: CheckRequest) =>
    TRIP_API ? request<CheckResponse>(TRIP_API, { method: "POST", body: JSON.stringify(body) }) : (await demo()).check(body),
  trip: async (body: Omit<TripRequest, "nearby_radius_miles"> & { nearby_radius_miles?: number }) =>
    TRIP_API
      ? request<TripResponse>(TRIP_API, { method: "POST", body: JSON.stringify({ nearby_radius_miles: 10, ...body }) })
      : (await demo()).trip({ nearby_radius_miles: 10, ...body }),
} : {
  overview: (lang: Lang) => request<OverviewResponse>(`/api/overview?lang=${lang}`),
  check: (body: CheckRequest) => request<CheckResponse>("/api/check", { method: "POST", body: JSON.stringify(body) }),
  trip: (body: Omit<TripRequest, "nearby_radius_miles"> & { nearby_radius_miles?: number }) =>
    request<TripResponse>("/api/trip", { method: "POST", body: JSON.stringify(body) }),
};
