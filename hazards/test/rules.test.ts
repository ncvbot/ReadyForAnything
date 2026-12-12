// Unit tests for every deterministic rule. No recordings, no network.
import assert from "node:assert/strict";
import { test } from "node:test";

import { isCoastalZoneName } from "../src/hazards.js";
import {
  badTimes,
  duplicatesOfficialData,
  lowRelevance,
  matchPlace,
  normalize,
  pageTooOld,
  quoteNotInPage,
  roadAliases,
  severityFor,
  type Page,
  type TripPlaces,
} from "../src/reports/rules.js";
import { sourceType } from "../src/search.js";
import { localDate, parseDepart, toLocalIso } from "../src/time.js";
import { cityNames, ownDomain, rootDomain } from "../src/entity.js";
import { radiusKm } from "../src/sources/calfire.js";
import { hazardType } from "../src/sources/nws-alerts.js";
import { feltRadiusKm } from "../src/sources/usgs-quakes.js";

const item = (over: Partial<{ page: number; type: "wildfire"; title: string; place: string; starts: string | null; ends: string | null; quote: string }>) => ({
  page: 0,
  type: "wildfire" as const,
  title: "Evacuation warning",
  place: "Laguna Canyon",
  starts: null,
  ends: null,
  quote: "An evacuation warning is in effect for the Laguna Canyon area.",
  ...over,
});
const page: Page = {
  index: 0,
  url: "https://www.ocsheriff.gov/x",
  title: "Notice",
  published: null,
  source_type: "official",
  text: "Orange County Sheriff: An **evacuation warning** is in effect for the Laguna   Canyon area. Be ready to leave.",
};
const places: TripPlaces = {
  destination: { names: ["Main Beach", "Laguna Beach"], county: "Orange" },
  roads: [{ name: "Laguna Canyon Road (CA 133)", aliases: roadAliases("Laguna Canyon Road (CA 133)"), at: new Date("2026-12-13T16:42:00Z") }],
  cities: [{ name: "Irvine", at: new Date("2026-12-13T16:30:00Z") }],
  counties: ["Orange"],
};

test("quote must appear in the page (spacing, case and markdown don't matter)", () => {
  assert.equal(quoteNotInPage(item({}), page), null);
  assert.equal(quoteNotInPage(item({ quote: "An evacuation order is in effect for the Laguna Canyon area." }), page), "quote not found in the page");
  assert.equal(quoteNotInPage(item({ quote: "In effect." }), page), "quote too short");
  assert.equal(quoteNotInPage(item({ page: 3 }), undefined), "page 3 does not exist");
  assert.equal(normalize("Laguna–Canyon  [Road](https://x)"), "laguna canyon road");
});

test("times must parse, be in order and overlap the trip", () => {
  const start = new Date("2026-12-13T14:00:00Z");
  const end = new Date("2026-12-13T20:00:00Z");
  assert.equal(badTimes(item({}), start, end), null);
  assert.equal(badTimes(item({ starts: "tomorrow" }), start, end), 'start time "tomorrow" does not parse');
  assert.equal(badTimes(item({ starts: "2026-12-13T18:00:00Z", ends: "2026-12-13T15:00:00Z" }), start, end), "starts after it ends");
  assert.equal(badTimes(item({ ends: "2026-12-13T10:00:00Z" }), start, end), "over before the trip starts");
  assert.equal(badTimes(item({ starts: "2026-12-14T10:00:00Z" }), start, end), "starts after the trip");
});

test("place must be on the trip; the most specific match wins", () => {
  assert.equal(matchPlace(item({ place: "Laguna Beach" }), places)?.relation, "at_location");
  const road = matchPlace(item({ place: "Highway 133", quote: "Highway 133 is closed near the canyon." }), places);
  assert.equal(road?.relation, "on_route");
  assert.equal(road && "precision" in road ? road.precision : null, "road");
  assert.equal(matchPlace(item({ place: "Irvine", quote: "Smoke is visible from Irvine today." }), places)?.where.startsWith("Irvine"), true);
  const county = matchPlace(item({ place: "Orange County", quote: "Power shutoffs are possible across Orange County." }), places);
  assert.equal(county && "precision" in county ? county.precision : null, "county");
  assert.equal(matchPlace(item({ place: "Mission Valley, San Diego", quote: "Flooding closed a road in Mission Valley." }), places), null);
});

test("road aliases cover how local news writes route numbers", () => {
  assert.ok(roadAliases("Pacific Coast Highway (CA 1)").includes("highway 1"));
  assert.ok(roadAliases("San Bernardino Freeway (I 10; US 99 Hist)").includes("interstate 10"));
  assert.ok(!roadAliases("San Bernardino Freeway (I 10; US 99 Hist)").includes("US 99 Hist"));
  assert.ok(roadAliases("I 405 North / San Diego Freeway").includes("San Diego Freeway"));
});

