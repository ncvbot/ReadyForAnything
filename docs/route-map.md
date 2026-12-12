# Route map: requirements and how to run it

The route builder takes a start, a destination and a leave time, and returns
the route in the trip details format (`trip_details_format.txt`). The page
draws that route on a map. Scope and decisions are in [`PRD.md`](../PRD.md).

## What you need

| Requirement | Detail |
|---|---|
| Node.js | 20.12 or later. Check with `node --version` |
| Internet access | The app calls three outside services (listed below) |
| A HeiGIT (openrouteservice) key | Only for typed addresses. Free, one per person, from https://account.heigit.org/signup |
| Port 3000 free | Or choose another: `PORT=3001 npm start` |

No database, no build step, and one library (`maplibre-gl`, installed by
`npm install`).

## Set up

```
git clone https://github.com/ncvbot/ReadyForAnything.git
cd ReadyForAnything
git checkout feat/route-map
npm install
```

Then create a file named `.env` in the project root (the folder that holds
`package.json`) with one line:

```
ORS_API_KEY=<your key>
```

No quotes, no spaces around `=`. The file is ignored by git; never commit it.

Without the file the app still starts. Routes then work only when both ends
are entered as `lat,lon` (or the start comes from **My location**).

## Run

| Command | What it does |
|---|---|
| `npm test` | Runs the tests. Needs no key and no network |
| `npm start` | Starts the page at http://localhost:3000 |
| `npm run route -- --input docs/sample_trip_request.json` | Reads a trip request file and prints the trip details JSON |
| `npm run route -- --from "<place>" --to "<place>"` | The same from typed places. `npm run route -- --help` lists the options |

Example without a key:

```
npm run route -- --from "33.656,-117.749" --to "33.543,-117.787" --depart 2026-11-26T07:15:00-08:00
```

## Input: the trip request

The front end hands the route builder one JSON object with the start, the end
and the start time. The example is in [`trip_request_format.txt`](../trip_request_format.txt):

```json
{
  "trip_id": "demo-thanksgiving",
  "depart_at": "2026-11-26T07:15:00-08:00",
  "start": {"name": "Irvine Spectrum Center, Irvine, CA"},
  "end": {"name": "Main Beach, Laguna Beach, CA", "lat": 33.5427, "lon": -117.7854}
}
```

| Field | Required | Meaning |
|---|---|---|
| `start` | yes | Where the trip begins: an object with `name`, and optionally `lat` and `lon` |
| `end` | yes | Where it ends, in the same form |
| `depart_at` | yes | Start time in ISO 8601 with a UTC offset |
| `trip_id` | no | Carried through to the output; generated if missing |

- A place with `lat` and `lon` is used as given: no address lookup, no key
  needed, and its `name` appears unchanged in the output.
- A place with only a `name` is looked up, and the output carries the
  lookup's label so a wrong match is visible.
- Trips are always by car. One start and one end; no stops in between.

Three ways to hand it over, all taking the same object:

| How | Returns |
|---|---|
| `POST /api/route` with the object as the JSON body | `{ "trip": <trip details>, "start": { "name", "lat", "lon" } }`, or `{ "error": "..." }` with status 400 (bad request) or 502 (routing service problem) |
| `npm run route -- --input <file>` | The trip details JSON |
| `createRouteFromRequest(request, { apiKey })` from `server/services/routing.js` | `{ trip, start, raw }` |

The page at http://localhost:3000 sends this same object, and its
**load a trip request file** control sends a file as it is.

## Outside services

| Service | Used for | Key | Limits |
|---|---|---|---|
| Valhalla public server (`valhalla1.openstreetmap.de`, run by FOSSGIS) | Directions | None | One request a second; demo and testing use only; no uptime guarantee |
| HeiGIT geocoder (`api.heigit.org/pelias/v1`) | Typed address to coordinates | `ORS_API_KEY` | 3,000 lookups a day, 100 a minute on the free plan |
| OpenFreeMap (`tiles.openfreemap.org`) | Map imagery | None | No uptime guarantee |
| openrouteservice (`api.heigit.org/openrouteservice`) | Fallback directions, `--provider ors` only | `ORS_API_KEY` | 2,000 requests a day; leaves most freeway stretches unnamed |

All route data comes from OpenStreetMap; its credit must stay visible on the map.

## Output notes

- `path` has one entry for every point on the route line (hundreds for a short
  drive).
- `road` can hold two names joined with ` / `, for example
  `I 405 North / San Diego Freeway`. It is `null` for the last few metres.
- Each `eta` is an estimate: a stretch of road's time is shared out between
  its points, assuming free-flowing traffic.
- `stops[0].name` is the address lookup's label, not the text that was typed.
- A live sample is in [`sample_trip_irvine_laguna.json`](sample_trip_irvine_laguna.json).

## Known gaps

- Routing around closed areas is not built (Valhalla supports it through
  `exclude_polygons`).
- No hazard icons on the map yet.
- Checked in desktop Chrome only; the phone-width layout has not been checked.
- Plain JavaScript, not yet in the TypeScript layout from `CONTRIBUTING.md`.
