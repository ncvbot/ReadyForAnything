# Ready for Anything — Front-End PRD

**Status:** Draft v0.2 · **Date:** 2026-12-12 · **Event:** Claude Community Hackathon
**Scope:** Front end only (web, mobile-first, also designed for desktop). The backend team owns data sources, verification, and the Claude + Tavily integration.

> **Design thesis: simplicity first.** One input box. Plain words. Icons people already know. Every advisory linked to its source. If a feature makes the first screen harder to understand, it waits.

### What changed in v0.2
- New home screen: a calm **Southern California overview** ("12 active advisories across SoCal. See if you're affected") plus a **live map**.
- **One input box** to start. The trip check is an optional follow-up prompt, not a separate mode.
- **"Advisories," not "disasters,"** everywhere.
- **Verifiability and grounding** is now its own section (§9) and a hard rule.
- **Icons** follow internationally recognized hazard symbols (§11).
- **Informative loading:** the user sees which sources are being checked as it happens (§12).
- Trip timing now has a fourth option (**pick a time**), a **"recheck closer to your trip"** nudge, and **nearby advisories** for planning detours.
- **The map is a core part of results**, with separate layouts for mobile and desktop (§13).

---

## 1. One-liner

Enter a place in Southern California and see, in plain language and your own language, **whether any natural-hazard advisories affect it now or in the next 48 hours, with a link to the official source for every one.** If you're traveling there, add your starting point to check the drive too.

## 2. Who it's for

Southern California residents and visitors of every age and comfort level with technology:
- **Older adults** checking on their own home or a relative's.
- **Families and commuters** planning a drive (e.g., LA to Palm Springs tomorrow).
- **People who don't speak English at home.** At launch that means Spanish, Vietnamese, Chinese and Korean speakers.

Design test: *a 75-year-old on an older Android phone and a 16-year-old should both get their answer in under 30 seconds without help.*

## 3. Goals and non-goals

**Goals**
1. Give a calm, informative **overview** of current advisories across SoCal.
2. **Check a place:** type a location and see the advisories that affect it.
3. **Check the trip (optional):** add a starting point and see advisories on and near the route.
4. **Every advisory is grounded:** it has a source link, the source's name, and the time it was checked.
5. Works in **English, Spanish, Vietnamese, Chinese and Korean**.
6. Feels **calm, friendly and trustworthy**: informative, never alarming.

**Coverage**
- **United States only.** The product is built around US agencies (NWS, USGS, CAL FIRE, county OES, Caltrans) and US addresses.
- **v1 covers Southern California only.** Locations and trips outside SoCal get a friendly "We're focused on Southern California for now" message. A trip that starts or ends outside SoCal still shows advisories for the part of the route inside SoCal, with a note that the rest isn't covered yet.
- Later versions grow region by region within the US. Design copy and layouts so the region name ("Southern California") is one string we can change, not hard-coded.

**Non-goals (v1)**
- Nothing outside the US, and nothing outside SoCal in v1.
- No GPS or "current location" tracking. The app checks **places the user types in**.
- No push notifications, accounts or saved places.
- No turn-by-turn navigation or automatic rerouting.
- No man-made incidents (crime, traffic accidents). **Natural and weather hazards only.**
- Not a replacement for official emergency alerts, and the app says so.

## 4. Language: "advisories"

Use **"advisory / advisories"** as the general word across the UI. Avoid "disaster," "danger," "threat" and "emergency" in headings and labels.

| Instead of | Say |
|---|---|
| "3 disasters near you" | "3 advisories near this location" |
| "Danger zone" | "Advisory area" |
| "Threats on your route" | "Advisories along your route" |

We still use official terms (Warning, Watch, Evacuation Order) inside a card when the source uses them, because people need to recognize the official wording.

## 5. Hazards covered

