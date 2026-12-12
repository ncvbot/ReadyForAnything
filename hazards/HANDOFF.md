# Hazard check: handoff

Status as of 2026-12-12 (Claude Community x Tavily Build Day, Orange County). Branch `feat/hazard-check`.
Written so a teammate, or their Claude session, can pick up this step without asking questions. **To wire it into the app, start with [INTEGRATION.md](INTEGRATION.md).**

---

## 1. What this is and where it fits

**Ready for Anything** tells people in Southern California whether natural-hazard advisories affect a place or a drive, now or in the next 48 hours, with a source for every advisory. Scope comes from the front-end PRD, `docs/front-end-prd.md` on branch `docs/front-end-prd`. **`docs/PLAN.md` on `main` is outdated; ignore it.**

| Step | Owner / branch | How it connects |
|---|---|---|
| Routing: start + end + time -> trip details | Cheryl, `feat/route-map` | Its output (`trip_details_format.txt`) is this step's input, unchanged. Tested: `trips/route-map-sample.json` is its own sample. |
| **Hazard check (this folder)** | `feat/hazard-check` | `runCheck(trip)` -> every hazard that touches the trip, with sources. Includes the Claude step that reads local reports. |
| Front end | Abhijat, `feat/web-prototype` | Its `frontend/src/lib/contract.ts` defines `TripResponse`. Our `trip_response` field matches it exactly; `test/contract.test.ts` validates every recording against a verbatim copy (`test/frontend-contract.ts`, commit 34d203c). |
| Translation (Firebase function) | Kevin, merged to `main` | `/api/translate?type=alert&id=urn:oid:...` translates weather.gov alerts; our NWS finding ids are those `urn:oid` ids. |

`runCheck()` in `src/hazards.ts` is a plain async function, so it can run in a Cloud Function or behind the routing server's `POST /api/route` as is.

---

## 2. Product decisions (made 2026-12-12 with the owner of this step)

1. **A to B only**, departure **from now to 48 hours ahead** (PRD §7.4). Anything else is rejected with a clear message.
2. **No stay length.** The destination is checked from **3 hours before arrival to 3 hours after**.
3. **Only what touches the trip** is returned: on the route while you drive it (point hazards: within about 1 mile, per API.md), at the destination around arrival, or **near the route** (fires, quakes). Active-but-not-during-your-trip items are left out.
   - **Nearby radius:** the request may set 10-15 miles (contract `nearby_radius_miles`); **10, decided by the team on 2026-12-12.** The front-end contract still defaults to 15: change it to 10.
