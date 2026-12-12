// Readable terminal summary of a CheckResult. Knows nothing about specific sources or places.
import type { CheckResult, FindingOut, PointOut } from "./hazards.js";
import { ARRIVAL_BUFFER_H } from "./hazards.js";
import { dayLabel, hhmm } from "./time.js";

export function printSummary(r: CheckResult, dataSource: string) {
  const all = r.findings;
  const titleOf = (id: string) => all.find((f) => f.id === id)?.title ?? id;
  const path = r.points.filter((p) => p.kind === "path");
  const dest = r.points.find((p) => p.kind === "destination")!;

  heading(`Route hazard check: ${r.trip_id}`);
  line("Depart", `${dayLabel(new Date(r.depart_at))}, arrive about ${hhmm(r.arrive_at)} at ${r.destination}`);
  line("Window", `destination checked ${hhmm(r.destination_window.from)}-${hhmm(r.destination_window.to)} (arrival ±${ARRIVAL_BUFFER_H} h)`);
  line("Path", `${path.length} points from ${r.path_source}`);
  line("Data", dataSource);
  if (r.coverage.note) line("Coverage", r.coverage.note);
  if (r.recheck_suggested) line("Note", "Conditions can change. Check again closer to when you leave.");

  heading("Weather Service zones");
  const zoneIds = [...new Set(r.points.map((p) => p.forecast_zone).filter((z): z is string => !!z))];
  for (const id of zoneIds) {
    const pts = r.points.filter((p) => p.forecast_zone === id);
    const where = [
      pts.some((p) => p.kind === "path") ? `route ${span(pts.filter((p) => p.kind === "path"))}` : null,
      pts.some((p) => p.kind === "destination") ? r.destination : null,
    ].filter(Boolean);
    const flags = [pts.some((p) => p.coastal) ? "coastal" : null, pts.some((p) => !p.covered) ? "outside coverage" : null].filter(Boolean);
    console.log(`  ${id}  ${pad(pts[0]?.forecast_zone_name ?? "?", 34)} ${where.join(", ")}${flags.length ? `  [${flags.join(", ")}]` : ""}`);
  }
  if (dest.marine_zone) console.log(`  (${r.destination} is on the water, in marine zone ${dest.marine_zone}; using the land zone where the route ends)`);
  for (const p of r.points.filter((p) => p.error)) console.log(`  ! ${p.label} (${p.lat}, ${p.lon}): ${p.error}`);

  heading("Along the route, by road");
  for (const g of groupByRoad(path)) {
    const zones = unique(g.map((p) => p.forecast_zone ?? "?"));
    const titles = unique(g.flatMap((p) => p.findings_in_effect)).map((id) => `⚠ ${titleOf(id)}`);
    const status = g.every((p) => !p.covered) ? "outside coverage" : titles.join(", ") || "nothing in effect";
    console.log(`  ${hhmm(g[0]!.from)}-${hhmm(g[g.length - 1]!.to)}  ${pad(g[0]!.road ?? "", 34)} ${pad(zones.join(" -> "), 17)} ${status}`);
  }

  heading(`At ${r.destination}`);
  console.log(`  Zone     ${dest.forecast_zone ?? "?"} ${dest.forecast_zone_name ?? ""}${dest.coastal ? " (coastal)" : ""}${dest.covered ? "" : " (outside coverage)"}`);
  const here = dest.findings_in_effect.map((id) => all.find((f) => f.id === id)!).filter(Boolean);
  if (here.length === 0) console.log("  In effect around your arrival: nothing");
  for (const f of here) console.log(`  ⚠ ${f.title}, ${f.timing}  [${f.verification}, ${f.source.name}]`);

  const prof = r.destination_profile;
  if ("status" in prof) {
    console.log(`  Officials ${prof.name}${prof.identified_by ? ` (${prof.identified_by.domain})` : ""} [${prof.status}]`);
    for (const [k, f] of Object.entries(prof.fields)) if (f) console.log(`           ${k.replace("_", " ")}: ${f.value}`);
    for (const u of prof.unknown) console.log(`           unknown: ${u}`);
    if (prof.city_attempt && prof.city_attempt.outcome !== "identified") {
      const c = prof.city_attempt;
      console.log(`           city "${c.city}": ${c.outcome.replace("_", " ")}${c.candidates.length ? ` (${c.candidates.map((x) => x.domain).join(", ")})` : ""}; using the county`);
    }
  } else console.log(`  Officials ${"error" in prof ? `failed: ${prof.error}` : `skipped: ${prof.skipped}`}`);
  const reports = r.local_reports;
  if ("results" in reports) {
    console.log(`  Local reports (past week, pages fetched within ${reports.options.maxAgeHours} h): ${reports.results.length} result(s) from ${reports.queries.map((q) => `"${q}"`).join(", ")}`);
    reports.results.forEach((res, i) => {
      console.log(`    ${i + 1}. [${res.source_type}, relevance ${res.score.toFixed(2)}] ${res.title}`);
      console.log(`       ${res.url}${res.publishedDate ? `  (published ${res.publishedDate})` : ""}`);
      console.log(`       ${snip(res.content, 200)}`);
    });
  } else console.log(`  Local reports: ${"error" in reports ? `failed: ${reports.error}` : `skipped: ${reports.skipped}`}`);

  // PRD §7.4 trip results: at your destination, on your route, near your route (within 10 miles).
  const sections: [string, FindingOut["relation"]][] = [
    ["At your destination", "at_location"],
    ["On your route", "on_route"],
    ["Near your route (within 10 miles)", "near_route"],
  ];
  if (all.length === 0) {
    heading("Advisories for this trip");
    console.log("  Nothing found for this route and time.");
  }
  for (const [title, relation] of sections) {
    const list = all.filter((f) => f.relation === relation);
    if (list.length === 0) continue;
    heading(title);
    for (const f of list) printFinding(f, `Where     ${f.where.join("; ")}`);
  }

  heading("Local reports: Claude reads, rules check, Claude verifies");
  const rc = r.report_check;
  if ("audit" in rc) {
    const a = rc.audit;
    console.log(`  Model ${a.model}. Pages read ${a.pages.filter((p) => p.read).length} of ${a.pages.length}; items extracted ${a.extracted.length}; kept ${rc.findings.length}.`);
    for (const p of a.pages.filter((p) => !p.read)) console.log(`    page skipped: ${p.url} (${p.reason})`);
    for (const x of a.rejected) console.log(`    dropped by ${x.stage}: "${x.title}" (${x.reason})`);
  } else console.log(`  ${"error" in rc ? `failed: ${rc.error}` : `skipped: ${rc.skipped}`}`);
  for (const d of r.dropped) console.log(`  dropped by rules: ${d.title} [${d.source}] (${d.reason})`);

  heading("Sources checked");
  for (const s of r.sources) {
    console.log(`  ${pad(s.name, 34)} ${s.status}${s.message ? `: ${s.message}` : ""}`);
    for (const n of s.notes) console.log(`      ${n}`);
  }
}