| Hazard | Examples |
|---|---|
| Wildfire | Active fire, Red Flag Warning, evacuation zone |
| Flood | Flash flood warning, flood watch, coastal flooding |
| Mudslide / debris flow | Burn-scar debris-flow warnings |
| Earthquake | Recent significant quake nearby, aftershock advisory |
| Extreme heat | Excessive heat warning |
| High wind | Santa Ana / wind advisory |
| Winter storm | Mountain snow, closures on the I-5 Grapevine / mountain passes |
| Tsunami | Tsunami advisory or warning (coastal) |
| Smoke / air quality | Wildfire smoke advisory |

The backend decides which hazards it can actually return. The front end must handle any subset and show an unknown type with a generic advisory icon + its text label.

## 6. Build scope (a few hours)

| Priority | What |
|---|---|
| **P0 (must demo)** | Home with SoCal overview count · single location input · place results with status + advisory cards + sources · map on results · informative loading · language switcher (UI strings) · error / empty states |
| **P1 (should)** | "Traveling there?" trip prompt + route results (on-route + nearby) · departure time chips · live map view from home · translated advisory text from the backend |
| **P2 (stretch)** | Address autocomplete · shareable result link · "Copy summary" to send to family · dark mode |

If time runs short, cut from the bottom. **A polished place check with a map beats a half-working everything.**

## 7. User flow

```
            ┌────────────────────────────┐
            │ HOME                        │
            │ "12 active advisories       │
            │  across Southern California"│
            │ [ Where do you want to     ]│
            │ [ check?                   ]│
            │ See live map →              │
            └─────────────┬──────────────┘
                          │ enter location
                          ▼
            ┌────────────────────────────┐
            │ LOADING (informative)       │
            │ ✓ Weather alerts            │
            │ ✓ Fire maps                 │
            │ … Earthquakes               │
            └─────────────┬──────────────┘
                          ▼
            ┌────────────────────────────┐
            │ PLACE RESULTS               │
            │ status · map · cards ·      │
            │ sources                     │
            │ ┌────────────────────────┐ │
            │ │ Traveling there?        │ │
            │ │ Add your starting point │ │
            │ └───────────┬────────────┘ │
            └─────────────┼──────────────┘
                          │ optional
                          ▼
            ┌────────────────────────────┐
            │ TRIP RESULTS                │
            │ when: now / later / tmrw /  │
            │ pick a time                 │
            │ on your route · nearby      │
            │ map with route              │
            └────────────────────────────┘
```

### 7.1 Home: the SoCal overview
1. The user lands on a calm summary: **"12 active advisories across Southern California."**
2. A small row of the most common types underneath, each as icon + count: e.g. *Wind 5 · Fire weather 4 · Flood 2 · Heat 1*.
3. One line of context: *"Most are wind and fire-weather advisories in inland areas."* (supplied by the backend, sourced).
4. **"See if you're affected"** leads into the single input box right below.
5. A secondary link: **"See live map"** opens the full SoCal map (§7.5).
6. If there are **zero** advisories: *"No active advisories across Southern California right now."* (good news, said plainly).

Tone rule: the number is information, not an alarm. Neutral color (not red) for the overview, with a "checked X min ago" time.

### 7.2 Single input
- One large field, labeled: **"Where are you going, or where do you want to check?"**
- Helper text below: *"Enter an address, city, or ZIP code."*
- Big **"Check"** button.
- Autocomplete is **P2**. Without it, the backend geocodes whatever is typed. If the match is unclear, show "Did you mean…?" with up to 3 options.

### 7.3 Place results
Status, map, advisory cards and sources (layout in §13). Directly under the status card, a friendly prompt:

> **Traveling there?**
> Add your starting point to see advisories along the way.
> [ Starting location ] [ Check my route ]

It is collapsed into a single button on first view so the result stays the focus. Tapping expands the starting-point field.

### 7.4 Trip results
1. **When are you leaving?** Four chips, default **Leaving now**:
   **Leaving now · Later today · Tomorrow · Pick a time** (a time picker limited to the next 48 hours).
