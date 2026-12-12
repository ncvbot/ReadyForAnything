// Trip monitor (Tavily monitor pattern): baseline, rerun, report only changes. Offline: two replays of the
// real oc-canyon recording, the second one changed by TEST EDITs.
import assert from "node:assert/strict";
import { test } from "node:test";

import { diff, maxAgeFor, monitorName, parseCadence, snapshotOf } from "../src/monitor.js";
import type { NwsAlert } from "../src/nws.js";
import type { Recording } from "../src/recorder.js";
import { edit, hoursAfter, load, replay } from "./helpers.js";

type AlertsBody = { features: { properties: Partial<NwsAlert> }[] };

async function baselineAnd(change: (rec: Recording) => void) {
  const before = snapshotOf(await replay(await load("oc-canyon"), "oc-canyon"));
  const rec = await load("oc-canyon");
  change(rec);
  const after = snapshotOf(await replay(rec, "oc-canyon"));
  return diff(before, after);
}

test("nothing changed: no alerts", async () => {
  assert.deepEqual(await baselineAnd(() => {}), []);
});

test("a new fire at the destination is NEW and raises the trip status", async () => {
  const changes = await baselineAnd((rec) =>
    // TEST EDIT: a made-up active fire at Silverado Canyon.
    edit<Record<string, unknown>[]>(rec, "incidents.fire.ca.gov", (list) =>
      list.push({
        Name: "Canyon Fire (TEST EDIT)", UniqueId: "test-edit-canyon", Url: "https://www.fire.ca.gov/incidents/test-edit/canyon", Type: "Wildfire",
        County: "Orange", Location: "TEST EDIT", Latitude: 33.747, Longitude: -117.637, AcresBurned: 300, PercentContained: 0,
        Started: hoursAfter(rec, -1), Updated: hoursAfter(rec, 0), IsActive: true,
      }),
    ),
  );
  assert.equal(changes[0]?.kind, "status");
  assert.match(changes[0]!.text, /heads up -> take action/);
  assert.ok(changes.some((c) => c.kind === "new" && /Canyon Fire/.test(c.text)));
});

test("an advisory whose end time moved is CHANGED", async () => {
  const changes = await baselineAnd((rec) =>
    // TEST EDIT: the Wind Advisory is extended by a day.
    edit<AlertsBody>(rec, "alerts/active?zone=CAZ554", (b) => b.features.forEach((f) => (f.properties.ends = "2026-12-15T12:00:00-08:00"))),
  );
  assert.equal(changes.length, 1);
  assert.equal(changes[0]!.kind, "changed");
  assert.match(changes[0]!.text, /Wind Advisory: ends .* -> Tue, Dec 15, 12:00/);
});

test("an advisory the Weather Service stops listing is NO LONGER LISTED", async () => {
  const changes = await baselineAnd((rec) =>
    // TEST EDIT: the Wind Advisory is gone (cancelled or expired).
    edit<AlertsBody>(rec, "alerts/active?zone=CAZ554", (b) => (b.features = [])),
  );
  assert.ok(changes.some((c) => c.kind === "no_longer_listed" && /Wind Advisory/.test(c.text)));
  assert.ok(changes.some((c) => c.kind === "status" && /heads up -> clear/.test(c.text)));
});

test("if the Weather Service fails this run, its advisories are not reported as gone", async () => {
  const changes = await baselineAnd((rec) => {
    // TEST EDIT: the alerts responses are missing, so the alerts source fails.
    for (const k of Object.keys(rec.responses)) if (k.includes("alerts/active")) delete rec.responses[k];
  });
  assert.equal(changes.filter((c) => c.kind === "no_longer_listed").length, 0);
});

test("a new search result is a NEW PAGE; a result that disappears is not an alert", async () => {
  const changes = await baselineAnd((rec) =>
    // TEST EDIT: one search returns a new page and loses its first one.
    edit<{ results: Record<string, unknown>[] }>(rec, '"timeRange":"week"', (b) => {
      b.results.shift();
      b.results.push({ url: "https://www.ocregister.com/test-edit/new-page", title: "TEST EDIT: new page", content: "TEST EDIT", score: 0.05, publishedDate: null });
    }),
  );
  assert.deepEqual(changes.map((c) => c.kind), ["new_page"]);
});

test("cadence, max_age_hours and folder names follow the tavily-monitor rules", () => {
  assert.equal(parseCadence("3h"), 3);
  assert.equal(parseCadence("30m"), 0.5);
  assert.equal(parseCadence("1d"), 24);
  assert.throws(() => parseCadence("often"));
  assert.equal(maxAgeFor(0.5), 0, "under an hour -> 0");
  assert.equal(maxAgeFor(24), 24);
  assert.equal(maxAgeFor(24 * 45), 720, "past 30 days -> 720");
  assert.equal(monitorName("malibu-canyon trip monitor"), "Malibu canyon trip monitor");
  assert.throws(() => monitorName("too short"));
  assert.throws(() => monitorName("one two three four five six seven"));
});
