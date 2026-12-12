// The result in the front end's TripResponse shape: frontend/src/lib/contract.ts and docs/API.md on branch
// feat/web-prototype (commit 34d203c). Keep in step with that file; test/contract.test.ts checks this output
// against a copy of its schema.
//
// Not filled here (later steps): translated title/summary (lang), alert polygons. Point hazards (fires,
// quakes) map at their own spot; zone-based alerts map at the first route point where the traveler meets them. The summary is plain English built from the advisories, in the PRD's own wording.
import { haversineKm } from "./geo.js";
import type { CheckResult, FindingOut } from "./hazards.js";
import { toLocalIso } from "./time.js";

export type Status = "clear" | "heads_up" | "take_action";

export interface Advisory {
  id: string;
  type: FindingOut["type"];
  severity: FindingOut["severity"];
  definition_tier: "advisory" | "watch" | "warning" | "reported";
  verification: "official" | "reported";
  official_name: string;
  title: string;
  summary: string;
  translated: boolean;
  source_excerpt: string | null;
  issued_at: string | null;
  starts_at: string | null;
  ends_at: string | null;
  relation: "at_location" | "on_route" | "near_route";
  route_order: number | null;
  location_label: string | null;
  distance_miles: number | null;
  geometry: { type: "Point"; coordinates: [number, number] } | null;
  sources: { name: string; url: string; retrieved_at: string }[];
}

export interface Place {
  label: string;
  lat: number;
  lng: number;
}

export interface TripResponse {
  from: Place;
  to: Place;
  route: { geometry: { type: "LineString"; coordinates: [number, number][] }; distance_miles: number | null; duration_minutes: number | null };
  depart: string;
  nearby_radius_miles: number;
  status: Status;
  summary: string;
  checked_at: string;
  recheck_suggested: boolean;
  sources_checked: string[];
  advisories: Advisory[];
}

/** Longest source excerpt sent to the card (the full official text stays in out/{trip_id}.json). */
const EXCERPT_CHARS = 600;

export function toTripResponse(r: Omit<CheckResult, "trip_response">): TripResponse {
  const path = r.trip.path;
  const coords: [number, number][] = path.map((p) => [p.lon, p.lat]);
  if (coords.length === 1) coords.push(coords[0]!);
  const km = path.reduce((sum, p, i) => (i ? sum + haversineKm(path[i - 1]!.lat, path[i - 1]!.lon, p.lat, p.lon) : 0), 0);
  const dest = r.trip.stops[0];
  const start = r.trip.origin ?? (path[0] ? { name: "Start", lat: path[0].lat, lon: path[0].lon } : { name: "Start", lat: dest.lat, lon: dest.lon });

  // API.md: in a trip response the destination counts as on the route; numbered in driving order.
  const onRoute = r.findings
    .filter((f) => f.relation !== "near_route")
    .sort((a, b) => (a.first_at ?? "~").localeCompare(b.first_at ?? "~"));
  const near = r.findings.filter((f) => f.relation === "near_route");
  const pointOf = (f: FindingOut): [number, number] | null => {
    if ("lat" in f.area) return [f.area.lon, f.area.lat];
    const p = r.points.find((pt) => pt.findings_in_effect.includes(f.id));
    if (p) return [p.lon, p.lat];
    // Local reports name a place, not zones; they are searched around the destination.
    return [dest.lon, dest.lat];
  };
  const advisories = [
    ...onRoute.map((f, i) => toAdvisory(f, r.checked_at, "on_route", i + 1, pointOf(f))),
    ...near.map((f) => toAdvisory(f, r.checked_at, "near_route", null, pointOf(f))),
  ];

  return {
    from: { label: start.name, lat: start.lat, lng: start.lon },
    to: { label: dest.name, lat: dest.lat, lng: dest.lon },
    route: {
      geometry: { type: "LineString", coordinates: coords },
      distance_miles: coords.length >= 2 ? Math.round((km / 1.609) * 10) / 10 : null,
      duration_minutes: Math.round((Date.parse(r.arrive_at) - Date.parse(r.depart_at)) / 60_000),
    },
    depart: r.depart_at,
    nearby_radius_miles: r.nearby_radius_miles,
    status: statusOf(onRoute), // API.md: from on-route advisories only
    summary: summaryOf(onRoute, near, r.nearby_radius_miles),
    checked_at: r.checked_at,
    recheck_suggested: r.recheck_suggested,
    sources_checked: sourcesChecked(r),
    advisories,
  };
}

function toAdvisory(
  f: FindingOut,
  checkedAt: string,
  relation: Advisory["relation"],
  order: number | null,
  point: [number, number] | null,
): Advisory {
  const raw = f.raw as Record<string, any> | null;
  const issued = typeof raw?.sent === "string" ? raw.sent : raw?.page?.published ? toLocalIso(new Date(raw.page.published)) : null;
  const excerpt = f.details ?? f.summary;
  return {
    id: f.id,
    type: f.type,
    severity: f.severity,
    definition_tier: tierOf(f),
    verification: f.verification,
    official_name: f.title,
    title: f.title,
    summary: f.summary ?? f.title,
    translated: false,
    source_excerpt: excerpt ? (excerpt.length > EXCERPT_CHARS ? `${excerpt.slice(0, EXCERPT_CHARS - 1)}…` : excerpt) : null,
    issued_at: issued,
    starts_at: f.starts,
    ends_at: f.ends,
    relation,
    route_order: order,
    location_label: f.where.length ? f.where.join("; ") : null,
    distance_miles: f.distance_miles,
    geometry: point ? { type: "Point", coordinates: point } : null,
    sources: [{ name: f.source.name, url: f.source.url, retrieved_at: checkedAt }],
  };
}

/** Which fixed definition line the card shows (API.md). */
function tierOf(f: FindingOut): Advisory["definition_tier"] {
  if (f.verification === "reported") return "reported";
  if (/warning/i.test(f.title) || f.severity === "take_action") return "warning";
  if (/watch/i.test(f.title)) return "watch";
  return "advisory";
}

function statusOf(list: FindingOut[]): Status {
  if (list.some((f) => f.severity === "take_action")) return "take_action";
  return list.length ? "heads_up" : "clear";
}

/** PRD §17 wording: "Your route looks clear" / "2 advisories along your route". */
function summaryOf(onRoute: FindingOut[], near: FindingOut[], radius: number): string {
  const names = [...new Set(onRoute.map((f) => f.title))];
  const main = onRoute.length
    ? `${onRoute.length} ${onRoute.length === 1 ? "advisory" : "advisories"} along your route: ${names.join(", ")}.`
    : "Your route looks clear.";
  return near.length ? `${main} ${near.length} more within ${radius} miles.` : main;
}

/** Agency names for the loading checklist (PRD §12). */
function sourcesChecked(r: Omit<CheckResult, "trip_response">): string[] {
  const names: Record<string, string> = {
    "National Weather Service alerts": "National Weather Service",
    "National Weather Service forecast": "National Weather Service",
    "CAL FIRE incidents": "CAL FIRE",
    "USGS earthquakes": "U.S. Geological Survey",
    "NOAA tide predictions": "NOAA Tides & Currents",
  };
  const out = r.sources.filter((s) => s.status === "ok").map((s) => names[s.name] ?? s.name);
  if ("results" in r.local_reports) out.push("Local news and agency sites");
  return [...new Set(out)];
}
