// Backend glue for the front end's POST {BACKEND_URL}/trip: TripRequest -> routing -> hazard check -> TripResponse.
//
//   TripRequest  (frontend/src/lib/contract.ts)  { from, to, depart, nearby_radius_miles, lang }
//   routing      server/services/routing.js on main (Cheryl): createRouteFromRequest -> trip details
//   hazards      runCheck (this folder) -> result.trip_response, already in the TripResponse shape
//
// Tested end to end on 2026-12-12 with main's routing.js (commit 488e36a) and a live check of
// Downtown LA -> Palm Springs: valid TripResponse (checked with the front end's own schema).
//
// Wired into server/index.js as POST /trip (and /api/trip). The hazard check is TypeScript, so
// start the server with tsx (installed by hazards/):
//   npm install --prefix hazards
//   npm run start:trip            # = hazards/node_modules/.bin/tsx server/index.js
// Env (repo-root .env or hazards/.env): TAVILY_API_KEY, ANTHROPIC_API_KEY, and ORS_API_KEY for typed addresses.
import { createRouteFromRequest, nowWithLocalOffset, resolvePlace, UserInputError } from "../../server/services/routing.js";
import { DepartureOutOfRange, runCheck } from "../src/hazards.ts";
import { overview } from "../src/overview.ts";
import { OverviewResponse } from "../test/frontend-contract.ts";

/** Team decision (2026-12-12): "near your route" is 10 miles, whatever the request says. */
const NEARBY_MILES = 10;

/**
 * @param {{ from: string, to: string, depart: string, nearby_radius_miles?: number, lang?: string }} request
 * @param {{ fast?: boolean, route?: typeof createRouteFromRequest }} [options]
 *   fast  = official sources only (about 5 s); skips Tavily and Claude
 *   route = the routing call to use (server/index.js passes its rate-limited queue); defaults to routing.js
 * @returns {Promise<{ status: number, body: object }>} a TripResponse, or a contract ErrorResponse
 */
export async function handleTrip(request, { fast = false, route = createRouteFromRequest } = {}) {
  // Routing takes the front end's request as it is: typed text or "lat,lon" for from/to, and the
  // departure chips ("now", "later_today", "tomorrow") or an exact time, resolved in one place (routing.js).
  let trip;
  try {
    ({ trip } = await route(request, { apiKey: process.env.ORS_API_KEY }));
  } catch (e) {
    if (e instanceof UserInputError) return fail(400, e.code ?? "bad_request", e.message); // codes match the contract
    console.error("routing failed:", e.message); // e.g. ORS_API_KEY missing for a typed address
    return fail(502, "upstream_unavailable", "We couldn't reach the routing service. Please try again in a minute.");
  }

  try {
    const result = await runCheck({
      trip,
      nearbyRadiusMiles: NEARBY_MILES,
      localReports: !fast,
      tavilyKey: process.env.TAVILY_API_KEY,
      anthropicKey: process.env.ANTHROPIC_API_KEY,
    });
    if (result.points.every((p) => !p.covered)) {
      return fail(400, "outside_coverage", result.coverage.note ?? "We're focused on Southern California for now.");
    }
    return { status: 200, body: { ...result.trip_response, depart: request.depart } };
  } catch (e) {
    if (e instanceof DepartureOutOfRange) return fail(400, "bad_request", e.message); // past, or over 48 h ahead
    console.error("hazard check failed:", e.message);
    return fail(502, "upstream_unavailable", "We couldn't reach our sources right now. Please try again in a minute.");
  }
}

function fail(status, error, message) {
  return { status, body: { error, message } };
}

/**
 * Place check (front end's POST /check, CheckRequest { location, lang } -> CheckResponse): the same hazard
 * check (official sources + Tavily local reports read and verified by Claude) for a one-point "trip" that
 * starts and ends at the place, leaving now.
 */
export async function handleCheck(request, { fast = false } = {}) {
  const text = typeof request?.location === "string" ? request.location.trim() : "";
  if (!text) return fail(400, "empty_query", "Enter a place or an address.");
  let place;
  try {
    place = await resolvePlace(text, { apiKey: process.env.ORS_API_KEY });
  } catch (e) {
    if (e instanceof UserInputError) return fail(400, e.code ?? "bad_request", e.message);
    console.error("place lookup failed:", e.message);
    return fail(502, "upstream_unavailable", "We couldn't look up that place. Please try again in a minute.");
  }
  const departAt = nowWithLocalOffset();
  const trip = {
    trip_id: "check",
    depart_at: departAt,
    origin: { name: place.name, lat: place.lat, lon: place.lon },
    stops: [{ name: place.name, lat: place.lat, lon: place.lon }],
    path: [{ lat: place.lat, lon: place.lon, eta: departAt, road: null }],
  };
  try {
    const result = await runCheck({
      trip,
      nearbyRadiusMiles: NEARBY_MILES,
      localReports: !fast,
      tavilyKey: process.env.TAVILY_API_KEY,
      anthropicKey: process.env.ANTHROPIC_API_KEY,
    });
    if (result.points.every((p) => !p.covered)) {
      return fail(400, "outside_coverage", result.coverage.note ?? "We're focused on Southern California for now.");
    }
    const t = result.trip_response;
    const advisories = t.advisories.map((a) => ({ ...a, relation: a.relation === "near_route" ? "near_route" : "at_location", route_order: null }));
    const here = advisories.filter((a) => a.relation === "at_location");
    const names = [...new Set(here.map((a) => a.title))];
    return {
      status: 200,
      body: {
        query: t.to,
        status: t.status,
        summary: here.length ? `${names.join(", ")}.` : "No advisories here right now.",
        checked_at: t.checked_at,
        sources_checked: t.sources_checked,
        advisories,
      },
    };
  } catch (e) {
    console.error("place check failed:", e.message);
    return fail(502, "upstream_unavailable", "We couldn't reach our sources right now. Please try again in a minute.");
  }
}

/** SoCal overview for the home map (OverviewResponse): live weather.gov alerts and CAL FIRE incidents. */
export async function handleOverview() {
  try {
    // Checked against the front end's own schema, so a bad answer falls back to sample data instead of breaking the page.
    const parsed = OverviewResponse.safeParse(await overview());
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues.slice(0, 3)));
    return { status: 200, body: parsed.data };
  } catch (e) {
    console.error("overview failed:", e.message);
    return fail(502, "upstream_unavailable", "We couldn't reach our sources right now. Please try again in a minute.");
  }
}
