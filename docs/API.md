# Ready for Anything — backend API contract (v1)

For the backend team. The front end in `frontend/` is a working prototype: it runs on a mock backend now and switches to yours when you set one environment variable.

- **Source of truth:** [`frontend/src/lib/contract.ts`](../frontend/src/lib/contract.ts) (zod schemas). This page explains it. If the two disagree, the code wins. Please tell us so we can fix this page.
- **Mock to copy from:** [`frontend/src/lib/mock-backend.ts`](../frontend/src/lib/mock-backend.ts) returns valid responses for every case below.
- **Product rules behind the fields:** [`docs/PRD.md`](PRD.md) §8 (severity), §9 (verification), §14 (data).

---

## 1. Connect your backend

```bash
cd frontend
cp .env.example .env.local
# set BACKEND_URL=http://localhost:8000   (no trailing slash)
npm run dev
```

The browser only talks to the Next.js routes in `frontend/src/app/api/*`. Those routes forward each request to your backend, check your response against the contract, and pass it on:

```
browser ──► /api/overview  ──► GET  {BACKEND_URL}/overview?lang=en
browser ──► /api/check     ──► POST {BACKEND_URL}/check
browser ──► /api/trip      ──► POST {BACKEND_URL}/trip
```

| Env var | Default | What it does |
|---|---|---|
| `BACKEND_URL` | *(unset → mock)* | Base URL of your service. |
| `BACKEND_API_KEY` | *(none)* | Sent as `Authorization: Bearer …` if set. |
| `BACKEND_TIMEOUT_MS` | `15000` | After this, the user sees "We couldn't reach our sources". |

The `x-rfa-source` response header tells you which one answered: `mock` or `backend`.

**If your response doesn't match the contract**, the user sees a friendly error, and the API returns `502` with `error: "contract_violation"` and a `details` array listing each bad field. The dev server log prints the same list. To see it:

```bash
curl -s -X POST localhost:3000/api/check -H 'content-type: application/json' \
  -d '{"location":"Palm Springs","lang":"en"}' | jq
```

No CORS setup is needed, because only the Next.js server calls you.

---

## 2. Endpoints

### `GET /overview?lang=en`

Powers the home-screen sentence ("12 active advisories across Southern California right now.") and the live map.

```jsonc
{
  "region_label": "Southern California",      // in lang
  "total": 12,
  "by_type": [{ "type": "wind", "count": 5 }, { "type": "fire_weather", "count": 4 }],
  "context": "Mostly wind and fire weather, inland.",  // in lang, or null
  "checked_at": "2026-12-12T19:25:00Z",
  "advisories": [ /* Advisory[], relation "at_location", geometry required for the map */ ]
}
```

If this call fails, the home screen still works. It just leaves the sentence out.

### `POST /check`

```json
{ "location": "Palm Springs, CA", "lang": "es" }
```

```jsonc
{
  "query": { "label": "Palm Springs, CA", "lat": 33.8303, "lng": -116.5453 },
  "status": "heads_up",                 // clear | heads_up | take_action
  "summary": "Wind advisory now. Fire weather watch tomorrow.",   // one line, in lang
  "checked_at": "2026-12-12T19:37:45Z",
  "sources_checked": ["National Weather Service", "CAL FIRE", "USGS", "Caltrans", "News and other reports"],
  "advisories": [ /* Advisory[], relation "at_location" */ ]
}
```

- `status` is the highest severity among `advisories`, or `clear` if there are none.
- Return `advisories: []` with `status: "clear"` when nothing applies. That is a real, reassuring answer, not an error.
- Geocoding is yours. If the place is ambiguous, return `location_not_found` with `candidates` (see §4).

### `POST /trip`

```json
{
  "from": "Los Angeles, CA",
  "to": "Palm Springs, CA",
  "depart": "now",              // "now" | "later_today" | "tomorrow" | ISO time within the next 48 h
  "nearby_radius_miles": 10,    // 10–15, default 10 (team decision 2026-12-12)
  "lang": "en"
}
```

```jsonc
{
  "from": { "label": "Los Angeles", "lat": 34.0522, "lng": -118.2437 },
  "to":   { "label": "Palm Springs", "lat": 33.8303, "lng": -116.5453 },
  "route": {
    "geometry": { "type": "LineString", "coordinates": [[-118.2437, 34.0522], [-116.5453, 33.8303]] },
    "distance_miles": 107,
    "duration_minutes": 115
  },
  "depart": "now",
  "nearby_radius_miles": 10,
  "status": "heads_up",          // from on_route advisories ONLY
  "summary": "…",
  "checked_at": "…",
  "recheck_suggested": false,    // true when depart isn't "now"; shows "Check again closer to when you leave"
  "advisories": [ /* on_route (with route_order) + near_route (with distance_miles) */ ]
}
```

