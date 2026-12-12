// Live SoCal overview for the home map (front end's OverviewResponse): every active weather.gov alert and
// CAL FIRE incident in the coverage counties right now. Official sources only, no keys needed.
import { getJson } from "./http.js";
import type { NwsAlert } from "./nws.js";
import { REGION } from "./region.js";
import { hazardType } from "./sources/nws-alerts.js";
import { toLocalIso } from "./time.js";

const HEADERS = { "User-Agent": "route-check-hackathon-demo", Accept: "application/geo+json" };
const INCIDENTS = "https://incidents.fire.ca.gov/umbraco/api/IncidentApi/List?inactive=false";

/** Rough centre of each coverage county ([lon, lat]), where a zone-based alert is pinned on the map. */
const COUNTY_CENTER: Record<string, [number, number]> = {
  "Los Angeles": [-118.2, 34.25], Orange: [-117.77, 33.7], Riverside: [-116.4, 33.75], "San Bernardino": [-116.6, 34.6],
  "San Diego": [-116.75, 33.03], Ventura: [-119.1, 34.45], "Santa Barbara": [-120.0, 34.65], Imperial: [-115.35, 33.04], Kern: [-118.73, 35.34],
};
/** SAME code (0 + state FIPS + county FIPS) -> county name, from REGION.counties (CAC037 -> 006037). */
const SAME = Object.fromEntries(Object.entries(REGION.counties).map(([zone, name]) => [`006${zone.slice(3)}`, name]));

const iso = (v: string | null | undefined) => (v ? toLocalIso(new Date(v)) : null);

export async function overview() {
  const now = new Date();
  const checked = toLocalIso(now);
  const [alerts, fires] = await Promise.all([
    getJson<{ features: { properties: NwsAlert; geometry: any }[] }>("https://api.weather.gov/alerts/active?area=CA", HEADERS).catch(() => null),
    getJson<any[]>(INCIDENTS).catch(() => null),
  ]);
  if (!alerts && !fires) throw new Error("weather.gov and CAL FIRE both unreachable");

  const pins: any[] = [];
  const counted: { type: string }[] = [];
  for (const f of alerts?.features ?? []) {
    const a = f.properties;
    if (a.status !== "Actual" || a.messageType === "Cancel") continue;
    const same = ((a.geocode as { SAME?: string[] } | undefined)?.SAME ?? []).filter((c) => c in SAME);
    const counties = [...new Set(same.map((c) => SAME[c]!))];
    if (!counties.length) continue;
    const type = hazardType(a.event);
    const warn = /warning|evacuat|emergency/i.test(a.event) || a.severity === "Extreme";
    counted.push({ type });
    const base = {
      type,
      severity: warn ? "take_action" : "heads_up",
      definition_tier: warn ? "warning" : /watch/i.test(a.event) ? "watch" : "advisory",
      verification: "official",
      official_name: a.event,
      title: a.event,
      summary: a.headline ?? a.event,
      translated: false,
      source_excerpt: a.description ? a.description.slice(0, 600) : null,
      issued_at: iso(a.sent as string | undefined),
      starts_at: iso(a.onset ?? a.effective),
      ends_at: iso(a.ends ?? a.expires),
      relation: "at_location",
      route_order: null,
      distance_miles: null,
      sources: [{ name: a.senderName ? `National Weather Service (${a.senderName})` : "National Weather Service", url: `https://api.weather.gov/alerts/${a.id}`, retrieved_at: checked }],
    };
    if (f.geometry && (f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon")) {
      pins.push({ ...base, id: a.id, location_label: counties.join(", "), geometry: f.geometry });
    } else {
      for (const c of counties) pins.push({ ...base, id: `${a.id}#${c}`, location_label: `${c} County`, geometry: { type: "Point", coordinates: COUNTY_CENTER[c] } });
    }
  }
  const countyNames = new Set(Object.values(REGION.counties));
  for (const i of fires ?? []) {
    if (i.IsActive === false || !countyNames.has(i.County) || !Number.isFinite(i.Latitude) || !i.Latitude) continue;
    const contained = i.PercentContained ?? null;
    counted.push({ type: "wildfire" });
    pins.push({
      id: `calfire-${i.UniqueId}`, type: "wildfire", severity: contained != null && contained >= 100 ? "heads_up" : "take_action",
      definition_tier: "warning", verification: "official", official_name: i.Name, title: i.Name,
      summary: `${i.Type || "Fire"} at ${i.Location}, ${i.County} County: ${i.AcresBurned ?? "?"} acres, ${contained ?? "?"}% contained.`,
      translated: false, source_excerpt: i.ControlStatement || null, issued_at: iso(i.Started), starts_at: iso(i.Started), ends_at: null,
      relation: "at_location", route_order: null, location_label: `${i.County} County`, distance_miles: null,
      geometry: { type: "Point", coordinates: [i.Longitude, i.Latitude] },
      sources: [{ name: "CAL FIRE", url: i.Url || "https://www.fire.ca.gov/incidents", retrieved_at: checked }],
    });
  }
  const byType = new Map<string, number>();
  counted.forEach((c) => byType.set(c.type, (byType.get(c.type) ?? 0) + 1));
  return {
    region_label: REGION.name,
    total: counted.length,
    by_type: [...byType].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
    context: null,
    checked_at: checked,
    advisories: pins,
  };
}
