// Trip monitor (Tavily monitor pattern): the same check, run again on a cadence, reporting only changes.
// PRD §7.4: "Conditions can change. Check again closer to when you leave."
//
// Change rules:
// - an advisory not in the last snapshot is NEW
// - an advisory whose severity, timing or relation changed is CHANGED
// - an advisory an official source no longer lists is NO LONGER LISTED (only if that source answered this run)
// - a search result URL not in the last snapshot is a NEW PAGE; a URL that is missing is not an alert
//   (a page that could not be fetched live is simply left out)
// - the trip status changing is reported first
import type { Status } from "./contract.js";
import type { CheckResult, FindingOut } from "./hazards.js";
import { dayLabel } from "./time.js";

export interface SnapFinding {
  id: string;
  title: string;
  type: string;
  basis: string;
  severity: string;
  relation: string;
  starts: string | null;
  ends: string | null;
  where: string[];
  origin: string; // which source produced it, to tell "no longer listed" from "the source failed"
  source_url: string;
}

export interface Snapshot {
  ran_at: string;
  kind: "trip";
  trip_id: string;
  depart_at: string;
  status: Status;
  query: string[]; // the Tavily searches, run verbatim every time
  findings: SnapFinding[];
  items: { url: string; title: string; snippet: string }[]; // search results, as in the tavily-monitor snapshot
  failed: string[]; // sources that failed this run
}

export interface Change {
  kind: "status" | "new" | "changed" | "no_longer_listed" | "new_page";
  text: string;
}

export function snapshotOf(r: CheckResult): Snapshot {
  const failed = r.sources.filter((s) => s.status === "error").map((s) => s.name);
  if ("error" in r.local_reports || "error" in r.report_check) failed.push("local reports");
  return {
    ran_at: r.checked_at,
    kind: "trip",
    trip_id: r.trip_id,
    depart_at: r.depart_at,
    status: r.trip_response.status,
    query: "queries" in r.local_reports ? r.local_reports.queries : [],
    findings: r.findings.map((f) => ({
      id: f.id,
      title: f.title,
      type: f.type,
      basis: f.basis,
      severity: f.severity,
      relation: f.relation,
      starts: f.starts,
      ends: f.ends,
      where: f.where,
      origin: originOf(f),
      source_url: f.source.url,
    })),
    items: "results" in r.local_reports
      ? r.local_reports.results.map((x) => ({ url: x.url, title: x.title, snippet: x.content.replace(/\s+/g, " ").slice(0, 200) }))
      : [],
    failed,
  };
}

export function diff(prev: Snapshot, next: Snapshot): Change[] {
  const changes: Change[] = [];
  if (prev.status !== next.status) changes.push({ kind: "status", text: `Trip status: ${label(prev.status)} -> ${label(next.status)}` });

  const before = new Map(prev.findings.map((f) => [f.id, f]));
  const after = new Map(next.findings.map((f) => [f.id, f]));
  for (const f of next.findings) {
    const old = before.get(f.id);
    if (!old) {
      changes.push({ kind: "new", text: `NEW: ${f.title} (${f.relation.replace("_", " ")}, ${f.severity.replace("_", " ")}${f.ends ? `, until ${dayLabel(new Date(f.ends))}` : ""}) ${f.where.join("; ")}` });
      continue;
    }
    const what: string[] = [];
    if (old.severity !== f.severity) what.push(`severity ${old.severity} -> ${f.severity}`);
    if (old.relation !== f.relation) what.push(`${old.relation} -> ${f.relation}`);
    if (old.starts !== f.starts) what.push(`starts ${when(old.starts)} -> ${when(f.starts)}`);
    if (old.ends !== f.ends) what.push(`ends ${when(old.ends)} -> ${when(f.ends)}`);
    if (what.length) changes.push({ kind: "changed", text: `CHANGED: ${f.title}: ${what.join(", ")}` });
  }
  for (const f of prev.findings) {
    if (after.has(f.id)) continue;
    // Search-based items come and go with what can be fetched; only official sources can "stop listing" something.
    if (f.basis === "report" || next.failed.includes(f.origin)) continue;
    changes.push({ kind: "no_longer_listed", text: `NO LONGER LISTED: ${f.title} (${f.origin} no longer lists it for this trip)` });
  }

  const seen = new Set(prev.items.map((i) => i.url));
  for (const i of next.items) if (!seen.has(i.url)) changes.push({ kind: "new_page", text: `NEW PAGE: ${i.title} ${i.url}` });
  return changes;
}

/** The source that produced a finding, by its basis and type. */
function originOf(f: FindingOut): string {
  switch (f.basis) {
    case "alert":
      return "National Weather Service alerts";
    case "forecast":
      return "National Weather Service forecast";
    case "incident":
      return f.type === "earthquake" ? "USGS earthquakes" : "CAL FIRE incidents";
    case "prediction":
      return "NOAA tide predictions";
    default:
      return "local reports";
  }
}

/** Cadence like "30m", "3h", "1d" -> hours. */
export function parseCadence(s: string): number {
  const m = /^(\d+(?:\.\d+)?)\s*([mhd])$/i.exec(s.trim());
  if (!m) throw new Error(`--every "${s}" should look like 30m, 3h or 1d`);
  const n = Number(m[1]);
  return { m: n / 60, h: n, d: n * 24 }[m[2]!.toLowerCase() as "m" | "h" | "d"];
}

/** tavily-monitor: max_age_hours is the cadence in hours; 0 under an hour, 720 past 30 days. */
export function maxAgeFor(cadenceHours: number): number {
  if (cadenceHours < 1) return 0;
  return Math.min(Math.round(cadenceHours), 720);
}

/** Folder name: sentence case, 3 to 6 words, letters, numbers and single spaces. */
export function monitorName(raw: string): string {
  const words = raw.replace(/[^A-Za-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length < 3 || words.length > 6) throw new Error(`monitor name "${raw}" needs 3 to 6 words`);
  const [first, ...rest] = words;
  return [first![0]!.toUpperCase() + first!.slice(1), ...rest].join(" ");
}

const label = (s: string) => s.replace("_", " ");
const when = (iso: string | null) => (iso ? dayLabel(new Date(iso)) : "none");
