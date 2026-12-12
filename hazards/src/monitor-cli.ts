// Trip monitor, command line (Tavily monitor pattern).
//
//   Create (runs once, saves the baseline):
//     npm run monitor -- trips/malibu-canyon.json --depart "tomorrow 07:30" [--every 3h] [--name "..."] [--nearby 15]
//   Run again (same check, unchanged; reports only what changed, then replaces the snapshot):
//     npm run monitor -- "monitors/Malibu canyon trip monitor"
//
// No scheduler is started. To run it on its cadence, point cron or a scheduled job at the second command.
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { runCheck, type CheckResult } from "./hazards.js";
import { errorText } from "./http.js";
import { diff, maxAgeFor, monitorName, parseCadence, snapshotOf, type Snapshot } from "./monitor.js";
import { dayLabel, toLocalIso } from "./time.js";
import { parseTrip } from "./trip.js";
import type { Trip } from "./types.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** No cadence given: every 3 hours. A trip is at most 48 h away, so tavily-monitor's daily default is too slow. */
const DEFAULT_CADENCE = "3h";

interface MonitorFile {
  name: string;
  created_at: string;
  cadence: string;
  cadence_hours: number;
  max_age_hours: number;
  nearby_radius_miles: number;
  depart_at: string; // fixed at creation, so "now+1h" doesn't drift between runs
  queries: string[]; // fixed at creation: a different query is a different monitor
  trip_file: string;
  trip: Trip;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { depart: { type: "string" }, every: { type: "string" }, name: { type: "string" }, nearby: { type: "string" } },
  });
  const target = positionals[0];
  if (!target) {
    console.error('Usage: npm run monitor -- <trip.json> --depart <when> [--every 3h] [--name "..."]  |  npm run monitor -- <monitor folder>');
    process.exit(1);
  }
  try {
    process.loadEnvFile(path.join(ROOT, ".env"));
  } catch {
    // no .env: search and Claude steps are skipped with a message
  }
  const isFolder = await stat(target).then((s) => s.isDirectory(), () => false);
  if (isFolder) await rerun(target);
  else await create(target, values);
}

async function create(tripFile: string, opts: { depart?: string; every?: string; name?: string; nearby?: string }) {
  const trip = parseTrip(JSON.parse(await readFile(tripFile, "utf8")), tripFile);
  const cadence = opts.every ?? DEFAULT_CADENCE;
  const cadenceHours = parseCadence(cadence);
  const name = monitorName(opts.name ?? `${trip.trip_id} trip monitor`);
  const dir = path.join(ROOT, "monitors", name);
  if (await stat(dir).then(() => true, () => false)) throw new Error(`monitors/${name} already exists; run it again, or pick another --name`);

  const result = await check(trip, opts.depart, cadenceHours, opts.nearby ? Number(opts.nearby) : undefined);
  const monitor: MonitorFile = {
    name,
    created_at: result.checked_at,
    cadence,
    cadence_hours: cadenceHours,
    max_age_hours: maxAgeFor(cadenceHours),
    nearby_radius_miles: result.nearby_radius_miles,
    depart_at: result.depart_at,
    queries: "queries" in result.local_reports ? result.local_reports.queries : [],
    trip_file: path.relative(ROOT, path.resolve(tripFile)),
    trip,
  };
  const snapshot = snapshotOf(result);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "monitor.json"), JSON.stringify(monitor, null, 2) + "\n");
  await writeFile(path.join(dir, "monitor.md"), monitorMd(monitor));
  await writeFile(path.join(dir, "snapshot.json"), JSON.stringify(snapshot, null, 2) + "\n");

  console.log(`Created monitors/${name}`);
  console.log(`  Cadence ${cadence} (max_age_hours ${monitor.max_age_hours}); departure fixed at ${dayLabel(new Date(monitor.depart_at))}`);
  console.log(`  Searches: ${monitor.queries.map((q) => `"${q}"`).join(", ") || "none"}`);
  console.log(`  Baseline: ${result.trip_response.summary}`);
  for (const f of snapshot.findings) console.log(`    - ${f.title} (${f.relation.replace("_", " ")})`);
  console.log(`  Run again: npm run monitor -- "monitors/${name}"`);
}

async function rerun(dir: string) {
  const monitor = JSON.parse(await readFile(path.join(dir, "monitor.json"), "utf8")) as MonitorFile;
  const previous = JSON.parse(await readFile(path.join(dir, "snapshot.json"), "utf8")) as Snapshot;
  if (Date.now() > Date.parse(monitor.depart_at)) {
    console.log(`The trip left at ${dayLabel(new Date(monitor.depart_at))}. Nothing left to monitor.`);
    return;
  }
  const result = await check(monitor.trip, monitor.depart_at, monitor.cadence_hours, monitor.nearby_radius_miles, monitor.queries);
  // tavily-monitor: a refused search (434) means the run did not complete; keep the snapshot.
  if ("error" in result.local_reports && /\b434\b/.test(result.local_reports.error)) {
    console.log(`The search was refused (434), so this run did not complete. The snapshot from ${previous.ran_at} is kept.`);
    return;
  }
  const next = snapshotOf(result);
  const changes = diff(previous, next);
  console.log(`${monitor.name}: checked ${dayLabel(new Date(next.ran_at))}, last run ${dayLabel(new Date(previous.ran_at))}`);
  if (changes.length === 0) console.log("  No changes.");
  for (const c of changes) console.log(`  ${c.text}`);
  if (next.failed.length) console.log(`  (Failed this run, so nothing from them counts as gone: ${next.failed.join(", ")})`);
  await writeFile(path.join(dir, "snapshot.json"), JSON.stringify(next, null, 2) + "\n");
}

function check(trip: Trip, depart: string | undefined, cadenceHours: number, nearby?: number, queries?: string[]): Promise<CheckResult> {
  const fixed = queries?.length ? { ...trip, stops: [{ ...trip.stops[0], search_queries: queries }] as Trip["stops"] } : trip;
  return runCheck({
    trip: fixed,
    depart,
    tavilyKey: process.env.TAVILY_API_KEY,
    anthropicKey: process.env.ANTHROPIC_API_KEY,
    nearbyRadiusMiles: nearby,
    searchMaxAgeHours: maxAgeFor(cadenceHours),
  });
}

function monitorMd(m: MonitorFile): string {
  return `# ${m.name}

- Cadence: every ${m.cadence} until the trip leaves (${toLocalIso(new Date(m.depart_at))})
- Kind: search (a trip hazard check: official sources plus Tavily searches)
- Query: ${m.queries.map((q) => `"${q}"`).join("; ") || "(none)"}
- max_age_hours: ${m.max_age_hours}
- Trip: ${m.trip.origin?.name ?? "start"} to ${m.trip.stops[0].name} (${m.trip_file}), leaving ${toLocalIso(new Date(m.depart_at))}
- Alert when: an advisory is new, changes severity, timing or relation, or an official source stops listing it; or a search returns a URL not in the last snapshot (a missing URL is not an alert)
- Snapshot: snapshot.json

## Run again

\`npm run monitor -- "monitors/${m.name}"\` runs the same check with max_age_hours ${m.max_age_hours} and the same searches, reports only the changes, and replaces snapshot.json. If the search is refused with 434, it reports that and keeps the snapshot. No scheduler is started; point cron or a scheduled job at that command to run it every ${m.cadence}.
`;
}

main().catch((e) => {
  console.error(`Error: ${errorText(e)}`);
  process.exit(1);
});
