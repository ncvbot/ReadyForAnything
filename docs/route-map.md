# Route map: requirements and how to run it

The route builder takes a start, a destination and a leave time, and returns
the route twice: a **check route** for the hazard check (the trip details
format, `trip_details_format.txt`, with a point about every 1.5 km) and a
**map route** for drawing (the full line as GeoJSON). The page draws the map
route. Scope and decisions are in [`PRD.md`](../PRD.md).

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
| `npm run route -- --input docs/sample_trip_request.json` | Reads a trip request file and prints the check route |
| `npm run route -- --input <file> --out check.json --map-out map.json` | Writes both outputs to files |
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
| `POST /api/route` with the object as the JSON body | `{ "trip": <check route>, "map_route": <map route>, "start": { "name", "lat", "lon" } }`, or `{ "error": "..." }` with status 400 (bad request) or 502 (routing service problem) |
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

## Output: two routes from one request

Both are built from the same route, so they always agree.

| | Check route | Map route |
|---|---|---|
| Read by | The hazard check | The front end's map |
| Name in the `POST /api/route` response | `trip` | `map_route` |
| Points | The first point, one about every 1.5 km, and the last | Every point on the route line |
| Each point has | `lat`, `lon`, `eta`, `road` | Position only |
| Format | Trip details (`trip_details_format.txt`) | GeoJSON line plus two labels |
| Sample (Irvine Spectrum Center to Main Beach) | [`sample_check_route.json`](sample_check_route.json), 12 points | [`sample_map_route.json`](sample_map_route.json), 428 points |

### Check route

```json
{
  "trip_id": "demo-thanksgiving",
  "depart_at": "2026-11-26T07:15:00-08:00",
  "stops": [
    {"name": "Main Beach, Laguna Beach, CA", "lat": 33.5427, "lon": -117.7854,
     "arrive_at": "2026-11-26T07:29:41-08:00", "leave_at": null}
  ],
  "path": [
    {"lat": 33.656466, "lon": -117.749109, "eta": "2026-11-26T07:15:00-08:00", "road": "Irvine Center Drive"},
    {"lat": 33.650736, "lon": -117.755715, "eta": "2026-11-26T07:16:55-08:00", "road": "I 405 North / San Diego Freeway"}
  ]
}
```

- A point is kept each time 1.5 km has been driven since the last kept point.
  The first and last points of the route are always kept. Change the spacing
  with `--spacing <metres>` (0 keeps every point).
- A road shorter than the spacing can fall between two points and not appear.
- `road` can hold two names joined with ` / `. It is `null` where the routing
  service has no name.
- Each `eta` is an estimate: a stretch of road's time is shared out between
  its points, assuming free-flowing traffic. It is worked out on the full
  line before thinning, so thinning does not change any time.
- `stops[0].name` is the address lookup's label when the place was looked up,
  and the name as given when it came with coordinates.

### Map route

```json
{
  "from_label": "Irvine Spectrum, Irvine, CA, USA",
  "to_label": "Main Beach, Laguna Beach, CA",
  "line": {
    "type": "Feature",
    "properties": {},
    "geometry": {
      "type": "LineString",
      "coordinates": [[-117.749109, 33.656466], [-117.749066, 33.656095]]
    }
  }
}
```

- **Longitude first.** Each pair in `coordinates` is `[longitude, latitude]`,
  as the GeoJSON standard requires. This is the opposite order from the named
  `lat` / `lon` fields in the check route. Read as latitude first, a Southern
  California point gives a latitude of about -117, which does not exist, and
  the map draws nothing.
- `line` is a complete GeoJSON Feature. Hand it to the map library as it is:
  in MapLibre, `map.addSource('route', { type: 'geojson', data: mapRoute.line })`.
  Leaflet takes the same object with `L.geoJSON(mapRoute.line)`.
- To place the start and end pins, use the named positions (`start` in the
  response, `stops[0]` in the check route) rather than picking a pair out of
  `coordinates`.
- `from_label` and `to_label` are the names for the two pins.
- It has no times and no road names; those are in the check route.

## Known gaps

- Routing around closed areas is not built (Valhalla supports it through
  `exclude_polygons`).
- No hazard icons on the map yet.
- Checked in desktop Chrome only; the phone-width layout has not been checked.
- Plain JavaScript, not yet in the TypeScript layout from `CONTRIBUTING.md`.