2. **Overall trip status:** "Your route looks clear" / "2 advisories along your route."
3. **On your route:** advisories the route passes through, in driving order, each with a place label ("Near Banning on I-10: wind advisory until 6 pm").
4. **Nearby your route:** advisories within a short distance of the route (proposal: 10 miles; backend to confirm), labeled *"Near your route, not on it"*, so the user can plan around them or know what to avoid if they take a detour.
5. **Recheck nudge:** if departure is more than about 6 hours away, show: *"Conditions can change. We suggest checking again closer to when you leave."* with a **"Check again"** button.
6. Destination advisories (from the place check) stay visible at the top as "At your destination."

### 7.5 Live map
- Full-screen map of Southern California showing every active advisory as an icon marker, with advisory areas shaded where shapes are available.
- A filter row of hazard types (icon + label) to show or hide each type.
- Tapping a marker opens a card with the same contents as a result card (§10), including the source link.
- The search box stays at the top, so the user can jump from the map to a place check.

## 8. Status model

Three levels, **always shown with color + icon + words**, never color alone.

| Level | Color | Headline (EN) | When |
|---|---|---|---|
| **All clear** | Green | "No advisories here" | Nothing in the 48-hour window |
| **Heads up** | Amber | "Good to know" | Watches, advisories, forecast risk |
| **Take action** | Red | "Official warning in effect" | Warnings, evacuation orders/warnings, active fire nearby |

For **Take action**, the card shows:
- The official alert's own words (quoted) and a plain summary
- A big **"Read the official alert"** button
- One line: *"Follow instructions from local officials. In an emergency, call 911."*

The app never writes its own safety instructions. It points to the official ones.

## 9. Verifiability and grounding (hard rule)

Trust is the product. These rules apply to every screen:

1. **No source, no advisory.** The front end does not show any advisory without at least one `source.url`. If the backend sends one without a source, hide it and log it.
2. **Source on the card, not behind a tap.** Each card shows the source name (e.g., "National Weather Service") and a visible **"View source ↗"** link.
3. **Quote, then summarize.** Where the backend provides the original text, show a short quoted excerpt from the source as well as the plain-language summary, so people can see the summary matches.
4. **Official vs reported.** Two clearly different labels:
   - **✓ Official source:** from a government or agency alert (NWS, USGS, CAL FIRE, county OES, Caltrans).
   - **Reported:** from news or other sources found via search, not yet confirmed by an agency. A muted style and the words "Not yet confirmed by an official source."
   The backend sets this flag; the front end only displays it.
5. **Freshness everywhere.** Every result and the home overview show *"Checked X min ago."* The text turns amber if data is older than 30 minutes, with a "Refresh" button.
6. **Times are explicit.** Show issued, start and end times in local time (e.g., "Until Sat 6:00 pm").
7. **Translation is labeled.** Translated summaries say *"Translated summary. Original source in English."* and the source link always goes to the original.
8. **"How we check" page:** a plain explanation of the sources and how the official / reported labels are decided (text from the backend team), linked from every result screen.

## 10. Advisory card contents

- **Icon + hazard name** (e.g., Wildfire icon · "Red Flag Warning")
- **Status badge** (Good to know / Official warning)
- **One-sentence plain summary** at roughly a 6th-grade reading level
- **Quoted excerpt** from the source (when available)
- **When:** "Now until Sat 6 pm" / "Starts tomorrow 10 am"
- **Where:** place → distance ("2 miles north"); trip → route position ("Near Banning on I-10") or "Near your route, 6 miles east"
- **Source:** name + **✓ Official source** / **Reported** label + **"View source ↗"**
- Tap the card → highlights it on the map (and the reverse)

## 11. Icons: recognized symbols, always with a label

**Principle:** people should recognize the hazard without reading. Use symbols already used by international and national agencies, not invented ones.

- **Primary set: the UN OCHA Humanitarian Icons** (open license, designed for international use, cover the natural-hazard types we need: earthquake, flood, fire, landslide, tsunami, heatwave, storm/wind, snow, etc.). The dev team should confirm the exact icon for each type in our table and fill any gaps from the same visual style.
- Match the shapes people already see from agencies: a **flame** for fire, **waves over a house** for flood, **cracked ground** for earthquake, **sun with a thermometer** for heat, **wave** for tsunami.
- **Always pair the icon with a text label** in the user's language. The icon helps; the word confirms.
- Status levels use separate, universal signs: ✓ check (all clear), ! triangle (good to know), and an octagon / filled ! (official warning). Don't mix hazard icons and status icons.
- One color per status, not per hazard, so color always means "how serious," never "what type."
- Icons at least 24px in cards and 32px on map markers.

