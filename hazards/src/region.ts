// Coverage region. Front-end PRD §3: US only, and v1 covers Southern California only.
// Everything region-specific lives in this one file, so a new region is a config change.

export const REGION = {
  name: "Southern California",
  timeZone: "America/Los_Angeles",

  /**
   * Counties in coverage, keyed by weather.gov county zone id (CA + C + county FIPS code).
   * PRD §23 open question 1 proposes these nine; change the list here once the team decides.
   */
  counties: {
    CAC037: "Los Angeles",
    CAC059: "Orange",
    CAC065: "Riverside",
    CAC071: "San Bernardino",
    CAC073: "San Diego",
    CAC111: "Ventura",
    CAC083: "Santa Barbara",
    CAC025: "Imperial",
    CAC029: "Kern",
  } as Record<string, string>,

  /**
   * Each county government's own site(s), main one first (used for the destination profile when the place
   * has no city government of its own, e.g. unincorporated areas).
   */
  countySites: {
    "Los Angeles": ["lacounty.gov"],
    Orange: ["ocgov.com", "readyoc.org"],
    Riverside: ["rivco.org", "rivcoready.org"],
    "San Bernardino": ["sbcounty.gov"],
    "San Diego": ["sandiegocounty.gov", "sdcountyemergency.com"],
    Ventura: ["ventura.org", "vcemergency.com"],
    "Santa Barbara": ["countyofsb.org", "readysbc.org"],
    Imperial: ["imperialcounty.org"],
    Kern: ["kerncounty.com"],
  } as Record<string, string[]>,

  /**
   * Official sources for the local search ("*." matches any subdomain). Kept to agencies that cover
   * this region, so results from other states stay out. City sites are not listed one by one; cities
   * on *.ca.us are included, and county emergency sites and regional news cover city-level events.
   */
  officialDomains: [
    // federal hazard agencies
    "weather.gov", "noaa.gov", "usgs.gov", "airnow.gov", "fema.gov", "tsunami.gov",
    // California state agencies (CAL FIRE, Caltrans, Cal OES, State Parks) and local governments on .ca.us
    "*.ca.gov", "*.ca.us",
    // the counties above, and their emergency and fire sites
    "lacounty.gov", "ocgov.com", "ocsheriff.gov", "ocfa.org", "readyoc.org", "rivco.org", "rivcoready.org",
    "sbcounty.gov", "sbcfire.org", "sandiegocounty.gov", "sdcountyemergency.com", "ventura.org",
    "vcemergency.com", "countyofsb.org", "readysbc.org", "imperialcounty.org", "kerncounty.com",
    // air quality and beach water quality
    "aqmd.gov", "sdapcd.org", "ocbeachinfo.com",
    // utilities (power shutoffs are an effect of wind and fire)
    "sce.com", "sdge.com", "ladwp.com", "socalgas.com",
  ],

  /** Regional news. Results from these are labelled "reported" (not confirmed by an agency). */
  newsDomains: [
    "latimes.com", "laist.com", "dailynews.com", "presstelegram.com", "ocregister.com", "voiceofoc.org",
    "sandiegouniontribune.com", "kpbs.org", "pe.com", "sbsun.com", "dailybulletin.com", "desertsun.com",
    "vcstar.com", "noozhawk.com", "independent.com", "ivpressonline.com", "bakersfield.com",
    "abc7.com", "ktla.com", "nbclosangeles.com", "nbcsandiego.com", "kesq.com", "patch.com",
  ],
};

/** True if a weather.gov county zone id is inside the coverage region. */
export const inRegion = (countyZone: string | null | undefined) => !!countyZone && countyZone in REGION.counties;
