// Backend glue for the front end's POST {BACKEND_URL}/trip: TripRequest -> routing -> hazard check -> TripResponse.
//
//   TripRequest  (frontend/src/lib/contract.ts)  { from, to, depart, nearby_radius_miles, lang }
//   routing      server/services/routing.js on main (Cheryl): createRouteFromRequest -> trip details
//   hazards      runCheck (this folder) -> result.trip_response, already in the TripResponse shape
//
// Tested end to end on 2026-12-12 with main's routing.js (commit 488e36a) and a live check of
// Downtown LA -> Palm Springs: valid TripResponse (checked with the front end's own schema).
//
// Wiring into server/index.js on main (a sketch; that file is plain Node http):
//
//   import { handleTrip } from "../hazards/examples/trip-handler.mjs";
//   if (req.method === "POST" && path === "/trip") {
//     const body = JSON.parse(await readBody(req));
//     const { status, body: out } = await handleTrip(body);
//     res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(out));
//     return;
//   }
//
// The hazard check is TypeScript, so start the server with tsx (installed by hazards/):
//   cd hazards && npm install && cd ..
//   ./hazards/node_modules/.bin/tsx server/index.js
// Env (repo-root .env or hazards/.env): TAVILY_API_KEY, ANTHROPIC_API_KEY, and ORS_API_KEY for typed addresses.
import { createRouteFromRequest, UserInputError } from "../../server/services/routing.js";
import { DepartureOutOfRange, runCheck } from "../src/hazards.ts";

/** Team decision (2026-12-12): "near your route" is 10 miles, whatever the request says. */
const NEARBY_MILES = 10;

/**
 * @param {{ from: string, to: string, depart: string, nearby_radius_miles?: number, lang?: string }} request
 * @param {{ fast?: boolean }} [options] fast = official sources only (about 5 s); skips Tavily and Claude
 * @returns {Promise<{ status: number, body: object }>} a TripResponse, or a contract ErrorResponse
 */
export async function handleTrip(request, { fast = false } = {}) {
  // Routing takes the front end's request as it is: typed text or "lat,lon" for from/to, and the
  // departure chips ("now", "later_today", "tomorrow") or an exact time, resolved in one place (routing.js).
  let trip;
  try {
    ({ trip } = await createRouteFromRequest(request, { apiKey: process.env.ORS_API_KEY }));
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
