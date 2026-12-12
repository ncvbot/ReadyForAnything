// Every recording's trip_response must pass the front end's own TripResponse schema (test/frontend-contract.ts).
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";

import { TripResponse } from "./frontend-contract.js";
import { DEPART, findingTitled, load, replay, ROOT, type Fixture } from "./helpers.js";

test("trip_response matches the front end's TripResponse schema for every recording", async () => {
  const files = (await readdir(path.join(ROOT, "fixtures"))).filter((f) => f.endsWith(".json"));
  for (const file of files) {
    const name = file.replace(/\.json$/, "");
    const tripName = (name in DEPART ? name : name.replace(/-(reports|verifier)-test-edit$/, "")) as Fixture;
    const r = await replay(await load(name), tripName);
    const parsed = TripResponse.safeParse(r.trip_response);
    assert.ok(parsed.success, `${name}: ${parsed.success ? "" : JSON.stringify(parsed.error.issues.slice(0, 3))}`);
  }
});

test("status comes from on-route advisories; the destination counts as on route; driving order is numbered", async () => {
  const malibu = (await replay(await load("malibu-canyon"), "malibu-canyon")).trip_response;
  assert.equal(malibu.status, "take_action", "High Wind Warning on Kanan Road");
  assert.ok(malibu.advisories.every((a) => a.relation !== "at_location"));
  assert.deepEqual(malibu.advisories.map((a) => a.route_order), malibu.advisories.map((_, i) => i + 1));
  assert.match(malibu.summary, /advisories along your route: .*High Wind Warning/);
  assert.equal(malibu.advisories.find((a) => a.official_name === "High Wind Warning")?.definition_tier, "warning");

  const r = await replay(await load("sd-coast"), "sd-coast");
  assert.equal(r.trip_response.status, "clear");
  assert.equal(r.trip_response.summary, "Your route looks clear.");
  assert.ok(r.trip_response.sources_checked.includes("National Weather Service"));
  assert.equal(findingTitled(r, "anything"), undefined);
});

test("nearby radius: 10 miles by default (PRD §22), up to 15 on request (contract)", async () => {
  const rec = await load("sd-coast");
  const { edit, hoursAfter, trip } = await import("./helpers.js");
  const { runCheck } = await import("../src/hazards.js");
  const { useRecording } = await import("../src/recorder.js");
  // TEST EDIT: a made-up fire about 12 miles from the route (between the 10 and 15 mile radii).
  edit<Record<string, unknown>[]>(rec, "incidents.fire.ca.gov", (list) =>
    list.push({
      Name: "twelve-miles", UniqueId: "test-edit-12mi", Url: "https://www.fire.ca.gov/incidents/test-edit/12mi", Type: "Wildfire",
      County: "San Diego", Location: "TEST EDIT", Latitude: 33.06, Longitude: -117.15, AcresBurned: 50, PercentContained: 10,
      Started: hoursAfter(rec, -3), Updated: hoursAfter(rec, -1), IsActive: true,
    }),
  );
  const run = async (nearbyRadiusMiles?: number) => {
    useRecording(rec);
    return runCheck({ trip: await trip("sd-coast"), depart: DEPART["sd-coast"], now: new Date(rec.recorded_at), nearbyRadiusMiles });
  };
  assert.equal(findingTitled(await run(), "twelve-miles"), undefined, "outside 10 miles");
  const wide = await run(15);
  assert.equal(findingTitled(wide, "twelve-miles")?.relation, "near_route");
  assert.equal(wide.trip_response.status, "clear", "near_route never changes status");
  assert.match(wide.trip_response.summary, /1 more within 15 miles/);
});

test("test/frontend-contract.ts is an exact copy of frontend/src/lib/contract.ts", async () => {
  const { readFile } = await import("node:fs/promises");
  const body = (s: string) => s.slice(s.indexOf("/**"));
  const copy = await readFile(path.join(ROOT, "test", "frontend-contract.ts"), "utf8");
  const real = await readFile(path.join(ROOT, "..", "frontend", "src", "lib", "contract.ts"), "utf8");
  assert.equal(body(copy), body(real), "front-end contract changed: copy frontend/src/lib/contract.ts into test/frontend-contract.ts");
});

test("every advisory has a map spot: its own point, or where the route first meets a zone alert", async () => {
  for (const name of ["la-palm-springs", "malibu-canyon", "route-map-sample"] as const) {
    const r = await replay(await load(name), name);
    for (const a of r.trip_response.advisories) {
      assert.equal(a.geometry?.type, "Point", `${name}: ${a.official_name} has no map spot`);
      const [lon, lat] = a.geometry!.coordinates as [number, number];
      assert.ok(lon < -114 && lon > -121 && lat > 32 && lat < 35.5, `${name}: ${a.official_name} spot is in SoCal`);
    }
  }
});
