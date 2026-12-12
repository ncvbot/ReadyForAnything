// Active wildfire incidents from CAL FIRE (incidents.fire.ca.gov). Free, no key.
// Each incident is a circle sized from its acreage; hazards.ts decides on-route, at-destination or nearby.
import { haversineKm } from "../geo.js";
import { getJson } from "../http.js";
import { dayLabel } from "../time.js";
import { NEARBY_KM, type Finding, type HazardSource } from "./types.js";

const INCIDENTS = "https://incidents.fire.ca.gov/umbraco/api/IncidentApi/List?inactive=false";
/** Margin around the burned area for smoke, closures and evacuation zones. */
const MARGIN_KM = 1;

interface Incident {
  Name: string;
  UniqueId: string;
  Url: string;
  Type: string;
  County: string;
  Location: string;
  Latitude: number;
  Longitude: number;
  AcresBurned: number | null;
  PercentContained: number | null;
  Started: string | null;
  Updated: string | null;
  IsActive: boolean;
  ControlStatement?: string | null;
  AdminUnit?: string | null;
}

export const calFire: HazardSource = {
  name: "CAL FIRE incidents",
  async check({ spots }) {
    if (spots.length === 0) return { skipped: "no route points in coverage" };
    const incidents = (await getJson<Incident[]>(INCIDENTS)).filter(
      (i) => i.IsActive !== false && Number.isFinite(i.Latitude) && Number.isFinite(i.Longitude) && (i.Latitude !== 0 || i.Longitude !== 0),
    );
    // Only incidents that reach within 10 miles of some point of the trip.
    const relevant = incidents.filter((i) =>
      spots.some((s) => haversineKm(i.Latitude, i.Longitude, s.lat, s.lon) - radiusKm(i.AcresBurned) <= NEARBY_KM),
    );
    return {
      findings: relevant.map(toFinding),
      notes: [`${incidents.length} active incident(s) in California; ${relevant.length} within 10 miles of the trip.`],
    };
  },
};

/** Radius of a circle with the burned area, plus a margin. */
export function radiusKm(acres: number | null): number {
  const km2 = Math.max(acres ?? 0, 0) * 0.0040469;
  return Math.max(Math.sqrt(km2 / Math.PI), 0.5) + MARGIN_KM;
}

function toFinding(i: Incident): Finding {
  const contained = i.PercentContained ?? null;
  const acres = i.AcresBurned != null ? `${i.AcresBurned.toLocaleString("en-US")} acres` : "size unknown";
  return {
    id: `calfire-${i.UniqueId}`,
    type: "wildfire",
    basis: "incident",
    title: i.Name,
    // PRD §8: an active fire nearby is "take action"; a fully contained one is "heads up".
    severity: contained != null && contained >= 100 ? "heads_up" : "take_action",
    verification: "official",
    source: { name: "CAL FIRE", url: i.Url },
    starts: i.Started ? new Date(i.Started) : null,
    ends: null,
    area: { lat: i.Latitude, lon: i.Longitude, radius_km: radiusKm(i.AcresBurned) },
    summary: `${i.Type || "Fire"} at ${i.Location}, ${i.County} County: ${acres}, ${contained ?? "?"}% contained${i.Updated ? ` (updated ${dayLabel(new Date(i.Updated))})` : ""}.`,
    details: i.ControlStatement || null,
    raw: i,
  };
}
