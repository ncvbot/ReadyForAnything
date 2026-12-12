// Recent significant earthquakes from the USGS feed (earthquake.usgs.gov). Free, no key.
// PRD §5: "recent significant quake nearby, aftershock advisory".
import { haversineKm } from "../geo.js";
import { getJson } from "../http.js";
import { dayLabel } from "../time.js";
import { NEARBY_KM, type Finding, type HazardSource } from "./types.js";

/** Magnitude 2.5+ in the past day, worldwide (small; filtered by distance below). */
const FEED = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson";
/** Smallest magnitude worth telling a traveler about. */
const MIN_MAGNITUDE = 4;
/** Aftershocks are most likely in the first days; keep the quake relevant this long. */
const AFTERSHOCK_H = 72;

interface Quake {
  id: string;
  geometry: { coordinates: [number, number, number] };
  properties: { mag: number; place: string; time: number; url: string; title: string; alert: string | null; tsunami: number };
}

export const usgsQuakes: HazardSource = {
  name: "USGS earthquakes",
  async check({ spots }) {
    if (spots.length === 0) return { skipped: "no route points in coverage" };
    const quakes = (await getJson<{ features: Quake[] }>(FEED, {}, trimQuakes)).features.filter((q) => q.properties.mag >= MIN_MAGNITUDE);
    const relevant = quakes.filter((q) => {
      const [lon, lat] = q.geometry.coordinates;
      return spots.some((s) => haversineKm(lat, lon, s.lat, s.lon) - feltRadiusKm(q.properties.mag) <= NEARBY_KM);
    });
    return {
      findings: relevant.map(toFinding),
      notes: [`${quakes.length} earthquake(s) of M${MIN_MAGNITUDE}+ worldwide in the past day; ${relevant.length} near the trip.`],
    };
  },
};

/** Recordings keep only quakes big enough to matter, and only the fields used. */
export function trimQuakes(d: { features: Quake[] }): { features: Quake[] } {
  return {
    features: d.features
      .filter((q) => q.properties.mag >= MIN_MAGNITUDE)
      .map((q) => ({
        id: q.id,
        geometry: { coordinates: q.geometry.coordinates },
        properties: { mag: q.properties.mag, place: q.properties.place, time: q.properties.time, url: q.properties.url, title: q.properties.title, alert: q.properties.alert, tsunami: q.properties.tsunami },
      })),
  };
}

/** Rough radius where shaking is noticeable: about 30 km at M4, 80 km at M5, 210 km at M6 (capped). */
export function feltRadiusKm(magnitude: number): number {
  return Math.min(10 ** (0.43 * magnitude - 0.25), 300);
}

function toFinding(q: Quake): Finding {
  const [lon, lat, depth] = q.geometry.coordinates;
  const p = q.properties;
  const at = new Date(p.time);
  return {
    id: `usgs-${q.id}`,
    type: "earthquake",
    basis: "incident",
    title: `M${p.mag.toFixed(1)} earthquake`,
    // USGS PAGER orange/red means significant damage or casualties are likely.
    severity: p.alert === "orange" || p.alert === "red" ? "take_action" : "heads_up",
    verification: "official",
    source: { name: "U.S. Geological Survey", url: p.url },
    starts: at,
    ends: new Date(at.getTime() + AFTERSHOCK_H * 3_600_000),
    area: { lat, lon, radius_km: feltRadiusKm(p.mag) },
    summary: `${p.title} on ${dayLabel(at)}, ${Math.round(depth)} km deep. Aftershocks are possible in the following days.`,
    details: null,
    raw: q,
  };
}
