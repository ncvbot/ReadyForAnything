# Product Requirements Document: Neighborhood Disaster Brief

**Working title:** Neighborhood Disaster Brief (placeholder, rename freely)
**Status:** Draft 2, December 12, 2026 (see section 13 for what changed from Draft 1)
**Owner:** Cheryl Aday
**Context:** Build-day project using Tavily (live web search) and Claude

---

## 0. Current focus (added in Draft 2)

This workstream covers **routing and mapping only**:

1. Take a starting point, a destination and a departure time.
2. Produce two outputs from that route (section 8.6):
   - a **check route** in the team's trip details format
     (`trip_details_format.txt`), with a time and road for every point of
     the line, for the hazard check;
   - a **map route**, the full line as GeoJSON, for drawing.
3. Show the map route on a map, possibly with hazard icons along it. The
   page in this workstream (`web/`) is a **test tool** for checking routes; the
   product's map is built by the front end from the map route.

The search for disasters and issues along the route (Tavily) is built
separately by a teammate, using the route output as its input. The sections
below on the disaster brief describe the wider product and are not part of this
workstream.

## 1. Summary

A web app that gives a resident one page for their neighborhood during any local
disaster. The resident enters a postal code. The app searches the live web,
reads the official local pages, and returns a short, plain-language brief with a
source link and timestamp on every line. A map shows what is open and closed,
and gives directions from point A to point B that route around closed areas.

## 2. Problem

Wildfire already has strong tools (Watch Duty, the CAL FIRE incident map).
Other local disasters do not: earthquake, flood, long power outage, water
contamination, chemical spill, heat wave. For those, the information a resident
needs is scattered across city, county, utility, water district, school
district, and relief organization websites, and it changes hourly.

Residents end up checking many sites, or relying on social media posts with no
source.

## 3. Target users

| User | Need |
|---|---|
| Resident in the affected area | "Is my water safe? Is power out? Where do I go?" |
| Family member checking on a relative elsewhere | Same questions, for a postal code they do not live in |
| Neighborhood volunteer or block captain | A trustworthy summary to pass on to neighbors |

## 4. Goals and non-goals

### Goals
1. Produce a sourced brief for any United States postal code in under 60 seconds.
2. Every statement in the brief carries a source link and a retrieval time.
3. Show open and closed places on a map.
4. Give directions between two points that avoid known closed areas.

### Non-goals (for this version)
- Replacing emergency alerts or 911. The app is a summary, not an alert system.
- Wildfire tracking (already well served).
- Live traffic.
- User accounts and login.
- Native phone apps (the web page must work well on a phone instead).

## 5. User stories

1. As a resident, I enter my postal code and see a brief of what is happening
   near me, so I do not have to check ten websites.
2. As a resident, I tap any line in the brief and open the official page it came
   from, so I can confirm it.
3. As a resident, I see shelters, closures, and help points on a map.
4. As a resident, I ask for directions to a shelter and get a route that avoids
   closed areas.
5. As a volunteer, I copy the brief as plain text to share with neighbors.

## 6. Features and priority

### Priority 0: must have for the demo

**6.1 Disaster brief**
- Input: postal code, plus optional free-text description of the event.
- If no description is given, detect the most likely current local event from
  news in the last 24 hours. If nothing is found, say so plainly.
- Output sections (show a section only when sourced information exists):
  - What happened
  - Water (safe, boil notice, outage)
  - Power (outage area, estimated restoration)
  - Roads and transit (closures)
  - Schools and public buildings
  - Shelters and help points (supplies, charging, medical)
  - Official instructions (evacuate, shelter in place, none)
- Each line shows: statement, source name, source link, time retrieved.
- A "last updated" time and a refresh button.

**6.2 Map**
- Centered on the postal code.
- Pins for shelters, help points, and closures, each with a popup showing the
  brief line and its source link.
- Closed areas drawn as shaded shapes.
- Possibly: hazard icons along the route, placed from the results of the
  search for issues. MapLibre supports custom icons, either as markers or as
  an icon layer. Whether we need them is not yet decided.

**6.3 Directions from point A to point B**
- Start: typed address or "use my location."
- End: typed address or a tapped map pin (for example a shelter).
- Route drawn on the map, with distance and estimated time.
- Route avoids closed areas listed in the brief.
- Modes: driving and walking.

