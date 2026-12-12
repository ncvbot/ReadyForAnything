// NOAA tide predictions (api.tidesandcurrents.noaa.gov). Free, no key.
// Runs when the destination is on the coast. Uses the nearest NOAA tide-prediction station and
// flags only king tides: high tides in the top 2.5% of that station's predicted highs for the year.
// Ordinary tides around arrival are listed as notes, not flagged.
import { haversineKm } from "../geo.js";
import { fetchJson, getJson } from "../http.js";
import { recorded } from "../recorder.js";
import { addDays, hhmm, localDate, overlaps, parseLocalWallClock } from "../time.js";
import type { Finding, HazardSource } from "./types.js";

const API = "https://api.tidesandcurrents.noaa.gov";
/** Use a station only if it is this close to the destination. */
const MAX_STATION_KM = 25;
/** A high tide is a king tide if it is in the top 2.5% of the station's highs for the year. */
const KING_TIDE_PERCENTILE = 0.975;
/** A king tide matters from about an hour before its peak to an hour after. */
const KING_TIDE_SPAN_H = 1;

interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  distance_km: number;
}

interface Prediction {
  t: string; // "YYYY-MM-DD HH:MM" local time at the station
  v: string; // feet above MLLW
  type: "H" | "L";
}

export const tides: HazardSource = {
  name: "NOAA tide predictions",
  async check({ now, destination: dest }) {
    if (!dest) return { skipped: "destination is outside the coverage region" };
    if (!dest.coastal) return { skipped: "destination is not on the coast" };
    const station = await nearestStation(dest.lat, dest.lon);
    if (!station) return { skipped: `no NOAA tide station within ${MAX_STATION_KM} km of the destination` };

    const today = localDate(now);
    const kingFt = await kingTideLevel(station.id, today.slice(0, 4));
    // Always ask for the same 4 days from "now", so one recording covers any departure in the 48-hour window.
    const all = (await predictions(station.id, today, addDays(today, 3))).map((p) => ({
      ...p,
      at: parseLocalWallClock(p.t),
      feet: Number(p.v),
    }));

    // King tides on the day(s) the traveler is at the destination.
    const days = new Set([localDate(dest.start), localDate(dest.end)]);
    const findings: Finding[] = all
      .filter((p) => p.type === "H" && p.feet >= kingFt && days.has(localDate(p.at)))
      .map((p) => ({
        id: `noaa-tide-${station.id}-${p.t.replace(/\D/g, "")}`,
        type: "flood",
        basis: "prediction",
        title: `King tide ${p.feet} ft`,
        severity: "heads_up",
        verification: "official",
        source: {
          name: `NOAA Tides & Currents (${station.name})`,
          url: `https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=${station.id}`,
        },
        starts: new Date(p.at.getTime() - KING_TIDE_SPAN_H * 3_600_000),
        ends: new Date(p.at.getTime() + KING_TIDE_SPAN_H * 3_600_000),
        area: { lat: dest.lat, lon: dest.lon, radius_km: 1 },
        summary: `Predicted high tide of ${p.feet} ft above MLLW at ${hhmm(p.at)}. King-tide level at this station is ${kingFt} ft (the top 2.5% of this year's high tides).`,
        details: null,
        raw: { station, prediction: { t: p.t, v: p.v, type: p.type } },
      }));

    const near = all.filter((p) => overlaps(p.at, p.at, dest.start, dest.end));
    const list = near.map((p) => `${p.type === "H" ? "high" : "low"} ${p.feet} ft at ${hhmm(p.at)}`).join(" · ");
    return {
      findings,
      notes: [
        `Tides at ${station.name} (${station.distance_km} km away), ft above MLLW: ${list || "no high or low around your arrival"}. King-tide level here: ${kingFt} ft.`,
      ],
      data: { station, king_tide_ft: kingFt, near_arrival: near.map(({ t, v, type }) => ({ t, v, type })), predictions: all.map(({ t, v, type }) => ({ t, v, type })) },
    };
  },
};

// The station list is about 2 MB, so a recording keeps only the answer (the nearest station).
let stationList: Promise<{ id: string; name: string; lat: number; lng: number }[]> | undefined;

function nearestStation(lat: number, lon: number): Promise<Station | null> {
  return recorded(`noaa nearest tide station ${lat.toFixed(4)},${lon.toFixed(4)} within ${MAX_STATION_KM} km`, async () => {
    stationList ??= fetchJson<{ stations: { id: string; name: string; lat: number; lng: number }[] }>(
      `${API}/mdapi/prod/webapi/stations.json?type=tidepredictions`,
    ).then((d) => d.stations);
    let best: Station | null = null;
    for (const s of await stationList) {
      const km = haversineKm(lat, lon, Number(s.lat), Number(s.lng));
      if (km <= MAX_STATION_KM && (!best || km < best.distance_km)) {
        best = { id: s.id, name: s.name, lat: Number(s.lat), lon: Number(s.lng), distance_km: Math.round(km * 10) / 10 };
      }
    }
    return best;
  });
}

/** King-tide level for a station and year: the 97.5th percentile of that year's predicted highs. */
function kingTideLevel(stationId: string, year: string): Promise<number> {
  return recorded(`noaa king-tide level ${stationId} ${year}`, async () => {
    const highs = (await fetchPredictions(stationId, `${year}-01-01`, `${year}-12-31`))
      .filter((p) => p.type === "H")
      .map((p) => Number(p.v))
      .sort((a, b) => a - b);
    if (highs.length === 0) throw new Error(`NOAA: no predicted highs for station ${stationId} in ${year}`);
    return Math.round(highs[Math.floor(KING_TIDE_PERCENTILE * (highs.length - 1))]! * 100) / 100;
  });
}

function predictionsUrl(stationId: string, begin: string, end: string): string {
  const params = new URLSearchParams({
    product: "predictions",
    station: stationId,
    begin_date: begin.replaceAll("-", ""),
    end_date: end.replaceAll("-", ""),
    datum: "MLLW",
    interval: "hilo",
    units: "english",
    time_zone: "lst_ldt",
    format: "json",
    application: "route-check-demo",
  });
  return `${API}/api/prod/datagetter?${params}`;
}

type PredictionsBody = { predictions?: Prediction[]; error?: { message: string } };

/** Recorded: the small 4-day window. */
async function predictions(stationId: string, begin: string, end: string): Promise<Prediction[]> {
  const data = await getJson<PredictionsBody>(predictionsUrl(stationId, begin, end));
  if (data.error) throw new Error(`NOAA: ${data.error.message}`);
  return data.predictions ?? [];
}

/** Not recorded on its own: the year of predictions behind the king-tide level. */
async function fetchPredictions(stationId: string, begin: string, end: string): Promise<Prediction[]> {
  const data = await fetchJson<PredictionsBody>(predictionsUrl(stationId, begin, end));
  if (data.error) throw new Error(`NOAA: ${data.error.message}`);
  return data.predictions ?? [];
}
