/**
 * Mock backend: answers the same contract as the real one with SAMPLE DATA.
 * Used when BACKEND_URL is not set. Try:
 *   Palm Springs → heads_up · Malibu → take_action · San Diego → clear
 *   Las Vegas → outside_coverage · "asdf" → location_not_found · Springfield → candidates
 */
import type {
  Advisory, CheckRequest, CheckResponse, ErrorResponse, Geometry, HazardType, Lang,
  OverviewResponse, TripRequest, TripResponse, DefinitionTier,
} from "./contract";
import { EXCERPTS, GEOMETRY, PLACES, REGION, ROUTE_LA_PALM, SUMMARY, TEXT } from "./mock-data";

type Result<T> = { ok: true; data: T } | { ok: false; status: number; body: ErrorResponse };

const H = 3600_000;
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
/** ms from now until tomorrow at `hour`:00 local server time, so "tomorrow" in the sample text stays true. */
const tomorrowAt = (hour: number) => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(hour, 0, 0, 0);
  return d.getTime() - Date.now();
};
const NWS = "https://www.weather.gov";

function advisory(
  key: string,
  lang: Lang,
  o: {
    id: string; type: HazardType; severity: Advisory["severity"]; tier: DefinitionTier;
    official_name: string; relation: Advisory["relation"]; geometry: Geometry | null;
    starts: number | null; ends: number | null; issued: number | null;
    route_order?: number; distance?: number | null; reported?: boolean; whereOverride?: string;
  },
): Advisory {
  const text = TEXT[key][lang];
  const reported = !!o.reported;
  return {
    id: o.id,
    type: o.type,
    severity: o.severity,
    definition_tier: o.tier,
    verification: reported ? "reported" : "official",
    official_name: o.official_name,
    title: text.title,
    summary: text.summary,
    translated: lang !== "en",
    source_excerpt: EXCERPTS[key] ?? null,
    issued_at: o.issued == null ? null : iso(o.issued),
    starts_at: o.starts == null ? null : iso(o.starts),
    ends_at: o.ends == null ? null : iso(o.ends),
    relation: o.relation,
    route_order: o.route_order ?? null,
    location_label: o.whereOverride ?? text.where,
    distance_miles: o.distance ?? null,
    geometry: o.geometry,
    sources: [
      reported
        ? { name: "Local news: [outlet name] (sample)", url: "https://example.com/sample-report", retrieved_at: iso(-2 * 60_000) }
        : { name: "National Weather Service", url: NWS, retrieved_at: iso(-60_000) },
    ],
  };
}

const wind = (lang: Lang, relation: Advisory["relation"], extra: Partial<Parameters<typeof advisory>[2]> = {}) =>
  advisory("wind", lang, { id: "nws-wind-sgp", type: "wind", severity: "heads_up", tier: "advisory", official_name: "Wind Advisory", relation, geometry: GEOMETRY.windPass, starts: -2 * H, ends: 30 * H, issued: -5 * H, ...extra });
const fireWatch = (lang: Lang, relation: Advisory["relation"], extra: Partial<Parameters<typeof advisory>[2]> = {}) =>
  advisory("fire_watch", lang, { id: "nws-fww-sbm", type: "fire_weather", severity: "heads_up", tier: "watch", official_name: "Fire Weather Watch", relation, geometry: GEOMETRY.sbMountains, starts: tomorrowAt(10), ends: tomorrowAt(20), issued: -7 * H, distance: 8, ...extra });

const SOURCES_CHECKED = ["National Weather Service", "CAL FIRE", "USGS", "Caltrans", "News and other reports"];

function classify(q: string): "empty" | "outside" | "notfound" | "ambiguous" | "malibu" | "sd" | "palm" {
  const s = q.trim().toLowerCase();
  if (!s) return "empty";
  if (/vegas|phoenix|arizona|nevada|new york|san francisco|oakland|sacramento|seattle|portland|texas|chicago/.test(s)) return "outside";
  if (!/[\p{L}\p{N}]{2,}/u.test(s) || /^(asdf|qwer|zzz|xxx)/.test(s)) return "notfound";
  if (/^springfield/.test(s)) return "ambiguous";
  if (/malibu/.test(s)) return "malibu";
  if (/san diego|la jolla|carlsbad|oceanside/.test(s)) return "sd";
  return "palm";
}

function placeError(kind: string, q: string): Result<never> | null {
  if (kind === "empty") return { ok: false, status: 422, body: { error: "empty_query", message: "Enter a place to check." } };
  if (kind === "outside") return { ok: false, status: 422, body: { error: "outside_coverage", message: `${q} is outside Southern California.` } };
  if (kind === "notfound") return { ok: false, status: 422, body: { error: "location_not_found", message: `No match for "${q}".` } };
  if (kind === "ambiguous")
    return { ok: false, status: 422, body: { error: "location_not_found", message: "More than one place matches.", candidates: [
      { label: "Palm Springs, CA", lat: PLACES.palm.lat, lng: PLACES.palm.lng },
      { label: "San Diego, CA", lat: PLACES.sd.lat, lng: PLACES.sd.lng },
    ] } };
  return null;
}

function label(q: string, fallback: string) {
  const t = q.trim();
  return t.length > 1 ? t : fallback;
}

