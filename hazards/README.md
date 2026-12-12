# hazards: route hazard check

Given an A-to-B trip and a departure time (now up to 48 hours ahead), this collects the hazard information that applies to that drive and arrival: official alerts, king tides, and local reports. Each item is sorted into **during your trip** or **active, but not during your trip**. The full result is saved as JSON for the next step, a Claude call that explains it to the user.

For the full picture (decisions, design, data contract, known issues, next steps), read [HANDOFF.md](HANDOFF.md).

## Quick start

Requires Node 20.12+.

```bash
cd hazards
npm install
cp .env.example .env        # then put your TAVILY_API_KEY in .env (never commit it)

npm test                    # 15 scenario tests, offline, from recordings
npm run typecheck

# Live checks (real APIs; the Tavily search costs credits)
npm run check -- trips/oc-canyon.json --depart now+1h
npm run check -- trips/oc-coast.json --depart "tomorrow 08:30"

# Same trip from a recording: no network, no keys, same output every time
npm run check -- trips/oc-canyon.json --depart now+1h --replay fixtures/oc-canyon.json
```

Each run prints a summary and writes everything to `out/{trip_id}.json` (gitignored).

## Options

| Option | What it does |
|---|---|
| `--depart <when>` | `now`, `now+1h`, `now+90m`, `today 18:00`, `tomorrow 08:30`, or an ISO time with offset. Moves the whole trip. Must be from now to 48 h ahead. |
| `--record <file>` | Run live and also save every outside response to a recording. Add `--note "..."` to describe it. |
| `--replay <file>` | Answer every outside call from a recording, with "now" frozen at the recording time. |

## Layout

```
src/
  check.ts        command line: args, record/replay, print, save out/
  hazards.ts      runCheck(): the whole check as one function returning data
  print.ts        terminal summary
  region.ts       everything region-specific (Southern California for v1)
  sources/        hazard sources, all in one common shape
    types.ts      Finding / HazardSource / Spot
    nws-alerts.ts weather.gov active alerts
    tides.ts      NOAA tide predictions, king tides only
  search.ts       Tavily local reports (official vs reported)
  nws.ts          weather.gov client (points, zone names, alerts)
  route.ts        TEST ONLY: fills a path from the free OSRM demo router
  recorder.ts     record / replay of every outside call
  http.ts, time.ts, geo.ts, trip.ts, types.ts   helpers and the trip format
trips/            four test trips (Orange County x2, Los Angeles, San Diego)
fixtures/         real recordings of those trips, made 2026-12-12
test/             scenario tests that replay the recordings
```
