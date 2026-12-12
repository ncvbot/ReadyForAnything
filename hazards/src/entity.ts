// Destination profile (Tavily entity pattern): which local government is responsible for the destination,
// and its official pages. PRD §8: "Follow instructions from local officials" - this finds which officials.
//
// Identify first, then fill:
// - City: two searches for "City of {city}", then read each candidate page (Tavily extract). A candidate counts
//   only on a domain of its own (the domain carries the city's name; directories don't), and only when the page
//   confirms it: "City of / Town of {city}" with California or the county, or a "{city}, CA" title, or (for
//   .gov / .ca.us, which only governments can hold) the page naming the city. .gov / .ca.us outrank other
//   domains. Two different domains that qualify at the same rank are a collision: unresolved, candidates listed.
// - No city site (unincorporated places such as Silverado), or a collision: the county government, from the
//   county's known domain in src/region.ts, again confirmed by reading the page.
// - Fields come only from pages read on the entity's own domain(s); a field with no qualifying page stays
//   empty and is listed under `unknown`.
import { tavily, type TavilyExtractResponse, type TavilySearchOptions, type TavilySearchResponse } from "@tavily/core";

import { errorText } from "./http.js";
import { isReplaying, recorded } from "./recorder.js";
import { REGION } from "./region.js";
import { PAGE_CHARS } from "./search.js";

export interface Field {
  value: string;
  source: string; // the page that shows it
}

export interface EntityProfile {
  status: "filled" | "unresolved";
  type: "city" | "county";
  name: string; // "City of Laguna Beach", "County of Orange"
  identified_by: { domain: string; evidence: string } | null;
  fields: { website: Field | null; emergency_page: Field | null; alert_signup: Field | null };
  unknown: string[];
  /** What happened with the city first (the county is the fallback). */
  city_attempt: { city: string; outcome: "identified" | "not_found" | "collision"; candidates: { domain: string; title: string }[] } | null;
}

export type ProfileResult = EntityProfile | { skipped: string } | { error: string };

export async function destinationProfile(city: string | null, county: string | null, apiKey: string | undefined): Promise<ProfileResult> {
  if (!apiKey && !isReplaying()) return { skipped: "TAVILY_API_KEY is not set" };
  try {
    let attempt: EntityProfile["city_attempt"] = null;
    for (const name of city ? cityNames(city) : []) {
      const found = await identifyCity(name, county, apiKey);
      if (found.kind === "one") {
        return fill({ type: "city", name: found.name, domains: [found.domain], evidence: found.evidence, page: found.page }, apiKey, {
          city: name,
          outcome: "identified",
          candidates: [],
        });
      }
      // A collision is final: don't try another name and pick one of the colliding sites.
      attempt = { city: name, outcome: found.kind === "many" ? "collision" : "not_found", candidates: found.candidates };
      if (found.kind === "many") break;
    }
    if (!county) return { error: "no city site identified and no county known" };
    const domains = REGION.countySites[county] ?? [];
    const main = domains[0];
    if (!main) return { error: `no known site for ${county} County in src/region.ts` };
    const page = await readPage(`https://${main}`, apiKey);
    const evidence = page ? matchCounty(page.text, county) : null;
    const name = `County of ${county}`;
    if (!page || !evidence) {
      return { status: "unresolved", type: "county", name, identified_by: null, fields: { website: null, emergency_page: null, alert_signup: null }, unknown: [`could not confirm ${main} as the ${county} County site`], city_attempt: attempt };
    }
    return fill({ type: "county", name, domains, evidence, page }, apiKey, attempt);
  } catch (e) {
    return { error: errorText(e) };
  }
}

// ---------- identify ----------

/** weather.gov sometimes gives two names: "San Buenaventura (Ventura)" -> ["San Buenaventura", "Ventura"]. */
export function cityNames(city: string): string[] {
  const m = /^(.*?)\s*\((.+)\)\s*$/.exec(city);
  return m ? [m[1]!.trim(), m[2]!.trim()].filter(Boolean) : [city];
}

type Page = { url: string; title: string; text: string };
type CityMatch =
  | { kind: "one"; name: string; domain: string; evidence: string; page: Page }
  | { kind: "none" | "many"; candidates: { domain: string; title: string }[] };

