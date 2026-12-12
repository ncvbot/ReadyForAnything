// VERBATIM COPY of frontend/src/lib/contract.ts from branch feat/web-prototype (commit 34d203c),
// used only by test/contract.test.ts to check that our trip_response matches the front end exactly.
// When the front end changes its contract, copy the new file here and run npm test.
/**
 * API contract between the Ready for Anything front end and the backend.
 * Human-readable version: docs/API.md. Keep the two in step.
 *
 * Every response from the backend is validated against these schemas in the
 * Next.js route handlers (src/app/api/*). A response that doesn't match is
 * rejected with a `contract_violation` error that lists the bad fields, so the
 * backend team sees exactly what to fix.
 */
import { z } from "zod";

export const LANGS = ["en", "es", "vi", "zh", "ko"] as const;
export const Lang = z.enum(LANGS);
export type Lang = z.infer<typeof Lang>;

export const HazardType = z.enum([
  "wildfire",
  "fire_weather",
  "flood",
  "debris_flow",
  "earthquake",
  "heat",
  "wind",
  "winter_storm",
  "tsunami",
  "high_surf",
  "smoke",
  "dust",
  "other",
]);
export type HazardType = z.infer<typeof HazardType>;

/** heads_up = advisories and watches; take_action = warnings and evacuation orders. */
export const Severity = z.enum(["heads_up", "take_action"]);
export type Severity = z.infer<typeof Severity>;

export const Status = z.enum(["clear", "heads_up", "take_action"]);
export type Status = z.infer<typeof Status>;

/** Which fixed definition line the card shows. `reported` = not from an agency. */
export const DefinitionTier = z.enum(["advisory", "watch", "warning", "reported"]);
export type DefinitionTier = z.infer<typeof DefinitionTier>;

export const Relation = z.enum(["at_location", "on_route", "near_route"]);
export type Relation = z.infer<typeof Relation>;

export const Source = z.object({
  name: z.string().min(1), // "National Weather Service" or, for reported items, the outlet
  url: z.string().min(1), // link to the original. Required: no source, no advisory.
  retrieved_at: z.string().datetime({ offset: true }),
});
export type Source = z.infer<typeof Source>;

const Position = z.tuple([z.number(), z.number()]); // [lng, lat]
export const Geometry = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Point"), coordinates: Position }),
  z.object({ type: z.literal("LineString"), coordinates: z.array(Position).min(2) }),
  z.object({ type: z.literal("Polygon"), coordinates: z.array(z.array(Position).min(4)) }),
  z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(z.array(z.array(Position).min(4))) }),
]);
export type Geometry = z.infer<typeof Geometry>;

export const Advisory = z.object({
  id: z.string().min(1),
  type: HazardType,
  severity: Severity,
  definition_tier: DefinitionTier,
  verification: z.enum(["official", "reported"]),
  official_name: z.string(), // as the source names it, e.g. "Wind Advisory"
  title: z.string().min(1), // in the requested lang
  summary: z.string().min(1), // in the requested lang, ~6th-grade reading level
  translated: z.boolean(), // true when title/summary were translated from English
  source_excerpt: z.string().nullable(), // original wording, for grounding (usually English)
  issued_at: z.string().datetime({ offset: true }).nullable(),
  starts_at: z.string().datetime({ offset: true }).nullable(),
  ends_at: z.string().datetime({ offset: true }).nullable(),
  relation: Relation,
  route_order: z.number().int().positive().nullable(), // on_route only: 1, 2, 3… in driving order
  location_label: z.string().nullable(), // in lang: "Near Banning on I-10", "8 miles north of I-10"
  distance_miles: z.number().nonnegative().nullable(),
  geometry: Geometry.nullable(), // Point, Polygon or MultiPolygon (shaded on the map)
  sources: z.array(Source).min(1),
});
export type Advisory = z.infer<typeof Advisory>;

export const Place = z.object({
  label: z.string().min(1), // "Palm Springs, CA"
  lat: z.number(),
  lng: z.number(),
});
export type Place = z.infer<typeof Place>;

/* ---------- Requests ---------- */

export const CheckRequest = z.object({
  location: z.string().trim().min(1),
  lang: Lang,
});
export type CheckRequest = z.infer<typeof CheckRequest>;

export const Depart = z.union([
  z.enum(["now", "later_today", "tomorrow"]),
  z.string().datetime({ offset: true }), // a specific time within the next 48 hours
]);
export type Depart = z.infer<typeof Depart>;

export const TripRequest = z.object({
  from: z.string().trim().min(1),
  to: z.string().trim().min(1),
  depart: Depart,
  nearby_radius_miles: z.number().min(10).max(15).default(15),
  lang: Lang,
});
export type TripRequest = z.infer<typeof TripRequest>;

/* ---------- Responses ---------- */

export const OverviewResponse = z.object({
  region_label: z.string(), // "Southern California", in lang
  total: z.number().int().nonnegative(),
  by_type: z.array(z.object({ type: HazardType, count: z.number().int().nonnegative() })),
  context: z.string().nullable(), // "Mostly wind and fire weather, inland." in lang
  checked_at: z.string().datetime({ offset: true }),
  advisories: z.array(Advisory), // for the live map
});
export type OverviewResponse = z.infer<typeof OverviewResponse>;

export const CheckResponse = z.object({
  query: Place,
  status: Status,
  summary: z.string(), // one line in lang: "Wind advisory now. Fire weather watch tomorrow."
  checked_at: z.string().datetime({ offset: true }),
  sources_checked: z.array(z.string()).optional(), // agency names, shown in the loading checklist
  advisories: z.array(Advisory), // relation: at_location
});
export type CheckResponse = z.infer<typeof CheckResponse>;

export const TripResponse = z.object({
  from: Place,
  to: Place,
  route: z.object({
    geometry: z.object({ type: z.literal("LineString"), coordinates: z.array(Position).min(2) }),
    distance_miles: z.number().nonnegative().nullable(),
    duration_minutes: z.number().nonnegative().nullable(),
  }),
  depart: Depart,
  nearby_radius_miles: z.number(),
  status: Status, // computed from on_route advisories only
  summary: z.string(),
  checked_at: z.string().datetime({ offset: true }),
  recheck_suggested: z.boolean(),
  sources_checked: z.array(z.string()).optional(),
  advisories: z.array(Advisory), // relation: on_route or near_route
});
export type TripResponse = z.infer<typeof TripResponse>;

export const ErrorCode = z.enum([
  "empty_query",
  "location_not_found",
  "outside_coverage",
  "upstream_unavailable",
  "contract_violation",
  "bad_request",
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ErrorResponse = z.object({
  error: ErrorCode,
  message: z.string(),
  candidates: z.array(Place).optional(), // "Did you mean…?" for ambiguous places
  details: z.unknown().optional(),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;

/** Front-end rule (PRD §9.1): never show an advisory without a source URL. */
export function groundedOnly(list: Advisory[]): Advisory[] {
  return list.filter((a) => a.sources.some((s) => s.url.trim().length > 0));
}