4. **Natural hazards plus their effects** (closures, evacuations, power shutoffs, boil-water notices). No crime or ordinary crashes.
5. **Tides: only king tides** (top 2.5% of the nearest station's highs for the year). Ordinary tides are notes.
6. **Facts plus neutral timing hints** ("until Mon 12:00"); official text verbatim; never our own safety advice.
7. **Southern California only**, the nine counties of PRD §23 (open question there), all in `src/region.ts`. Routes leaving the region are checked for the part inside it.

---

## 3. How a check runs (`runCheck`, `src/hazards.ts`)

1. **Time.** Departure from the trip or `--depart`; the whole trip shifts with it. Arrival = `stops[0].arrive_at` or the last path ETA.
2. **Path.** Used as given (routing output has a point every few metres; zones are looked up on a point about every 1.5 km). Empty path -> test-only OSRM router (`src/route.ts`).
3. **Zones and coverage.** weather.gov `/points` per sampled point: forecast zone, county, fire zone, forecast grid cell, city. Beach points that weather.gov puts in a marine zone take the land zone where the route ends. Coastal = marine zone, or a zone named Coast/Beach without "Inland".
4. **Hazard sources** (`src/sources/`), all returning `Finding`s in one shape:

| Source | File | Basis | What it adds |
|---|---|---|---|
| weather.gov active alerts | `nws-alerts.ts` | alert | Every alert for the trip's zones. Only `status: Actual`, not `Cancel`. Warnings are take_action. |
| weather.gov forecast | `nws-forecast.ts` | forecast | Grid forecast about every 10 km: gusts >= 45 mph, >= 100 °F, >= 0.5 in rain, >= 2 in snow. Dropped where an official alert of the same type already covers that spot. |
| CAL FIRE incidents | `calfire.ts` | incident | Active fires as circles sized from acreage. Not fully contained = take_action (PRD §8). |
| USGS earthquakes | `usgs-quakes.ts` | incident | M4+ in the past day, felt radius by magnitude, relevant for 72 h (aftershocks). |
| NOAA tides | `tides.ts` | prediction | Coastal destinations: nearest station, king tides only. |

5. **Rules on every finding** (`invalid()` in hazards.ts): https source link and a source name (PRD §9.1), times parse, start <= end, not already over. Failures go to `dropped` with the rule.
6. **Keep what touches the trip** (`classify()`): in effect at a spot while the traveler is there -> `on_route` / `at_location` with `where` (roads with times); else, for point hazards, within 10 miles -> `near_route` with `distance_miles`.
7. **Local reports** (§4).

---

## 4. Local reports: Tavily search, Claude reads, rules check, Claude verifies

`src/search.ts`, `src/reports/`. This is where Claude is used.

1. **Search (Tavily).** One general search (`{place} {county} County road closure evacuation power shutoff wildfire flooding`) plus one per hazard type already found on the trip (e.g. `high winds Orange County power shutoff road closure evacuation`); keyword queries with the county matched local news best when tested. `advanced` depth, 5 results each, markdown page text, past week, pages fetched within 6 h. Domains from `src/region.ts` (federal hazard agencies, `*.ca.gov`, `*.ca.us`, the nine counties, utilities, regional news). Results merged by URL.
2. **Page rules (before any model):** skip weather.gov pages (that data comes from the API), Tavily relevance < 0.2 (junk scored 0.01-0.04, real news 0.3-0.6), published > 3 days ago, no text.
3. **Claude extracts** (`claude-opus-5-5`, effort medium, structured output): items with type, title, place, times only if stated, and an exact quote. Pages are passed as untrusted data.
4. **Item rules:** quote must be on the page (normalized), times parse / in order / overlap the trip, place must name the destination, a road or city on the route, or a county on the trip (that also sets `relation` and `where`), no duplicates.
5. **Claude verifies** (separate call, effort high, skeptical prompt): supported / unsupported / not_current / out_of_scope / not_relevant. Only `supported` is kept.
6. **Labels:** `official` / `reported` from the domain (PRD §9.4). News is always heads_up; take_action only for an official page quoting an evacuation order/warning, shelter in place, or a warning.

Everything is in `report_check.audit` (pages read or skipped with the reason, what Claude extracted, verdicts, every rejection with stage and reason). Server-side refusal fallback is on (`fallbacks: "default"`). No key -> skipped with a message.

**Proof it works** (`test/reports.test.ts`): on made-up pages (marked TEST EDIT) Claude extracted only the evacuation warning and road closure, not the crash, the San Diego flooding or the reopened road. With Claude's extraction tampered to add four bad items, the rules dropped the fabricated quote and the off-route place, and the real verifier dropped the overstated "evacuation order for all of Laguna Beach" (*"the page describes an evacuation warning for the Laguna Canyon area only"*) and the crash (*"not a natural hazard"*).

On 2026-12-12 the real searches found no hazard news yet for the new wind event (issued that morning), so the real recordings show Claude correctly extracting nothing.

---

## 4b. Tavily capabilities used

| Capability | Where | What it does for the product |
|---|---|---|
| **Search** | `src/search.ts`, `src/entity.ts` | Local reports for the destination (queries driven by the hazards found); finding the destination's government site |
| **Extract** | `src/entity.ts` | Reads candidate government pages to confirm which site is the city's own |
| **Entity** (pattern from the tavily-entity skill) | `src/entity.ts` -> `destination_profile` | Which local government is responsible for the destination (PRD §8 "follow instructions from local officials"), with its website, emergency page and alert sign-up. Identify first, with two agreeing identifiers: (1) a domain of its own that carries the city's name and does not say "county" (directories like citydirectory.us, zipcode.org, laalmanac.com, tavily.com/knowledge are out), and (2) confirmation from what the site says about itself: a .gov / .ca.us domain (only governments can hold one) whose page names the city, or a domain that calls itself a city (`lagunabeachcity.net`, `cityofventura.ca.gov`), or a page title like "Yucca Valley, CA". A page that merely mentions the city is not enough (Mission San Buenaventura's site names the "City of San Buenaventura"). Two qualifying domains at the same rank are a collision: unresolved, candidates listed, nothing picked. weather.gov's double names ("San Buenaventura (Ventura)") are tried one by one. Then fill only from pages read on its own domain (no news posts, archives or PDFs); an empty field stays empty and is listed in `unknown`. Unincorporated places (Silverado) fall back to the county's known sites. The identified domain joins that trip's local search as an official source (fixes the "city sites not listed" gap). |
| **Monitor** (pattern from the tavily-monitor skill) | `src/monitor.ts`, `npm run monitor` | PRD §7.4 "check again closer to when you leave": a saved trip check rerun unchanged on a cadence (default every 3 h, `max_age_hours` = cadence), reporting only changes: new / changed advisories, advisories an official source stops listing (not if that source failed this run), new search pages (a missing page is not an alert), status changes. Folder `monitors/{Name}/` with `monitor.md`, `monitor.json`, `snapshot.json` (gitignored). No scheduler is started. |
| List, Research | not yet | Next: SoCal overview of reported events (PRD §7.1); a deep brief when a take_action hazard is on the trip. |