## 12. Loading: informative, never blank

Checking can take several seconds (multiple sources plus Claude/Tavily). Use that time to build trust:

1. **Show the work.** A short checklist that ticks off as sources respond:
   *✓ Weather alerts (National Weather Service) · ✓ Fire information · … Earthquakes · … Local news*
   (exact list comes from the backend; ideally streamed as progress events).
2. **Show results as they arrive.** Load the map and status skeleton immediately; add cards as each source returns instead of waiting for all of them.
3. **Friendly copy** rotates if it takes longer than about 4 seconds: *"Checking the skies and the ground…"*, *"Looking at fire and weather maps…"*, *"Almost there…"*
4. **Lazy-load the heavy parts:** the map library and tiles load after the first text content; offscreen cards and the live map load on demand.
5. **Timeouts are calm:** after about 15 seconds, show what we have plus *"Some sources are slow to respond. Showing what we found so far."* and a retry option.

## 13. Results layout: map + list, for mobile and desktop

The map is **core** to results, but every piece of information on the map is also in the list, so nobody has to read a map.

### Mobile (< 768px)
```
┌──────────────────────────┐
│ ← Pasadena, CA      [EN] │
│ ⚠ Good to know           │
│ 2 advisories · 3 min ago │
├──────────────────────────┤
│                          │
│        MAP (≈40%)        │
│   pin + advisory areas   │
│                          │
├──────────────────────────┤
│ ▔▔▔ (drag handle)        │
│ Traveling there? [+]     │
│ ┌──────────────────────┐ │
│ │ [Wind] Wind advisory │ │
│ │ Gusts to 55 mph...   │ │
│ │ ✓ Official · NWS ↗   │ │
│ └──────────────────────┘ │
│ ┌──────────────────────┐ │
│ │ [Fire] Red Flag ...  │ │
└──────────────────────────┘
```
- Status always visible at the top.
- Map takes about the top 40%; the list is a **bottom sheet** the user can drag up to read or down to see more map.
- A **"List / Map"** toggle for people who prefer one full-screen view.

### Desktop (≥ 1024px)
```
┌───────────────────────────┬───────────────────────────────┐
│ ← Pasadena, CA       [EN] │                               │
│ ⚠ Good to know            │                               │
│ 2 advisories · 3 min ago  │                               │
│ Traveling there? [+]      │            MAP                │
│ ┌───────────────────────┐ │    pin, route, advisory       │
│ │ [Wind] Wind advisory  │ │    areas, numbered markers    │
│ │ ✓ Official · NWS ↗    │ │                               │
│ └───────────────────────┘ │                               │
│ ┌───────────────────────┐ │                               │
│ │ [Fire] Red Flag ...   │ │                               │
└───────────────────────────┴───────────────────────────────┘
  list panel ~400px            map fills the rest
```
- Side by side: list on the left, map on the right. Hovering or selecting a card highlights its marker, and vice versa.
- Tablet (768–1023px) uses the mobile layout with a larger map.

### Map details
- Place: a pin at the location, advisory areas shaded in their status color.
- Trip: route line, **on-route** advisories as numbered solid markers, **nearby** ones as outlined markers, matching the two list sections.
- Clear legend: "On your route" / "Nearby."
- Suggested library: **Leaflet + OpenStreetMap tiles** (no API key, fast to set up). The dev team decides.

## 14. Data contract (proposal for the backend team)

Field names can change; please keep the meaning.

