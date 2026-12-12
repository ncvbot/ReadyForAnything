// Shared test helpers: replay a recording with "now" frozen, and edit recorded responses in memory.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runCheck, type CheckResult } from "../src/hazards.js";
import { loadRecording, useRecording, type Recording } from "../src/recorder.js";
import { parseTrip } from "../src/trip.js";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const HOUR = 3_600_000;

/** Each real recording, with the departure it was recorded with (relative to the recording time). */
export const DEPART = {
  "oc-canyon": "now+1h",
  "oc-coast": "tomorrow 08:30",
  "la-coast": "now+1h",
  "sd-coast": "tomorrow 10:00",
  "la-palm-springs": "tomorrow 10:00",
  "malibu-canyon": "tomorrow 07:30",
  "ventura-beach": "today 18:00",
  "desert-freeze": "tomorrow 07:00",
  "route-map-sample": "now+1h",
} as const;
export type Fixture = keyof typeof DEPART;

export const load = (name: string) => loadRecording(path.join(ROOT, "fixtures", `${name}.json`));

export async function trip(name: string) {
  const file = path.join(ROOT, "trips", `${name}.json`);
  return parseTrip(JSON.parse(await readFile(file, "utf8")), file);
}

/** Replay a recording, with "now" frozen at the recording time. */
export async function replay(rec: Recording, tripName: Fixture, depart: string = DEPART[tripName]): Promise<CheckResult> {
  useRecording(rec);
  return runCheck({ trip: await trip(tripName), depart, now: new Date(rec.recorded_at) });
}

/** TEST EDIT helper: change recorded responses whose key contains `keyIncludes`. Fails if none match. */
export function edit<T>(rec: Recording, keyIncludes: string, change: (body: T, key: string) => void, all = false) {
  const keys = Object.keys(rec.responses).filter((k) => k.includes(keyIncludes));
  assert.ok(keys.length, `no recorded response matching ${keyIncludes}`);
  for (const key of all ? keys : keys.slice(0, 1)) change(rec.responses[key] as T, key);
}

export const hoursAfter = (rec: Recording, h: number) => new Date(Date.parse(rec.recorded_at) + h * HOUR).toISOString();
export const sourceOf = (r: CheckResult, name: string) => r.sources.find((s) => s.name === name)!;
export const destinationOf = (r: CheckResult) => r.points.find((p) => p.kind === "destination")!;
export const findingTitled = (r: CheckResult, title: string) => r.findings.find((f) => f.title === title);
