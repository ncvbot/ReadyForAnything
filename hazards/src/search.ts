// Tavily search for local reports at the destination: government, agency, utility and regional news
// sites for the coverage region (src/region.ts). Results are unstructured text for the next (Claude) step.
import { tavily, type TavilySearchOptions, type TavilySearchResponse } from "@tavily/core";
import { isReplaying, recorded } from "./recorder.js";
import { REGION } from "./region.js";
import type { HazardType } from "./sources/types.js";

/** Accept a cached page only if Tavily fetched it within this many hours. */
export const MAX_AGE_HOURS = 6;

export type SourceType = "official" | "reported";

/** PRD §9.4: government and agency sites are "official"; news and everything else is "reported". */
export function sourceType(url: string, extraOfficial: string[] = []): SourceType {
  const host = new URL(url).hostname.toLowerCase();
  const official =
    /\.(gov|mil)$/.test(host) ||
    [...REGION.officialDomains, ...extraOfficial].some((d) => (d.startsWith("*.") ? host.endsWith(d.slice(1)) : host === d || host.endsWith(`.${d}`)));
  return official ? "official" : "reported";
}

/**
 * How much of each page is used: Claude reads this much, and recordings keep only this much (so fixtures
 * stay small, don't store whole articles, and replays give Claude exactly the text it saw live).
 */
export const PAGE_CHARS = 4000;

/** Pages from the past week, fetched within the last few hours. Staleness is enforced by rules, not here. */
export const SEARCH_OPTIONS: TavilySearchOptions = {
  searchDepth: "advanced",
  maxResults: 5,
  includeRawContent: "markdown",
  includeDomains: [...REGION.officialDomains, ...REGION.newsDomains],
  includePublishedDate: true,
  timeRange: "week", // broad retrieval; reports/rules.ts drops pages older than MAX_PAGE_AGE_DAYS
  maxAgeHours: MAX_AGE_HOURS,
};

/** How a hazard type is usually written in local news. */
const TYPE_WORDS: Partial<Record<HazardType, string>> = {
  wind: "high winds",
  wildfire: "wildfire",
  flood: "flooding",
  debris_flow: "mudslide debris flow",
  heat: "heat wave",
  winter_storm: "snow storm",
  smoke: "smoke air quality",
  earthquake: "earthquake",
  tsunami: "tsunami",
};
/** At most this many hazard-driven searches per trip, on top of the general one. */
const MAX_HAZARD_QUERIES = 2;

/**
 * Searches for the destination: one general search for hazard effects (closures, evacuations, power
 * shutoffs), plus one per hazard type already found on the trip, so local news about that hazard is
 * found. Keyword-style queries with the county name match local news best (tested 2026-12-12).
 */
export function searchQueries(placeName: string, county: string | null, hazardTypes: HazardType[]): string[] {
  const where = county ? `${county} County` : placeName;
  const general = `${placeName} ${county ? `${county} County ` : ""}road closure evacuation power shutoff wildfire flooding`;
  const byHazard = [...new Set(hazardTypes)]
    .filter((t) => TYPE_WORDS[t])
    .slice(0, MAX_HAZARD_QUERIES)
    .map((t) => `${TYPE_WORDS[t]} ${where} power shutoff road closure evacuation`);
  return [general, ...byHazard];
}

/**
 * The search options, with a different freshness when a monitor runs on its own cadence, and the
 * destination's own government site added when the destination profile identified one.
 */
export function searchOptions(maxAgeHours = MAX_AGE_HOURS, extraDomains: string[] = []): TavilySearchOptions {
  const extra = extraDomains.filter((d) => !SEARCH_OPTIONS.includeDomains!.includes(d));
  if (maxAgeHours === MAX_AGE_HOURS && extra.length === 0) return SEARCH_OPTIONS;
  return { ...SEARCH_OPTIONS, maxAgeHours, includeDomains: [...SEARCH_OPTIONS.includeDomains!, ...extra] };
}

/** Search (recordable). Returns null when there is no API key and nothing to replay. */
export async function searchPlace(
  query: string,
  apiKey: string | undefined,
  maxAgeHours = MAX_AGE_HOURS,
  extraDomains: string[] = [],
): Promise<TavilySearchResponse | null> {
  if (!apiKey && !isReplaying()) return null;
  const options = searchOptions(maxAgeHours, extraDomains);
  return recorded(
    `tavily ${query} ${JSON.stringify(options)}`,
    () => tavily({ apiKey: apiKey! }).search(query, options),
    (response) => ({
      ...response,
      results: response.results.map((r) =>
        r.rawContent && r.rawContent.length > PAGE_CHARS
          ? { ...r, rawContent: `${r.rawContent.slice(0, PAGE_CHARS)}\n\n[trimmed in recording]` }
          : r,
      ),
    }),
  );
}
