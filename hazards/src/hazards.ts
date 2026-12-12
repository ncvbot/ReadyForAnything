// The hazard check for one A-to-B trip. Returns everything as data; printing and saving live in check.ts.
//
// 1. Work out times: departure (now to 48 h ahead), route ETAs, arrival, and the window around arrival.
// 2. Look up weather.gov zones for every route point and the destination; mark what is in coverage.
// 3. Run every hazard source the same way (src/sources/). Each returns findings in one common shape.
// 4. Keep the findings that touch the trip while the traveler is there: on the route, at the destination,
//    or within 10 miles (PRD §7.4). Everything else is dropped.
// 5. Search local reports for the destination (unstructured text for the next step).
import type { TavilySearchOptions, TavilySearchResponse } from "@tavily/core";

import { haversineKm } from "./geo.js";
import { errorText, mapLimit } from "./http.js";
import { lookupPoint, zoneName, type PointInfo } from "./nws.js";
import { inRegion, REGION } from "./region.js";
import { fillPathFromOsrm, UNNAMED_ROAD } from "./route.js";
import { searchOptions, searchPlace, searchQueries, sourceType, type SourceType } from "./search.js";
import { destinationProfile, type ProfileResult } from "./entity.js";
import { isReplaying } from "./recorder.js";
import { analyzeReports, type ReportsResult } from "./reports/index.js";
import { roadAliases, type TripPlaces } from "./reports/rules.js";
import { calFire } from "./sources/calfire.js";
import { nwsAlerts } from "./sources/nws-alerts.js";
import { nwsForecast } from "./sources/nws-forecast.js";
import { tides } from "./sources/tides.js";
import { DEFAULT_NEARBY_MILES, ON_ROUTE_MARGIN_KM, type Area, type Finding, type HazardSource, type Spot } from "./sources/types.js";
import { toTripResponse, type TripResponse } from "./contract.js";
import { usgsQuakes } from "./sources/usgs-quakes.js";
import { dayLabel, hhmm, overlaps, parseDepart, toLocalIso } from "./time.js";
import type { PathPoint, Trip } from "./types.js";

/**
 * Every hazard source. To add one (air quality, road closures, power shutoffs, ...), write a
 * HazardSource in src/sources/ and list it here.
 */
export const SOURCES: HazardSource[] = [nwsAlerts, nwsForecast, calFire, usgsQuakes, tides];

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
  anthropicKey?: string;
  /** How far "near your route" reaches, 10-15 miles (front-end contract); default 10 (PRD §22). */
  nearbyRadiusMiles?: number;
  /** Tavily freshness: accept cached pages fetched within this many hours (a monitor passes its cadence). */
  searchMaxAgeHours?: number;
  /**
   * false = fast path: official sources only; skip the destination profile, the Tavily search and the Claude
   * step (for a quick first answer). Default true.
   */
  localReports?: boolean;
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
  /** PRD §14: touches the destination, touches only the drive, or is within 10 miles of the trip. */
  relation: "at_location" | "on_route" | "near_route";
  where: string[]; // the roads and places it covers while you are there, or the closest point for near_route
  distance_miles: number | null; // near_route only: miles from the trip to the edge of the hazard
  first_at: string | null; // on_route / at_location: when the traveler first meets it (for driving order)
}

export interface SearchOut {
  place: string;
  queries: string[];
  options: TavilySearchOptions;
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
  /** Only what touches this trip while the traveler is there, in order of start time. */
  findings: FindingOut[];
  sources: { name: string; status: "ok" | "skipped" | "error"; message: string | null; notes: string[]; data: unknown }[];
  /** The local government responsible for the destination and its official pages (Tavily entity pattern). */
  destination_profile: ProfileResult;
  /** Raw search results for the destination. */
  local_reports: SearchOut | { skipped: string } | { error: string };
  /** How the search results were read (Claude), checked (rules) and verified (Claude). Every drop is listed. */
  report_check: ReportsResult;
  /** Findings from any source that failed a deterministic rule, with the rule. */
  dropped: { id: string; title: string; source: string; reason: string }[];
  nearby_radius_miles: number;
  /** The same result in the front end's TripResponse shape (contract.ts). */
  trip_response: TripResponse;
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

