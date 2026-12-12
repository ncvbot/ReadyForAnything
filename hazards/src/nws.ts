// National Weather Service (api.weather.gov): forecast zones and active alerts. Free, no key.
import { fetchJson, getJson } from "./http.js";

const NWS = "https://api.weather.gov";
// weather.gov asks for a User-Agent. Generic on purpose: no email or personal info.
const HEADERS = { "User-Agent": "route-check-hackathon-demo", Accept: "application/geo+json" };

export interface PointInfo {
  forecastZone: string | null; // e.g. CAZ552
  county: string | null; // e.g. CAC059
  fireWeatherZone: string | null;
  timeZone: string | null;
  city: string | null;
  /** Forecast grid cell, e.g. "SGX/58,40" (for /gridpoints). */
  grid: string | null;
}

/** Alert properties as returned by weather.gov (we keep the whole object in the raw output). */
export interface NwsAlert {
  id: string;
  event: string;
  areaDesc: string;
  severity?: string;
  urgency?: string;
  certainty?: string;
  effective?: string | null;
  onset?: string | null;
  expires?: string | null;
  ends?: string | null;
  headline?: string | null;
  description?: string | null;
  instruction?: string | null;
  senderName?: string;
  status?: string; // "Actual" for real alerts; also Exercise, System, Test, Draft
  messageType?: string; // Alert, Update, Cancel
  [key: string]: unknown;
}

const lastSegment = (url: unknown) => (typeof url === "string" ? url.split("/").pop() ?? null : null);

/** Look up the zones for a coordinate. weather.gov wants at most 4 decimals. */
export async function lookupPoint(lat: number, lon: number): Promise<PointInfo> {
  const data = await getJson<{ properties: Record<string, any> }>(
    `${NWS}/points/${lat.toFixed(4)},${lon.toFixed(4)}`,
    HEADERS,
    trimPoint,
  );
  const p = data.properties;
  return {
    forecastZone: lastSegment(p.forecastZone),
    county: lastSegment(p.county),
    fireWeatherZone: lastSegment(p.fireWeatherZone),
    timeZone: p.timeZone ?? null,
    city: p.relativeLocation?.properties?.city ?? null,
    grid: p.gridId && p.gridX != null && p.gridY != null ? `${p.gridId}/${p.gridX},${p.gridY}` : null,
  };
}

/** Raw forecast grid data for one cell (large: about 0.5 MB, 7 days of every element). */
export async function gridpointData(grid: string): Promise<{ properties: Record<string, any> }> {
  return fetchJson(`${NWS}/gridpoints/${grid}`, HEADERS);
}

/** Human name of a forecast zone, e.g. CAZ552 -> "Orange County Coastal". */
export async function zoneName(zoneId: string): Promise<string | null> {
  const data = await getJson<{ properties: { name?: string } }>(`${NWS}/zones/forecast/${zoneId}`, HEADERS, trimZone);
  return data.properties.name ?? null;
}

/** Recordings keep only the /points fields lookupPoint reads. */
export function trimPoint(d: { properties: Record<string, any> }): { properties: Record<string, any> } {
  const p = d.properties;
  return {
    properties: {
      forecastZone: p.forecastZone, county: p.county, fireWeatherZone: p.fireWeatherZone, timeZone: p.timeZone,
      gridId: p.gridId, gridX: p.gridX, gridY: p.gridY,
      relativeLocation: { properties: { city: p.relativeLocation?.properties?.city } },
    },
  };
}

/** Recordings keep only the zone name (the response also carries the zone's boundary polygon). */
export function trimZone(d: { properties: { name?: string } }): { properties: { name?: string } } {
  return { properties: { name: d.properties.name } };
}

/** Alerts active right now for one zone. weather.gov does not keep past alerts. */
export async function activeAlerts(zoneId: string): Promise<NwsAlert[]> {
  const data = await getJson<{ features: { properties: NwsAlert }[] }>(
    `${NWS}/alerts/active?zone=${encodeURIComponent(zoneId)}`,
    HEADERS,
  );
  return data.features.map((f) => f.properties);
}
