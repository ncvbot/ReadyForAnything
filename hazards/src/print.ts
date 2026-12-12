// Readable terminal summary of a CheckResult. Knows nothing about specific sources or places.
import type { CheckResult, FindingOut, PointOut } from "./hazards.js";
import { ARRIVAL_BUFFER_H } from "./hazards.js";
import { dayLabel, hhmm } from "./time.js";

export function printSummary(r: CheckResult, dataSource: string) {
  const all = [...r.findings.during_trip, ...r.findings.not_during_trip];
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

  const reports = r.local_reports;
  if ("results" in reports) {
    console.log(`  Local reports: "${reports.query}" (last day, pages fetched within ${reports.options.maxAgeHours} h): ${reports.results.length} result(s)`);
    reports.results.forEach((res, i) => {
      console.log(`    ${i + 1}. [${res.source_type}] ${res.title}`);
      console.log(`       ${res.url}${res.publishedDate ? `  (published ${res.publishedDate})` : ""}`);
      console.log(`       ${snip(res.content, 200)}`);
    });
  } else console.log(`  Local reports: ${"error" in reports ? `failed: ${reports.error}` : `skipped: ${reports.skipped}`}`);

  heading("During your trip");
  if (r.findings.during_trip.length === 0) console.log("  Nothing found.");
  for (const f of r.findings.during_trip) printFinding(f, `Where     ${f.where.join("; ")}`);

  heading("Active, but not during your trip");
  if (r.findings.not_during_trip.length === 0) console.log("  None.");
  for (const f of r.findings.not_during_trip) printFinding(f, `Why not   ${f.reason}`);

  heading("Sources checked");
  for (const s of r.sources) {
    console.log(`  ${pad(s.name, 34)} ${s.status}${s.message ? `: ${s.message}` : ""}`);
    for (const n of s.notes) console.log(`      ${n}`);
  }
}

function printFinding(f: FindingOut, extra: string) {
  const level = f.severity === "take_action" ? "take action" : "heads up";
  console.log(`  • ${f.title}  [${f.type}, ${level}, ${f.verification}]  ${f.timing}`);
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