### Priority 1: stretch
- Needs and offers board ("I need a ride," "I have a generator"), with simple
  matching. No accounts; posts expire after 24 hours.
- Copy brief as plain text.
- Spanish version of the brief.

### Priority 2: later
- Check-in list for older or isolated neighbors.
- Works offline with a saved local map.
- Recovery phase guide (aid applications, insurance, deadlines).

## 7. Trust and safety requirements

These are requirements, not suggestions. In a disaster, a wrong answer is worse
than no answer.

1. **Official sources first.** Prefer government, utility, school district, and
   recognized relief organization pages. Label news sources as news. Do not use
   social media posts as a source.
2. **No source, no statement.** If the app cannot find sourced information for a
   section, it shows "No official information found" for that section. It never
   guesses or fills gaps from general knowledge.
3. **Timestamps everywhere.** Each line shows when it was retrieved. Lines older
   than 6 hours are visibly marked as possibly out of date.
4. **Flag disagreement.** When two sources conflict, show both and say they
   conflict.
5. **Permanent banner:** "This is a summary of public sources and may be out of
   date. In an emergency call 911. Follow official instructions."
6. **Directions disclaimer:** routes use known closures only and do not reflect
   live road conditions.
7. **Privacy:** do not store the user's location or addresses. Do not put
   location or addresses in web address query strings.

## 8. Technical approach

### 8.1 Components

| Piece | Choice | Notes |
|---|---|---|
| Live web search and page reading | Tavily (search and extract) | Search with news topic and one-day time range; extract to read official pages in full |
| Summarizing and structuring | Claude, through the Anthropic API | Returns structured JSON matching the data model below |
| Map display | MapLibre GL JS | Open source, permissive license |
| Map imagery | OpenFreeMap | No key needed; no uptime guarantee, acceptable for a demo |
| Directions | Valhalla, on the public server run by FOSSGIS (`valhalla1.openstreetmap.de`) | No key. Returns road names for freeways and state routes, which the search along the route needs. Demo and testing use only; no uptime guarantee. Gives route data only, no map display |
| Address lookup | HeiGIT geocoder (the openrouteservice account) | Free key, stored as `ORS_API_KEY` |
| Directions fallback | openrouteservice | Same key. Kept in the code (`--provider ors`) but leaves most freeway stretches unnamed |
| Backend | Small Node.js server | Holds all keys; the browser never sees them |
| Frontend | Single responsive web page | Phone screen first |

### 8.2 Flow

1. Browser sends postal code to the backend.
2. Backend looks up the postal code's coordinates and place names
   (HeiGIT address lookup).
3. Backend runs Tavily searches for the place names (event, water, power, roads,
   schools, shelters), limited to the last 24 hours.
4. Backend runs Tavily extract on the most relevant official pages.
5. Backend sends the extracted text to Claude with strict instructions: use only
   the supplied text, attach the source to every statement, return JSON.
6. Backend looks up coordinates for any addresses in the brief.
7. Browser renders the brief and the map.
8. For directions, the browser sends start and end to the backend, which looks
   up any typed address, calls Valhalla, and returns the route in the trip
   details format. Routing around closed areas (step 6 of the build order) is
   not built yet.

### 8.3 Data model

```json
{
  "postal_code": "string",
  "place_names": ["string"],
  "event_summary": "string or null",
  "generated_at": "ISO 8601 time",
  "items": [
    {
      "category": "event | water | power | roads | schools | shelters | instructions",
      "statement": "string",
      "status": "open | closed | warning | info",
      "source_name": "string",
      "source_url": "string",
      "source_type": "official | news",
      "retrieved_at": "ISO 8601 time",
      "location": { "longitude": 0, "latitude": 0, "address": "string" },
      "closed_area": "GeoJSON polygon or null",
      "conflicts_with": ["item index"]
    }
  ]
}
```

`location` and `closed_area` are optional. An item with neither appears in the
brief only, not on the map.

### 8.4 Known limits and constraints