export function mockOverview(lang: Lang): Result<OverviewResponse> {
  const pts: [string, HazardType, DefinitionTier, Advisory["severity"], string, [number, number]][] = [
    ["wind", "wind", "advisory", "heads_up", "Wind Advisory", [-116.8, 33.92]],
    ["wind", "wind", "advisory", "heads_up", "Wind Advisory", [-117.55, 34.15]],
    ["wind", "wind", "advisory", "heads_up", "Wind Advisory", [-116.95, 33.5]],
    ["wind", "wind", "advisory", "heads_up", "Wind Advisory", [-118.55, 34.38]],
    ["wind", "wind", "advisory", "heads_up", "Wind Advisory", [-117.0, 32.85]],
    ["fire_watch", "fire_weather", "watch", "heads_up", "Fire Weather Watch", [-117.0, 34.22]],
    ["fire_watch", "fire_weather", "watch", "heads_up", "Fire Weather Watch", [-118.2, 34.3]],
    ["fire_watch", "fire_weather", "watch", "heads_up", "Fire Weather Watch", [-116.7, 33.75]],
    ["fire_watch", "fire_weather", "watch", "heads_up", "Fire Weather Watch", [-119.2, 34.45]],
    ["flash_flood", "flood", "warning", "take_action", "Flash Flood Warning", [-118.78, 34.08]],
    ["flood_watch", "flood", "watch", "heads_up", "Flood Watch", [-117.7, 33.75]],
    ["heat", "heat", "advisory", "heads_up", "Heat Advisory", [-116.25, 33.7]],
  ];
  const advisories = pts.map(([key, type, tier, severity, official_name, coords], i) =>
    advisory(key, lang, {
      id: `live-${i}`, type, tier, severity, official_name, relation: "at_location",
      geometry: { type: "Point", coordinates: coords },
      ...(tier === "watch" ? { starts: tomorrowAt(10), ends: tomorrowAt(20) } : { starts: -H, ends: 24 * H }),
      issued: -3 * H,
    }),
  );
  const counts = new Map<HazardType, number>();
  advisories.forEach((a) => counts.set(a.type, (counts.get(a.type) ?? 0) + 1));
  return {
    ok: true,
    data: {
      region_label: REGION[lang].label,
      total: advisories.length,
      by_type: [...counts.entries()].map(([type, count]) => ({ type, count })),
      context: REGION[lang].context,
      checked_at: iso(-4 * 60_000),
      advisories,
    },
  };
}

export function mockCheck(req: CheckRequest): Result<CheckResponse> {
  const kind = classify(req.location);
  const err = placeError(kind, req.location);
  if (err) return err;
  const lang = req.lang;
  const base = { checked_at: iso(0), sources_checked: SOURCES_CHECKED };
  if (kind === "malibu") {
    return { ok: true, data: { ...base, query: { ...PLACES.malibu, label: label(req.location, PLACES.malibu.label) }, status: "take_action", summary: SUMMARY.malibu[lang], advisories: [
      advisory("flash_flood", lang, { id: "nws-ffw-malibu", type: "flood", severity: "take_action", tier: "warning", official_name: "Flash Flood Warning", relation: "at_location", geometry: GEOMETRY.malibuBurn, starts: -H, ends: 5 * H, issued: -H, distance: 1 }),
      advisory("surf", lang, { id: "nws-hsa-malibu", type: "high_surf", severity: "heads_up", tier: "advisory", official_name: "High Surf Advisory", relation: "at_location", geometry: GEOMETRY.malibuCoast, starts: -6 * H, ends: 20 * H, issued: -9 * H, distance: 0.5 }),
    ] } };
  }
  if (kind === "sd") {
    return { ok: true, data: { ...base, query: { ...PLACES.sd, label: label(req.location, PLACES.sd.label) }, status: "clear", summary: SUMMARY.clear[lang], advisories: [] } };
  }
  return { ok: true, data: { ...base, query: { ...PLACES.palm, label: label(req.location, PLACES.palm.label) }, status: "heads_up", summary: SUMMARY.palm[lang], advisories: [
    wind(lang, "at_location", { distance: 2 }),
    fireWatch(lang, "at_location", { distance: 9 }),
  ] } };
}

export function mockTrip(req: TripRequest): Result<TripResponse> {
  for (const [q, field] of [[req.from, "from"], [req.to, "to"]] as const) {
    const err = placeError(classify(q), q);
    if (err && !err.ok) return { ...err, body: { ...err.body, message: `${field}: ${err.body.message}` } };
  }
  const lang = req.lang;
  const radius = req.nearby_radius_miles ?? 10;
  const near = radius >= 8 ? [fireWatch(lang, "near_route", { distance: 8 })] : [];
  return {
    ok: true,
    data: {
      from: { ...PLACES.la, label: label(req.from, PLACES.la.label) },
      to: { ...PLACES.palm, label: label(req.to, PLACES.palm.label) },
      route: { geometry: { type: "LineString", coordinates: ROUTE_LA_PALM }, distance_miles: 107, duration_minutes: 115 },
      depart: req.depart,
      nearby_radius_miles: radius,
      status: "heads_up",
      summary: SUMMARY.trip[lang],
      checked_at: iso(0),
      recheck_suggested: req.depart !== "now",
      sources_checked: SOURCES_CHECKED,
      advisories: [
        wind(lang, "on_route", { route_order: 1, distance: 0 }),
        advisory("dust", lang, { id: "rep-dust-ww", type: "dust", severity: "heads_up", tier: "reported", official_name: "", relation: "on_route", route_order: 2, geometry: GEOMETRY.dustPoint, starts: -40 * 60_000, ends: null, issued: -40 * 60_000, distance: 0, reported: true }),
        ...near,
      ],
    },
  };
}