In the recordings (2026-12-12): Laguna Beach -> City of Laguna Beach, lagunabeachcity.net (Emergency Management page, Nixle sign-up); Santa Monica Pier -> City of Santa Monica, santamonica.gov (SM Alerts); Zuma Beach -> City of Malibu, malibucity.org (Notify Me); Palm Springs -> palmspringsca.gov; Ventura Pier -> City of Ventura, cityofventura.ca.gov (Ready, Set, Go; Emergency Alert); La Jolla Shores -> City of San Diego, sandiego.gov; Yucca Valley -> yucca-valley.org; Silverado (unincorporated) -> County of Orange, no emergency page found (left empty).

```
npm run monitor -- trips/malibu-canyon.json --depart "tomorrow 07:30" --every 3h --name "Malibu canyon drive Sunday"
npm run monitor -- "monitors/Malibu canyon drive Sunday"      # later: prints only what changed
```

## 5. Input and output

**Input** (`src/types.ts`) = the routing step's trip details: `trip_id`, `depart_at`, `stops[0] {name, lat, lon, arrive_at?}` (`leave_at` ignored), `path[{lat, lon, eta, road|null}]`. Optional: `origin` (only for the test router), `stops[0].search_query` (override the searches).

**Output** `out/{trip_id}.json` (`CheckResult`): `trip_id, checked_at, depart_at, arrive_at, destination, destination_window, recheck_suggested, coverage, path_source, points[], findings[], sources[], destination_profile, local_reports, report_check, dropped[], nearby_radius_miles, trip_response, trip`.

**`trip_response` is the front end's `TripResponse`**, ready to send (`src/contract.ts`): from/to, route line, distance and duration, `status` from on-route advisories only, an English `summary` in the PRD's wording ("Your route looks clear." / "2 advisories along your route: ..."), `sources_checked`, and `advisories[]` with `route_order` in driving order, `definition_tier`, `location_label`, Point `geometry` for fires and quakes, `sources[].retrieved_at`. The destination counts as on route (API.md). Not filled yet: translated text (`translated: false`) and alert polygons.

The richer internal findings (below) keep `at_location` vs `on_route` and every source's raw record.

Each finding, mapped to the PRD §14 `Advisory`:

| Field | Meaning | PRD |
|---|---|---|
| `id` | stable id | `id` |
| `type` | the contract's 13: wildfire, fire_weather, flood, debris_flow, earthquake, heat, wind, winter_storm, tsunami, high_surf, smoke, dust, other | `type` |
| `basis` | alert, forecast, incident, prediction, report | (new) |
| `severity` | heads_up / take_action | `severity` |
| `title` | source's own name ("Wind Advisory", "M4.6 earthquake", fire name) | `official_name` |
| `summary`, `details` | headline / official text or quote, verbatim | `source_excerpt` |
| `starts`, `ends`, `timing` | local ISO; `ends` null = until further notice | `starts_at`, `ends_at` |
| `relation` | at_location / on_route / near_route | `relation` |
| `where` | roads with times, "Destination, around arrival HH:MM", or "6.2 miles from ..." | `location_label` |
| `distance_miles` | near_route only | `distance_miles` |
| `verification` | official / reported | `verification` |
| `source` | `{name, url}` | `sources[0]` (`retrieved_at` = `checked_at`) |
| `area`, `raw` | zones / point+radius / place text; the source's own record | (geometry later) |

`points[]` has each sampled point and the destination with zones, `coastal`, `covered`, `findings_in_effect` (enough for map markers). `sources[]` gives each source's status and notes (e.g. the tide table). One source failing never fails the check.

