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
| `npm test` | Runs the 14 tests. Needs no key and no network |
| `npm start` | Starts the page at http://localhost:3000 |
| `npm run route -- --from "<place>" --to "<place>"` | Prints the trip details JSON. `npm run route -- --help` lists the options |

Example without a key:

```
npm run route -- --from "33.656,-117.749" --to "33.543,-117.787" --depart 2026-11-26T07:15:00-08:00
```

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
