// Forecast risk (PRD §5, §8 "forecast risk"): NWS grid forecasts along the route, flagged when they reach
// roughly advisory level. Where an official alert of the same type is in effect, hazards.ts drops these.
import { haversineKm } from "../geo.js";
import { errorText, mapLimit } from "../http.js";
import { gridpointData } from "../nws.js";
import { recorded } from "../recorder.js";
import { dayLabel, hhmm } from "../time.js";
import type { Finding, HazardSource, HazardType, Spot } from "./types.js";

/** Check the forecast about every this many km along the route (plus the destination). */
const SPACING_KM = 10;
/** Each checked cell stands for the route within this distance of it. */
const RADIUS_KM = 6;
/** Keep forecast hours from now to this far ahead (48 h window + arrival buffer). */
const HORIZON_H = 54;

/** Thresholds, roughly NWS advisory criteria for Southern California. */
const RULES: { element: string; type: HazardType; convert: (v: number) => number; atLeast: number; label: (max: number) => string }[] = [
  { element: "windGust", type: "wind", convert: (kmh) => kmh * 0.621371, atLeast: 45, label: (m) => `gusts to ${Math.round(m)} mph` },
  { element: "temperature", type: "heat", convert: (c) => (c * 9) / 5 + 32, atLeast: 100, label: (m) => `temperatures up to ${Math.round(m)}°F` },
  { element: "quantitativePrecipitation", type: "flood", convert: (mm) => mm / 25.4, atLeast: 0.5, label: (m) => `heavy rain, up to ${m.toFixed(1)} in at a time` },
  { element: "snowfallAmount", type: "winter_storm", convert: (mm) => mm / 25.4, atLeast: 2, label: (m) => `snow, up to ${m.toFixed(1)} in at a time` },
];

interface Interval {
  start: string; // ISO
  end: string; // ISO
  value: number; // converted units
}

export const nwsForecast: HazardSource = {
  name: "National Weather Service forecast",
  async check({ now, spots, destination }) {
    const picks = pickSpots(spots, destination);
    if (picks.length === 0) return { skipped: "no forecast grid cells for this trip" };

    const findings: Finding[] = [];
    const cells = new Map<string, Spot>();
    for (const s of picks) if (s.zones?.grid && !cells.has(s.zones.grid)) cells.set(s.zones.grid, s);
    // One slow or failing cell must not sink the others.
    const failed: string[] = [];
    const fetched = await mapLimit([...cells], 4, async ([grid, spot]) => {
      try {
        return { grid, spot, series: await cellSeries(grid, now) };
      } catch (e) {
        failed.push(`${grid}: ${errorText(e)}`);
        return null;
      }
    });
    if (cells.size > 0 && failed.length === cells.size) throw new Error(`every forecast cell failed (${failed[0]})`);
    for (const cell of fetched) {
      if (!cell) continue;
      const { grid, spot, series } = cell;
      for (const rule of RULES) {
        for (const run of runsAtLeast(series[rule.element] ?? [], rule.atLeast)) {
          const max = Math.max(...run.map((i) => i.value));
          const start = new Date(run[0]!.start);
          const end = new Date(run[run.length - 1]!.end);
          findings.push({
            id: `nws-forecast-${grid}-${rule.type}-${start.toISOString()}`,
            type: rule.type,
            basis: "forecast",
            title: `Forecast: ${rule.label(max)}`,
            severity: "heads_up",
            verification: "official",
            source: {
              name: "National Weather Service forecast",
              url: `https://forecast.weather.gov/MapClick.php?lat=${spot.lat.toFixed(4)}&lon=${spot.lon.toFixed(4)}`,
            },
            starts: start,
            ends: end,
            area: { lat: spot.lat, lon: spot.lon, radius_km: RADIUS_KM },
            summary: `The National Weather Service forecast shows ${rule.label(max)} from ${dayLabel(start)} to ${hhmm(end)}. No official alert covers this yet.`,
            details: null,
            raw: { grid, element: rule.element, intervals: run },
          });
        }
      }
    }
    return {
      findings,
      notes: [
        `Checked the forecast for ${cells.size - failed.length} of ${cells.size} grid cell(s) along the route.`,
        ...failed.map((f) => `Forecast unavailable for cell ${f}`),
      ],
      data: { cells: [...cells.keys()], failed },
    };
  },
};

/** One spot about every SPACING_KM along the route, plus the destination. */
function pickSpots(spots: Spot[], destination: Spot | null): Spot[] {
  const out: Spot[] = [];
  for (const s of spots) {
    if (s.kind !== "path") continue;
    const last = out[out.length - 1];
    if (!last || haversineKm(last.lat, last.lon, s.lat, s.lon) >= SPACING_KM) out.push(s);
  }
  if (destination) out.push(destination);
  return out;
}

/**
 * The forecast elements we use for one grid cell, from now to HORIZON_H ahead, in converted units.
 * Recorded as this small derived series, not the ~0.2-0.5 MB raw response.
 */
function cellSeries(grid: string, now: Date): Promise<Record<string, Interval[]>> {
  return recorded(`nws gridpoint series ${grid}`, async () => {
    const p = (await gridpointData(grid)).properties;
    const from = now.getTime() - 3_600_000;
    const to = now.getTime() + HORIZON_H * 3_600_000;
    const out: Record<string, Interval[]> = {};
    for (const rule of RULES) {
      out[rule.element] = ((p[rule.element]?.values ?? []) as { validTime: string; value: number | null }[])
        .map((v) => ({ ...parseValidTime(v.validTime), value: rule.convert(v.value ?? 0) }))
        .filter((i) => Date.parse(i.end) > from && Date.parse(i.start) < to);
    }
    return out;
  });
}

/** "2026-12-12T20:00:00+00:00/PT3H" or ".../P1DT6H" -> start and end ISO times. */
function parseValidTime(validTime: string): { start: string; end: string } {
  const [startIso, dur] = validTime.split("/");
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(dur ?? "");
  const hours = m ? Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0) + Number(m[3] ?? 0) / 60 : 1;
  const start = new Date(startIso!);
  return { start: start.toISOString(), end: new Date(start.getTime() + hours * 3_600_000).toISOString() };
}

/** Consecutive intervals with value >= threshold. */
function runsAtLeast(series: Interval[], threshold: number): Interval[][] {
  const runs: Interval[][] = [];
  let run: Interval[] = [];
  for (const i of series) {
    if (i.value >= threshold && (run.length === 0 || run[run.length - 1]!.end === i.start)) run.push(i);
    else {
      if (run.length) runs.push(run);
      run = i.value >= threshold ? [i] : [];
    }
  }
  if (run.length) runs.push(run);
  return runs;
}
