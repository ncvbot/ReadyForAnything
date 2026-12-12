// Destination profile (Tavily entity pattern) on real recordings: identify the local government first, then
// fill fields only from pages read on its own domain.
import assert from "node:assert/strict";
import { test } from "node:test";

import { rootDomain, type EntityProfile } from "../src/entity.js";
import { REGION } from "../src/region.js";
import { load, replay } from "./helpers.js";

const profileOf = async (name: "oc-coast" | "oc-canyon" | "la-coast" | "malibu-canyon") => {
  const r = await replay(await load(name), name);
  assert.ok("status" in r.destination_profile, JSON.stringify(r.destination_profile));
  return { r, p: r.destination_profile as EntityProfile };
};

test("Laguna Beach: the city government, identified by its own domain and its own page", async () => {
  const { r, p } = await profileOf("oc-coast");
  assert.equal(p.type, "city");
  assert.equal(p.name, "City of Laguna Beach");
  assert.equal(p.identified_by?.domain, "lagunabeachcity.net");
  assert.equal(p.city_attempt?.outcome, "identified");
  // Its site joins this trip's local search as an official source.
  assert.ok("options" in r.local_reports && r.local_reports.options.includeDomains?.includes("lagunabeachcity.net"));
});

test("Silverado (unincorporated): no city government, so the county's", async () => {
  const { p } = await profileOf("oc-canyon");
  assert.equal(p.type, "county");
  assert.equal(p.name, "County of Orange");
  assert.equal(p.city_attempt?.city, "Silverado");
  assert.equal(p.city_attempt?.outcome, "not_found");
  assert.ok(p.city_attempt!.candidates.every((c) => !/\.(gov|ca\.us)$/.test(c.domain)), "no government site was passed over");
});

test("Santa Monica and Malibu: identified on their own domains", async () => {
  assert.equal((await profileOf("la-coast")).p.identified_by?.domain, "santamonica.gov");
  assert.equal((await profileOf("malibu-canyon")).p.identified_by?.domain, "malibucity.org");
});

test("every filled field comes from a page on the entity's own domain; empty fields are listed as unknown", async () => {
  for (const name of ["oc-coast", "oc-canyon", "la-coast", "malibu-canyon"] as const) {
    const { p } = await profileOf(name);
    const domain = p.identified_by!.domain;
    for (const [field, f] of Object.entries(p.fields)) {
      if (!f) {
        assert.ok(p.unknown.some((u) => u.startsWith(field)) || field === "website", `${name}: ${field} empty but not listed`);
        continue;
      }
      assert.ok(f.source.startsWith("https://"), `${name}: ${field} has a source`);
      const host = rootDomain(new URL(f.value).hostname);
      // A county may answer from any of its own sites listed in src/region.ts (e.g. ocgov.com, readyoc.org).
      const allowed = p.type === "county" ? (REGION.countySites[p.name.replace(/^County of /, "")] ?? []).map(rootDomain) : [domain];
      assert.ok(allowed.includes(host), `${name}: ${field} ${f.value} is on ${allowed.join(" or ")}`);
    }
  }
});
