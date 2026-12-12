// Check a trip JSON object and return it typed, with clear messages for anything missing.
import type { Trip } from "./types.js";

export function parseTrip(raw: any, source: string): Trip {
  const fail = (msg: string): never => {
    throw new Error(`${source}: ${msg}`);
  };
  const isTime = (v: unknown) => typeof v === "string" && /(Z|[+-]\d{2}:\d{2})$/i.test(v) && !Number.isNaN(Date.parse(v));
  const isPlace = (v: any) => typeof v?.lat === "number" && typeof v?.lon === "number";

  if (typeof raw?.trip_id !== "string" || !raw.trip_id) fail("trip_id must be a non-empty string");
  if (!isTime(raw.depart_at)) fail("depart_at must be an ISO time with offset");
  if (raw.origin !== undefined && !isPlace(raw.origin)) fail("origin needs lat and lon numbers");
  if (!Array.isArray(raw.stops) || raw.stops.length !== 1) fail("stops must hold exactly one destination (trips are A to B)");
  const dest = raw.stops[0];
  if (typeof dest?.name !== "string" || !isPlace(dest)) fail("the destination needs name, lat and lon");
  if (dest.arrive_at !== undefined && !isTime(dest.arrive_at)) fail("arrive_at must be an ISO time with offset");
  if (!Array.isArray(raw.path)) fail("path must be an array (it can be empty)");
  raw.path.forEach((p: any, i: number) => {
    if (!isPlace(p) || !isTime(p.eta)) fail(`path[${i}] needs lat, lon and eta`);
  });
  return raw as Trip;
}