  // 2. Zones and coverage, on a point about every 1.5 km (routing output has one every few metres).
  const spots: Spot[] = [
    ...samplePath(trip.path).map((p, i): Spot => {
      const eta = new Date(p.eta);
      return { kind: "path", label: `path ${i + 1}`, lat: p.lat, lon: p.lon, road: p.road ?? UNNAMED_ROAD, start: eta, end: eta, coastal: false, covered: false };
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
  const dropped: CheckResult["dropped"] = [];
  const findings = sourceRuns
    .flatMap((r) => (r.result && "findings" in r.result ? r.result.findings : []))
    .filter((f) => {
      const reason = invalid(f, now);
      if (reason) dropped.push({ id: f.id, title: f.title, source: f.source.name, reason });
      return !reason;
    });

  // 4. Keep what touches the trip.
  const nearbyMiles = Math.min(15, Math.max(10, input.nearbyRadiusMiles ?? DEFAULT_NEARBY_MILES));
  const { kept, inEffectAt } = classify(findings, covered, now, nearbyMiles * 1.609);

  // 5. Local reports: search, then Claude reads, rules check, Claude verifies.
  const county = REGION.counties[destSpot.zones?.county ?? ""] ?? null;
  const queries = dest.search_queries?.length
    ? dest.search_queries
    : dest.search_query
      ? [dest.search_query]
      : searchQueries(dest.name, county, kept.map((f) => f.type));
  // The local government responsible for the destination (Tavily entity pattern); its site joins the search.
  const fast = input.localReports === false;
  const profile: ProfileResult = fast
    ? { skipped: "fast path (localReports: false)" }
    : destSpot.covered
      ? await destinationProfile(destSpot.zones?.city ?? null, county, input.tavilyKey)
      : { skipped: `destination is outside ${REGION.name}` };
  const cityDomains = "status" in profile && profile.status === "filled" && profile.identified_by ? [profile.identified_by.domain] : [];
  const localReports = fast
    ? { skipped: "fast path (localReports: false)" }
    : destSpot.covered
      ? await searchDestination(queries, dest.name, input.tavilyKey, input.searchMaxAgeHours, cityDomains)
      : { skipped: `destination is outside ${REGION.name}` };
  const tripStart = new Date(Math.min(depart.getTime(), destFrom.getTime()));
  const reportCheck: ReportsResult =
    "results" in localReports
      ? await analyzeReports({
          search: localReports,
          places: tripPlaces(covered, destSpot, dest.name),
          checkedAt: now,
          tripStart,
          tripEnd: destTo,
          context: promptContext(trip, covered, destSpot, depart, arrival, destFrom, destTo, now),
          apiKey: input.anthropicKey,
          replaying: isReplaying(),
        })
      : { skipped: "no search results to read" };
  const reportFindings = "findings" in reportCheck ? reportCheck.findings : [];

  const base: Omit<CheckResult, "trip_response"> = {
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
      findings_in_effect: inEffectAt.get(s) ?? [],
      error: s.error ?? null,
    })),
    findings: [...kept, ...reportFindings],
    sources: sourceRuns.map(({ source, result, error }) =>
      error !== undefined
        ? { name: source.name, status: "error" as const, message: error, notes: [], data: null }
        : result && "skipped" in result
          ? { name: source.name, status: "skipped" as const, message: result.skipped, notes: [], data: null }
          : { name: source.name, status: "ok" as const, message: null, notes: result?.notes ?? [], data: result?.data ?? null },
    ),
    destination_profile: profile,
    local_reports: localReports,
    report_check: reportCheck,
    dropped,
    nearby_radius_miles: nearbyMiles,
    trip,
  };
  return { ...base, trip_response: toTripResponse(base) };
}

// ---------- deterministic rules for every finding ----------

