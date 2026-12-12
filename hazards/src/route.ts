// TEST ONLY: fills a trip path from the free OSRM demo router.
// The routing teammate's output replaces this; nothing else depends on how the path was made.
import { haversineKm } from "./geo.js";
import { getJson } from "./http.js";
import { toLocalIso } from "./time.js";
import type { PathPoint, Place } from "./types.js";

const OSRM = "https://router.project-osrm.org/route/v1/driving";
const SAMPLE_EVERY_M = 1500; // keep a point about every 1.5 km

interface OsrmStep {
  name: string;
  ref?: string;
  distance: number;
  duration: number;
  geometry: { coordinates: [number, number][] };
}
interface OsrmResponse {
  code: string;
  message?: string;
  routes?: { legs: { steps: OsrmStep[] }[] }[];
}

/** One leg from `from` to `to`, leaving at `departAt`, sampled every ~1.5 km with ETA and road name. */
export async function fillPathFromOsrm(from: Place, to: Place, departAt: Date): Promise<PathPoint[]> {
  const url = `${OSRM}/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson&steps=true`;
  const data = await getJson<OsrmResponse>(url, {}, trimOsrm);
  const route = data.routes?.[0];
  if (data.code !== "Ok" || !route) throw new Error(`OSRM: ${data.code} ${data.message ?? ""}`);

  const points: PathPoint[] = [];
  const at = (lat: number, lon: number, seconds: number, road: string): PathPoint => ({
    lat: Number(lat.toFixed(5)),
    lon: Number(lon.toFixed(5)),
    eta: toLocalIso(new Date(departAt.getTime() + seconds * 1000)),
    road,
  });

  let distM = 0;
  let elapsedS = 0;
  let nextMarkM = 0;
  let last: PathPoint | undefined;

  for (const step of route.legs.flatMap((l) => l.steps)) {
    const coords = step.geometry.coordinates;
    const stepLen = coords.reduce((sum, c, i) => (i ? sum + haversineM(coords[i - 1]!, c) : 0), 0);
    const road = roadName(step);
    let along = 0;
    coords.forEach(([lon, lat], i) => {
      if (i > 0) {
        const seg = haversineM(coords[i - 1]!, [lon, lat]);
        along += seg;
        distM += seg;
      }
      // Spread the step's duration over its length to get a time for this coordinate.
      const t = elapsedS + (stepLen > 0 ? step.duration * (along / stepLen) : 0);
      last = at(lat, lon, t, road);
      if (distM >= nextMarkM) {
        points.push(last);
        nextMarkM = distM + SAMPLE_EVERY_M;
      }
    });
    elapsedS += step.duration;
  }
  // Always end exactly at the destination.
  if (last && points[points.length - 1] !== last) points.push(last);
  return points;
}

export const UNNAMED_ROAD = "(unnamed road)";

/** Recordings keep only the step fields used above (the full response repeats the geometry). */
export function trimOsrm(d: OsrmResponse): OsrmResponse {
  return {
    code: d.code,
    message: d.message,
    routes: d.routes?.slice(0, 1).map((r) => ({
      legs: r.legs.map((l) => ({
        steps: l.steps.map((s) => ({ name: s.name, ref: s.ref, distance: s.distance, duration: s.duration, geometry: { coordinates: s.geometry.coordinates } })),
      })),
    })),
  };
}

function roadName(step: OsrmStep): string {
  const name = step.name?.trim();
  const ref = step.ref?.trim();
  if (name && ref) return `${name} (${ref})`;
  return name || ref || UNNAMED_ROAD;
}

/** Meters between two GeoJSON [lon, lat] coordinates. */
const haversineM = ([lon1, lat1]: [number, number], [lon2, lat2]: [number, number]) => haversineKm(lat1, lon1, lat2, lon2) * 1000;