| Constraint | Detail |
|---|---|
| Valhalla public server | At most one request a second; an identifying User-Agent; demo and testing use only; may be withdrawn without notice. Call it from the backend only |
| HeiGIT free plan | 3,000 address lookups a day, 100 a minute; 2,000 openrouteservice directions requests a day, 40 a minute (fallback only) |
| Avoid areas | Valhalla's route request accepts `exclude_polygons` (one or more rings of longitude, latitude pairs; roads crossing them are avoided). Confirmed in its documentation and with one test request on December 12, 2026: a box across CA 133 moved the Irvine to Laguna Beach route onto Culver Drive, Newport Coast Drive and Pacific Coast Highway. Not yet built into the app; any size limit on the public server is not yet checked. The openrouteservice limits from Draft 1 (200 square kilometers total, routes up to 150 kilometers) apply only if the fallback is used |
| Route times | Estimated for free-flowing traffic. The time at each point is shared out along each stretch of road, not measured |
| Coordinate order | MapLibre and openrouteservice use longitude first, then latitude; Valhalla requests use named `lat` and `lon` fields |
| Attribution | OpenStreetMap credit must remain visible on the map |
| Tavily | Search and extract work without a key within a fair-use limit; use a key for reliability |
| Caching | Cache each postal code's brief for 10 minutes to stay inside free limits |

### 8.5 Engineering rules for this project

- Write original code. Do not copy code from GPL or AGPL licensed projects.
- Add in-code comments explaining what each function does and why.
- All keys live in environment variables on the server. Never commit keys.
  Include a `.env.example` file listing the variable names.
- Pin exact versions of libraries. No unversioned links.
- Before relying on any library call or endpoint, check it against the current
  official documentation. Several details in this document came from
  documentation reading, not from running code.
- Keep the folder layout simple and labeled:

```
/server        backend routes and service clients
/server/services   tavily, claude, routing (one file each)
/web           the route test tool: page, styles, and map code (not the product's front end)
/docs          this document and notes
/tests         tests for the brief builder and routing
```

### 8.6 Route outputs: check route and map route

One route request produces two JSON outputs. They come from the same route, so
they always agree. Field-by-field detail and samples are in
`docs/route-map.md`.

| | Check route | Map route |
|---|---|---|
| Purpose | Input to the hazard check: where the traveller is, when, and on which road | Drawing the route on the map |
| Points | Every point on the route line | Every point on the route line |
| Each point | `lat`, `lon`, `eta` (ISO 8601 with offset), `road` | Position only |
| Format | Trip details (`trip_details_format.txt`): `trip_id`, `depart_at`, `stops`, `path` | `from` and `to` (each `label`, `lat`, `lng`) and `route`: `geometry` (a bare GeoJSON LineString), `distance_miles`, `duration_minutes` |
| Coordinate order | Named fields, `lat` and `lon` | **Longitude first**: each pair is `[longitude, latitude]`, as GeoJSON requires |
| Sample drive (Irvine Spectrum Center to Main Beach, 16 kilometers) | 428 points | 428 points |

Requirements:

1. **The check route carries every point of the route line.** The hazard
   check (branch `feat/hazard-check`, as of 12:18 pm on December 12, 2026)
   thins the path to a point about every 1.5 kilometers itself, and builds the
   front end's map line and distance from the full path. A thinned path would
   make that map line cut corners. Earlier the same day this requirement was
   a point every 1.5 kilometers, because the hazard check's notes then asked
   for that; the thinning code is kept as an option (`--spacing`), off by
   default.
2. **Times are worked out on the full line before any thinning**, so
   thinning never changes an `eta` or the arrival time.
3. **The map route is GeoJSON** because MapLibre and Leaflet both draw it as
   it is, with no conversion step, and the front-end PRD already uses GeoJSON
   for advisory areas. (The front-end PRD's data contract names an encoded
   line for the route; it allows field changes that keep the meaning.)
4. **Longitude first is documented wherever the map route is described.** Pins
   are placed from named `lat` / `lon` positions, never by picking a pair out
   of the GeoJSON line.
5. **Each output can be saved as its own file** (`--out` and `--map-out` on
   the command; two download buttons on the test page). `POST /api/route`
   returns both in one response, as `trip` and `map_route`.

6. **`road` is always text in the check route.** Where the routing service
   has no name for a stretch (usually the last few meters into a car park),
   the check route writes exactly `(unnamed road)`. This is the hazard check's
   own label: its code declares `road` as text and looks for this value to
   leave unnamed stretches out of its descriptions of where an advisory
   applies. Before this decision the check route wrote `null`.

