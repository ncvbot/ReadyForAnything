// Scenario tests on real recordings (2026-12-12, during a Santa Ana wind event), plus in-memory edits
// marked TEST EDIT for cases that weren't happening live. Offline: nothing calls out.
import assert from "node:assert/strict";
import { test } from "node:test";

import { DepartureOutOfRange } from "../src/hazards.js";
import type { NwsAlert } from "../src/nws.js";
import { destinationOf, edit, findingTitled, hoursAfter, load, replay, sourceOf, HOUR } from "./helpers.js";

type AlertsBody = { features: { properties: Partial<NwsAlert> }[] };
type Series = Record<string, { start: string; end: string; value: number }[]>;

// ---------- real recordings ----------

test("oc-canyon: Wind Advisory along the canyon roads and at Silverado Canyon", async () => {
  const r = await replay(await load("oc-canyon"), "oc-canyon");
  const wind = findingTitled(r, "Wind Advisory");
  assert.ok(wind);
  assert.equal(wind.type, "wind");
  assert.equal(wind.basis, "alert");
  assert.equal(wind.severity, "heads_up");
  assert.equal(wind.verification, "official");
  assert.equal(wind.relation, "at_location");
  assert.ok(wind.where.some((w) => w.startsWith("Santiago Canyon Road")));
  assert.equal(sourceOf(r, "NOAA tide predictions").status, "skipped");
});

test("replays are repeatable: same recording, same result", async () => {
  const rec = await load("oc-canyon");
  assert.deepEqual(await replay(rec, "oc-canyon"), await replay(rec, "oc-canyon"));
});

test("malibu-canyon: High Wind Warning on Kanan Road is take action; Malibu Coast Wind Advisory at the beach", async () => {
  const r = await replay(await load("malibu-canyon"), "malibu-canyon");
  const hww = findingTitled(r, "High Wind Warning");
  assert.ok(hww);
  assert.equal(hww.severity, "take_action");
  assert.equal(hww.relation, "on_route");
  assert.ok(hww.where.some((w) => /Kanan/.test(w)));
  assert.equal(findingTitled(r, "Wind Advisory")?.relation, "at_location");
});

test("la-palm-springs (PRD demo route): Wind Advisories on I-10 through the Inland Empire and the pass", async () => {
  const r = await replay(await load("la-palm-springs"), "la-palm-springs");
  const winds = r.findings.filter((f) => f.title === "Wind Advisory");
  assert.ok(winds.length >= 2, "Inland Empire and San Gorgonio Pass advisories");
  assert.ok(winds.every((w) => w.relation === "on_route"));
  assert.ok(winds.some((w) => w.where.some((x) => /I 10/.test(x))));
});

test("ventura-beach: Beach Hazards Statement at the pier; pier point uses the land zone", async () => {
  const r = await replay(await load("ventura-beach"), "ventura-beach");
  assert.equal(findingTitled(r, "Beach Hazards Statement")?.relation, "at_location");
  const dest = destinationOf(r);
  assert.match(dest.marine_zone ?? "", /^PZZ/);
  assert.equal(dest.coastal, true);
  assert.match(sourceOf(r, "NOAA tide predictions").notes[0] ?? "", /Ventura/);
});

test("desert-freeze: Freeze Warning at Yucca Valley is take action", async () => {
  const r = await replay(await load("desert-freeze"), "desert-freeze");
  const freeze = findingTitled(r, "Freeze Warning");
  assert.ok(freeze);
  assert.equal(freeze.severity, "take_action");
  assert.equal(freeze.relation, "at_location");
});

test("oc-coast: ordinary high tide is a note, not a finding; Wind Advisory only on the inland part", async () => {
  const r = await replay(await load("oc-coast"), "oc-coast");
  assert.match(sourceOf(r, "NOAA tide predictions").notes.join(" "), /high [\d.]+ ft at \d\d:\d\d/);
  assert.equal(r.findings.filter((f) => f.title.startsWith("King tide")).length, 0);
  assert.equal(findingTitled(r, "Wind Advisory")?.relation, "on_route");
});

test("sd-coast and la-coast: tide stations and counties come from the place, not a fixed list", async () => {
  const sd = await replay(await load("sd-coast"), "sd-coast");
  assert.equal(destinationOf(sd).county, "CAC073");
  assert.match(destinationOf(sd).marine_zone ?? "", /^PZZ/);
  assert.match(sourceOf(sd, "NOAA tide predictions").notes[0] ?? "", /La Jolla/);
  const la = await replay(await load("la-coast"), "la-coast");
  assert.equal(destinationOf(la).county, "CAC037");
  assert.match(sourceOf(la, "NOAA tide predictions").notes[0] ?? "", /Santa Monica/);
});