---

## 6. Testing: recordings and scenarios

Every outside call (weather.gov, NOAA, OSRM, CAL FIRE, USGS, Tavily, **Claude**) goes through `src/recorder.ts`. `--record` saves responses (trimmed to the fields used); `--replay` answers from them with "now" frozen. Claude answers are keyed by a hash of the prompt, so a replay gets exactly what Claude said live.

Real recordings (2026-12-12 ~12:30 PST, Santa Ana wind event):

| Fixture | Trip | Shows |
|---|---|---|
| `oc-canyon` | Irvine Spectrum -> Silverado Canyon | Wind Advisory on canyon roads and at the destination |
| `oc-coast` | Irvine Spectrum -> Main Beach, Laguna Beach (next morning) | Wind Advisory on the inland part only; ordinary tide note |
| `la-palm-springs` | Downtown LA -> Palm Springs (PRD demo) | Wind Advisories on I-10 (Inland Empire, San Gorgonio Pass) |
| `malibu-canyon` | Woodland Hills -> Zuma Beach | High Wind Warning on Kanan Road (take action), Malibu Coast Wind Advisory |
| `ventura-beach` | Thousand Oaks -> Ventura Pier | Beach Hazards Statement + Wind Advisory; pier in a marine zone |
| `desert-freeze` | Palm Springs -> Yucca Valley | Freeze Warning (take action), Wind Advisory in the pass |
| `la-coast`, `sd-coast` | Pasadena -> Santa Monica Pier; SDSU -> La Jolla Shores | Other counties, tide stations, marine-zone fallback |
| `route-map-sample` | the routing step's own sample | 438-point path, null road names |

TEST EDIT recordings, made by `npm run fixtures:reports` (real oc-coast + made-up pages from `test/report-pages.ts`, real Claude answers): `oc-coast-reports-test-edit`, `oc-coast-verifier-test-edit`.

Tests (`npm test`, 50, offline, ~1 s): `test/entity.test.ts` (destination profiles), `test/monitor.test.ts` (change rules), `test/contract.test.ts` (front-end schema, status, driving order, nearby radius), `test/rules.test.ts` (every deterministic rule), `test/scenarios.test.ts` (real recordings + in-memory TEST EDITs for king tide, coastal flood warning, forecast gusts and alert precedence, fires on route and nearby, quakes, test/cancelled alerts, insecure or expired findings, outside the region, the 48 h window), `test/reports.test.ts` (§4).

New recording: `npm run check -- trips/x.json --depart "..." --record fixtures/x.json --note "what was happening"`. Made-up cases are TEST EDITs in tests or generated by a script from a real recording, never hand edits to a fixture.

---

## 7. Known issues

1. **Local news lags official alerts.** On the morning an alert is issued there is often no article yet; the official sources carry the trip. Check again later and local reports fill in.
2. **City sites:** the destination's own city site is found per trip (§4b) and searched; other cities along the route are not.
3. **Alerts are those active or announced now**; a trip 30 hours out won't see tomorrow's new alert (`recheck_suggested`).
4. **Alerts are fetched per forecast zone**; matching also uses county and fire zones.
5. **Coastal detection uses zone names**; a coastal zone can reach a few km inland.
6. **Local reports match places by name** (destination, route roads and cities, counties), not by map; a county-only match is labelled as such in `where`.
7. **Test router** is OSRM's public demo (rate-limited). Use the routing step's output.
8. **Forecast thresholds** are fixed numbers, roughly NWS advisory criteria; no per-zone criteria yet.

## 8. Next steps

1. **More Tavily capabilities** (owner wants as many as fit): List (SoCal overview of reported events, PRD §7.1), Research (deep brief when a take_action finding is on the trip). Monitor and Entity are done (§4b).
2. **Claude summaries** for cards (PRD §10, plain one-sentence, translated with `lang`), verified the same way.
3. Air quality (AirNow, free key), road closures (Caltrans), PSPS feeds.
4. Firebase: wrap `runCheck()`; plug in the routing output.

## 9. Rules this code follows

- Keys only in `hazards/.env` (gitignored); errors scrubbed of key-like strings.
- Generic User-Agent for weather.gov; no personal info sent anywhere.
- Official text verbatim; never our own safety instructions (PRD §8, §9).
- No source, no advisory (PRD §9.1).
- Nothing location-specific outside `src/region.ts` (test trips and fixtures excepted).
