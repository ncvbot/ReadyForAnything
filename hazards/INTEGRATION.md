# Integrating the hazard check

For whoever wires `hazards/` into the backend and front end. Full design and decisions: [HANDOFF.md](HANDOFF.md).

## The flow

```
front end (frontend/, main)  POST /api/trip  ->  Next.js route  ->  POST {BACKEND_URL}/trip   (TripRequest)
backend /trip handler        ->  routing: createRouteFromRequest(request)   (server/services/routing.js, main)
                             ->  hazards: runCheck({ trip, ... })            (hazards/src/hazards.ts)
                             ->  result.trip_response                        (TripResponse, frontend/src/lib/contract.ts)
```

## The glue: `examples/trip-handler.mjs`

`handleTrip(request, { fast })` takes the front end's TripRequest as is and returns `{ status, body }`: a TripResponse, or a contract ErrorResponse (`bad_request`, `empty_query`, `location_not_found`, `outside_coverage`, `upstream_unavailable`). It is wired into `server/index.js` as `POST /trip` (also `/api/trip`; add `?fast=1` for official sources only). Start the server with tsx (the hazard check is TypeScript), then point the front end at it:

```
npm install && npm install --prefix hazards
npm run start:trip                                  # server on http://localhost:3000
BACKEND_URL=http://localhost:3000 npm run dev --prefix frontend
```

Plain `npm start` still serves `/api/route`; `/trip` then answers 503 with these steps. The static demo on ready4any.web.app / wpwt.web.app keeps using the in-browser mock until the backend is deployed.

Tested on 2026-12-12: main's routing (Valhalla, 1,567-point route) -> `runCheck` -> TripResponse valid under the front end's own Zod schema (Downtown LA -> Palm Springs: 2 Wind Advisories on I-10, in driving order).

## Environment

| Var | For |
|---|---|
| `TAVILY_API_KEY` | local reports search, destination profile |
| `ANTHROPIC_API_KEY` | Claude reads and verifies local reports |
| `ORS_API_KEY` | routing: typed addresses ("lat,lon" works without it) |

## Timing (live, 2026-12-12)

- Fast path `localReports: false` (official sources only): about 5 s.
- Full check: about 5-10 s when Tavily's cache is warm; up to about 37 s the first time a destination is checked (live page fetches + two Claude calls).
- The front end waits up to `BACKEND_TRIP_TIMEOUT_MS` (default 60 s) for `/trip`; other calls keep `BACKEND_TIMEOUT_MS` (15 s).

## Decisions to keep in step

- **Nearby radius: 10 miles** (team decision 2026-12-12). The handler always uses 10. `frontend/src/lib/contract.ts` defaults `nearby_radius_miles` to 10 to match.
- **Departure chips** follow routing.js: `later_today` = halfway between now and midnight, `tomorrow` = noon. Departures must be from now to 48 h ahead.
- **Status** comes from on-route advisories only; the destination counts as on route; near-route items never change status.

## Not done (gaps)

- Place check (`/check`, CheckResponse) and the SoCal overview (`/overview`): not built. `runCheck` needs a route; a place check could pass a one-point path.
- Translated `title`/`summary` (`translated: false`); Kevin's `/api/translate?type=alert&id=urn:oid:...` takes our NWS advisory ids as they are.
- Alert polygons (`geometry` is set for fires and quakes only).
- Tavily List and Research are not used yet (Search, Extract, Monitor and Entity patterns are).
- Not deployed as a Cloud Function; `runCheck` is a plain async function, ready to wrap.
