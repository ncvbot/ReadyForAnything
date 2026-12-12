// Time helpers. Times are shown in the coverage region's time zone (src/region.ts).
import { REGION } from "./region.js";

export const TIME_ZONE = REGION.timeZone;

const pad = (n: number) => String(n).padStart(2, "0");

/** UTC offset of the zone at an instant, in minutes (PST is -480). */
export function tzOffsetMinutes(at: Date, timeZone = TIME_ZONE): number {
  const name =
    new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  if (!m) return 0;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** ISO time in the local zone with offset, e.g. 2026-11-26T07:35:00-08:00. */
export function toLocalIso(at: Date, timeZone = TIME_ZONE): string {
  const off = tzOffsetMinutes(at, timeZone);
  const local = new Date(at.getTime() + off * 60_000).toISOString().slice(0, 19);
  const abs = Math.abs(off);
  return `${local}${off < 0 ? "-" : "+"}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** Local calendar date, YYYY-MM-DD. */
export const localDate = (at: Date) => toLocalIso(at).slice(0, 10);

/** Local clock time, HH:MM. */
export const hhmm = (at: Date | string) => toLocalIso(new Date(at)).slice(11, 16);

/** Short local label like "Thu Nov 26 07:15". */
export function dayLabel(at: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}

/** Parse a "YYYY-MM-DD HH:MM" wall-clock time in the local zone (NOAA lst_ldt format). */
export function parseLocalWallClock(s: string): Date {
  const [d, t] = s.trim().split(/\s+/);
  const asUtc = new Date(`${d}T${t}:00Z`);
  return new Date(asUtc.getTime() - tzOffsetMinutes(asUtc) * 60_000);
}

/** Add days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Parse a departure: "now", "now+1h", "now+90m", "today 18:00", "tomorrow 08:30", an ISO time with offset,
 * or the front end's chips, defined as the routing step defines them (server/services/routing.js
 * resolveDeparture on main): "later_today" = halfway between now and midnight tonight (to the minute),
 * "tomorrow" = noon tomorrow.
 */
export function parseDepart(input: string, now = new Date()): Date {
  if (input.trim() === "later_today") {
    const midnight = parseLocalWallClock(`${addDays(localDate(now), 1)} 00:00`);
    const halfway = Math.floor((now.getTime() + (midnight.getTime() - now.getTime()) / 2) / 60_000) * 60_000;
    return new Date(Math.max(halfway, now.getTime()));
  }
  if (input.trim() === "tomorrow") return parseDepart("tomorrow 12:00", now);
  const day = /^(today|tomorrow)\s+(\d{1,2}):(\d{2})$/i.exec(input.trim());
  if (day) {
    const date = addDays(localDate(now), day[1]!.toLowerCase() === "tomorrow" ? 1 : 0);
    return parseLocalWallClock(`${date} ${day[2]!.padStart(2, "0")}:${day[3]}`);
  }
  const rel = /^now(?:\s*\+\s*(\d+(?:\.\d+)?)\s*([mhd]))?$/i.exec(input.trim());
  if (rel) {
    const n = rel[1] ? Number(rel[1]) : 0;
    const unitMs = { m: 60_000, h: 3_600_000, d: 86_400_000 }[(rel[2] ?? "m").toLowerCase() as "m" | "h" | "d"];
    const at = new Date(now.getTime() + n * unitMs);
    at.setSeconds(0, 0); // whole minutes read better in the output
    return at;
  }
  if (!/(Z|[+-]\d{2}:\d{2})$/i.test(input.trim())) {
    throw new Error(`--depart "${input}" needs a UTC offset (2026-12-12T15:00:00-08:00), or use now+1h / tomorrow 08:30`);
  }
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) throw new Error(`--depart "${input}" is not a valid time`);
  return d;
}

/** "45 min", "2 h", "2 h 30 min", "3 days". */
export function duration(ms: number): string {
  const min = Math.round(Math.abs(ms) / 60_000);
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  return `${Math.round(min / 1440)} days`;
}

/** True if [aStart, aEnd] and [bStart, bEnd] share any moment. */
export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() <= bEnd.getTime() && bStart.getTime() <= aEnd.getTime();
}
