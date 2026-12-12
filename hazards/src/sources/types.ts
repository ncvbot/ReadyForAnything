// The common shape every hazard source reports in. hazards.ts treats all sources the same:
// it runs each one, then sorts every finding into "during your trip" / "not during your trip".
// To add a hazard (earthquakes, wildfire incidents, air quality, road closures, forecast risk),
// write a HazardSource in this folder and add it to SOURCES in hazards.ts.
import type { PointInfo } from "../nws.js";

/** Hazard types, as in the front-end PRD data contract (§14). */
export type HazardType =
  | "wildfire"
  | "flood"
  | "debris_flow"
  | "earthquake"
  | "heat"
  | "wind"
  | "winter_storm"
  | "tsunami"
  | "smoke"
  | "other";

/** A path point or the destination, with when the traveler is there and its weather.gov zones. */
export interface Spot {
  kind: "path" | "destination";
  label: string;
  lat: number;
  lon: number;
  road: string | null;
  start: Date;
  end: Date;
  /** Land zones used for matching alerts. For a destination over water, taken from where the route ends. */
  zones?: PointInfo & { forecastZoneName: string | null };
  /** Set when weather.gov puts this point in a marine zone (it is on or over the water). */
  marineZone?: string;
  /** On the coast: in a marine zone, or in a land zone weather.gov names as coastal or beaches. */
  coastal: boolean;
  /** Inside the coverage region (src/region.ts). */
  covered: boolean;
  error?: string;
}

/** Where a finding applies: a set of weather.gov zone ids, or a radius around a point. */
export type Area = { zones: string[] } | { lat: number; lon: number; radius_km: number };

export interface Finding {
  id: string;
  type: HazardType;
  title: string; // as the source names it, e.g. "Wind Advisory"
  severity: "heads_up" | "take_action"; // PRD §8: warnings and evacuations are take_action
  verification: "official" | "reported"; // PRD §9.4
  source: { name: string; url: string };
  starts: Date | null;
  ends: Date | null; // null = until further notice
  area: Area;
  summary: string | null; // short text from the source, e.g. the alert headline
  details: string | null; // longer official text, unchanged
  raw: unknown; // the source's own record, unchanged
}

export interface TripContext {
  now: Date;
  /** Spots inside the coverage region only. */
  spots: Spot[];
  /** The destination, or null when it is outside the coverage region. */
  destination: Spot | null;
}

export interface SourceResult {
  findings: Finding[];
  /** Readable context lines, e.g. the tide table around arrival. */
  notes: string[];
  /** Anything else worth keeping in the raw output. */
  data?: unknown;
}

export interface HazardSource {
  name: string;
  check(ctx: TripContext): Promise<SourceResult | { skipped: string }>;
}
