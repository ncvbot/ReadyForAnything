# Ready for Anything: Project Plan

A free, public-service website with **up-to-date, city-wide information on weather, disasters and similar emergencies** for wherever you are right now. One glance tells a resident or visitor: *Is anything happening here? What should I do? Where do I go?*

Status: draft v0.2 (Dec 2026). Open questions are marked **[DECIDE]**.

---

## 1. Goals

- **Answer "Am I safe right now?" in under 2 seconds** on any phone, with no account and no app install.
- **Official sources first.** Alerts come straight from government feeds (NWS, FEMA IPAWS, USGS), always labeled with source and time, never rewritten in a way that changes meaning.
- **Works when things go wrong.** Light pages, offline cache of the last view, a text-only mode for weak connections, and it must stay up during traffic spikes when a disaster hits.
- **Act, don't just inform.** Every alert links to what to do: shelter, evacuate, boil water, where the nearest open shelter is.
- **Private by default.** Location is used in the browser and rounded before it leaves the device. No tracking.
- **Cheap to run** on free tiers and free public data so it can stay a public service.

Non-goals for v1: replacing 911 or official Wireless Emergency Alerts, two-way messaging, native mobile apps. The site states clearly: *"In an emergency, call 911. Follow instructions from local officials."*

## 2. Users

| Who | What they need |
|---|---|
| Resident | Current alerts and forecast for their city, prep checklists, where shelters and cooling centers are |
| Visitor / traveler | Same, for a place they don't know: what's the threat, what's the evacuation route, who to call |
| Vulnerable groups and caregivers | Heat/cold/air-quality warnings, accessible shelters, plain-language and multilingual alerts |
| City or county emergency manager (editor) | Post local notices (road closures, water advisories, shelter openings) that sit beside official feeds |

## 3. Features

### MVP (v1)
1. **Status banner.** Top of every page: green "No active alerts", or the highest-severity active alert in color (Extreme / Severe / Moderate / Minor), with time issued and expiry.
2. **Locate me / pick a city.** Browser geolocation with fallback to city/ZIP search. Each city has a stable URL (`/c/<city-slug>`) for QR codes and sharing.
3. **Active alerts list.** All active alerts for the area from NWS and IPAWS, with the official text, source link, affected zones on a map, and "What to do" guidance.
4. **Weather.** Current conditions, hourly + 7-day forecast, and hazard-focused tiles: heat index, wind chill, precipitation, wind gusts.
5. **Hazard map.** One map with toggleable layers: alert polygons, earthquakes, active wildfires and smoke, river gauges in flood, air quality, open shelters.
6. **Hazard panels.** Each shows only when relevant:
   - Earthquakes (recent nearby quakes, magnitude, distance)
   - Wildfire (active incidents and hotspots nearby, smoke / AQI)
   - Flooding (nearby river gauges vs. flood stage, forecast crest)
   - Air quality (AQI now and forecast)
   - Tropical storms / hurricanes (active storms and cones when in range)
7. **Shelters and help.** Open shelters nearby (FEMA National Shelter System open layer), plus a city "Help" card: emergency management office, non-emergency numbers, utilities' outage pages, 211.
8. **Prepare.** Plain-language guides per hazard (before / during / after) and a printable family emergency checklist, based on Ready.gov content.
9. **Local notices.** City-entered notices (boil-water advisory, road closure, cooling center open) clearly labeled as local, with timestamps.
10. **Resilient by design.** PWA with offline cache, text-only fallback page (`/c/<slug>/lite`), aggressive CDN caching, WCAG 2.1 AA.

### v2
- Opt-in push notifications for a saved city (web push, no account)
- Multilingual alerts and UI (start with English + Spanish) **[DECIDE]**
- Power outage info where utilities publish open data
- Road closures / evacuation routes from state 511 feeds
- Editor dashboard with roles and approval flow for local notices
- SMS/email digest **[DECIDE: cost]**
- Historical "what has happened here" view (past declarations, past alerts) to help people prepare

## 4. Data sources and APIs

All are free, public US government feeds unless noted. Every source sits behind our own backend adapter so we can cache, normalize, and swap sources.

