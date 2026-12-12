// The hazard check for one A-to-B trip. Returns everything as data; printing and saving live in check.ts.
//
// 1. Work out times: departure (now to 48 h ahead), route ETAs, arrival, and the window around arrival.
// 2. Look up weather.gov zones for every route point and the destination; mark what is in coverage.
// 3. Run every hazard source the same way (src/sources/). Each returns findings in one common shape.
// 4. Sort findings into "during your trip" and "active, but not during your trip" (with the reason).
// 5. Search local reports for the destination (unstructured text for the next step).
import type { TavilySearchResponse } from "@tavily/core";

import { haversineKm } from "./geo.js";
import { errorText, mapLimit } from "./http.js";
import { lookupPoint, zoneName, type PointInfo } from "./nws.js";
import { inRegion, REGION } from "./region.js";
import { fillPathFromOsrm, UNNAMED_ROAD } from "./route.js";
import { defaultQuery, searchPlace, sourceType, SEARCH_OPTIONS, type SourceType } from "./search.js";
import { nwsAlerts } from "./sources/nws-alerts.js";
import { tides } from "./sources/tides.js";
import type { Area, Finding, HazardSource, Spot } from "./sources/types.js";
import { dayLabel, duration, hhmm, overlaps, parseDepart, toLocalIso } from "./time.js";
import type { Trip } from "./types.js";

/**
 * Every hazard source. To add one (earthquakes, wildfire incidents, air quality, road closures,
 * forecast risk), write a HazardSource in src/sources/ and list it here.
 */
export const SOURCES: HazardSource[] = [nwsAlerts, tides];

/** The destination is checked from this many hours before arrival to this many after. */
export const ARRIVAL_BUFFER_H = 3;
/** Trips can leave from now up to this many hours ahead (PRD §7.4). */
export const MAX_AHEAD_H = 48;
/** "Leaving now" may be a few minutes in the past by the time the check runs. */
const PAST_GRACE_MIN = 15;
/** Suggest checking again when departure is further away than this (PRD §7.4). */
const RECHECK_AFTER_H = 6;

const HOUR = 3_600_000;

export interface CheckInput {
  trip: Trip;
  /** Overrides trip.depart_at: "now+1h", "tomorrow 08:30", or an ISO time. The whole trip moves. */
  depart?: string;
  /** The current time. Replays pass the recording time. */
  now?: Date;
  tavilyKey?: string;
}

export interface PointOut {
  kind: "path" | "destination";
  label: string;
  lat: number;
  lon: number;
  road: string | null;
  from: string; // when the traveler is here: a path point's ETA, or arrival ± buffer at the destination
  to: string;
  forecast_zone: string | null;
  forecast_zone_name: string | null;
  county: string | null;
  fire_weather_zone: string | null;
  marine_zone: string | null;
  coastal: boolean;
  covered: boolean;
  findings_in_effect: string[]; // ids of findings in effect here while the traveler is here
  error: string | null;
}

export interface FindingOut extends Omit<Finding, "starts" | "ends"> {
  starts: string | null;
  ends: string | null;
  timing: string; // "until Mon, Dec 14, 12:00" / "from Sun, Dec 13, 18:00 until ..."
  relation: "at_location" | "on_route"; // PRD §14: touches the destination, or only the drive
  where: string[]; // during the trip: the roads and places it covers while you are there
  reason: string | null; // not during the trip: why it doesn't apply
}

export interface SearchOut {
  place: string;
  query: string;
  options: typeof SEARCH_OPTIONS;
  results: (TavilySearchResponse["results"][number] & { source_type: SourceType })[];
}

export interface CheckResult {
  trip_id: string;
  checked_at: string;
  depart_at: string;
  arrive_at: string;
  destination: string;
  destination_window: { from: string; to: string };
  recheck_suggested: boolean;
  coverage: { region: string; destination_covered: boolean; points_outside: number; note: string | null };
  path_source: string;
  points: PointOut[];
  findings: { during_trip: FindingOut[]; not_during_trip: FindingOut[] };
  sources: { name: string; status: "ok" | "skipped" | "error"; message: string | null; notes: string[]; data: unknown }[];
  local_reports: SearchOut | { skipped: string } | { error: string };
  trip: Trip;
}

