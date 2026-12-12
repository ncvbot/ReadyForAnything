// Tavily search for local reports at the destination: government, agency, utility and regional news
// sites for the coverage region (src/region.ts). Results are unstructured text for the next (Claude) step.
import { tavily, type TavilySearchOptions, type TavilySearchResponse } from "@tavily/core";
import { isReplaying, recorded } from "./recorder.js";
import { REGION } from "./region.js";

/** Accept a cached page only if Tavily fetched it within this many hours. */
export const MAX_AGE_HOURS = 6;

export type SourceType = "official" | "reported";

/** PRD §9.4: government and agency sites are "official"; news and everything else is "reported". */
export function sourceType(url: string): SourceType {
  const host = new URL(url).hostname.toLowerCase();
  const official =
    /\.(gov|mil)$/.test(host) ||
    REGION.officialDomains.some((d) => (d.startsWith("*.") ? host.endsWith(d.slice(1)) : host === d || host.endsWith(`.${d}`)));
  return official ? "official" : "reported";
}

/** Recordings keep only the start of each page, so fixtures stay small and don't store whole articles. */
const RECORDED_PAGE_CHARS = 2000;

/** Recent pages only: published in the last day, fetched within the last few hours. */
export const SEARCH_OPTIONS: TavilySearchOptions = {
  searchDepth: "advanced",
  maxResults: 5,
  includeRawContent: "markdown",
  includeDomains: [...REGION.officialDomains, ...REGION.newsDomains],
  includePublishedDate: true,
  timeRange: "day",
  maxAgeHours: MAX_AGE_HOURS,
};

/** A plain question about the PRD §5 hazards and their effects, with the county to pin down the place. */
export function defaultQuery(placeName: string, county: string | null): string {
  const where = county ? `${placeName}, ${county} County` : placeName;
  return `Current weather alerts, wildfire, flooding, closures or power shutoffs near ${where}`;
}

/** Search (recordable). Returns null when there is no API key and nothing to replay. */
export async function searchPlace(query: string, apiKey: string | undefined): Promise<TavilySearchResponse | null> {
  if (!apiKey && !isReplaying()) return null;
  return recorded(
    `tavily ${query} ${JSON.stringify(SEARCH_OPTIONS)}`,
    () => tavily({ apiKey: apiKey! }).search(query, SEARCH_OPTIONS),
    (response) => ({
      ...response,
      results: response.results.map((r) =>
        r.rawContent && r.rawContent.length > RECORDED_PAGE_CHARS
          ? { ...r, rawContent: `${r.rawContent.slice(0, RECORDED_PAGE_CHARS)}\n\n[trimmed in recording]` }
          : r,
      ),
    }),
  );
}