| Need | Source | Notes |
|---|---|---|
| Weather alerts (watches/warnings) | [NWS API](https://www.weather.gov/documentation/services-web-api) `api.weather.gov/alerts/active` | CAP format, polygons + zones, free, needs a User-Agent header |
| All public emergency alerts (incl. local/state, AMBER, civil) | [FEMA IPAWS](https://fema.gov/openfema-data-page/ipaws-archived-alerts-v1) via OpenFEMA | Archive dataset is public; evaluate access to the live IPAWS public feed **[DECIDE]** |
| Forecast | NWS gridpoint forecasts; [Open-Meteo](https://open-meteo.com/) as backup | Open-Meteo free for non-commercial use |
| Earthquakes | [USGS earthquake GeoJSON feeds](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) | Updated every minute |
| Wildfires | NIFC WFIGS current incident locations/perimeters; NASA FIRMS satellite hotspots | FIRMS needs a free map key |
| Smoke / air quality | [AirNow API](https://docs.airnowapi.org/) | Free key |
| River flooding | [NOAA National Water Prediction Service API](https://water.noaa.gov/about/api) | Gauge stages vs flood categories, forecasts |
| Tropical storms | NHC active storms (CurrentStorms.json, GIS cones) | Seasonal |
| Disaster declarations | [OpenFEMA](https://www.fema.gov/about/openfema/developer-resources) Disaster Declarations Summaries | Context and "recent declarations" |
| Open shelters | [FEMA NSS Open Shelters layer](https://gis.fema.gov/arcgis/rest/services/NSS/OpenShelters/FeatureServer) | ArcGIS REST, public |
| Preparedness content | Ready.gov (public domain) | Adapted, linked back |
| Maps / tiles | MapLibre GL JS + OpenStreetMap-based tiles | OSM attribution required |
| Geocoding | Nominatim / Photon, cached | Respect usage policy |
| Local notices, city contacts | Our own database | Entered by editors |

**Freshness and caching**

| Data | Poll / cache TTL |
|---|---|
| Alerts (NWS, IPAWS) | 60 s, server-side, pushed to clients |
| Earthquakes | 60 s |
| Wildfire, AQI, river gauges | 5-15 min |
| Forecast | 10 min |
| Shelters | 5 min during active events, else 1 h |
| Declarations, prep content | daily |

Cache by area (alert zone / county / geohash cell) so thousands of visitors in one city share one upstream request. Every item shows **"Updated X min ago"** and goes to a clear "data may be stale" state if a source fails.

**Scope:** these feeds are US-focused, so v1 is US-only **[DECIDE]**.

## 5. Tech stack (recommended)

| Layer | Choice | Why |
|---|---|---|
| Web app | **Next.js (App Router) + TypeScript** | Static/ISR pages for speed under load, API routes for adapters |
| Styling | Tailwind CSS + shadcn/ui | Fast, consistent, accessible primitives |
| Maps | MapLibre GL JS | Open source, handles GeoJSON alert polygons |
| Database | **PostgreSQL + PostGIS** (Supabase or Neon) | Point-in-polygon ("is my location in this alert?"), notices, city data |
| Ingest workers | Scheduled jobs (Vercel Cron, or a small worker on Fly.io / GitHub Actions) | Poll feeds on schedule, normalize, store, so page requests never hit upstream directly |
| Cache / realtime | Upstash Redis or Supabase Realtime | Hot alert cache; live updates to open pages |
| Hosting / CDN | Vercel or Cloudflare Pages | Free tier, preview deploy per PR, CDN absorbs spikes |
| Auth (editors only) | Auth.js | Visitors never log in |
| Testing | Vitest, Playwright, axe; recorded feed fixtures for every adapter | |
| CI | GitHub Actions: lint, type check, tests, build | |
| Monitoring | Sentry + uptime checks on each upstream feed, alerting the team if a feed goes stale | Critical for a safety site |

## 6. Architecture

```
Scheduled ingest workers (every 60 s - 1 day)
   ├─ nws-alerts, ipaws, usgs-quakes, nifc/firms, airnow, nwps, nhc, openfema, fema-shelters
   └─ normalize → Alert | Hazard | Forecast | Shelter  → PostGIS + Redis
                                                   │
Browser (PWA, MapLibre, lite mode) ◄── Next.js pages + /api/status?lat&lon ── reads from PostGIS/Redis
```

- Page requests **never** call upstream APIs directly; workers do. This keeps us inside rate limits and keeps the site fast during a disaster spike.
- One normalized `Alert` type (source, severity, urgency, certainty, headline, instructions, area polygon, issued/expires) for all alert sources, deduplicated across NWS and IPAWS.

## 7. Milestones

Assumes 4 part-time devs.

| # | Milestone | Weeks | Done when |
|---|---|---|---|
| M0 | **Setup** | 1 | Repo, CI, preview deploys, Next.js skeleton, DB, ADRs for stack |
| M1 | **Alerts core** | 2 | NWS alert ingest, status banner, alerts list + polygons on map, city pages, locate me |
| M2 | **Weather + hazards** | 2-3 | Forecast, earthquakes, wildfire, AQI, river gauges panels and map layers |
| M3 | **Help + Prepare** | 2 | Shelters, city help card, prep guides, local notices with editor login |
| M4 | **Hardening + pilot** | 2 | Load test (10x normal traffic), offline/lite mode, stale-feed monitoring, accessibility audit, pilot city live |
| M5 | **v2** | ongoing | Push notifications, multilingual, 511/outages, more cities |

Target: pilot city live about **10 weeks** after kickoff.

## 8. How the 4 developers split the work

Each dev owns a vertical slice end to end (ingest adapter, API, UI, tests). Everyone reviews everyone.

| Dev | Owns | M0 tasks |
|---|---|---|
| **Dev 1: Platform + reliability** | App shell, PWA/offline/lite mode, CI/CD, hosting, caching, load testing, feed-health monitoring | Repo/CI/previews, Next.js skeleton |
| **Dev 2: Alerts** | NWS + IPAWS ingest, normalized Alert model, dedupe, status banner, alerts list, realtime updates, (v2) push | Alert type + NWS adapter spike |
| **Dev 3: Weather + hazards** | Forecast, USGS, wildfire/FIRMS, AirNow, NWPS, NHC adapters and panels | Fixture-recording harness for feeds |
| **Dev 4: Map + community** | MapLibre map and layers, PostGIS schema, shelters, city help cards, prep content, editor auth + local notices, accessibility owner | DB schema + migrations, map spike |

**Shared rules**
- Small PRs (under ~400 lines), one feature or fix each.
- **1 approving review** + green CI to merge into `main`. Alert-logic PRs (severity, dedupe, geofencing) get **2 reviews**.
- Squash merge; branches `feat/…`, `fix/…`, `docs/…`, `chore/…`.
- GitHub Issues + Project board (Backlog → Ready → In progress → In review → Done), one milestone per M0-M5.
- Weekly 30-min sync, async standups.
- Stack decisions get an ADR in `docs/adr/`.

## 9. Safety, trust and accessibility

- Show the **official source, issue time and expiry** on every alert; link to the original.
- Never soften or summarize away official instructions; plain-language summaries sit *beside* the official text.
- Clear stale-data states and a visible "Last updated" time everywhere.
- 911 / local-officials disclaimer on every page.
- Local notices are labeled as local, show who posted them, and need editor approval.
- WCAG 2.1 AA, high-contrast severity colors that don't rely on color alone, screen-reader-friendly alert text, everything on the map also available as a list.
- No raw visitor locations stored; analytics are privacy-friendly and aggregate.

## 10. Risks

| Risk | Mitigation |
|---|---|
| Site is slow or down exactly when a disaster hits | Static/ISR pages, CDN, workers decoupled from page traffic, lite mode, load testing in M4 |
| Upstream feed outage or format change | Feed-health monitoring, fixtures in tests, stale-data UI, backup sources |
| Wrong location matching (alert shown to wrong area or missed) | PostGIS point-in-polygon tests with real alert fixtures, 2-review rule |
| Misinformation / bad local notice | Editor roles, approval, source labels |
| Liability perception | Clear "not a replacement for 911 / official alerts" messaging; official text shown verbatim |
| Volunteer team availability | Vertical ownership, small PRs, clear milestones |

## 11. Open decisions [DECIDE]

1. Pilot city
2. US-only for v1? (recommended, since the core feeds are US)
3. Live IPAWS feed access vs NWS-only alerts at launch
4. Languages for v1
5. Push notifications in v1 or v2
6. License: MIT for code, CC BY 4.0 for original content (suggested)
