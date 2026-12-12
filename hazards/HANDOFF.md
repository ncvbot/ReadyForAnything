# Hazard check: handoff

Status as of 2026-12-12 (Claude Community x Tavily Build Day, Orange County). Branch `feat/hazard-check`.
This doc is written so a teammate (or their Claude session) can pick up the hazard step without asking questions.

---

## 1. What this is and where it fits

**Ready for Anything** tells people in Southern California whether natural-hazard advisories affect a place or a drive, now or in the next 48 hours, with a source for every advisory. The front-end PRD is `docs/front-end-prd.md` on branch `docs/front-end-prd`, and it is the reference for scope. **`docs/PLAN.md` on `main` is outdated; ignore it.**

The trip check is split across the team:

| Step | Owner | State |
|---|---|---|
| Routing: start + destination + departure -> path with ETAs | routing teammate | not merged; `src/route.ts` here is a **test-only** stand-in (OSRM demo router) |
| **Hazard info (this folder)**: trip -> every hazard that applies, sorted by timing, with sources | this branch | working, tested |
| Explanation: hazard JSON -> plain-language summary (Claude) | next step | not started; input is `out/{trip_id}.json` |
| Backend (Firebase) and front end | teammates | placeholder site on branch `claude/project-thread-vgl2c3` |

`runCheck()` in `src/hazards.ts` is a plain async function (no CLI, no globals except the recorder), so it can be called from a Firebase Cloud Function as is.

---

## 2. Product decisions (made 2026-12-12)

These came from a clarification round with the owner of this step and refine the PRD. **Front end: please note the first three, they change what you receive.**

1. **Arrival window, no stay length.** The user doesn't say how long they stay. The destination is checked from **3 hours before arrival to 3 hours after** (`ARRIVAL_BUFFER_H`), so something peaking shortly after arrival (e.g. a king tide) still counts.
2. **"Active, but not during your trip" is its own section.** Alerts that are active somewhere on the route but not when the traveler is there are returned separately, each with a reason ("ends Sat 13:30, 4 h 32 min before you get there" / "starts ..., after you have passed through"). Front end: show this collapsed.
3. **Facts plus neutral timing hints only.** Each finding has a `timing` string ("until Mon, Dec 14, 12:00"). No advice beyond official instructions (PRD §8).
4. **A to B only.** One origin, one destination. No multi-stop, no round trip. `stops` must hold exactly one entry.
5. **Departure from now to 48 hours ahead** (PRD §7.4). Anything else is rejected with a clear message. Checking past trips is not a feature. (An early version replayed Thanksgiving 2026 at Laguna Beach; that was only the motivating story for the project and has been removed.)
6. **Everything hazard-related, natural hazards plus their effects**: official alerts, king tides and beach conditions, news and local reports (labelled reported), forecast risk, hazard road closures, power shutoffs, boil-water notices, evacuations. No crime or ordinary crashes (PRD §3 non-goals). *Built so far: official alerts, king tides, local reports. The rest are next steps (§9).*
7. **Tides: only king tides are flagged.** A high tide is a king tide if it is in the top 2.5% of that station's predicted highs for the year (about 6.8 ft above MLLW at Newport Beach, 6.78 ft at La Jolla). Ordinary tides around arrival are listed as notes.
8. **Southern California only** (PRD §3): the nine counties in PRD §23 (still an open question there; change them in `src/region.ts`). A route that leaves the region is still checked for the part inside it, with a note.

---

## 3. How a check runs (`runCheck` in `src/hazards.ts`)

1. **Time.** Departure comes from the trip file or `--depart`. The whole trip shifts with it. Rejected if in the past (15 min grace) or more than 48 h ahead. Arrival = `stops[0].arrive_at` if given, else the last path ETA. Destination window = arrival ± 3 h. `recheck_suggested` = departure more than 6 h away (PRD §7.4 nudge).
2. **Path.** Used as given. If `path` is empty, the test router fills it (about one point per 1.5 km, with ETA and road name).
3. **Zones and coverage.** weather.gov `/points` for every path point and the destination (deduped by rounded coordinate), plus each forecast zone's name.
   - **Coastal** = weather.gov puts the point in a marine zone, or the land zone's name contains "Coast" or "Beach" but not "Inland" (e.g. "Orange County Coastal", "Los Angeles County Beaches", "Malibu Coast" are coastal; "Los Angeles County Inland Coast including Downtown Los Angeles" is not).
   - **Beach points over the water.** weather.gov returns a marine zone (e.g. `PZZ740`) with no county for some beach coordinates (La Jolla Shores, Ventura Pier, Imperial Beach). The destination then takes its land zones from where the route ends, so land alerts (High Surf, Coastal Flood) are not missed, and it is marked coastal.
   - **Covered** = the point's county zone is in `REGION.counties`.