test("pages: weather.gov is skipped, low relevance is skipped, old pages are skipped", () => {
  assert.ok(duplicatesOfficialData("https://forecast.weather.gov/MapClick.php?zoneid=CAZ554"));
  assert.equal(duplicatesOfficialData("https://www.ocsheriff.gov/x"), null);
  assert.ok(lowRelevance(0.04));
  assert.equal(lowRelevance(0.5), null);
  const now = new Date("2026-12-12T20:00:00Z");
  assert.ok(pageTooOld("Mon, 07 Dec 2026 17:53:00 GMT", now));
  assert.equal(pageTooOld("Sat, 12 Dec 2026 00:00:00 GMT", now), null);
  assert.equal(pageTooOld(null, now), null);
});

test("severity: take action only for an official page quoting an order or warning", () => {
  assert.equal(severityFor("official", "An evacuation warning is in effect."), "take_action");
  assert.equal(severityFor("reported", "An evacuation order is in effect."), "heads_up");
  assert.equal(severityFor("official", "Crews are clearing mud from the road."), "heads_up");
});

test("source labels: agencies are official, news is reported", () => {
  assert.equal(sourceType("https://www.fire.ca.gov/incidents"), "official");
  assert.equal(sourceType("https://publichealth.lacounty.gov/x"), "official");
  assert.equal(sourceType("https://www.sce.com/outage-center"), "official");
  assert.equal(sourceType("https://www.latimes.com/california/story/x"), "reported");
  assert.equal(sourceType("https://patch.com/california/x"), "reported");
});

test("NWS event names map to the PRD hazard types", () => {
  const cases: [string, string][] = [
    ["Red Flag Warning", "fire_weather"],
    ["Fire Weather Watch", "fire_weather"],
    ["High Surf Advisory", "high_surf"],
    ["Blowing Dust Advisory", "dust"],
    ["Coastal Flood Advisory", "flood"],
    ["Flash Flood Warning", "flood"],
    ["High Wind Warning", "wind"],
    ["Wind Chill Warning", "other"],
    ["Excessive Heat Warning", "heat"],
    ["Winter Storm Warning", "winter_storm"],
    ["Tsunami Advisory", "tsunami"],
    ["Air Quality Alert", "smoke"],
    ["Beach Hazards Statement", "high_surf"],
  ];
  for (const [event, type] of cases) assert.equal(hazardType(event), type, event);
});

test("coastal zones are recognised by weather.gov's zone names", () => {
  for (const n of ["Orange County Coastal", "Los Angeles County Beaches", "Malibu Coast", "San Diego County Coastal Areas"]) {
    assert.equal(isCoastalZoneName(n), true, n);
  }
  for (const n of ["Los Angeles County Inland Coast including Downtown Los Angeles", "Orange County Inland", "Coachella Valley"]) {
    assert.equal(isCoastalZoneName(n), false, n);
  }
});

test("hazard sizes: fire radius grows with acreage, felt radius with magnitude", () => {
  assert.ok(radiusKm(10) < radiusKm(10_000));
  assert.ok(radiusKm(null) >= 1.5);
  assert.ok(Math.abs(feltRadiusKm(4) - 30) < 5);
  assert.ok(feltRadiusKm(9) <= 300);
});

test("destination profile: a city's own domain carries its name; directories don't", () => {
  assert.equal(rootDomain("www.lagunabeachcity.net"), "lagunabeachcity.net");
  assert.equal(rootDomain("ci.malibu.ca.us"), "malibu.ca.us");
  assert.deepEqual(cityNames("San Buenaventura (Ventura)"), ["San Buenaventura", "Ventura"]);
  assert.deepEqual(cityNames("Laguna Beach"), ["Laguna Beach"]);
  assert.equal(ownDomain("cityofventura.ca.gov", "Ventura"), true);
  assert.equal(ownDomain("venturacounty.gov", "Ventura"), false, "the county, not the city");
  assert.equal(ownDomain("sanbuenaventuramission.org", "San Buenaventura"), true, "own-domain alone is not enough; see the second identifier");
  for (const [d, c] of [["lagunabeachcity.net", "Laguna Beach"], ["santamonica.gov", "Santa Monica"], ["yucca-valley.org", "Yucca Valley"], ["malibu.ca.us", "Malibu"], ["lacity.org", "Los Angeles"]]) {
    assert.equal(ownDomain(d!, c!), true, d);
  }
  for (const [d, c] of [["citydirectory.us", "Laguna Beach"], ["zipcode.org", "Silverado"], ["laalmanac.com", "Santa Monica"], ["tavily.com", "Malibu"], ["wikipedia.org", "Malibu"]]) {
    assert.equal(ownDomain(d!, c!), false, d);
  }
});

test("front-end departure chips match the routing step: later today = halfway to midnight, tomorrow = noon", () => {
  const now = new Date("2026-12-12T20:20:00Z"); // 12:20 pm PST -> 6:10 pm (routing.js's own example)
  assert.equal(toLocalIso(parseDepart("later_today", now)), "2026-12-12T18:10:00-08:00");
  assert.equal(toLocalIso(parseDepart("tomorrow", now)), "2026-12-13T12:00:00-08:00");
  assert.equal(localDate(parseDepart("now", now)), "2026-12-12");
});