function printFinding(f: FindingOut, extra: string) {
  const level = f.severity === "take_action" ? "take action" : "heads up";
  console.log(`  • ${f.title}  [${f.type}, ${level}, ${f.verification} ${f.basis}]  ${f.timing}`);
  console.log(`      ${extra}`);
  console.log(`      Source    ${f.source.name}  ${f.source.url}`);
  if (f.summary) console.log(`      Summary   ${snip(f.summary, 300)}`);
  if (f.details) console.log(`      Details   ${snip(f.details, 300)}`);
}

function groupByRoad(points: PointOut[]): PointOut[][] {
  const groups: PointOut[][] = [];
  for (const p of points) {
    const g = groups[groups.length - 1];
    if (g && g[0]!.road === p.road) g.push(p);
    else groups.push([p]);
  }
  return groups;
}

const unique = <T,>(xs: T[]) => [...new Set(xs)];
const pad = (s: string, n: number) => (s.length >= n ? s : s + " ".repeat(n - s.length));
const span = (pts: PointOut[]) => `${hhmm(pts[0]!.from)}-${hhmm(pts[pts.length - 1]!.to)}`;
const snip = (s: string, n: number) => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat;
};
const line = (label: string, text: string) => console.log(`  ${pad(label, 9)} ${text}`);
const heading = (t: string) => console.log(`\n== ${t} ${"=".repeat(Math.max(0, 70 - t.length))}`);
