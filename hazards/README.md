# hazards: route hazard check

Given an A-to-B trip and a departure time (now up to 48 hours ahead), this collects every hazard that touches that drive and arrival, plus the local government responsible for the destination: official alerts, forecast risk, wildfires, earthquakes, king tides, and local reports that Claude reads and a second Claude pass verifies, with deterministic checks around both. Each item says whether it is on the route, at the destination, or within 10 miles. The full result is saved as JSON for the front end.

For the full picture (decisions, design, data contract, known issues, next steps), read [HANDOFF.md](HANDOFF.md). To wire it into the app, read [INTEGRATION.md](INTEGRATION.md).

## Quick start

Requires Node 20.12+.

```bash
cd hazards
npm install
cp .env.example .env        # then put TAVILY_API_KEY and ANTHROPIC_API_KEY in .env (never commit it)

npm test                    # 50 tests, offline, from recordings
npm run typecheck

# Live checks (real APIs; Tavily and Claude cost credits)
npm run check -- trips/oc-canyon.json --depart now+1h
npm run check -- trips/malibu-canyon.json --depart "tomorrow 07:30"
npm run check -- trips/la-palm-springs.json --depart "tomorrow 10:00"

# Watch a trip until it leaves: reports only what changed since the last run (Tavily monitor pattern)
npm run monitor -- trips/malibu-canyon.json --depart "tomorrow 07:30" --every 3h --name "Malibu canyon drive Sunday"
npm run monitor -- "monitors/Malibu canyon drive Sunday"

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
  check.ts          command line: args, record/replay, print, save out/
  hazards.ts        runCheck(): the whole check as one function returning data
  print.ts          terminal summary
  region.ts         everything region-specific (Southern California for v1)
  sources/          hazard sources, all in one common Finding shape
    types.ts        Finding / HazardSource / Spot
    nws-alerts.ts   weather.gov active alerts
    nws-forecast.ts weather.gov grid forecast (gusts, heat, rain, snow)
    calfire.ts      CAL FIRE active incidents
    usgs-quakes.ts  USGS earthquakes
    tides.ts        NOAA tide predictions, king tides only
  search.ts         Tavily local search (queries, domains, official vs reported)
  entity.ts         destination profile: the local government and its emergency pages (Tavily entity pattern)
  monitor.ts        trip monitor: snapshot and change rules; monitor-cli.ts runs it (Tavily monitor pattern)
  contract.ts       the result in the front end's TripResponse shape
  reports/          the Claude step: claude.ts (extract, verify), rules.ts (deterministic checks), index.ts
  nws.ts            weather.gov client
  route.ts          TEST ONLY: fills a path from the free OSRM demo router
  recorder.ts       record / replay of every outside call, Claude included
  http.ts, time.ts, geo.ts, trip.ts, types.ts
trips/              test trips across Southern California, plus the routing step's sample
fixtures/           real recordings (2026-12-12) and two TEST EDIT recordings for the Claude step
scripts/            make-reports-fixture.ts (builds the TEST EDIT recordings)
test/               rules, scenarios and reports tests
```