async function identifyCity(city: string, county: string | null, apiKey: string | undefined): Promise<CityMatch> {
  // Two searches: a general one, and one limited to government-style domains (the general one is often
  // crowded out by directories). Candidates must be on a domain of their own: one that contains the city's name.
  const where = `${city} ${county ? `${county} County ` : ""}California`;
  const results = [
    ...(await search(`City of ${where} official website`, { searchDepth: "basic", maxResults: 8 }, apiKey)).results,
    ...(await search(`City of ${city} California city government`, { searchDepth: "basic", maxResults: 8, includeDomains: ["*.gov", "*.ca.us", "*.org", "*.net"] }, apiKey)).results,
  ];
  const byDomain = new Map<string, { url: string; title: string }>();
  for (const r of results) {
    const domain = rootDomain(new URL(r.url).hostname);
    if (!ownDomain(domain, city)) continue;
    const prev = byDomain.get(domain);
    // Prefer the shortest path: closest to the home page.
    if (!prev || new URL(r.url).pathname.length < new URL(prev.url).pathname.length) byDomain.set(domain, { url: r.url, title: r.title });
  }
  const candidates = [...byDomain].slice(0, 3);
  const pages = await readPages(candidates.map(([, c]) => c.url), apiKey);

  const qualified: { domain: string; title: string; strong: boolean; evidence: string; page: Page }[] = [];
  for (const [domain, c] of candidates) {
    const page = pages.find((p) => rootDomain(new URL(p.url).hostname) === domain);
    if (!page) continue;
    const strong = /\.(gov|ca\.us)$/i.test(domain);
    const evidence =
      matchCity(page.text, city, county) ??
      titleNamesCity(`${c.title} | ${page.title}`, city) ??
      // .gov and .ca.us are only issued to US government bodies: a domain of that kind that carries the
      // city's name, on a page that names the city, is the city government.
      (strong && new RegExp(`\\b${escape(city)}\\b`, "i").test(`${page.title}\n${page.text}`) ? `government domain ${domain} names ${city}` : null);
    // Off .gov / .ca.us, a second identifier: the domain says it is a city or town (lagunabeachcity.net,
    // malibucity.org), or the site's own title names the city ("Our Town | Yucca Valley, CA"). A page that only
    // mentions the city is not enough: Mission San Buenaventura's site names the "City of San Buenaventura" too.
    const governs = strong || cityDomain(domain) || titleNamesCity(`${c.title} | ${page.title}`, city) !== null;
    if (evidence && governs) qualified.push({ domain, title: c.title, strong, evidence, page });
  }
  const best = qualified.some((q) => q.strong) ? qualified.filter((q) => q.strong) : qualified;
  if (best.length === 1) {
    const q = best[0]!;
    // Name it the way its own pages do (the page read plus the search snippets from that domain);
    // don't assume "City of".
    const snippets = results.filter((r) => rootDomain(new URL(r.url).hostname) === q.domain).map((r) => `${r.title}\n${r.content}`);
    const said = [q.evidence, q.page.title, q.page.text, ...snippets].join("\n");
    const name = new RegExp(`\\btown of ${escape(city)}\\b`, "i").test(said)
      ? `Town of ${city}`
      : new RegExp(`\\bcity of ${escape(city)}\\b`, "i").test(said)
        ? `City of ${city}`
        : `${city} local government`;
    return { kind: "one", name, domain: q.domain, evidence: q.evidence, page: q.page };
  }
  const listed = (best.length ? best : candidates.map(([domain, c]) => ({ domain, title: c.title }))).map((q) => ({ domain: q.domain, title: q.title }));
  return { kind: best.length ? "many" : "none", candidates: listed };
}

/**
 * The entity's own domain contains its name: santamonica.gov, lagunabeachcity.net, yucca-valley.org,
 * ci.malibu.ca.us, or the initials + "city" (lacity.org). Directories (citydirectory.us, zipcode.org) do not.
 */