```jsonc
// GET /api/overview?lang=es           → home overview + live map
{
  "total": 12,
  "by_type": [ { "type": "wind", "count": 5 }, { "type": "wildfire", "count": 4 } ],
  "context": "Most are wind and fire-weather advisories in inland areas.",
  "checked_at": "2026-12-12T18:04:00Z",
  "advisories": [ /* Advisory[] for the live map */ ]
}

// POST /api/check  { "location": "...", "lang": "es" }
// POST /api/trip   { "from": "...", "to": "...", "depart": "now|later_today|tomorrow|<ISO time>", "lang": "es" }
{
  "query": { "label": "Pasadena, CA", "lat": 34.14, "lng": -118.14 },
  "candidates": [ /* optional "Did you mean" list if ambiguous */ ],
  "route": { "polyline": "encoded...", "from_label": "...", "to_label": "..." }, // trip only
  "status": "clear" | "heads_up" | "take_action",
  "summary": "2 advisories near this location",       // already in `lang`
  "checked_at": "2026-12-12T18:04:00Z",
  "recheck_suggested": true,                           // trip: far-off departure
  "advisories": [ /* Advisory[] */ ]
}

// Advisory
{
  "id": "nws-123",
  "type": "wind",            // wildfire|flood|debris_flow|earthquake|heat|wind|winter_storm|tsunami|smoke|other
  "severity": "heads_up" | "take_action",
  "official_name": "Wind Advisory",                 // as the source names it
  "title": "Wind advisory",                         // in `lang`
  "summary": "Gusts up to 55 mph...",               // in `lang`
  "source_excerpt": "...gusts up to 55 mph...",     // original text, for grounding
  "translated": true,
  "issued_at": "...", "starts_at": "...", "ends_at": "...",
  "relation": "at_location" | "on_route" | "near_route",
  "route_order": 1,                                 // trip only
  "location_label": "Near Banning on I-10",
  "distance_miles": 2.1,
  "geometry": { /* optional GeoJSON point or polygon */ },
  "verification": "official" | "reported",
  "sources": [ { "name": "National Weather Service", "url": "https://...", "retrieved_at": "..." } ]
}
```

**Progress (for informative loading):** ideally the check endpoints stream progress events (e.g., Server-Sent Events): `{ "event": "source_done", "source": "National Weather Service" }` and partial advisories as they're ready. If streaming isn't possible in time, the front end falls back to a timed checklist animation and shows everything when the response arrives.

Errors: `{ "error": "location_not_found" | "outside_coverage" | "upstream_unavailable", "message": "..." }`

**Mock first:** the front end ships with `mocks/*.json` for the overview, all three statuses, and a trip with on-route and nearby advisories, so the UI can be built and demoed before the backend is ready.

## 15. Languages (i18n)

- Launch languages: **en** (default), **es**, **vi**, **zh** (Simplified for v1), **ko**.
- **UI strings** live in per-language JSON files (`/locales/en.json`, etc.). No hard-coded text in components.
- **Advisory content** is translated by the backend when it receives the `lang` parameter. The front end does not machine-translate.
- Source links always go to the original; translated summaries are labeled (§9.7).
- Pick the first language from the browser setting and **remember the user's choice** in localStorage.
- The picker shows **native names**: English · Español · Tiếng Việt · 中文 · 한국어.
- Fonts must cover Vietnamese diacritics and CJK (e.g., Noto Sans + Noto Sans SC/KR).
- Dates, times and distances are formatted per locale with `Intl`.

## 16. Accessibility and ease of use

- **Base text 18px**, headings 24–32px, in rem units so the system text size is respected.
- **Tap targets at least 48×48px**, with generous spacing.
- **WCAG 2.2 AA** contrast minimum.
- Color is never the only signal (icon + word every time).
- Works on a **360px-wide** screen; no horizontal scrolling.
- Map is never the only way to get information; every marker has a matching card.
- Keyboard and screen-reader support: real `<button>`s and `<label>`s, `aria-live` updates for loading progress and results.
- Plain language, no jargon. Say "Flood warning," not "FFW issued by WFO LOX."
- No login, no pop-ups, no cookie walls.
- First screen usable in under 2s on 4G; map loads after the text.

## 17. Personality and voice: "the calm, friendly neighbor"

