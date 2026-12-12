// Repeatable scenario tests. Every run replays a saved recording (no network, no API credits),
// with "now" frozen at the recording time (2026-12-12, late morning Pacific).
//
//   fixtures/oc-canyon.json  Irvine Spectrum -> Silverado Canyon. Real Wind Advisory (Orange County Inland).
//   fixtures/oc-coast.json   Irvine Spectrum -> Main Beach, Laguna Beach, next morning. Ordinary high tide.
//   fixtures/la-coast.json   Pasadena -> Santa Monica Pier.
//   fixtures/sd-coast.json   SDSU -> La Jolla Shores, whose point weather.gov puts in a marine zone.
//
// Cases that weren't happening live are made by editing a copy of a recording in memory.
// Every edit is marked "TEST EDIT"; nothing edited is written back to the fixtures.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { DepartureOutOfRange, isCoastalZoneName, runCheck, type CheckResult } from "../src/hazards.js";
import type { NwsAlert } from "../src/nws.js";
import { loadRecording, useRecording, type Recording } from "../src/recorder.js";
import { sourceType } from "../src/search.js";
import { hazardType } from "../src/sources/nws-alerts.js";
import { parseTrip } from "../src/trip.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOUR = 3_600_000;

type Fixture = "oc-canyon" | "oc-coast" | "la-coast" | "sd-coast";
/** The departure each fixture was recorded with (relative to the recording time). */
const DEPART: Record<Fixture, string> = {
  "oc-canyon": "now+1h",
  "oc-coast": "tomorrow 08:30",
  "la-coast": "now+1h",
  "sd-coast": "tomorrow 10:00",
};

const load = (name: Fixture) => loadRecording(path.join(ROOT, "fixtures", `${name}.json`));

/** Replay a recording with "now" frozen at the recording time. The trip file has the same name. */
async function replay(rec: Recording, name: Fixture, depart = DEPART[name]): Promise<CheckResult> {
  const file = path.join(ROOT, "trips", `${name}.json`);
  const trip = parseTrip(JSON.parse(await readFile(file, "utf8")), file);
  useRecording(rec);
  return runCheck({ trip, depart, now: new Date(rec.recorded_at) });
}

/** TEST EDIT helper: change one recorded response in memory. Fails if no response matches. */
function edit<T>(rec: Recording, keyIncludes: string, change: (body: T) => void) {
  const key = Object.keys(rec.responses).find((k) => k.includes(keyIncludes));
  assert.ok(key, `no recorded response matching ${keyIncludes}`);
  change(rec.responses[key] as T);
}

type AlertsBody = { features: { properties: Partial<NwsAlert> }[] };
const hoursAfterRecording = (rec: Recording, h: number) => new Date(Date.parse(rec.recorded_at) + h * HOUR).toISOString();
const source = (r: CheckResult, name: string) => r.sources.find((s) => s.name === name)!;
const destination = (r: CheckResult) => r.points.find((p) => p.kind === "destination")!;

// ---------- real recordings ----------

