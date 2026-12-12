// National Weather Service active alerts for every forecast zone the trip touches.
import { errorText, mapLimit } from "../http.js";
import { activeAlerts, type NwsAlert } from "../nws.js";
import type { Finding, HazardSource, HazardType } from "./types.js";

export const nwsAlerts: HazardSource = {
  name: "National Weather Service alerts",
  async check({ spots }) {
    const zones = [...new Set(spots.map((s) => s.zones?.forecastZone).filter((z): z is string => !!z))];
    if (zones.length === 0) return { skipped: "no weather.gov zones for this trip" };

    const notes = [
      "weather.gov lists alerts that are active or already announced right now. Anything issued after this check is not included, so check again closer to departure.",
    ];
    const results = await mapLimit(zones, 4, async (zone) => {
      try {
        return { zone, alerts: await activeAlerts(zone) };
      } catch (e) {
        return { zone, error: errorText(e) };
      }
    });
    if (results.every((r) => "error" in r)) throw new Error(results.map((r) => `${r.zone}: ${"error" in r ? r.error : ""}`).join("; "));

    // One alert can cover several zones on the route: keep it once.
    // Only real, live messages: drop tests, exercises, drafts and cancellations.
    const byId = new Map<string, Finding>();
    let skipped = 0;
    for (const r of results) {
      if ("error" in r) notes.push(`Could not get alerts for zone ${r.zone}: ${r.error}`);
      else
        for (const a of r.alerts ?? []) {
          if (a.status !== "Actual" || a.messageType === "Cancel") skipped++;
          else if (!byId.has(a.id)) byId.set(a.id, toFinding(a, r.zone));
        }
    }
    if (skipped) notes.push(`Left out ${skipped} alert message(s) that were tests, exercises, drafts or cancellations.`);
    return { findings: [...byId.values()], notes, data: { zones_checked: zones } };
  },
};

function toFinding(a: NwsAlert, queriedZone: string): Finding {
  const ugc = (a.geocode as { UGC?: string[] } | undefined)?.UGC ?? [];
  return {
    id: a.id,
    type: hazardType(a.event),
    basis: "alert",
    title: a.event,
    severity: /warning|evacuat|emergency/i.test(a.event) || a.severity === "Extreme" ? "take_action" : "heads_up",
    verification: "official",
    source: {
      name: a.senderName ? `National Weather Service (${a.senderName})` : "National Weather Service",
      url: typeof a["@id"] === "string" ? a["@id"] : `https://api.weather.gov/alerts/${a.id}`,
    },
    starts: toDate(a.onset ?? a.effective),
    ends: toDate(a.ends ?? a.expires),
    area: { zones: [...new Set([queriedZone, ...ugc])] },
    summary: a.headline ?? null,
    details: a.description ?? null,
    raw: a,
  };
}

/** Map an NWS event name to a contract hazard type. First match wins. */
const TYPE_RULES: [RegExp, HazardType][] = [
  [/tsunami/i, "tsunami"],
  [/red flag|fire weather/i, "fire_weather"],
  [/fire warning/i, "wildfire"],
  [/high surf|beach hazard|rip current|sneaker wave/i, "high_surf"],
  [/dust/i, "dust"],
  [/debris flow/i, "debris_flow"],
  [/flood|storm surge/i, "flood"],
  [/heat/i, "heat"],
  [/wind chill|cold|freeze|frost/i, "other"],
  [/wind/i, "wind"],
  [/winter|snow|blizzard|ice storm/i, "winter_storm"],
  [/smoke|air quality|ashfall/i, "smoke"],
  [/earthquake/i, "earthquake"],
];

export function hazardType(event: string): HazardType {
  return TYPE_RULES.find(([re]) => re.test(event))?.[1] ?? "other";
}

const toDate = (v: string | null | undefined) => (v ? new Date(v) : null);