- **Tone:** warm, steady, informative. Short sentences. Never alarmist; never cutesy when an official warning is in effect.
- **Mascot (optional):** a simple friendly character on the home and all-clear screens. It is **hidden** when an official warning is shown, so attention goes to the advisory.
- **Visual feel:** soft rounded cards, warm off-white background, one friendly accent color alongside the three status colors. The overview count uses the accent or neutral color, never red.

| Situation | Copy |
|---|---|
| Home overview | "12 active advisories across Southern California. See if you're affected." |
| Home, nothing active | "No active advisories across Southern California right now." |
| Input label | "Where are you going, or where do you want to check?" |
| Loading | "Checking the skies and the ground…" |
| No advisories | "No advisories here today or tomorrow. Enjoy your day!" |
| Good to know | "Good to know: there's a wind advisory nearby." |
| Official warning | "An official warning is in effect for this area." |
| Trip prompt | "Traveling there? Add your starting point to see advisories along the way." |
| Recheck nudge | "Conditions can change. Check again closer to when you leave." |
| Nearby section | "Near your route, not on it. Good to know if you take a detour." |
| Not found | "We couldn't find that place. Try adding a city or ZIP code." |
| Outside SoCal | "We're focused on Southern California for now." |
| Error | "We couldn't reach our sources right now. Please try again in a minute." |

## 18. States to design

| State | Behavior |
|---|---|
| Home | Overview count + input + "See live map" |
| Home, overview unavailable | Hide the count, keep the input working |
| Loading | Source checklist + skeleton + map shell (§12) |
| No advisories | Green card, mascot, trip prompt still offered |
| Good to know / Official warning | As in §8 |
| Ambiguous location | "Did you mean…?" options |
| Location not found | Inline message, keep the typed text |
| Outside coverage | Friendly message |
| Backend error / timeout | Retry button; show partial results if any |
| Stale data | "Checked 45 min ago" in amber + Refresh |
| Advisory without source | Not shown (§9.1) |

## 19. Disclaimer (always reachable, short)

> *Ready for Anything collects public information to help you stay informed. It is not an official emergency alert service. Always follow instructions from local officials. In an emergency, call 911.*

Translated into all launch languages; linked from the footer and the "How we check" page.

## 20. Hackathon demo script (about 2 minutes)

1. Open on a phone: the home screen shows *"12 active advisories across Southern California."*
2. Type a destination with an active advisory. The loading checklist ticks off sources, then the result shows the map, the cards, and **✓ Official source** links. Tap one to show it opens the real source.
3. Tap **"Traveling there?"**, add a starting point, choose **Tomorrow**: show on-route and **nearby** advisories, plus the recheck nudge.
4. Switch to **Español**: the UI and summaries change, and the source link stays original.
5. Open the same result on a laptop to show the side-by-side layout, then the **live map**.

Keep mock data as a backup in case live APIs are slow on stage.

## 21. Success criteria

- A first-time user completes a place check in **under 30 seconds** without help.
- **100% of shown advisories have a working source link** and a checked time.
- All five languages render correctly, with no missing strings or broken characters.
- Results are usable on both a 360px phone and a 1440px desktop.
- Lighthouse accessibility score of **95+** on mobile.

## 22. Decisions (2026-12-12)

- **Nearby distance:** 10 miles from the route. Confirmed.
- **Loading:** use the **timed checklist** for v1. Streaming progress is a later upgrade.
- **Verification:** the backend owns the "Official" vs "Reported" rule and sends it with each advisory.
- **Area shapes:** the backend will send **GeoJSON** for advisory areas, so the map shows shaded areas, not only points.
- **Geocoding / autocomplete:** deferred. v1 sends typed text to the backend.
- **Chinese:** **Simplified only.**
- **Name:** "Ready for Anything" for the mockup. Open to a better name.

## 23. Open questions for the team

1. **SoCal boundary for v1:** which counties count? (Proposal: LA, Orange, Riverside, San Bernardino, San Diego, Ventura, Santa Barbara, Imperial, Kern.) US only; other regions come later.
2. **Final name.**