**On the route vs. in the area.** This is the main product rule for trips:

| `relation` | What it means | How the app shows it |
|---|---|---|
| `on_route` | The route passes through the advisory area, or within ~1 mile of it. The destination counts as on route. | The main list, numbered in driving order (`route_order` 1, 2, 3…). Sets `status`. |
| `near_route` | Its area is within `nearby_radius_miles` (10–15 mi, default 10) of the route but the route doesn't touch it. | A **collapsed, secondary** section: "In the area around your route — 1 more within 10 miles. Good to know if you take a detour." Outlined ring markers. **Never changes `status`.** |

Please give `near_route` items a `distance_miles` (shortest distance to the route) and a `location_label` that says where they are relative to the road, for example "8 miles north of I-10".

`depart` changes the time window. Only include advisories active at some point during the drive (departure plus `duration_minutes`). For `later_today` and `tomorrow`, use your own sensible defaults, such as 5 PM today and 9 AM tomorrow.

---

## 3. The Advisory object

Every advisory must have **at least one source with a URL**. The front end drops any advisory without one (`groundedOnly()` in `contract.ts`). No source, no advisory.

| Field | Type | Notes |
|---|---|---|
| `id` | string | Stable across calls (use the agency's id if there is one). Links the map marker to its card. |
| `type` | enum | `wildfire` `fire_weather` `flood` `debris_flow` `earthquake` `heat` `wind` `winter_storm` `tsunami` `high_surf` `smoke` `dust` `other`. Picks the icon. |
| `severity` | `heads_up` \| `take_action` | `take_action` = warnings and evacuation orders only. Advisories and watches are `heads_up`. |
| `definition_tier` | `advisory` \| `watch` \| `warning` \| `reported` | Picks the fixed one-line definition on the card ("A watch means conditions could develop…"). |
| `verification` | `official` \| `reported` | `official` = a government agency. `reported` = news or social media, shown with a dashed border and "Reported, not yet confirmed". |
| `official_name` | string | As the agency names it: "Wind Advisory". May be `""` for reported items. |
| `title`, `summary` | string | **In the requested `lang`.** Plain language, about a 6th-grade reading level, summary ≤ 2 short sentences. |
| `translated` | boolean | `true` if title/summary were machine-translated from English. Shows a "Translated summary" note. |
| `source_excerpt` | string \| null | The source's own words (usually English), shown as a quote for grounding. Keep it short (≤ 200 chars). |
| `issued_at`, `starts_at`, `ends_at` | ISO 8601 with offset \| null | The app formats these per language ("Now until Sun 5:37 PM"). |
| `relation` | `at_location` \| `on_route` \| `near_route` | See §2. |
| `route_order` | int \| null | `on_route` only. |
| `location_label` | string \| null | In `lang`. Where, in words. |
| `distance_miles` | number \| null | From the place, or for `near_route`, from the route. |
| `geometry` | GeoJSON \| null | `Point`, `Polygon` or `MultiPolygon`, coordinates `[lng, lat]`. Polygons are shaded on the map. |
| `sources` | `{ name, url, retrieved_at }[]` | ≥ 1. For reported items, `name` is the outlet. |

---

## 4. Errors

Return a non-2xx status with this body:

```json
{ "error": "location_not_found", "message": "No match for \"Springfeld\".", "candidates": [{ "label": "Palm Springs, CA", "lat": 33.83, "lng": -116.55 }] }
```

| `error` | When | User sees |
|---|---|---|
| `empty_query` | blank input | "Enter an address, city, or ZIP code to check." |
| `location_not_found` | can't geocode | "We couldn't find that place…" or, if `candidates` is given, "More than one place matches" plus tappable suggestions |
| `outside_coverage` | outside SoCal (v1) | "We cover Southern California for now." |
| `upstream_unavailable` | your sources are down | "We couldn't reach our sources right now." |
| `bad_request` | anything else about the request | same as empty |

`message` is for developers and logs. Users see the front end's translated copy, not your `message`.

---

## 5. Try the mock

With no `BACKEND_URL`, the mock answers like this:

| Input | Result |
|---|---|
| Palm Springs (and most SoCal text) | `heads_up`: wind advisory + fire weather watch |
| Malibu | `take_action`: flash flood warning + high surf advisory |
| San Diego, La Jolla, Carlsbad | `clear` |
| Las Vegas, Phoenix, San Francisco… | `outside_coverage` |
| `asdf`, `zzz` | `location_not_found` |
| Springfield | `location_not_found` with two `candidates` |
| Any trip | LA → Palm Springs: 2 on route (wind, reported dust) + 1 in the area (fire watch, 8 mi) |

All mock data is sample data, labeled as such in the UI. None of it is a real advisory.