4. **Hazard sources.** Every source in `SOURCES` gets the covered spots and the destination and returns **findings in one shape** (`src/sources/types.ts`). Nothing in `hazards.ts` is specific to any one hazard.
5. **Sort.** A finding applies to a spot if its area covers the spot (zone match, or within a radius of a point) **and** its time overlaps the traveler's time there (a path point's ETA, or the destination window). Applies somewhere -> `during_trip` (with `where`: roads with times, and/or "Destination, around arrival HH:MM"). Otherwise -> `not_during_trip` with a `reason`.
6. **Local reports.** One Tavily search for the destination (skipped outside coverage). Unstructured; for the Claude step to read.

### Sources today

| Source | File | What it returns |
|---|---|---|
| weather.gov active alerts | `sources/nws-alerts.ts` | One finding per alert (deduped across zones). `type` from the event name (PRD types), `severity` take_action for Warning / Evacuation / Emergency / Extreme, else heads_up. Official text kept unchanged in `details` and `raw`. Area = the alert's UGC zones. |
| NOAA tide predictions | `sources/tides.ts` | Only when the destination is coastal. Nearest NOAA tide-prediction station within 25 km (from NOAA's station list), king-tide level for that station and year, predictions for the next 4 days. King tides on the trip day(s) become findings (`type: flood`, from 1 h before the peak to 1 h after). The tide table around arrival goes in `notes`. |

### Local reports (Tavily, `src/search.ts`)

- Query: `Current weather alerts, wildfire, flooding, closures or power shutoffs near {place}, {county} County` (a trip may set `stops[0].search_query` to override).
- `searchDepth: advanced`, `maxResults: 5`, `includeRawContent: markdown`, `timeRange: day`, `maxAgeHours: 6` (pages fetched within 6 h), `includePublishedDate: true`.
- `includeDomains` comes from `src/region.ts`: federal hazard agencies, `*.ca.gov`, `*.ca.us`, the nine counties' own and emergency sites, air-quality districts, utilities, and regional news. A wildcard `*.gov` was tried and dropped because it returned other states' sites.
- Each result gets `source_type`: `official` (any `.gov`/`.mil`, or an official domain in region.ts) or `reported` (news; PRD §9.4).

---

## 4. Input: trip file (`src/types.ts`)

```jsonc
{
  "trip_id": "oc-canyon",
  "depart_at": "2026-12-12T13:00:00-08:00",           // ISO with offset; --depart overrides
  "origin": { "name": "Irvine Spectrum", "lat": 33.65, "lon": -117.74 },  // only needed when path is empty
  "stops": [{ "name": "Silverado Canyon", "lat": 33.747, "lon": -117.637,
              "arrive_at": "...",                       // optional; default = last path ETA
              "search_query": "..." }],                 // optional; default query above
  "path": [{ "lat": 0, "lon": 0, "eta": "ISO", "road": "El Toro Road (CR S18)" }]   // [] = fill with test router
}
```

**Routing teammate:** fill `path` with points about every 1-2 km, each with `eta` (ISO with offset) and `road`. That is all this step needs from you; it then never calls OSRM.

---

## 5. Output: `out/{trip_id}.json` (`CheckResult` in `src/hazards.ts`)

Top level: `trip_id, checked_at, depart_at, arrive_at, destination, destination_window{from,to}, recheck_suggested, coverage{region, destination_covered, points_outside, note}, path_source, points[], findings{during_trip[], not_during_trip[]}, sources[], local_reports, trip`.

Each finding (during or not during):

| Field | Meaning | PRD §14 `Advisory` field |
|---|---|---|
| `id` | stable id (NWS alert URN, or `noaa-tide-{station}-{time}`) | `id` |
| `type` | wildfire, flood, debris_flow, earthquake, heat, wind, winter_storm, tsunami, smoke, other | `type` |
| `severity` | `heads_up` / `take_action` | `severity` |
| `title` | the source's own name, e.g. "Wind Advisory" | `official_name` |
| `summary`, `details` | official headline and text, unchanged | `source_excerpt` |
| `starts`, `ends`, `timing` | local ISO times; `ends` null = until further notice | `starts_at`, `ends_at` |
| `relation` | `at_location` (touches the destination) or `on_route` | `relation` (`near_route` not built yet) |
| `where` | roads with times, and/or "Destination, around arrival HH:MM" | `location_label` |
| `reason` | not-during-trip only: why it doesn't apply | (new, see decision 2) |
| `verification` | `official` / `reported` | `verification` |
| `source` | `{ name, url }` | `sources[0]` (`retrieved_at` = `checked_at`) |
| `area` | `{zones}` or `{lat, lon, radius_km}` | (`geometry` not sent yet; see §9) |
| `raw` | the source's own record, unchanged | |

Not yet produced (Claude step or later): translated `title`/`summary`, `status` (clear / heads_up / take_action), `distance_miles`, `route_order`, GeoJSON geometry.

`points[]` gives each path point and the destination with zones, `coastal`, `covered`, and `findings_in_effect` (finding ids in effect there and then). It is enough to draw the route and number markers.

`sources[]` gives each source's status (`ok` / `skipped` / `error` with a message) and readable `notes` (e.g. the tide table). One source failing never fails the check.

---

## 6. Region config (`src/region.ts`)

The only place with region-specific values: region name, time zone, covered counties (weather.gov county zone ids), official domains, news domains. PRD §3 asks for the region to be a single swappable setting; no other file names a place. (Test trips and fixtures do, as test data.)

---

## 7. Testing: recordings and scenarios

Live data changes by the hour, so tests replay **recordings**: every outside response (weather.gov, NOAA, OSRM, Tavily) saved from a real run, with "now" frozen at the recording time. Search pages are trimmed to 2,000 characters in recordings (the live run keeps the full text).

| Fixture (recorded 2026-12-12 ~11:33 PST) | Trip | What it shows |
|---|---|---|
| `oc-canyon.json` | Irvine Spectrum -> Silverado Canyon, now+1h | Real Wind Advisory (Orange County Inland, until Dec 14 12:00) along the canyon roads and at the destination |
| `oc-coast.json` | Irvine Spectrum -> Main Beach, Laguna Beach, tomorrow 08:30 | Coastal destination; ordinary high tide noted, not flagged; Wind Advisory on the inland part of the route only |
| `la-coast.json` | Pasadena -> Santa Monica Pier, now+1h | Los Angeles County; nearest tide station Santa Monica |
| `sd-coast.json` | SDSU -> La Jolla Shores, tomorrow 10:00 | Destination point in a marine zone; land-zone fallback; La Jolla tide station |

`test/scenarios.test.ts` (15 tests, `npm test`, under a second) covers the real recordings plus in-memory edits marked `TEST EDIT`: an advisory ending before you get there, one starting after you pass, a king tide, a Coastal Flood Warning at the beach, a destination outside the region, departures outside the 48 h window, source labels, and NWS event -> PRD type mapping.

To add a recording: `npm run check -- trips/x.json --depart "..." --record fixtures/x.json --note "what was happening"`. Recordings must be real responses; make made-up cases as `TEST EDIT`s in the test, never by editing a fixture file.

---

## 8. Known issues and limitations

1. **Local reports are mostly filler on quiet days.** With `timeRange: day`, little hazard news exists, so results are event listings or buoy pages (see the fixtures). Even the real Patch article about this wind event (published the day before) falls outside the window. Options: `timeRange: week` for multi-day events, drop results below a Tavily `score`, and let the Claude step judge relevance. Not tuned yet.
2. **City sites are not listed** as search domains (there are ~190 SoCal cities). Covered: `*.ca.us`, county and county emergency sites, state agencies, regional news.
3. **Alerts are the ones active or announced now.** A trip 30 hours out won't see an alert issued tomorrow. The output says so and sets `recheck_suggested`.
4. **Alerts are fetched per forecast zone only.** Matching also uses county and fire-weather zones, but alerts issued only for a county or fire zone are not fetched. (For the Orange County points checked, the fire zone id equals the forecast zone id.)
5. **Coastal detection uses zone names.** It works for the SoCal zones checked (see the test), but a coastal zone can reach several km inland, so a destination a few km from the beach may still get tide notes. Island zones without "coast" in the name would be missed.
6. **The test router is OSRM's public demo server**: rate-limited, sometimes routes over bike paths. Replace with the routing teammate's path.
7. **A king tide window is a fixed ±1 h around the peak.**

---

## 9. Next steps

In rough priority for the demo (PRD §5 hazards, §7.4 trip results):

1. **Claude step**: read `out/{trip_id}.json`, write plain-language summaries (PRD §10 card: one sentence, 6th-grade level), decide overall `status`, filter irrelevant local reports, translate when `lang` is set. Keep official text verbatim beside summaries.
2. **More sources**, each a new file in `src/sources/` plus one line in `SOURCES`:
   - earthquakes: USGS GeoJSON feeds (area = radius around the epicenter)
   - wildfire incidents: CAL FIRE incidents / NIFC (area = radius or perimeter)
   - air quality / smoke: AirNow (free key)
   - forecast risk: NWS hourly forecast at each point's ETA (gusts, rain) when no alert exists
   - road closures: Caltrans (QuickMap / lane closure data)
   - power shutoffs: SCE / SDG&E PSPS pages
3. **Nearby within 10 miles** (PRD §7.4, §22): `relation: near_route`.
4. **Firebase**: wrap `runCheck()` in a Cloud Function; replace the OSRM stand-in with routing output.
5. Send GeoJSON alert polygons (weather.gov alerts include geometry when available) for map shading.

---

## 10. Rules this code follows

- Keys only in `hazards/.env` (gitignored). Errors are scrubbed of anything that looks like a Tavily key before printing or saving.
- weather.gov gets a generic User-Agent (`route-check-hackathon-demo`), no personal info.
- Official alert text is kept unchanged; the app never writes its own safety instructions (PRD §8, §9).
- Every finding has a source name and URL (PRD §9.1).
- TypeScript strict; `npm run typecheck` and `npm test` pass.