/** A finding that fails any of these is dropped and listed in `dropped`, whatever its source. */
function invalid(f: Finding, now: Date): string | null {
  if (!/^https:\/\/\S+$/.test(f.source.url)) return "no https source link (PRD §9.1: no source, no advisory)";
  if (!f.source.name) return "no source name";
  if (f.starts && Number.isNaN(f.starts.getTime())) return "start time does not parse";
  if (f.ends && Number.isNaN(f.ends.getTime())) return "end time does not parse";
  if (f.starts && f.ends && f.starts > f.ends) return "starts after it ends";
  if (f.ends && f.ends < now) return "already over";
  return null;
}

// ---------- context for the Claude step ----------

/** Names along the trip a local report must mention to count (see reports/rules.ts matchPlace). */
function tripPlaces(spots: Spot[], dest: Spot, destName: string): TripPlaces {
  const path = spots.filter((s) => s.kind === "path");
  const roads = new Map<string, Date>();
  for (const s of path) if (s.road && s.road !== UNNAMED_ROAD && !roads.has(s.road)) roads.set(s.road, s.start);
  const cities = new Map<string, Date>();
  for (const s of path) if (s.zones?.city && !cities.has(s.zones.city)) cities.set(s.zones.city, s.start);
  const counties = [...new Set(spots.map((s) => REGION.counties[s.zones?.county ?? ""]).filter((c): c is string => !!c))];
  // "Main Beach, Laguna Beach, CA, USA" -> "Main Beach", "Laguna Beach" (plus the city weather.gov reports).
  const names = [
    ...destName.split(",").map((p) => p.trim()).filter((p) => p.length >= 4 && !/^(usa|united states|california)$/i.test(p) && !/\d{5}/.test(p)),
    ...(dest.zones?.city ? [dest.zones.city] : []),
  ];
  return {
    destination: { names: [...new Set(names)], county: REGION.counties[dest.zones?.county ?? ""] ?? null },
    roads: [...roads].map(([name, at]) => ({ name, aliases: roadAliases(name), at })),
    cities: [...cities].filter(([name]) => !names.includes(name)).map(([name, at]) => ({ name, at })),
    counties,
  };
}

function promptContext(trip: Trip, spots: Spot[], dest: Spot, depart: Date, arrival: Date, from: Date, to: Date, now: Date): string {
  const places = tripPlaces(spots, dest, trip.stops[0].name);
  return [
    `Trip in ${REGION.name}${trip.origin ? ` from ${trip.origin.name}` : ""} to ${trip.stops[0].name}.`,
    `Checked at ${toLocalIso(now)}. Leaves ${toLocalIso(depart)}, arrives about ${toLocalIso(arrival)}; the destination matters from ${toLocalIso(from)} to ${toLocalIso(to)}.`,
    `Destination: ${places.destination.names.join(" / ")}${places.destination.county ? `, ${places.destination.county} County` : ""}.`,
    `Roads on the route, in order: ${places.roads.map((r) => `${r.name} (${hhmm(r.at)})`).join("; ") || "unknown"}.`,
    `Cities along the route: ${places.cities.map((c) => c.name).join(", ") || "none reported"}.`,
    `Counties: ${places.counties.join(", ") || "unknown"}.`,
  ].join("\n");
}

// ---------- steps ----------

/** Check zones about this often along the route. */
const SAMPLE_KM = 1.5;

/** Keep a point about every SAMPLE_KM, plus the first and last. */
function samplePath(path: PathPoint[]): PathPoint[] {
  const out: PathPoint[] = [];
  for (const p of path) {
    const last = out[out.length - 1];
    if (!last || haversineKm(last.lat, last.lon, p.lat, p.lon) >= SAMPLE_KM) out.push(p);
  }
  const end = path[path.length - 1];
  if (end && out[out.length - 1] !== end) out.push(end);
  return out;
}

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

/**
 * Keep each finding that is in effect at some spot while the traveler is there (on the route or at the
 * destination), or, for findings with a point area, within 10 miles of such a spot (near_route).
 * A forecast finding is dropped at spots where an official alert of the same type is in effect.
 */
