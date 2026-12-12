// MADE-UP search pages for testing the local-reports pipeline (Claude extract -> rules -> Claude verify).
// None of this is real. The pages read like real ones on purpose: a page that says "this is fake" is rightly
// rejected by the verifier, which would test nothing. They are marked where Claude doesn't look: every URL
// contains /test-edit/, the recordings that use them are named *-test-edit.json with a note saying so, and
// this file is the only source. scripts/make-reports-fixture.ts adds them to a copy of the real oc-coast
// recording; the Claude answers to them are real and recorded.
import type { Recording } from "../src/recorder.js";

export const TEST_PAGE_URLS = {
  evacuation: "https://www.ocsheriff.gov/test-edit/evacuation-warning-laguna-canyon",
  crash: "https://www.latimes.com/test-edit/crash-on-pacific-coast-highway",
  elsewhere: "https://www.sandiegouniontribune.com/test-edit/flooding-closes-road-in-mission-valley",
  reopened: "https://www.ocregister.com/test-edit/laguna-canyon-road-reopens",
};

export function injectTestPages(rec: Recording) {
  const key = Object.keys(rec.responses).find((k) => isLocalReportsSearch(k));
  if (!key) throw new Error("recording has no search response to add pages to");
  const published = new Date(Date.parse(rec.recorded_at) - 2 * 3_600_000).toUTCString();
  const page = (url: string, title: string, text: string, score: number) => ({
    id: url,
    url,
    title,
    content: text.slice(0, 300),
    rawContent: `# ${title}\n\n${text}`,
    score,
    publishedDate: published,
  });
  (rec.responses[key] as { results: unknown[] }).results.push(
    page(
      TEST_PAGE_URLS.evacuation,
      "Evacuation warning for the Laguna Canyon area",
      "Orange County Sheriff's Department: An evacuation warning is in effect for the Laguna Canyon area of Laguna Beach because of a brush fire burning near Laguna Canyon Road. The warning took effect at 6:00 a.m. on December 13, 2026, and remains in effect until further notice. Laguna Canyon Road (State Route 133) is closed between El Toro Road and the 73 Toll Road.",
      0.82,
    ),
    page(
      TEST_PAGE_URLS.crash,
      "Two-car crash slows traffic on Pacific Coast Highway",
      "A two-car crash on Pacific Coast Highway in Laguna Beach slowed traffic for about an hour on Saturday evening. No one was seriously hurt, police said.",
      0.61,
    ),
    page(
      TEST_PAGE_URLS.elsewhere,
      "Flooding closes a road in Mission Valley",
      "Flooding closed Camino del Rio North in San Diego's Mission Valley on Saturday morning after a water main break combined with runoff. Drivers should use Interstate 8 instead.",
      0.55,
    ),
    page(
      TEST_PAGE_URLS.reopened,
      "Laguna Canyon Road reopens after mudslide cleanup",
      "Laguna Canyon Road reopened Friday afternoon after crews cleared mud and debris that had closed the road since Wednesday. All lanes are open again, Caltrans said.",
      0.5,
    ),
  );
}

/** The local-reports searches (src/search.ts) look back a week; the destination-profile searches don't. */
export function isLocalReportsSearch(key: string): boolean {
  return key.startsWith("tavily ") && key.includes('"timeRange":"week"');
}

/** Bad items added to Claude's recorded extraction (made-up), so the rules and the verifier have something to catch. */
export const TAMPERED = {
  fabricated: "Mandatory evacuation of all of Laguna Beach", // quote is not on the page -> rules
  overstated: "Evacuation order for all of Laguna Beach", // real quote, claim overstated -> verifier
  outOfScope: "Crash slows traffic on Pacific Coast Highway", // a crash, not a hazard -> verifier
  elsewhere: "Flooding closes Camino del Rio North", // not on this trip -> rules
};
