# Route builder and route test tool: requirements and how to run them

The route builder takes a start, a destination and a leave time, and returns
the route twice: a **check route** for the hazard check (the trip details
format, `trip_details_format.txt`, with a time and road for every point) and a
**map route** (the same line in the form of the front end's contract). Scope and decisions are
in [`PRD.md`](../PRD.md).

The page in `web/` is a **test tool**: it draws the map route so the team can
see a route and check the two outputs. It is not the product's front end,
which is built separately (see the team's front-end PRD) and calls
`POST /api/route`.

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
| `npm start` | Starts the route endpoint (`POST /api/route`) and the test tool page at http://localhost:3000 |
| `npm run route -- --input docs/sample_trip_request.json` | Reads a trip request file and prints the check route |
| `npm run route -- --input <file> --out check.json --map-out map.json` | Writes both outputs to files |
| `npm run route -- --from "<place>" --to "<place>"` | The same from typed places. `npm run route -- --help` lists the options |

Example without a key:

```
npm run route -- --from "33.656,-117.749" --to "33.543,-117.787" --depart 2026-11-26T07:15:00-08:00
```

## Input: the trip request

The front end hands the route builder one JSON object with the start, the end
and the start time. Two shapes are accepted.

### Shape 1: what the front end sends (front-end PRD, section 14)

```json
{ "from": "Irvine Spectrum Center", "to": "Main Beach, Laguna Beach", "depart": "now", "lang": "es" }
```

| Field | Required | Meaning |
|---|---|---|
| `from`, `to` | yes | The text the user typed. It is looked up. Text of the form `lat,lon` is used as coordinates |
| `depart` | yes | One of the four choices on the trip screen (below) |
| `lang` | no | Not used by the route step |

`depart` is turned into one exact start time, in Southern California time:

| Button on the trip screen | `depart` | Start time used | At 12:20 pm on December 12 |
|---|---|---|---|
| Leaving now | `"now"` | The current time | 12:20 pm |
| Later today | `"later_today"` | Halfway between now and midnight tonight | 6:10 pm |
| Tomorrow | `"tomorrow"` | Noon tomorrow | 12:00 pm, December 13 |
| Pick a time | An ISO 8601 time with a UTC offset | That time, as given | (as given) |

The start time used is written back as `depart_at` in the check route, so the
caller can show the user which time was checked. The trip id is generated.

### Shape 2: places as objects, an exact time

For a caller that already has coordinates or wants to set the trip id. The
example is in [`trip_request_format.txt`](../trip_request_format.txt):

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
| `POST /api/route` with the object as the JSON body | `{ "trip": <check route>, "map_route": <map route>, "start": { "name", "lat", "lon" } }`, or `{ "error": "<name>", "message": "..." }` with status 400 or 502 (see Errors below) |
| `npm run route -- --input <file>` | The check route; add `--map-out <file>` for the map route |
| `createRouteFromRequest(request, { apiKey })` from `server/services/routing.js` | `{ trip, mapRoute, start, raw }` |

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

## Errors

`POST /api/route` reports a problem with the error names of the front end's
contract. `error` is the name; `message` is a sentence for developers and logs.

```json
{ "error": "location_not_found", "message": "No location found for \"zzzz\"." }
```

| `error` | Status | When |
|---|---|---|
| `empty_query` | 400 | The start or the destination is blank or missing |
| `location_not_found` | 400 | The address lookup found no match |
| `bad_request` | 400 | Anything else wrong with the request, such as a `depart` that is not one of the four choices |
| `upstream_unavailable` | 502 | The routing or lookup service failed, or found no route between the two places |

The contract's `outside_coverage` is not sent by the route step; it does not
check the coverage area. It also does not send `candidates` ("Did you mean").

## Output: two routes from one request

Both are built from the same route, so they always agree.

| | Check route | Map route |
|---|---|---|
| Read by | The hazard check | The front end's map |
| Name in the `POST /api/route` response | `trip` | `map_route` |
| Points | Every point on the route line | Every point on the route line |
| Each point has | `lat`, `lon`, `eta`, `road` | Position only |
| Format | Trip details (`trip_details_format.txt`) | The front end's contract: `from`, `to`, `route` (GeoJSON line, miles, minutes) |
| Sample (Irvine Spectrum Center to Main Beach) | [`sample_check_route.json`](sample_check_route.json), 428 points | [`sample_map_route.json`](sample_map_route.json), 428 points |

### Check route

```json
{
  "trip_id": "demo-thanksgiving",
  "depart_at": "2026-11-26T07:15:00-08:00",
  "origin": {"name": "Irvine Spectrum, Irvine, CA, USA", "lat": 33.656444, "lon": -117.749381},
  "stops": [
    {"name": "Main Beach, Laguna Beach, CA", "lat": 33.5427, "lon": -117.7854,
     "arrive_at": "2026-11-26T07:29:41-08:00"}
  ],
  "path": [
    {"lat": 33.656466, "lon": -117.749109, "eta": "2026-11-26T07:15:00-08:00", "road": "Irvine Center Drive"},
    {"lat": 33.650736, "lon": -117.755715, "eta": "2026-11-26T07:16:55-08:00", "road": "I 405 North / San Diego Freeway"}
  ]
}
```

- `path` has every point on the route line (hundreds for a short drive). The
  hazard check thins it to a point about every 1.5 km itself, and builds the
  front end's map line and distance from the full path, so it needs all of
  them.
- `--spacing <metres>` on the command thins the path for a caller that wants
  fewer points (for example `--spacing 1500`). The first and last points are
  always kept. The server always sends every point.
- `road` is always text. It can hold two names joined with ` / `. Where the
  routing service has no name (usually the last few metres into a car park),
  it is exactly `(unnamed road)`, the label the hazard check looks for.
- Each `eta` is an estimate: a stretch of road's time is shared out between
  its points, assuming free-flowing traffic. It is worked out on the full
  line before thinning, so thinning does not change any time.
- `origin` is the start, in the same form as a stop: the looked-up name and
  position. It is an addition to `trip_details_format.txt`, which has no
  field for the start; the hazard check reads it as an optional field.
  Its position is the place that was looked up; the first point of `path` is
  the nearest point on a road, so the two differ by a few metres.
- The stop has no `leave_at`. `trip_details_format.txt` shows one, but the
  front end sends only a start time (`depart`), so it was removed.
- `stops[0].name` is the address lookup's label when the place was looked up,
  and the name as given when it came with coordinates.

### Map route

The map route matches the `from`, `to` and `route` fields of the front end's
trip contract exactly (`docs/API.md` and `frontend/src/lib/contract.ts` on the
`feat/web-prototype` branch), so the backend can copy the three fields into
its `POST /trip` response.

```json
{
  "from": {"label": "Irvine Spectrum, Irvine, CA, USA", "lat": 33.656444, "lng": -117.749381},
  "to": {"label": "Main Beach, Laguna Beach, CA", "lat": 33.5427, "lng": -117.7854},
  "route": {
    "geometry": {
      "type": "LineString",
      "coordinates": [[-117.749109, 33.656466], [-117.749066, 33.656095]]
    },
    "distance_miles": 9.9,
    "duration_minutes": 15
  }
}
```

- **Longitude first.** Each pair in `coordinates` is `[longitude, latitude]`,
  as the GeoJSON standard requires. This is the opposite order from the named
  `lat` / `lon` fields in the check route. Read as latitude first, a Southern
  California point gives a latitude of about -117, which does not exist, and
  the map draws nothing.
- `route.geometry` is a bare GeoJSON LineString (no Feature envelope). In
  MapLibre: `map.addSource('route', { type: 'geojson', data: mapRoute.route.geometry })`.
- `from` and `to` use **`lng`**, as the front end's contract does. The check
  route uses `lon`, as the hazard check does. Same value, two spellings.
- To place the start and end pins, use `from` and `to` rather than picking a
  pair out of `coordinates`.
- `distance_miles` is the length of the line, to one decimal place.
  `duration_minutes` is the driving time in whole minutes, assuming
  free-flowing traffic.
- It has no times and no road names; those are in the check route.

## Known gaps

- Routing around closed areas is not built (Valhalla supports it through
  `exclude_polygons`).
- No hazard icons on the map yet.
- Checked in desktop Chrome only; the phone-width layout has not been checked.
- Plain JavaScript, not yet in the TypeScript layout from `CONTRIBUTING.md`.