test("route-map-sample: the routing step's real output (dense path, null roads) works", async () => {
  const r = await replay(await load("route-map-sample"), "route-map-sample");
  assert.ok(r.trip.path.length > 400, "full path is kept in the output");
  assert.ok(r.points.length < 20, "zones are looked up on a sampled path");
  assert.ok(r.points.some((p) => p.road === "(unnamed road)"), "null road becomes unnamed");
  assert.ok(findingTitled(r, "Wind Advisory"));
});

// ---------- time filtering (TEST EDITs) ----------

test("an advisory that ends before you get there is left out", async () => {
  const rec = await load("oc-canyon");
  // TEST EDIT: the real advisory runs to Mon 12:00; here it ends 1 hour after the recording time.
  edit<AlertsBody>(rec, "alerts/active?zone=CAZ554", (b) => b.features.forEach((f) => (f.properties.ends = f.properties.expires = hoursAfter(rec, 1))));
  const r = await replay(rec, "oc-canyon", "now+6h");
  assert.equal(findingTitled(r, "Wind Advisory"), undefined);
});

test("an advisory that starts after you have passed through is left out", async () => {
  const rec = await load("oc-canyon");
  // TEST EDIT: the advisory starts 30 hours after the recording time.
  edit<AlertsBody>(rec, "alerts/active?zone=CAZ554", (b) => b.features.forEach((f) => (f.properties.onset = hoursAfter(rec, 30))));
  const r = await replay(rec, "oc-canyon");
  assert.equal(findingTitled(r, "Wind Advisory"), undefined);
});

// ---------- deterministic rules on every finding (TEST EDITs) ----------

test("test, exercise and cancelled NWS messages are left out", async () => {
  for (const change of [{ status: "Test" }, { status: "Exercise" }, { messageType: "Cancel" }]) {
    const rec = await load("oc-canyon");
    // TEST EDIT: mark the real advisory as a test / exercise / cancellation.
    edit<AlertsBody>(rec, "alerts/active?zone=CAZ554", (b) => b.features.forEach((f) => Object.assign(f.properties, change)));
    const r = await replay(rec, "oc-canyon");
    assert.equal(findingTitled(r, "Wind Advisory"), undefined, JSON.stringify(change));
  }
});

test("a finding without an https source, or already over, is dropped and listed with the rule", async () => {
  const rec = await load("oc-canyon");
  // TEST EDIT: an insecure source link on the advisory.
  edit<AlertsBody>(rec, "alerts/active?zone=CAZ554", (b) => b.features.forEach((f) => (f.properties["@id"] = "http://example.org/alert")));
  const r = await replay(rec, "oc-canyon");
  assert.equal(findingTitled(r, "Wind Advisory"), undefined);
  assert.match(r.dropped[0]?.reason ?? "", /https/);

  const rec2 = await load("oc-canyon");
  // TEST EDIT: the advisory ended an hour before the recording time.
  edit<AlertsBody>(rec2, "alerts/active?zone=CAZ554", (b) =>
    b.features.forEach((f) => {
      f.properties.onset = f.properties.effective = hoursAfter(rec2, -6);
      f.properties.ends = f.properties.expires = hoursAfter(rec2, -1);
    }),
  );
  const r2 = await replay(rec2, "oc-canyon");
  assert.equal(r2.dropped[0]?.reason, "already over");
});

// ---------- other sources (TEST EDITs; none were active on 2026-12-12) ----------

test("king tide near arrival is flagged at the destination", async () => {
  const rec = await load("oc-coast");
  // TEST EDIT: raise the morning high tide on the trip day to 7.2 ft.
  edit<{ predictions: { t: string; v: string; type: string }[] }>(rec, "tidesandcurrents", (b) => {
    const high = b.predictions.find((p) => p.type === "H" && p.t > "2026-12-13 06" && p.t < "2026-12-13 12");
    assert.ok(high);
    high.v = "7.200";
  });
  const king = (await replay(rec, "oc-coast")).findings.find((f) => f.title.startsWith("King tide"));
  assert.equal(king?.title, "King tide 7.2 ft");
  assert.equal(king?.relation, "at_location");
  assert.equal(king?.basis, "prediction");
});

test("coastal flood warning at the beach is take action, at the destination", async () => {
  const rec = await load("oc-coast");
  // TEST EDIT: add a made-up Coastal Flood Warning for the destination's zone.
  edit<AlertsBody>(rec, "alerts/active?zone=CAZ552", (b) =>
    b.features.push({
      properties: {
        id: "test-edit-cfw",
        "@id": "https://api.weather.gov/alerts/test-edit-cfw",
        status: "Actual",
        messageType: "Alert",
        event: "Coastal Flood Warning",
        areaDesc: "Orange County Coastal",
        severity: "Moderate",
        onset: "2026-12-13T06:00:00-08:00",
        ends: "2026-12-13T12:00:00-08:00",
        headline: "TEST EDIT: made-up Coastal Flood Warning, not a real alert",
        geocode: { UGC: ["CAZ552"] },
      },
    }),
  );
  const r = await replay(rec, "oc-coast");
  const cfw = findingTitled(r, "Coastal Flood Warning");
  assert.equal(cfw?.severity, "take_action");
  assert.equal(cfw?.relation, "at_location");
  assert.ok(destinationOf(r).findings_in_effect.includes("test-edit-cfw"));
});