export class DepartureOutOfRange extends Error {}

export async function runCheck(input: CheckInput): Promise<CheckResult> {
  const now = input.now ?? new Date();
  const trip = structuredClone(input.trip);
  const dest = trip.stops[0];

  // 1. Time.
  const fileDepart = new Date(trip.depart_at);
  const depart = input.depart ? parseDepart(input.depart, now) : fileDepart;
  shiftTrip(trip, depart.getTime() - fileDepart.getTime());
  if (depart.getTime() < now.getTime() - PAST_GRACE_MIN * 60_000) {
    throw new DepartureOutOfRange(
      `Departure ${dayLabel(depart)} is in the past. Trips can leave from now up to ${MAX_AHEAD_H} hours ahead (try --depart now+1h).`,
    );
  }
  if (depart.getTime() > now.getTime() + MAX_AHEAD_H * HOUR) {
    throw new DepartureOutOfRange(
      `Departure ${dayLabel(depart)} is more than ${MAX_AHEAD_H} hours ahead. Trips can leave from now up to ${MAX_AHEAD_H} hours ahead.`,
    );
  }

  let pathSource = "trip file";
  if (trip.path.length === 0) {
    if (!trip.origin) throw new Error(`Trip "${trip.trip_id}" has an empty path and no origin, so there is nothing to route from.`);
    trip.path = await fillPathFromOsrm(trip.origin, dest, depart);
    pathSource = "OSRM demo router (test only)";
  }
  const arrival = dest.arrive_at ? new Date(dest.arrive_at) : new Date(trip.path[trip.path.length - 1]?.eta ?? depart);
  dest.arrive_at = toLocalIso(arrival);
  const destFrom = new Date(arrival.getTime() - ARRIVAL_BUFFER_H * HOUR);
  const destTo = new Date(arrival.getTime() + ARRIVAL_BUFFER_H * HOUR);

  // 2. Zones and coverage.
  const spots: Spot[] = [
    ...trip.path.map((p, i): Spot => {
      const eta = new Date(p.eta);
      return { kind: "path", label: `path ${i + 1}`, lat: p.lat, lon: p.lon, road: p.road, start: eta, end: eta, coastal: false, covered: false };
    }),
    { kind: "destination", label: dest.name, lat: dest.lat, lon: dest.lon, road: null, start: destFrom, end: destTo, coastal: false, covered: false },
  ];
  await lookupZones(spots);
  const destSpot = spots[spots.length - 1]!;
  const covered = spots.filter((s) => s.covered);
  const outside = spots.filter((s) => !s.covered && !s.error).length;
  const coverageNote = !destSpot.covered
    ? `${dest.name} is outside ${REGION.name}, which is all we cover for now.${covered.length ? ` Showing advisories for the part of the route inside ${REGION.name}.` : ""}`
    : outside
      ? `Part of the route is outside ${REGION.name} and isn't covered yet.`
      : null;

  // 3. Every hazard source, the same way.
  const ctx = { now, spots: covered, destination: destSpot.covered ? destSpot : null };
  const sourceRuns = await Promise.all(
    SOURCES.map(async (source) => {
      try {
        return { source, result: await source.check(ctx) };
      } catch (e) {
        return { source, error: errorText(e) };
      }
    }),
  );
  const findings = sourceRuns.flatMap((r) => (r.result && "findings" in r.result ? r.result.findings : []));

  // 4. During / not during.
  const { during, notDuring } = classify(findings, covered, now);

  // 5. Local reports.
  const county = REGION.counties[destSpot.zones?.county ?? ""] ?? null;
  const localReports = destSpot.covered
    ? await searchDestination(dest.search_query ?? defaultQuery(dest.name, county), dest.name, input.tavilyKey)
    : { skipped: `destination is outside ${REGION.name}` };

  return {
    trip_id: trip.trip_id,
    checked_at: toLocalIso(now),
    depart_at: toLocalIso(depart),
    arrive_at: toLocalIso(arrival),
    destination: dest.name,
    destination_window: { from: toLocalIso(destFrom), to: toLocalIso(destTo) },
    recheck_suggested: depart.getTime() - now.getTime() > RECHECK_AFTER_H * HOUR,
    coverage: { region: REGION.name, destination_covered: destSpot.covered, points_outside: outside, note: coverageNote },
    path_source: pathSource,
    points: spots.map((s) => ({
      kind: s.kind,
      label: s.label,
      lat: s.lat,
      lon: s.lon,
      road: s.road,
      from: toLocalIso(s.start),
      to: toLocalIso(s.end),
      forecast_zone: s.zones?.forecastZone ?? null,
      forecast_zone_name: s.zones?.forecastZoneName ?? null,
      county: s.zones?.county ?? null,
      fire_weather_zone: s.zones?.fireWeatherZone ?? null,
      marine_zone: s.marineZone ?? null,
      coastal: s.coastal,
      covered: s.covered,
      findings_in_effect: s.covered ? findings.filter((f) => covers(f.area, s) && inEffect(f, s.start, s.end)).map((f) => f.id) : [],
      error: s.error ?? null,
    })),
    findings: { during_trip: during, not_during_trip: notDuring },
    sources: sourceRuns.map(({ source, result, error }) =>
      error !== undefined
        ? { name: source.name, status: "error" as const, message: error, notes: [], data: null }
        : result && "skipped" in result
          ? { name: source.name, status: "skipped" as const, message: result.skipped, notes: [], data: null }
          : { name: source.name, status: "ok" as const, message: null, notes: result?.notes ?? [], data: result?.data ?? null },
    ),
    local_reports: localReports,
    trip,
  };
}