7. **The check route names the start as `origin`**, with `name`, `lat` and
   `lon`, in the same form as a stop. The original trip details format had a
   place for stops but none for the start; the hazard check has an optional
   `origin` field and uses it to say where the trip begins.

8. **The stop has no `leave_at`.** The original trip details format had a
   time for leaving the destination. The front end sends only a start time
   (`depart`), and the hazard check has no stay length, so the field is
   removed. `depart_at` and `arrive_at` stay.

9. **The map route matches the front end's contract exactly** (`docs/API.md`
   and `frontend/src/lib/contract.ts` on the `feat/web-prototype` branch):
   `from` and `to` as `label`, `lat`, `lng`; `route.geometry` as a bare
   GeoJSON LineString; `route.distance_miles`; `route.duration_minutes`. The
   front end checks every response against that contract and shows the user
   an error when a field is wrong. Note the two spellings: `lng` in the map
   route (front end), `lon` in the check route (hazard check).

### 8.7 Route input: the front end's request and the start time

The route step accepts the request the front-end PRD (section 14) says the
front end sends:

```json
{ "from": "Irvine Spectrum Center", "to": "Main Beach, Laguna Beach", "depart": "now", "lang": "es" }
```

- `from` and `to` are the text the user typed. The route step looks them up.
- `lang` is not used by the route step.
- The earlier request shape (`start`, `end`, `depart_at`, optional `trip_id`;
  `trip_request_format.txt`) is still accepted, for a caller that already has
  coordinates.

`depart` carries one of the four choices on the trip screen. The route step
turns it into one exact start time, because every `eta` on the route is
counted from it:

| Choice on the trip screen | `depart` value | Start time used |
|---|---|---|
| Leaving now | `"now"` | The time now |
| Later today | `"later_today"` | Halfway between now and midnight tonight. At 12:20 pm that is 6:10 pm; at 9:00 pm it is 10:30 pm |
| Tomorrow | `"tomorrow"` | Noon tomorrow |
| Pick a time | An ISO 8601 time with a UTC offset | The time specified |

Requirements:

1. **All four are worked out in Southern California time** (the coverage
   region), whatever clock the server runs on, and written with the UTC
   offset.
2. **The start time used is returned** as `depart_at` in the check route, so
   the front end can show the user which time was checked.
3. **"Later today" is given to the minute** and is never earlier than now.
4. A `depart` value that is none of the four is refused with a message naming
   the field.
5. **The route step does not limit how far ahead or back the start time is.**
   The front end limits trips to the next 48 hours (front-end PRD 7.4). If a
   time outside that reaches the route step anyway, it builds the route. The
   hazard check applies its own limit (15 minutes back, 48 hours ahead) and
   will refuse such a trip.
6. **Errors use the names in the front end's contract**, as `error`, with a
   sentence for developers as `message`: `empty_query` (blank start or
   destination), `location_not_found` (no match for a place), `bad_request`
   (anything else wrong with the request) and `upstream_unavailable` (an
   outside service failed). The route step does not send `outside_coverage`
   or "Did you mean" `candidates`.

The front-end PRD does not say what clock time "Later today" and "Tomorrow"
mean; the two rules above are this workstream's decision and should be
confirmed with the front end.

## 9. Acceptance criteria

1. Entering a valid postal code returns a brief, or a clear "nothing found"
   message, within 60 seconds.
2. Every line in the brief has a working source link and a retrieval time.
3. With search results that contain no information about water, the Water
   section reads "No official information found" (tested with fixed sample
   input).
4. Map loads on a phone-width screen and shows pins for every item that has a
   location.
5. Directions between two addresses draw a route with distance and time.
6. With a closed area between start and end, the returned route does not cross
   the closed area.
7. No key appears in any file sent to the browser.
8. The safety banner is visible on every screen.

## 10. Suggested build order

| Step | Deliverable | Demo value |
|---|---|---|
| 1 | Backend route: postal code in, Tavily results out | Proves live search works |
| 2 | Claude turns results into the JSON data model | The core of the product |
| 3 | Page renders the brief with sources and timestamps | First complete demo |
| 4 | Map with pins | Visual impact |
| 5 | Directions from A to B | Requested feature |
| 6 | Directions avoiding closed areas | The differentiator |
| 7 | Stretch features from Priority 1 | Only if time remains |