test("oc-canyon (real): Wind Advisory is in effect along the canyon roads and at the destination", async () => {
  const r = await replay(await load("oc-canyon"), "oc-canyon");
  const wind = r.findings.during_trip.find((f) => f.title === "Wind Advisory");
  assert.ok(wind, "Wind Advisory should be during the trip");
  assert.equal(wind.type, "wind");
  assert.equal(wind.severity, "heads_up");
  assert.equal(wind.verification, "official");
  assert.equal(wind.relation, "at_location");
  assert.match(wind.source.url, /^https:\/\/api\.weather\.gov\/alerts\//);
  assert.ok(wind.where.some((w) => w.startsWith("Santiago Canyon Road")));
  assert.ok(wind.where.some((w) => w.startsWith("Silverado Canyon")));
  assert.equal(source(r, "NOAA tide predictions").status, "skipped", "inland destination: no tides");
  assert.equal(r.coverage.destination_covered, true);
});

test("replays are repeatable: same recording, same result", async () => {
  const rec = await load("oc-canyon");
  assert.deepEqual(await replay(rec, "oc-canyon"), await replay(rec, "oc-canyon"));
});

test("oc-coast (real): ordinary high tide is noted, not flagged; inland Wind Advisory is on the route only", async () => {
  const r = await replay(await load("oc-coast"), "oc-coast");
  assert.equal(destination(r).coastal, true);
  const tides = source(r, "NOAA tide predictions");
  assert.equal(tides.status, "ok");
  assert.match(tides.notes.join(" "), /high [\d.]+ ft at \d\d:\d\d/);
  assert.equal(r.findings.during_trip.filter((f) => f.title.startsWith("King tide")).length, 0);
  const wind = r.findings.during_trip.find((f) => f.title === "Wind Advisory");
  assert.ok(wind);
  assert.equal(wind.relation, "on_route");
});

test("sd-coast (real): beach point in a marine zone uses the land zone where the route ends", async () => {
  const r = await replay(await load("sd-coast"), "sd-coast");
  const dest = destination(r);
  assert.match(dest.marine_zone ?? "", /^PZZ/);
  assert.match(dest.forecast_zone ?? "", /^CAZ/);
  assert.equal(dest.county, "CAC073"); // San Diego County
  assert.equal(dest.coastal, true);
  assert.equal(dest.covered, true);
  const tides = source(r, "NOAA tide predictions");
  assert.equal(tides.status, "ok");
  assert.match(tides.notes[0]!, /La Jolla/);
});

test("la-coast (real): Los Angeles County trip, nearest tide station is Santa Monica", async () => {
  const r = await replay(await load("la-coast"), "la-coast");
  assert.equal(destination(r).county, "CAC037"); // Los Angeles County
  assert.equal(destination(r).coastal, true);
  assert.match(source(r, "NOAA tide predictions").notes[0]!, /Santa Monica/);
});

// ---------- edited recordings ----------

test("advisory that ends before you get there goes to 'not during your trip' with the reason", async () => {
  const rec = await load("oc-canyon");
  // TEST EDIT: the real advisory runs to Mon 12:00; here it ends 1 hour after the recording time.
  edit<AlertsBody>(rec, "alerts/active?zone=CAZ554", (body) => {
    for (const f of body.features) f.properties.ends = f.properties.expires = hoursAfterRecording(rec, 1);
  });
  const r = await replay(rec, "oc-canyon", "now+6h");
  assert.equal(r.findings.during_trip.length, 0);
  const wind = r.findings.not_during_trip.find((f) => f.title === "Wind Advisory");
  assert.ok(wind);
  assert.match(wind.reason ?? "", /before you get there/);
});

test("advisory that starts after you have passed through goes to 'not during your trip'", async () => {
  const rec = await load("oc-canyon");
  // TEST EDIT: the advisory starts 30 hours after the recording time instead of that morning.
  edit<AlertsBody>(rec, "alerts/active?zone=CAZ554", (body) => {
    for (const f of body.features) f.properties.onset = hoursAfterRecording(rec, 30);
  });
  const r = await replay(rec, "oc-canyon");
  const wind = r.findings.not_during_trip.find((f) => f.title === "Wind Advisory");
  assert.ok(wind);
  assert.match(wind.reason ?? "", /after you have passed through/);
  assert.match(wind.timing, /^from /);
});

test("king tide near arrival is flagged at the destination", async () => {
  const rec = await load("oc-coast");
  // TEST EDIT: raise the morning high tide on the trip day to 7.2 ft (well above king-tide level).
  edit<{ predictions: { t: string; v: string; type: string }[] }>(rec, "tidesandcurrents", (body) => {
    const high = body.predictions.find((p) => p.type === "H" && p.t.startsWith("2026-12-13") && p.t > "2026-12-13 06" && p.t < "2026-12-13 12");
    assert.ok(high, "expected a morning high tide on 2026-12-13");
    high.v = "7.200";
  });
  const r = await replay(rec, "oc-coast");
  const king = r.findings.during_trip.find((f) => f.title.startsWith("King tide"));
  assert.ok(king, "king tide should be during the trip");
  assert.equal(king.title, "King tide 7.2 ft");
  assert.equal(king.type, "flood");
  assert.equal(king.relation, "at_location");
  assert.equal(king.verification, "official");
});

test("coastal flood warning at the beach is during the trip, at the destination, take action", async () => {
  const rec = await load("oc-coast");
  // TEST EDIT: add a made-up Coastal Flood Warning for the destination's zone (none was active).
  edit<AlertsBody>(rec, "alerts/active?zone=CAZ552", (body) => {
    body.features.push({
      properties: {
        id: "test-edit-coastal-flood-warning",
        event: "Coastal Flood Warning",
        areaDesc: "Orange County Coastal",
        severity: "Moderate",
        onset: "2026-12-13T06:00:00-08:00",
        ends: "2026-12-13T12:00:00-08:00",
        headline: "TEST EDIT: made-up Coastal Flood Warning, not a real alert",
        description: "TEST EDIT: made-up alert added to a recording for testing.",
      },
    });
  });
  const r = await replay(rec, "oc-coast");
  const cfw = r.findings.during_trip.find((f) => f.title === "Coastal Flood Warning");
  assert.ok(cfw);
  assert.equal(cfw.type, "flood");
  assert.equal(cfw.severity, "take_action");
  assert.equal(cfw.relation, "at_location");
  assert.ok(destination(r).findings_in_effect.includes("test-edit-coastal-flood-warning"));
});

test("destination outside Southern California: route inside is still checked, destination is not", async () => {
  const rec = await load("oc-canyon");
  // TEST EDIT: pretend the destination is in Fresno County (CAC019), outside coverage.
  edit<{ properties: { county: string } }>(rec, "points/33.7470,-117.6370", (body) => {
    body.properties.county = "https://api.weather.gov/zones/county/CAC019";
  });
  const r = await replay(rec, "oc-canyon");
  assert.equal(r.coverage.destination_covered, false);
  assert.match(r.coverage.note ?? "", /outside Southern California/);
  assert.ok("skipped" in r.local_reports);
  assert.equal(source(r, "NOAA tide predictions").status, "skipped");
  const wind = r.findings.during_trip.find((f) => f.title === "Wind Advisory");
  assert.ok(wind, "the route inside coverage is still checked");
  assert.equal(wind.relation, "on_route");
});

// ---------- rules ----------

test("departure more than 48 hours ahead is rejected", async () => {
  await assert.rejects(replay(await load("oc-canyon"), "oc-canyon", "now+49h"), DepartureOutOfRange);
});

test("departure in the past is rejected", async () => {
  const rec = await load("oc-canyon");
  await assert.rejects(replay(rec, "oc-canyon", hoursAfterRecording(rec, -1)), DepartureOutOfRange);
});

test("search results: agencies are official, news is reported", async () => {
  assert.equal(sourceType("https://forecast.weather.gov/MapClick.php?zoneid=CAZ554"), "official");
  assert.equal(sourceType("https://www.fire.ca.gov/incidents"), "official");
  assert.equal(sourceType("https://publichealth.lacounty.gov/x"), "official");
  assert.equal(sourceType("https://www.sce.com/outage-center"), "official");
  assert.equal(sourceType("https://www.latimes.com/california/story/x"), "reported");
  assert.equal(sourceType("https://patch.com/california/x"), "reported");
  const r = await replay(await load("la-coast"), "la-coast");
  assert.ok("results" in r.local_reports);
  for (const res of r.local_reports.results) assert.equal(res.source_type, sourceType(res.url));
});

test("coastal zones are recognised by weather.gov's zone names across Southern California", () => {
  for (const name of [
    "Orange County Coastal",
    "Los Angeles County Beaches",
    "Malibu Coast",
    "San Diego County Coastal Areas",
    "Santa Barbara County Southeastern Coast",
  ]) {
    assert.equal(isCoastalZoneName(name), true, name);
  }
  for (const name of [
    "Los Angeles County Inland Coast including Downtown Los Angeles",
    "Orange County Inland",
    "Coachella Valley",
    "Los Angeles County San Gabriel Valley",
  ]) {
    assert.equal(isCoastalZoneName(name), false, name);
  }
});

test("NWS event names map to the PRD hazard types", () => {
  assert.equal(hazardType("Red Flag Warning"), "wildfire");
  assert.equal(hazardType("Coastal Flood Advisory"), "flood");
  assert.equal(hazardType("Flash Flood Warning"), "flood");
  assert.equal(hazardType("High Wind Warning"), "wind");
  assert.equal(hazardType("Wind Chill Warning"), "other");
  assert.equal(hazardType("Excessive Heat Warning"), "heat");
  assert.equal(hazardType("Winter Storm Warning"), "winter_storm");
  assert.equal(hazardType("Tsunami Advisory"), "tsunami");
  assert.equal(hazardType("Air Quality Alert"), "smoke");
});