// ---------- steps ----------

function shiftTrip(trip: Trip, ms: number) {
  if (!ms) return;
  const move = (iso: string) => toLocalIso(new Date(new Date(iso).getTime() + ms));
  trip.depart_at = move(trip.depart_at);
  for (const s of trip.stops) if (s.arrive_at) s.arrive_at = move(s.arrive_at);
  for (const p of trip.path) p.eta = move(p.eta);
}

/** weather.gov /points for every spot (deduped by rounded coordinate), zone names, coastal and coverage flags. */
async function lookupZones(spots: Spot[]) {
  const cache = new Map<string, Promise<PointInfo>>();
  const infos = await mapLimit(spots, 4, async (s) => {
    const key = `${s.lat.toFixed(4)},${s.lon.toFixed(4)}`;
    if (!cache.has(key)) cache.set(key, lookupPoint(s.lat, s.lon));
    try {
      return await cache.get(key)!;
    } catch (e) {
      s.error = errorText(e);
      return null;
    }
  });
  const zoneIds = [...new Set(infos.map((i) => i?.forecastZone).filter((z): z is string => !!z))];
  const names = new Map(await mapLimit(zoneIds, 4, async (id) => [id, await zoneName(id).catch(() => null)] as const));

  spots.forEach((s, i) => {
    const info = infos[i];
    if (!info) return;
    s.zones = { ...info, forecastZoneName: info.forecastZone ? (names.get(info.forecastZone) ?? null) : null };
  });

  // weather.gov puts points on or over the water in a marine zone with no county. For the destination
  // (a beach, a pier), take the land zones from where the route ends instead, and mark it coastal.
  const dest = spots[spots.length - 1]!;
  if (dest.zones && !dest.zones.county) {
    dest.marineZone = dest.zones.forecastZone ?? undefined;
    const landEnd = [...spots].reverse().find((s) => s.kind === "path" && s.zones?.county);
    dest.zones = landEnd?.zones ? { ...landEnd.zones } : undefined;
  }
  for (const s of spots) {
    s.coastal = !!s.marineZone || isCoastalZoneName(s.zones?.forecastZoneName);
    s.covered = inRegion(s.zones?.county);
  }
}

/**
 * weather.gov names its shoreline zones "... Coastal", "... Beaches", "... Coast". Names with "Inland"
 * are excluded: "Los Angeles County Inland Coast including Downtown Los Angeles" is not on the water.
 */
export function isCoastalZoneName(name: string | null | undefined): boolean {
  return !!name && /coast|beach/i.test(name) && !/inland/i.test(name);
}

