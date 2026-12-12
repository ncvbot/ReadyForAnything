// Builds fixtures/oc-coast-reports-test-edit.json: the real oc-coast recording plus four made-up search
// pages (test/report-pages.ts, each marked TEST EDIT). Everything else is replayed; only the Claude calls
// are made live (their answers depend only on their input) and saved into the new recording.
//
//   npx tsx scripts/make-reports-fixture.ts      (needs ANTHROPIC_API_KEY in .env; a few cents of Claude use)
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runCheck } from "../src/hazards.js";
import { loadRecording, saveRecording, useRecording } from "../src/recorder.js";
import { injectTestPages, isLocalReportsSearch, TAMPERED, TEST_PAGE_URLS } from "../test/report-pages.js";
import { trip } from "../test/helpers.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.loadEnvFile(path.join(ROOT, ".env"));

const rec = await loadRecording(path.join(ROOT, "fixtures", "oc-coast.json"));
// Claude's answers for the real pages no longer apply once the test pages are added; drop them so the
// recording holds exactly one extraction and one verification.
for (const k of Object.keys(rec.responses)) if (k.startsWith("claude ")) delete rec.responses[k];
injectTestPages(rec);
rec.note =
  "TEST EDIT recording. Made from fixtures/oc-coast.json (real data, 2026-12-12) plus four MADE-UP search pages " +
  "from test/report-pages.ts (every URL contains /test-edit/). The Claude extract and verify answers are real.";
rec.command = "npx tsx scripts/make-reports-fixture.ts";

useRecording(rec, (key) => key.startsWith("claude "));
const result = await runCheck({
  trip: await trip("oc-coast"),
  depart: "tomorrow 08:30",
  now: new Date(rec.recorded_at),
  anthropicKey: process.env.ANTHROPIC_API_KEY,
});
console.log(JSON.stringify(result.report_check, (k, v) => (k === "raw" ? undefined : v), 2));
await saveRecording(path.join(ROOT, "fixtures", "oc-coast-reports-test-edit.json"), rec);
console.log("Saved fixtures/oc-coast-reports-test-edit.json");

// Second recording: the same, but Claude's extraction is tampered with (TEST EDIT) to add four bad items,
// so the deterministic rules and the verifier have something to catch. The verifier's answer is real.
const tampered = await loadRecording(path.join(ROOT, "fixtures", "oc-coast-reports-test-edit.json"));
const extractKey = Object.keys(tampered.responses).find((k) => k.startsWith("claude extract"));
if (!extractKey) throw new Error("no extract response to tamper with");
for (const k of Object.keys(tampered.responses)) if (k.startsWith("claude verify")) delete tampered.responses[k];
const extracted = tampered.responses[extractKey] as { items: { page: number }[] };
// Page numbers as the pipeline assigns them: all searches merged by URL (best score), highest score first.
const merged = new Map<string, number>();
for (const [k, v] of Object.entries(tampered.responses)) {
  if (!isLocalReportsSearch(k)) continue;
  for (const r of (v as { results: { url: string; score: number }[] }).results) merged.set(r.url, Math.max(merged.get(r.url) ?? -1, r.score));
}
const order = [...merged].sort((a, b) => b[1] - a[1]).map(([url]) => url);
const pageIndex = (url: string) => order.indexOf(url);
extracted.items.push(
  // Rules must catch: the quote is not on the page.
  { page: pageIndex(TEST_PAGE_URLS.evacuation), type: "wildfire", title: TAMPERED.fabricated, place: "Laguna Beach", starts: null, ends: null, quote: "All residents of Laguna Beach must evacuate immediately." },
  // Verifier must catch: real quote, but the title overstates it (warning -> order, canyon area -> whole city).
  { page: pageIndex(TEST_PAGE_URLS.evacuation), type: "wildfire", title: TAMPERED.overstated, place: "all of Laguna Beach", starts: "2026-12-13T06:00:00-08:00", ends: null, quote: "An evacuation warning is in effect for the Laguna Canyon area of Laguna Beach because of a brush fire burning near Laguna Canyon Road." },
  // Verifier must catch: a crash is out of scope (rules pass it: real quote, Pacific Coast Highway is on the route).
  { page: pageIndex(TEST_PAGE_URLS.crash), type: "other", title: TAMPERED.outOfScope, place: "Pacific Coast Highway in Laguna Beach", starts: null, ends: null, quote: "A two-car crash on Pacific Coast Highway in Laguna Beach slowed traffic for about an hour on Saturday evening." },
  // Rules must catch: Mission Valley is not on this trip.
  { page: pageIndex(TEST_PAGE_URLS.elsewhere), type: "flood", title: TAMPERED.elsewhere, place: "Mission Valley, San Diego", starts: null, ends: null, quote: "Flooding closed Camino del Rio North in San Diego's Mission Valley on Saturday morning after a water main break combined with runoff." },
);
tampered.note =
  "TEST EDIT recording. Same as oc-coast-reports-test-edit.json, but the recorded Claude extraction has four bad items " +
  "added (fabricated quote, overstated claim, out-of-scope crash, place not on the trip). The verifier's answer is real.";
useRecording(tampered, (key) => key.startsWith("claude verify"));
const result2 = await runCheck({ trip: await trip("oc-coast"), depart: "tomorrow 08:30", now: new Date(tampered.recorded_at), anthropicKey: process.env.ANTHROPIC_API_KEY });
if ("audit" in result2.report_check) console.log(JSON.stringify({ rejected: result2.report_check.audit.rejected, kept: result2.report_check.findings.map((f) => f.title) }, null, 2));
await saveRecording(path.join(ROOT, "fixtures", "oc-coast-verifier-test-edit.json"), tampered);
console.log("Saved fixtures/oc-coast-verifier-test-edit.json");