export function ownDomain(domain: string, city: string): boolean {
  const label = domain.replace(/\.(gov|ca\.us|ca\.gov|org|net|com|us)$/i, "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  // A county shares its name with a city (Ventura, San Diego, Riverside): a domain that says "county" is the county.
  if (label.includes("county")) return false;
  const name = city.replace(/[^a-z0-9]/gi, "").toLowerCase();
  const initials = city.split(/\s+/).map((w) => w[0]?.toLowerCase() ?? "").join("");
  return label.includes(name) || (initials.length >= 2 && label.startsWith(`${initials}city`));
}

/** A domain that calls itself a city or town: lagunabeachcity.net, cityofventura.ca.gov, townofapplevalley.org. */
function cityDomain(domain: string): boolean {
  return /^(cityof|townof|ci\.)|(city|town)\./i.test(domain);
}

/** On the city's own domain, a page titled "{city}, CA" is the city's site (e.g. "Our Town | Yucca Valley, CA"). */
function titleNamesCity(titles: string, city: string): string | null {
  return new RegExp(`\\b${escape(city)},? CA\\b`, "i").test(titles) ? `title: ${titles.slice(0, 160)}` : null;
}

/** The page names the city government ("City of" / "Town of") and its state or county. */
function matchCity(text: string, city: string, county: string | null): string | null {
  const head = text.slice(0, PAGE_CHARS);
  const gov = new RegExp(`[^.\\n]*\\b(city|town) of ${escape(city)}\\b[^.\\n]*`, "i").exec(head);
  if (!gov) return null;
  const place = /California|\bCA\b/.test(head) || (county ? new RegExp(`${escape(county)} County`, "i").test(head) : false);
  return place ? gov[0].trim().slice(0, 200) : null;
}

function matchCounty(text: string, county: string): string | null {
  const m = new RegExp(`[^.\\n]*\\b(county of ${escape(county)}|${escape(county)} county)\\b[^.\\n]*`, "i").exec(text.slice(0, PAGE_CHARS));
  return m ? m[0].trim().slice(0, 200) : null;
}

// ---------- fill ----------

/** What a page must say to count for each field. */
const FIELD_RULES: { field: "emergency_page" | "alert_signup"; query: string; title: RegExp; must: RegExp[] }[] = [
  { field: "emergency_page", query: "emergency preparedness alerts evacuation information", title: /emergenc|prepared|disaster|ready/i, must: [/emergenc/i, /alert|evacuat|prepar/i] },
  { field: "alert_signup", query: "sign up for emergency alerts and notifications", title: /alert|notif|notify|sign ?up|register/i, must: [/sign ?up|register|subscribe|opt in/i, /alert|notif/i] },
];
/** News posts, archives and newsletters are not the standing page a field is about. */
const NEWS_PATH = /\/20\d\d\/\d{1,2}\/|news|archive|press|blog|newsletter|legacy|\.pdf$/i;
/** Pages on an emergency site or section come first. */
const EMERGENCY_PLACE = /(^|\.)(ready|oes|emergency|alert)|\/emergenc/i;

async function fill(
  e: { type: "city" | "county"; name: string; domains: string[]; evidence: string; page: Page },
  apiKey: string | undefined,
  attempt: EntityProfile["city_attempt"],
): Promise<EntityProfile> {
  const profile: EntityProfile = {
    status: "filled",
    type: e.type,
    name: e.name,
    identified_by: { domain: e.domains[0]!, evidence: e.evidence },
    fields: { website: { value: `https://${new URL(e.page.url).hostname}`, source: e.page.url }, emergency_page: null, alert_signup: null },
    unknown: [],
    city_attempt: attempt,
  };
  for (const rule of FIELD_RULES) {
    const results = (await search(rule.query, { searchDepth: "basic", maxResults: 5, includeDomains: e.domains, includeRawContent: "markdown" }, apiKey)).results;
    const passing = results.filter((r) => {
      const url = new URL(r.url);
      const text = `${r.title}\n${(r.rawContent ?? r.content).slice(0, PAGE_CHARS)}`;
      return (
        e.domains.some((d) => rootDomain(url.hostname) === rootDomain(d)) &&
        !NEWS_PATH.test(url.pathname + url.search) &&
        rule.title.test(r.title) &&
        rule.must.every((re) => re.test(text))
      );
    });
    const emergencyFirst = (u: string) => (EMERGENCY_PLACE.test(new URL(u).hostname + new URL(u).pathname) ? 0 : 1);
    const page = passing.sort((a, b) => emergencyFirst(a.url) - emergencyFirst(b.url))[0];
    if (page) profile.fields[rule.field] = { value: page.url, source: page.url };
    else profile.unknown.push(`${rule.field}: no page on ${e.domains.join(", ")} for "${rule.query}"`);
  }
  return profile;
}

// ---------- Tavily calls (recorded) ----------

async function search(query: string, options: TavilySearchOptions, apiKey: string | undefined): Promise<TavilySearchResponse> {
  return recorded(
    `tavily ${query} ${JSON.stringify(options)}`,
    () => tavily({ apiKey: apiKey! }).search(query, options),
    (r) => ({ ...r, results: r.results.map((x) => (x.rawContent ? { ...x, rawContent: x.rawContent.slice(0, PAGE_CHARS) } : x)) }),
  );
}

async function readPages(urls: string[], apiKey: string | undefined): Promise<Page[]> {
  if (urls.length === 0) return [];
  const response = await recorded(
    `tavily extract ${urls.join(" ")}`,
    () => tavily({ apiKey: apiKey! }).extract(urls, { extractDepth: "basic", format: "markdown" }),
    (r: TavilyExtractResponse) => ({ ...r, results: r.results.map((x) => ({ ...x, rawContent: x.rawContent.slice(0, PAGE_CHARS) })) }),
  );
  return response.results.map((r) => ({ url: r.url, title: r.title ?? "", text: r.rawContent.slice(0, PAGE_CHARS) }));
}

async function readPage(url: string, apiKey: string | undefined): Promise<Page | null> {
  return (await readPages([url], apiKey))[0] ?? null;
}

/** "www.lagunabeachcity.net" -> lagunabeachcity.net; "ci.malibu.ca.us" -> malibu.ca.us. */
export function rootDomain(host: string): string {
  const parts = host.toLowerCase().split(".");
  const keep = /\.(ca\.us|ca\.gov)$/.test(host.toLowerCase()) ? 3 : 2;
  return parts.slice(-keep).join(".");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