function classify(findings: Finding[], spots: Spot[], now: Date): { during: FindingOut[]; notDuring: FindingOut[] } {
  const during: FindingOut[] = [];
  const notDuring: FindingOut[] = [];
  const sorted = [...findings].sort((a, b) => (a.starts?.getTime() ?? 0) - (b.starts?.getTime() ?? 0) || a.id.localeCompare(b.id));
  for (const f of sorted) {
    const touched = spots.filter((s) => covers(f.area, s));
    const hit = touched.filter((s) => inEffect(f, s.start, s.end));
    const out: FindingOut = {
      ...f,
      starts: f.starts ? toLocalIso(f.starts) : null,
      ends: f.ends ? toLocalIso(f.ends) : null,
      timing: timing(f, now),
      relation: (hit.length ? hit : touched).some((s) => s.kind === "destination") ? "at_location" : "on_route",
      where: hit.length ? describeWhere(hit) : [],
      reason: hit.length ? null : whyNot(f, touched, now),
    };
    (hit.length ? during : notDuring).push(out);
  }
  return { during, notDuring };
}

function covers(area: Area, s: Spot): boolean {
  if ("zones" in area) {
    return [s.zones?.forecastZone, s.zones?.county, s.zones?.fireWeatherZone, s.marineZone].some((z) => !!z && area.zones.includes(z));
  }
  return haversineKm(area.lat, area.lon, s.lat, s.lon) <= area.radius_km;
}

function inEffect(f: Finding, start: Date, end: Date): boolean {
  return overlaps(f.starts ?? new Date(0), f.ends ?? new Date(8.64e15), start, end);
}

function timing(f: Finding, now: Date): string {
  const from = f.starts && f.starts > now ? `from ${dayLabel(f.starts)} ` : "";
  return `${from}until ${f.ends ? dayLabel(f.ends) : "further notice"}`;
}

/** "El Toro Road (CR S18) 12:02-12:11", "Silverado Canyon, around arrival 12:27". Unnamed ramps are left out. */
function describeWhere(allSpots: Spot[]): string[] {
  const named = allSpots.filter((s) => s.kind === "destination" || s.road !== UNNAMED_ROAD);
  const spots = named.length ? named : allSpots;
  const out: string[] = [];
  let run: Spot[] = [];
  const flush = () => {
    if (run.length) out.push(`${run[0]!.road} ${hhmm(run[0]!.start)}-${hhmm(run[run.length - 1]!.start)}`);
    run = [];
  };
  for (const s of spots) {
    if (s.kind === "destination") {
      flush();
      out.push(`${s.label}, around arrival ${hhmm(new Date((s.start.getTime() + s.end.getTime()) / 2))}`);
    } else if (run.length && run[0]!.road === s.road) run.push(s);
    else {
      flush();
      run = [s];
    }
  }
  flush();
  return out;
}

/** Why a finding doesn't touch the traveler: not on the route, ends before they get there, or starts after. */
function whyNot(f: Finding, touched: Spot[], now: Date): string {
  if (touched.length === 0) return "does not cover your route or destination";
  const first = new Date(Math.min(...touched.map((s) => s.start.getTime())));
  const last = new Date(Math.max(...touched.map((s) => s.end.getTime())));
  if (f.ends && f.ends < first) {
    return `${f.ends < now ? "ended" : "ends"} ${dayLabel(f.ends)}, ${duration(first.getTime() - f.ends.getTime())} before you get there`;
  }
  if (f.starts && f.starts > last) {
    return `starts ${dayLabel(f.starts)}, ${duration(f.starts.getTime() - last.getTime())} after you have passed through`;
  }
  return "does not overlap your time in this area";
}

async function searchDestination(
  query: string,
  place: string,
  apiKey: string | undefined,
): Promise<SearchOut | { skipped: string } | { error: string }> {
  try {
    const response = await searchPlace(query, apiKey);
    if (!response) return { skipped: "TAVILY_API_KEY is not set. Add it to hazards/.env (see .env.example)." };
    return { place, query, options: SEARCH_OPTIONS, results: response.results.map((r) => ({ ...r, source_type: sourceType(r.url) })) };
  } catch (e) {
    return { error: errorText(e) };
  }
}