function classify(findings: Finding[], spots: Spot[], now: Date, nearbyKm: number): { kept: FindingOut[]; inEffectAt: Map<Spot, string[]> } {
  const kept: FindingOut[] = [];
  const inEffectAt = new Map<Spot, string[]>();
  const alertCovers = (type: string, s: Spot) =>
    findings.some((a) => a.basis === "alert" && a.type === type && covers(a.area, s) && inEffect(a, s.start, s.end));
  const sorted = [...findings].sort((a, b) => (a.starts?.getTime() ?? 0) - (b.starts?.getTime() ?? 0) || a.id.localeCompare(b.id));

  for (const f of sorted) {
    const base = { ...f, starts: f.starts ? toLocalIso(f.starts) : null, ends: f.ends ? toLocalIso(f.ends) : null, timing: timing(f, now) };
    const hit = spots.filter((s) => covers(f.area, s) && inEffect(f, s.start, s.end) && !(f.basis === "forecast" && alertCovers(f.type, s)));
    if (hit.length) {
      for (const s of hit) inEffectAt.set(s, [...(inEffectAt.get(s) ?? []), f.id]);
      const first = new Date(Math.min(...hit.map((s) => s.start.getTime())));
      kept.push({ ...base, relation: hit.some((s) => s.kind === "destination") ? "at_location" : "on_route", where: describeWhere(hit), distance_miles: null, first_at: toLocalIso(first) });
      continue;
    }
    // Near the route: only findings with a point area (a fire, a quake) have a distance to measure.
    const area = f.area;
    if (!("lat" in area) || f.basis === "forecast") continue;
    const closest = spots
      .filter((s) => inEffect(f, s.start, s.end))
      .map((s) => ({ s, km: Math.max(0, haversineKm(area.lat, area.lon, s.lat, s.lon) - area.radius_km) }))
      .sort((a, b) => a.km - b.km)[0];
    if (closest && closest.km <= nearbyKm) {
      const miles = Math.round((closest.km / 1.609) * 10) / 10;
      const place = closest.s.kind === "destination" ? closest.s.label : `${closest.s.road} around ${hhmm(closest.s.start)}`;
      kept.push({ ...base, relation: "near_route", where: [`${miles} miles from ${place}`], distance_miles: miles, first_at: null });
    }
  }
  return { kept, inEffectAt };
}

function covers(area: Area, s: Spot): boolean {
  if ("place" in area) return false; // matched by name in the reports step, not by map
  if ("zones" in area) {
    return [s.zones?.forecastZone, s.zones?.county, s.zones?.fireWeatherZone, s.marineZone].some((z) => !!z && area.zones.includes(z));
  }
  // A route passing within about a mile of a point hazard counts as on it (API.md).
  return haversineKm(area.lat, area.lon, s.lat, s.lon) <= area.radius_km + ON_ROUTE_MARGIN_KM;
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

/** Run each search, merge results by URL (keeping the best score), most relevant first. */
async function searchDestination(
  queries: string[],
  place: string,
  apiKey: string | undefined,
  maxAgeHours?: number,
  extraOfficial: string[] = [],
): Promise<SearchOut | { skipped: string } | { error: string }> {
  try {
    const responses = await Promise.all(queries.map((q) => searchPlace(q, apiKey, maxAgeHours, extraOfficial)));
    if (responses.some((r) => !r)) return { skipped: "TAVILY_API_KEY is not set. Add it to hazards/.env (see .env.example)." };
    const byUrl = new Map<string, SearchOut["results"][number]>();
    for (const r of responses.flatMap((x) => x!.results)) {
      const prev = byUrl.get(r.url);
      if (!prev || r.score > prev.score) byUrl.set(r.url, { ...r, source_type: sourceType(r.url, extraOfficial) });
    }
    return { place, queries, options: searchOptions(maxAgeHours, extraOfficial), results: [...byUrl.values()].sort((a, b) => b.score - a.score) };
  } catch (e) {
    return { error: errorText(e) };
  }
}
