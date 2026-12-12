// National Weather Service (api.weather.gov): forecast zones and active alerts. Free, no key.
import { getJson } from "./http.js";

const NWS = "https://api.weather.gov";
// weather.gov asks for a User-Agent. Generic on purpose: no email or personal info.
const HEADERS = { "User-Agent": "route-check-hackathon-demo", Accept: "application/geo+json" };

export interface PointInfo {
  forecastZone: string | null; // e.g. CAZ552
  county: string | null; // e.g. CAC059
  fireWeatherZone: string | null;
  timeZone: string | null;
  city: string | null;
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
  [key: string]: unknown;
}

const lastSegment = (url: unknown) => (typeof url === "string" ? url.split("/").pop() ?? null : null);

/** Look up the zones for a coordinate. weather.gov wants at most 4 decimals. */
export async function lookupPoint(lat: number, lon: number): Promise<PointInfo> {
  const data = await getJson<{ properties: Record<string, any> }>(
    `${NWS}/points/${lat.toFixed(4)},${lon.toFixed(4)}`,
    HEADERS,
  );
  const p = data.properties;
  return {
    forecastZone: lastSegment(p.forecastZone),
    county: lastSegment(p.county),
    fireWeatherZone: lastSegment(p.fireWeatherZone),
    timeZone: p.timeZone ?? null,
    city: p.relativeLocation?.properties?.city ?? null,
  };
}

/** Human name of a forecast zone, e.g. CAZ552 -> "Orange County Coastal". */
export async function zoneName(zoneId: string): Promise<string | null> {
  const data = await getJson<{ properties: { name?: string } }>(`${NWS}/zones/forecast/${zoneId}`, HEADERS);
  return data.properties.name ?? null;
}

/** Alerts active right now for one zone. weather.gov does not keep past alerts. */
export async function activeAlerts(zoneId: string): Promise<NwsAlert[]> {
  const data = await getJson<{ features: { properties: NwsAlert }[] }>(
    `${NWS}/alerts/active?zone=${encodeURIComponent(zoneId)}`,
    HEADERS,
  );
  return data.features.map((f) => f.properties);
}