Stop after any step and there is still something to show.

## 11. Demo script (3 minutes)

1. State the problem: "Fire has an app. Nothing else does."
2. Enter a postal code with a real current event (pick one that morning; keep a
   saved example as a backup in case nothing is happening).
3. Show the brief. Tap one line to open its official source.
4. Show the map and tap a shelter pin.
5. Ask for directions to the shelter; show the route going around a closure.
6. Close with the trust rules: sourced, timestamped, never guesses.

## 12. Assumptions and open questions

### Assumptions made in this draft
- One build day, small team.
- United States postal codes only.
- A web page, not a phone app.
- Node.js backend (the Tavily command-line tool also requires Node.js 20.1 or
  later, so one runtime covers both).

### Open questions
1. How many hours and how many people? (Decides whether steps 5 to 7 are
   realistic.)
2. Final product name.
3. Does the event require a specific Tavily feature to be shown (for example
   crawl or research)?
4. How are closed areas obtained when official pages give only street names?
   First version suggestion: Claude extracts the street segment, the app looks
   up its coordinates and draws a small box around it.
5. Which Claude model to call (trade-off between speed and quality).

## 13. Changes from Draft 1 (December 12, 2026)

1. **Scope.** Added section 0: this workstream is routing and mapping only.
   The search along the route is a teammate's.
2. **Directions provider changed from openrouteservice to Valhalla.** On a live
   test route (Irvine Spectrum Center to Main Beach, Laguna Beach),
   openrouteservice returned no road name for 266 of 306 route points,
   including the freeway and canyon stretches. Valhalla returned names for all
   but the last 4 of 437 points. Road names are what the search along the route
   runs on. Sections 8.1, 8.2 and 8.4 are updated. Both recorded responses are
   in `tests/fixtures/`.
3. **Address change for openrouteservice.** Its API moved from
   `api.openrouteservice.org` to `api.heigit.org` during 2026, and accounts are
   now created at `account.heigit.org`.
4. **Map.** Added hazard icons along the route as a possible requirement
   (section 6.2).
5. **Two route outputs (decided December 12, 2026).** Added section 8.6: a
   check route with a point every 1.5 kilometers for the hazard check, and a
   map route as a GeoJSON line (longitude first) for drawing. Before this, one
   output carried every point of the line for both uses.
6. **Unnamed roads (decided December 12, 2026).** The check route writes
   `(unnamed road)` instead of `null` where a stretch has no name, to match
   the hazard check (section 8.6, requirement 6).
7. **Route input and start times (decided December 12, 2026).** Added section
   8.7: the route step accepts the front end's `from` / `to` / `depart`
   request, and translates the four start-time choices (now; later today =
   halfway to midnight; tomorrow = noon; pick a time = as specified).
8. **Map page relabeled as a test tool (decided December 12, 2026).** The
   page in `web/` is kept for checking routes and is labeled as a test tool
   on the page and in the docs. The product's map belongs to the front end.
9. **No start-time limit in the route step (decided December 12, 2026).** The
   front end enforces the 48-hour window; the route step runs whatever time
   it is given (section 8.7, requirement 5).
10. **`origin` added to the check route (decided December 12, 2026).** The
    start's looked-up name and position are written as `origin` (section 8.6,
    requirement 7).
11. **`leave_at` removed from the check route (decided December 12, 2026).**
    See section 8.6, requirement 8.
12. **Map route matched to the front end's contract (decided December 12,
    2026).** Bare line, `from` / `to` with `label`, `lat`, `lng`, plus
    `distance_miles` and `duration_minutes` (section 8.6, requirement 9).
    This replaces the `from_label` / `to_label` / `line` form agreed earlier
    the same day.
13. **Error names (decided December 12, 2026).** Errors from the route step
    use the front end's error names (section 8.7, requirement 6).
14. **Check route back to every point (decided December 12, 2026).** The
    updated hazard check thins the path itself and draws the map line from
    it, so the check route again carries every point (section 8.6,
    requirement 1). This reverses the 1.5-kilometer spacing in change 5. The
    map route is kept as a second output.
