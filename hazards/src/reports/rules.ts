// Deterministic checks around the Claude calls. Each returns a reason when an item fails, else null.
// These never ask a model anything: they hold Claude's output to what the pages and the trip say.
import { hhmm } from "../time.js";
import type { Extracted } from "./claude.js";

/** Pages older than this (by published date, when known) are not read at all. */
export const MAX_PAGE_AGE_DAYS = 3;
/** Search results below this Tavily relevance score are not read (junk scored 0.01-0.04 on 2026-12-12, real news 0.3-0.6). */
export const MIN_SEARCH_SCORE = 0.2;
/** Quotes shorter than this are too thin to ground anything. */
export const MIN_QUOTE_CHARS = 20;

export interface Page {
  index: number;
  url: string;
  title: string;
  published: string | null;
  source_type: "official" | "reported";
  text: string; // what Claude was shown: snippet + start of the page
}

/** Names along the trip that a report must mention to count as "on this trip". */
export interface TripPlaces {
  destination: { names: string[]; county: string | null };
  /** Road names (and aliases like "i 10", "highway 1") with the time the traveler is there. */
  roads: { name: string; aliases: string[]; at: Date }[];
  /** Cities weather.gov reports along the route, with the time. */
  cities: { name: string; at: Date }[];
  counties: string[];
}

export type Match =
  | { relation: "at_location"; where: string; precision: "place" }
  | { relation: "on_route"; where: string; precision: "road" | "city" | "county" };

// ---------- before Claude ----------

/** weather.gov already comes in through its official API (alerts and forecasts); its web pages would only duplicate it. */
export function duplicatesOfficialData(url: string): string | null {
  return /(^|\.)weather\.gov$/.test(new URL(url).hostname) ? "weather.gov data already comes from the official API" : null;
}

export function lowRelevance(score: number | undefined): string | null {
  return score !== undefined && score < MIN_SEARCH_SCORE ? `search relevance ${score.toFixed(2)} is below ${MIN_SEARCH_SCORE}` : null;
}

export function pageTooOld(published: string | null, checkedAt: Date): string | null {
  if (!published) return null;
  const t = Date.parse(published);
  if (Number.isNaN(t)) return null;
  return checkedAt.getTime() - t > MAX_PAGE_AGE_DAYS * 86_400_000 ? `published more than ${MAX_PAGE_AGE_DAYS} days before the check` : null;
}

// ---------- after extraction ----------

type Item = Extracted["items"][number];

/** The quote must appear in the page Claude was shown (after normalizing spacing, case and markdown). */
export function quoteNotInPage(item: Item, page: Page | undefined): string | null {
  if (!page) return `page ${item.page} does not exist`;
  if (normalize(item.quote).length < MIN_QUOTE_CHARS) return "quote too short";
  return normalize(page.text).includes(normalize(item.quote)) ? null : "quote not found in the page";
}

/** Times must parse, be in order, and overlap the trip. */
export function badTimes(item: Item, tripStart: Date, tripEnd: Date): string | null {
  const starts = item.starts ? Date.parse(item.starts) : null;
  const ends = item.ends ? Date.parse(item.ends) : null;
  if (starts !== null && Number.isNaN(starts)) return `start time "${item.starts}" does not parse`;
  if (ends !== null && Number.isNaN(ends)) return `end time "${item.ends}" does not parse`;
  if (starts !== null && ends !== null && starts > ends) return "starts after it ends";
  if (ends !== null && ends < tripStart.getTime()) return "over before the trip starts";
  if (starts !== null && starts > tripEnd.getTime()) return "starts after the trip";
  return null;
}

/** Where on the trip an item applies, from the names it mentions. Most specific match wins. */
export function matchPlace(item: Item, places: TripPlaces): Match | null {
  const text = ` ${normalize(`${item.title} ${item.place} ${item.quote}`)} `;
  const has = (name: string) => name.length >= 3 && new RegExp(`\\b${escape(normalize(name))}\\b`).test(text);

  const dest = places.destination.names.find(has);
  if (dest) return { relation: "at_location", where: places.destination.names[0]!, precision: "place" };
  const road = places.roads.find((r) => r.aliases.some(has));
  if (road) return { relation: "on_route", where: `${road.name} around ${hhmmLocal(road.at)}`, precision: "road" };
  const city = places.cities.find((c) => has(c.name));
  if (city) return { relation: "on_route", where: `${city.name} around ${hhmmLocal(city.at)}`, precision: "city" };
  const county = places.counties.find((c) => has(`${c} County`));
  if (county) return { relation: "on_route", where: `${county} County`, precision: "county" };
  return null;
}

/** Same page and same quote, or same type and same title: keep the first. */
export function duplicateKey(item: Item): string[] {
  return [`${item.page}|${normalize(item.quote)}`, `${item.type}|${normalize(item.title)}`];
}

// ---------- labelling ----------

/** PRD §8: take action only for an official page quoting an order or warning. News is always heads up. */
export function severityFor(sourceType: "official" | "reported", quote: string): "heads_up" | "take_action" {
  return sourceType === "official" && /evacuation (order|warning)|shelter[- ]in[- ]place|\bwarning\b/i.test(quote) ? "take_action" : "heads_up";
}

// ---------- names ----------

/** Road name plus aliases: "Pacific Coast Highway (CA 1)" -> pacific coast highway, ca 1, highway 1, route 1, sr 1. */
export function roadAliases(road: string): string[] {
  const parts = road
    .split(/\s*\/\s*|\s*[();]\s*/)
    .map((p) => p.trim())
    .filter((p) => p && !/^us \d+ hist$/i.test(p));
  const out = new Set<string>();
  for (const p of parts) {
    out.add(p);
    const ref = /^(I|US|CA|SR|CR)\s*-?\s*(\w+)$/i.exec(p);
    if (ref) {
      const [, kind, num] = ref;
      if (/^I$/i.test(kind!)) ["interstate", "i"].forEach((k) => out.add(`${k} ${num}`));
      if (/^(CA|SR)$/i.test(kind!)) ["highway", "route", "sr", "ca", "state route"].forEach((k) => out.add(`${k} ${num}`));
      if (/^US$/i.test(kind!)) ["us", "highway"].forEach((k) => out.add(`${k} ${num}`));
    }
  }
  return [...out].filter((a) => normalize(a).length >= 4 || /\d/.test(a));
}

/** Lowercase, plain spacing, markdown and punctuation variants removed. */
export function normalize(s: string): string {
  return s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // markdown links -> their text
    .replace(/[*_#>`|]/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑‒–—-]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hhmmLocal = (d: Date) => hhmm(d);