test("forecast risk: strong gusts with no alert are flagged; under a Wind Advisory they are not repeated", async () => {
  const sd = await load("sd-coast");
  // TEST EDIT: every forecast cell on the San Diego route shows 60 mph gusts (no wind alert there).
  edit<Series>(sd, "nws gridpoint series", (s) => s.windGust?.forEach((i) => (i.value = 60)), true);
  const gusts = (await replay(sd, "sd-coast")).findings.filter((f) => f.basis === "forecast" && f.type === "wind");
  assert.ok(gusts.length > 0);
  assert.match(gusts[0]!.title, /Forecast: gusts to 60 mph/);

  const oc = await load("oc-canyon");
  // TEST EDIT: same gusts on the canyon route, which is under the real Wind Advisory.
  edit<Series>(oc, "nws gridpoint series", (s) => s.windGust?.forEach((i) => (i.value = 60)), true);
  const r = await replay(oc, "oc-canyon");
  assert.equal(r.findings.filter((f) => f.basis === "forecast" && f.type === "wind").length, 0, "the alert supersedes the forecast");
});

test("wildfire: an active fire on the route is take action; one 9 km away is near the route with a distance", async () => {
  const rec = await load("sd-coast");
  // TEST EDIT: two made-up CAL FIRE incidents (none were active statewide).
  edit<Record<string, unknown>[]>(rec, "incidents.fire.ca.gov", (list) => {
    const fire = (name: string, lat: number, lon: number, contained: number) => ({
      Name: name, UniqueId: `test-edit-${name}`, Url: `https://www.fire.ca.gov/incidents/test-edit/${name}`, Type: "Wildfire",
      County: "San Diego", Location: "TEST EDIT", Latitude: lat, Longitude: lon, AcresBurned: 200, PercentContained: contained,
      Started: hoursAfter(rec, -3), Updated: hoursAfter(rec, -1), IsActive: true,
    });
    list.push(fire("onroute", 32.8575, -117.2575, 30), fire("nearby", 32.92, -117.1, 100));
  });
  const r = await replay(rec, "sd-coast");
  const onRoute = findingTitled(r, "onroute");
  assert.equal(onRoute?.type, "wildfire");
  assert.equal(onRoute?.severity, "take_action");
  const nearby = findingTitled(r, "nearby");
  assert.equal(nearby?.relation, "near_route");
  assert.equal(nearby?.severity, "heads_up", "100% contained");
  assert.ok(nearby?.distance_miles && nearby.distance_miles > 0 && nearby.distance_miles <= 10);
});

test("earthquake: an M4.6 near the route is flagged; an M3.9 is not", async () => {
  const rec = await load("sd-coast");
  // TEST EDIT: two made-up quakes near La Jolla, 2 hours before the recording time.
  edit<{ features: unknown[] }>(rec, "earthquake.usgs.gov", (b) => {
    const quake = (id: string, mag: number) => ({
      id, geometry: { coordinates: [-117.2, 32.9, 8] },
      properties: { mag, place: "TEST EDIT near La Jolla", time: Date.parse(rec.recorded_at) - 2 * HOUR, url: `https://earthquake.usgs.gov/earthquakes/eventpage/${id}`, title: `M ${mag} - TEST EDIT`, alert: null, tsunami: 0 },
    });
    b.features.push(quake("testedit46", 4.6), quake("testedit39", 3.9));
  });
  const r = await replay(rec, "sd-coast");
  const quakes = r.findings.filter((f) => f.type === "earthquake");
  assert.deepEqual(quakes.map((q) => q.title), ["M4.6 earthquake"]);
  assert.equal(quakes[0]!.relation, "at_location");
});

test("destination outside Southern California: route inside is still checked, destination is not", async () => {
  const rec = await load("oc-canyon");
  // TEST EDIT: pretend the destination is in Fresno County (CAC019).
  edit<{ properties: { county: string } }>(rec, "points/33.7470,-117.6370", (b) => (b.properties.county = "https://api.weather.gov/zones/county/CAC019"));
  const r = await replay(rec, "oc-canyon");
  assert.equal(r.coverage.destination_covered, false);
  assert.match(r.coverage.note ?? "", /outside Southern California/);
  assert.ok("skipped" in r.local_reports);
  assert.equal(findingTitled(r, "Wind Advisory")?.relation, "on_route");
});

// ---------- departure window ----------

test("departure more than 48 hours ahead, or in the past, is rejected", async () => {
  const rec = await load("oc-canyon");
  await assert.rejects(replay(rec, "oc-canyon", "now+49h"), DepartureOutOfRange);
  await assert.rejects(replay(rec, "oc-canyon", hoursAfter(rec, -1)), DepartureOutOfRange);
});
