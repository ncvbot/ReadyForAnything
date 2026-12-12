// The local-reports pipeline: Claude extracts -> deterministic rules -> Claude verifies.
// Replays two TEST EDIT recordings made by scripts/make-reports-fixture.ts: the real oc-coast recording plus
// made-up search pages (test/report-pages.ts). The Claude answers in them are real.
import assert from "node:assert/strict";
import { test } from "node:test";

import { normalize } from "../src/reports/rules.js";
import { findingTitled, load, replay } from "./helpers.js";
import { TEST_PAGE_URLS } from "./report-pages.js";

test("Claude extracts the evacuation warning and road closure, and nothing from the other pages", async () => {
  const r = await replay(await load("oc-coast-reports-test-edit"), "oc-coast");
  assert.ok("audit" in r.report_check);
  const reports = r.findings.filter((f) => f.basis === "report");
  assert.equal(reports.length, 2);
  for (const f of reports) assert.equal(f.source.url, TEST_PAGE_URLS.evacuation, "only the evacuation page had qualifying items");

  const warning = reports.find((f) => /evacuation warning/i.test(f.title))!;
  assert.equal(warning.type, "wildfire");
  assert.equal(warning.verification, "official", "ocsheriff.gov");
  assert.equal(warning.severity, "take_action", "official page quoting an evacuation warning");
  assert.equal(warning.relation, "at_location", "mentions Laguna Beach, the destination");
  assert.match(warning.details ?? "", /evacuation warning is in effect/);
});

test("every kept report's quote is on its page (re-checked here, independent of the pipeline)", async () => {
  const r = await replay(await load("oc-coast-reports-test-edit"), "oc-coast");
  assert.ok("results" in r.local_reports);
  const pages = new Map(r.local_reports.results.map((p) => [p.url, `${p.title}\n${p.content}\n\n${p.rawContent ?? ""}`]));
  for (const f of r.findings.filter((x) => x.basis === "report")) {
    assert.ok(normalize(pages.get(f.source.url) ?? "").includes(normalize(f.details ?? "")), f.title);
  }
});

test("tampered extraction: rules drop the fabricated quote and the off-route place; the verifier drops the overstatement and the crash", async () => {
  const r = await replay(await load("oc-coast-verifier-test-edit"), "oc-coast");
  assert.ok("audit" in r.report_check);
  const rejected = r.report_check.audit.rejected;
  const why = (prefix: string) => rejected.find((x) => x.title.startsWith(prefix));

  assert.deepEqual([why("TEST EDIT fabricated")?.stage, why("TEST EDIT fabricated")?.reason], ["rules", "quote not found in the page"]);
  assert.deepEqual([why("TEST EDIT elsewhere")?.stage, why("TEST EDIT elsewhere")?.reason], ["rules", "place is not on this trip"]);
  assert.equal(why("TEST EDIT overstated")?.stage, "verifier");
  assert.match(why("TEST EDIT overstated")?.reason ?? "", /^unsupported/);
  assert.equal(why("TEST EDIT out of scope")?.stage, "verifier");
  assert.match(why("TEST EDIT out of scope")?.reason ?? "", /^out_of_scope/);

  // Only the two genuine items survive.
  assert.equal(r.findings.filter((f) => f.basis === "report").length, 2);
  assert.equal(findingTitled(r, "TEST EDIT overstated: evacuation order for all of Laguna Beach"), undefined);
});

test("real recordings: junk search pages never reach Claude", async () => {
  const r = await replay(await load("oc-canyon"), "oc-canyon");
  assert.ok("audit" in r.report_check);
  const skipped = r.report_check.audit.pages.filter((p) => !p.read);
  assert.ok(skipped.length > 0);
  for (const p of skipped) assert.match(p.reason ?? "", /relevance|weather\.gov|published more than|no usable text/);
});
