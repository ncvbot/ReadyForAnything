// Routing service: turns a start and a destination into the team's
// "trip details" JSON (see trip_details_format.txt).
//
// It uses two outside services:
//   - Address lookup: the HeiGIT public geocoder (needs ORS_API_KEY).
//       https://api.heigit.org/pelias/v1/search
//   - Directions: one of two providers.
//       "valhalla" (default)  https://valhalla1.openstreetmap.de/route
//           Public demo server run by FOSSGIS. No key. It names freeways and
//           state routes ("CA 133", "San Diego Freeway"), which the search
//           for issues along the route depends on. Terms: at most one request
//           a second, an identifying User-Agent, demo and testing use only.
//       "ors"  https://api.heigit.org/openrouteservice/v2/directions
//           openrouteservice (needs ORS_API_KEY). Leaves most freeway
//           stretches unnamed, so it is kept only as a fallback.
//
// Each provider's response is first converted to one common shape
// ({ coords, steps }) and the trip details are built from that, so the output
// format does not depend on which provider answered.
//
// The pure functions (time maths, converting, shaping) are kept apart from the
// network functions so they can be tested without a key or a connection.

const GEOCODE_URL = 'https://api.heigit.org/pelias/v1/search';
const ORS_DIRECTIONS_URL = 'https://api.heigit.org/openrouteservice/v2/directions';
const VALHALLA_ROUTE_URL = 'https://valhalla1.openstreetmap.de/route';

// Sent to the Valhalla demo server, whose terms ask for an identifying
// User-Agent. Deliberately generic: it names the tool, not a person.
const USER_AGENT = 'route-builder-demo/0.1';

// Travel modes the PRD asks for, mapped to each provider's own name for them.
export const MODES = {
  driving: { ors: 'driving-car', valhalla: 'auto' },
  walking: { ors: 'foot-walking', valhalla: 'pedestrian' },
};

export const PROVIDERS = ['valhalla', 'ors'];

// How far apart the points of the check route are. 0 keeps every point of
// the route line, which is what the hazard check expects: it thins the path
// to about 1.5 km itself, and builds the front end's map line and distance
// from the full path. A caller can still ask for a thinned path.
export const DEFAULT_SPACING_METERS = 0;

const METERS_PER_MILE = 1609.344;

// Start times are worked out and written in the coverage region's time zone
// (Southern California), whatever the server's own clock is set to.
export const REGION_TIME_ZONE = 'America/Los_Angeles';

// What the check route writes in `road` for a stretch the routing service has
// no name for (usually the last few metres into a car park). This is the
// hazard check's own label: it expects `road` to always be text, and it looks
// for exactly this value to leave such stretches out of its descriptions.
export const UNNAMED_ROAD = '(unnamed road)';

// Thrown when the problem is something the person entering the trip can fix
// (an address that cannot be found, a malformed time). The web server shows
// these messages to the user; other errors are reported as a service problem.
// `code` is one of the error names in the front end's contract (docs/API.md
// on the front-end branch, section 4):
//   empty_query         a blank start or destination
//   location_not_found  the place could not be found
//   bad_request         anything else wrong with the request (the default)
export class UserInputError extends Error {
  constructor(message, code = 'bad_request') {
    super(message);
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Time helpers
// ---------------------------------------------------------------------------

// Reads the UTC offset (in minutes) off the end of an ISO 8601 string such as
// "2026-11-26T07:15:00-08:00". We keep the caller's offset so every time in
// the output is written in the same local time they gave us, as in the sample.
// Throws when there is no offset, because a time without one is ambiguous.
export function parseOffsetMinutes(isoString) {
  const match = /(Z|[+-]\d{2}:\d{2})$/.exec(isoString);
  if (!match) {
    throw new UserInputError(
      `depart_at "${isoString}" has no UTC offset. Use a form like 2026-11-26T07:15:00-08:00.`
    );
  }
  if (match[1] === 'Z') return 0;
  const sign = match[1][0] === '-' ? -1 : 1;
  const [hours, minutes] = match[1].slice(1).split(':').map(Number);
  return sign * (hours * 60 + minutes);
}

// Formats an instant (milliseconds since the epoch) as ISO 8601 with a fixed
// offset, rounded to the whole second: "2026-11-26T07:35:00-08:00".
export function formatWithOffset(epochMs, offsetMinutes) {
  const rounded = Math.round(epochMs / 1000) * 1000;
  // Shift the instant by the offset, then read the "UTC" fields of the result:
  // they are the local wall-clock fields for that offset.
  const shifted = new Date(rounded + offsetMinutes * 60_000);
  const pad = (n) => String(n).padStart(2, '0');
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  return (
    `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}` +
    `T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

// The current time written with this machine's local offset. Used as the
// default departure time when the caller does not give one.
export function nowWithLocalOffset(now = new Date()) {
  return formatWithOffset(now.getTime(), -now.getTimezoneOffset());
}

// UTC offset, in minutes, of a time zone at a given instant (Pacific Standard
// Time is -480, Pacific Daylight Time is -420).
export function zoneOffsetMinutes(at, timeZone = REGION_TIME_ZONE) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(at)
    .find((part) => part.type === 'timeZoneName')?.value ?? 'GMT';
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  if (!match) return 0; // the zone is at UTC
  return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
}

// An instant (a Date) written as ISO 8601 in the region's time zone.
export function toRegionIso(at) {
  return formatWithOffset(at.getTime(), zoneOffsetMinutes(at));
}

// The instant of a wall-clock time in the region, e.g. ("2026-12-13", 12, 0)
// is noon in Southern California on that date.
function regionWallClock(date, hour, minute) {
  const pad = (n) => String(n).padStart(2, '0');
  const asIfUtc = new Date(`${date}T${pad(hour)}:${pad(minute)}:00Z`);
  // Shift by the zone's offset; take the offset again at the result so the
  // answer is right on the two days a year the clocks change.
  const firstGuess = new Date(asIfUtc.getTime() - zoneOffsetMinutes(asIfUtc) * 60_000);
  return new Date(asIfUtc.getTime() - zoneOffsetMinutes(firstGuess) * 60_000);
}

// The region's calendar date (YYYY-MM-DD) a number of days after `at`.
function regionDatePlusDays(at, days) {
  const today = toRegionIso(at).slice(0, 10);
  const shifted = new Date(`${today}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

// Turns the front end's `depart` value into one exact start time (ISO 8601
// with offset, region time). The four choices on the trip screen:
//
//   "now"          the current time
//   "later_today"  halfway between now and midnight tonight
//                  (12:20 pm -> 6:10 pm; 9:00 pm -> 10:30 pm)
//   "tomorrow"     noon tomorrow
//   an ISO time    the time the user picked, used as given
//
// `now` is passed in so tests can fix the clock.
export function resolveDeparture(depart, now = new Date()) {
  if (depart === 'now') return toRegionIso(now);

  if (depart === 'later_today') {
    const midnightTonight = regionWallClock(regionDatePlusDays(now, 1), 0, 0);
    const halfway = now.getTime() + (midnightTonight.getTime() - now.getTime()) / 2;
    // Drop any odd seconds: a start time is given to the minute. In the last
    // minute of the day that would land before now, so never go earlier.
    const toTheMinute = Math.floor(halfway / 60_000) * 60_000;
    return toRegionIso(new Date(Math.max(toTheMinute, now.getTime())));
  }

  if (depart === 'tomorrow') {
    return toRegionIso(regionWallClock(regionDatePlusDays(now, 1), 12, 0));
  }

  if (typeof depart !== 'string' || depart === '') {
    throw new UserInputError('"depart" is missing. Use "now", "later_today", "tomorrow" or an exact time such as 2026-12-13T08:30:00-08:00.');
  }
  // An exact time must be a real ISO 8601 time that states its UTC offset.
  const hasOffset = /(Z|[+-]\d{2}:?\d{2})$/.test(depart);
  if (!hasOffset || Number.isNaN(Date.parse(depart))) {
    throw new UserInputError(`depart "${depart}" is not "now", "later_today", "tomorrow" or an exact time with an offset, such as 2026-12-13T08:30:00-08:00.`);
  }
  return depart;
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

// Great-circle distance in metres between two [longitude, latitude] points.
// Only used to share a step's travel time out between its points, so the
// simple spherical formula is accurate enough.
export function haversineMeters([lon1, lat1], [lon2, lat2]) {
  const R = 6_371_000;
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Decodes an "encoded polyline" string into [longitude, latitude] pairs.
// Valhalla sends its route line this way, with six decimal places
// (precision 1e6). Each number is stored as a difference from the previous
// one, in 5-bit chunks offset by 63 so they are printable characters.
export function decodePolyline(encoded, precision = 1e6) {
  const coords = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  // Reads one signed number starting at `index`.
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte;
    do {
      if (index >= encoded.length) {
        throw new Error('Route line from the routing service is cut short and cannot be decoded.');
      }
      byte = encoded.charCodeAt(index++) - 63;
      result += (byte & 0x1f) * 2 ** shift; // multiply, not <<, to stay safe past 32 bits
      shift += 5;
    } while (byte >= 0x20);
    return result % 2 === 1 ? -(result + 1) / 2 : result / 2;
  };
  while (index < encoded.length) {
    lat += next();
    lon += next();
    coords.push([lon / precision, lat / precision]);
  }
  return coords;
}

// ---------------------------------------------------------------------------
// Converting each provider's response to the common shape
//
//   { coords: [[lon, lat], ...],
//     steps:  [{ first, last, duration, road }] }
//
// `first` and `last` are indexes into coords; `duration` is seconds; `road`
// is a display name or null.
// ---------------------------------------------------------------------------

// openrouteservice: GeoJSON FeatureCollection; steps are grouped in segments
// and use "-" for a stretch with no name.
export function normalizeOrs(body) {
  const feature = body?.features?.[0];
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length === 0) {
    throw new Error('openrouteservice response has no route geometry (features[0].geometry.coordinates).');
  }
  const segments = feature.properties?.segments;
  if (!Array.isArray(segments)) {
    throw new Error('openrouteservice response has no step list (features[0].properties.segments).');
  }
  const steps = segments.flatMap((segment) =>
    (segment.steps ?? []).map((step) => ({
      first: step.way_points[0],
      last: step.way_points[1],
      duration: step.duration,
      road: step.name && step.name !== '-' ? step.name : null,
    }))
  );
  return { coords, steps };
}

// Valhalla: trip.legs[], each with an encoded route line ("shape") and a list
// of maneuvers. A maneuver can carry several names for the same road (a route
// number and a local name); we keep them all, joined with " / ", because
// either may be the one a closure notice uses.
export function normalizeValhalla(body) {
  const legs = body?.trip?.legs;
  if (!Array.isArray(legs) || legs.length === 0) {
    throw new Error('Valhalla response has no route (trip.legs).');
  }
  const coords = [];
  const steps = [];
  for (const leg of legs) {
    // Shape indexes restart at 0 in each leg, so shift them by the number of
    // points already collected from earlier legs.
    const offset = coords.length;
    coords.push(...decodePolyline(leg.shape));
    for (const m of leg.maneuvers ?? []) {
      steps.push({
        first: offset + m.begin_shape_index,
        last: offset + m.end_shape_index,
        duration: m.time,
        road: m.street_names?.length ? m.street_names.join(' / ') : null,
      });
    }
  }
  if (coords.length === 0) {
    throw new Error('Valhalla response has an empty route line (trip.legs[].shape).');
  }
  return { coords, steps };
}

const NORMALIZERS = { ors: normalizeOrs, valhalla: normalizeValhalla };

// ---------------------------------------------------------------------------
// Shaping the output
// ---------------------------------------------------------------------------

// Two outputs are built from one route:
//
//   check route  (buildTripDetails) the team's trip details format, with a
//                every point of the line, each with a time and a road.
//                Read by the hazard check.
//   map route    (buildMapRoute) the full route line as GeoJSON, for drawing.
//                Read by the front end's map.

// Builds the check route (trip details) from a route in the common shape.
//
//   route          { coords, steps } from one of the normalize functions
//   tripId         string to put in trip_id
//   departAt       ISO 8601 string with offset; written back unchanged
//   origin         { name, lat, lon } for the start; written as `origin`
//   destination    { name, lat, lon } for the single stop
//   spacingMeters  keep a path point about this often; 0 keeps every point
//
// Routing services give a duration per step (a stretch along one road), not
// per point. A point's eta is therefore an estimate: the step's time is shared
// out between its points in proportion to distance travelled along the step.
export function buildTripDetails({ route, tripId, departAt, origin = null, destination, spacingMeters = DEFAULT_SPACING_METERS }) {
  const { coords, steps } = route;
  const offsetMinutes = parseOffsetMinutes(departAt);
  const departMs = Date.parse(departAt);
  if (Number.isNaN(departMs)) {
    throw new UserInputError(`depart_at "${departAt}" is not a valid ISO 8601 time.`);
  }

  // Seconds after departure for each point, and the road each point is on.
  const etaSeconds = new Array(coords.length).fill(null);
  const roads = new Array(coords.length).fill(null);

  let elapsed = 0; // seconds from departure to the start of the current step
  for (const step of steps) {
    const { first, last } = step;
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last >= coords.length || first > last) {
      throw new Error(`Routing step covers points [${first}, ${last}], which is outside the route line (0 to ${coords.length - 1}).`);
    }

    // Distance from the step's first point to each later point in the step.
    const along = [0];
    for (let i = first + 1; i <= last; i++) {
      along.push(along[along.length - 1] + haversineMeters(coords[i - 1], coords[i]));
    }
    const stepLength = along[along.length - 1];

    for (let i = first; i <= last; i++) {
      const share = stepLength > 0 ? along[i - first] / stepLength : 0;
      etaSeconds[i] = elapsed + step.duration * share;
      // Zero-length steps (such as the final "Arrive" step) carry no road,
      // so they must not overwrite the road already set for that point.
      // A point shared by two steps takes the road of the step it starts.
      if (last > first) roads[i] = step.road;
    }
    elapsed += step.duration;
  }

  // Every point should have been covered by a step. If one was not, say so
  // instead of emitting a path with missing times.
  const uncovered = etaSeconds.findIndex((s) => s === null);
  if (uncovered !== -1) {
    throw new Error(`Routing steps do not cover route point ${uncovered}.`);
  }

  // Times and roads are worked out for every point on the line first; then
  // the path is thinned. Kept: the first point, a point each time
  // `spacingMeters` has been covered since the last kept point, and always
  // the last point (the destination end).
  const path = [];
  let travelled = 0; // metres along the route so far
  let nextMark = 0;  // distance at which the next point is kept
  coords.forEach(([lon, lat], i) => {
    if (i > 0) travelled += haversineMeters(coords[i - 1], coords[i]);
    const isLast = i === coords.length - 1;
    if (travelled >= nextMark || isLast) {
      path.push({
        lat,
        lon,
        eta: formatWithOffset(departMs + etaSeconds[i] * 1000, offsetMinutes),
        road: roads[i] ?? UNNAMED_ROAD,
      });
      nextMark = travelled + spacingMeters;
    }
  });

  return {
    trip_id: tripId,
    depart_at: departAt,
    // The start, in the same form as a stop. The hazard check has an optional
    // field of this name; the original trip details sample had none.
    ...(origin ? { origin: { name: origin.name, lat: origin.lat, lon: origin.lon } } : {}),
    stops: [
      {
        name: destination.name,
        lat: destination.lat,
        lon: destination.lon,
        arrive_at: path[path.length - 1].eta,
      },
    ],
    path,
  };
}

// Builds the map route, in exactly the form the front end's contract gives
// for a trip's `from`, `to` and `route` (docs/API.md and
// frontend/src/lib/contract.ts on the front-end branch):
//
//   from, to   { label, lat, lng }      note `lng`, where the check route says `lon`
//   route      { geometry, distance_miles, duration_minutes }
//
// `geometry` is a bare GeoJSON LineString holding every point of the line.
// Its coordinates are [longitude, latitude]: LONGITUDE FIRST, the opposite of
// the named lat / lng fields.
export function buildMapRoute({ route, origin, destination }) {
  const { coords, steps } = route;
  let meters = 0;
  for (let i = 1; i < coords.length; i++) meters += haversineMeters(coords[i - 1], coords[i]);
  const seconds = steps.reduce((sum, step) => sum + step.duration, 0);
  const place = ({ name, lat, lon }) => ({ label: name, lat, lng: lon });
  return {
    from: place(origin),
    to: place(destination),
    route: {
      geometry: {
        type: 'LineString',
        coordinates: coords.map(([lon, lat]) => [lon, lat]),
      },
      distance_miles: Math.round((meters / METERS_PER_MILE) * 10) / 10, // one decimal place
      duration_minutes: Math.round(seconds / 60),                        // whole minutes
    },
  };
}

// ---------------------------------------------------------------------------
// Network calls
// ---------------------------------------------------------------------------

// Accepts either "lat,lon" (for example "33.65,-117.74") or address text.
// Returns { name, lat, lon }. Coordinates are used as given, with no network
// call; address text is looked up with the geocoder.
export async function resolvePlace(text, { apiKey, fetchImpl = fetch } = {}) {
  const coordMatch = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lon = Number(coordMatch[2]);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw new UserInputError(`"${text}" is not a valid "lat,lon" pair.`);
    }
    return { name: text.trim(), lat, lon };
  }
  return geocode(text, { apiKey, fetchImpl });
}

// Looks up address text with the HeiGIT geocoder and returns the best match.
// Restricted to the United States, matching the PRD's scope.
export async function geocode(text, { apiKey, fetchImpl = fetch } = {}) {
  requireKey(apiKey, 'address lookup');
  const url = new URL(GEOCODE_URL);
  url.searchParams.set('api_key', apiKey);
  url.searchParams.set('text', text);
  url.searchParams.set('size', '1');
  url.searchParams.set('boundary.country', 'US');

  const response = await fetchImpl(url);
  const body = await readJson(response, 'Address lookup');
  const best = body.features?.[0];
  if (!best) {
    throw new UserInputError(`No location found for "${text}".`, 'location_not_found');
  }
  const [lon, lat] = best.geometry.coordinates; // longitude first
  return { name: best.properties?.label ?? text, lat, lon };
}

// Asks the chosen provider for a route between two places ({ lat, lon } each)
// and returns the parsed response untouched.
export async function fetchDirections(start, end, { provider = 'valhalla', mode = 'driving', apiKey, fetchImpl = fetch } = {}) {
  const modeNames = MODES[mode];
  if (!modeNames) {
    throw new UserInputError(`Unknown mode "${mode}". Use one of: ${Object.keys(MODES).join(', ')}.`);
  }

  if (provider === 'valhalla') {
    const response = await fetchImpl(VALHALLA_ROUTE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
      body: JSON.stringify({
        locations: [
          { lat: start.lat, lon: start.lon },
          { lat: end.lat, lon: end.lon },
        ],
        costing: modeNames.valhalla,
        units: 'kilometers',
      }),
    });
    return readJson(response, 'Valhalla directions');
  }

  if (provider === 'ors') {
    requireKey(apiKey, 'openrouteservice directions');
    const response = await fetchImpl(`${ORS_DIRECTIONS_URL}/${modeNames.ors}/geojson`, {
      method: 'POST',
      headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
      // Longitude first, then latitude.
      body: JSON.stringify({
        coordinates: [
          [start.lon, start.lat],
          [end.lon, end.lat],
        ],
      }),
    });
    return readJson(response, 'openrouteservice directions');
  }

  throw new Error(`Unknown provider "${provider}". Use one of: ${PROVIDERS.join(', ')}.`);
}

// The one call the rest of the app needs: start and destination in, trip
// details out. `from` and `to` are address text or "lat,lon".
// Returns the check route (`trip`), the map route (`mapRoute`), the provider's
// raw response (so a caller can save it as a test fixture) and the resolved
// starting place.
export async function createRoute({
  from,
  to,
  departAt = nowWithLocalOffset(),
  tripId = `trip-${Date.now()}`,
  mode = 'driving',
  provider = 'valhalla',
  spacingMeters = DEFAULT_SPACING_METERS,
  apiKey,
  fetchImpl = fetch,
}) {
  // Check the inputs before spending any requests on them.
  parseOffsetMinutes(departAt);
  const normalize = NORMALIZERS[provider];
  if (!normalize) {
    throw new Error(`Unknown provider "${provider}". Use one of: ${PROVIDERS.join(', ')}.`);
  }

  const start = await resolvePlace(from, { apiKey, fetchImpl });
  const destination = await resolvePlace(to, { apiKey, fetchImpl });
  const raw = await fetchDirections(start, destination, { provider, mode, apiKey, fetchImpl });
  const route = normalize(raw);
  const trip = buildTripDetails({ route, tripId, departAt, origin: start, destination, spacingMeters });
  const mapRoute = buildMapRoute({ route, origin: start, destination });
  // `start` is returned beside the trip (the team format has no field for it)
  // so the page can show which place the start text was matched to.
  return { trip, mapRoute, raw, start };
}

// ---------------------------------------------------------------------------
// Trip request: the input. Two shapes are accepted.
//
// 1. The front end's shape (front-end PRD, section 14): typed text for the two
//    places and one of the four start-time choices.
//
//   { "from": "Irvine Spectrum Center", "to": "Main Beach, Laguna Beach",
//     "depart": "now" | "later_today" | "tomorrow" | "<ISO time with offset>",
//     "lang": "es" }                                   (lang is not used here)
//
// 2. The fuller shape (trip_request_format.txt), for a caller that already
//    has coordinates or wants to set the trip id:
//
//   { "trip_id":   "demo-thanksgiving",                (optional)
//     "depart_at": "2026-11-26T07:15:00-08:00",
//     "start": { "name": "Irvine Spectrum Center, Irvine, CA" },
//     "end":   { "name": "Main Beach, Laguna Beach, CA", "lat": 33.5427, "lon": -117.7854 } }
//
// Trips are always by car. A place with "lat" and "lon" is used as given; a
// place with only a name is looked up.
// ---------------------------------------------------------------------------

// Turns the front end's typed text into a place. Text of the form "lat,lon"
// becomes coordinates; anything else is a name to look up.
function placeFromText(text, field) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new UserInputError(`"${field}" is missing. Enter a place or an address.`, 'empty_query');
  }
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  return match ? { name: text.trim(), lat: Number(match[1]), lon: Number(match[2]) } : { name: text.trim() };
}

// Checks one place ("start" or "end") and returns { name, lat?, lon? }.
function parseRequestPlace(value, field) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new UserInputError(`"${field}" must be an object with a "name", for example {"name": "Main Beach, Laguna Beach, CA"}.`);
  }
  if (typeof value.name !== 'string' || value.name.trim() === '') {
    throw new UserInputError(`"${field}.name" is missing. Give the place a name or address.`, 'empty_query');
  }
  if (value.name.length > 300) {
    throw new UserInputError(`"${field}.name" is too long.`);
  }
  const place = { name: value.name.trim() };

  const hasLat = value.lat !== undefined && value.lat !== null;
  const hasLon = value.lon !== undefined && value.lon !== null;
  if (hasLat !== hasLon) {
    throw new UserInputError(`"${field}" has only one of "lat" and "lon". Give both, or neither to have the name looked up.`);
  }
  if (hasLat) {
    const ok = Number.isFinite(value.lat) && Number.isFinite(value.lon) && Math.abs(value.lat) <= 90 && Math.abs(value.lon) <= 180;
    if (!ok) {
      throw new UserInputError(`"${field}" has an invalid "lat" or "lon". They must be numbers, with lat between -90 and 90 and lon between -180 and 180.`);
    }
    place.lat = value.lat;
    place.lon = value.lon;
  }
  return place;
}

// Checks a trip request in either shape and returns its parts under the names
// the rest of this file uses. Throws a UserInputError that says which field
// is wrong. `now` is passed in so tests can fix the clock.
export function parseTripRequest(request, now = new Date()) {
  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    throw new UserInputError('The trip request must be a JSON object with "from", "to" and "depart".');
  }

  // Shape 1: the front end's { from, to, depart }.
  if (request.from !== undefined || request.to !== undefined) {
    return {
      tripId: undefined,
      departAt: resolveDeparture(request.depart, now),
      start: parseRequestPlace(placeFromText(request.from, 'from'), 'from'),
      end: parseRequestPlace(placeFromText(request.to, 'to'), 'to'),
    };
  }

  // Shape 2: { start, end, depart_at, trip_id? }.
  const start = parseRequestPlace(request.start, 'start');
  const end = parseRequestPlace(request.end, 'end');

  if (typeof request.depart_at !== 'string' || request.depart_at === '') {
    throw new UserInputError('"depart_at" is missing. Give the start time with an offset, for example 2026-11-26T07:15:00-08:00.');
  }
  parseOffsetMinutes(request.depart_at);
  if (Number.isNaN(Date.parse(request.depart_at))) {
    throw new UserInputError(`depart_at "${request.depart_at}" is not a valid ISO 8601 time.`);
  }

  let tripId;
  if (request.trip_id !== undefined && request.trip_id !== null) {
    if (typeof request.trip_id !== 'string' || request.trip_id.trim() === '' || request.trip_id.length > 100) {
      throw new UserInputError('"trip_id" must be a short piece of text.');
    }
    tripId = request.trip_id.trim();
  }
  return { tripId, departAt: request.depart_at, start, end };
}

// Start, end and start time in (as a trip request), trip details out.
// Returns the same four things as createRoute.
// `now` is the current time; it is passed in so tests can fix the clock.
export async function createRouteFromRequest(request, { provider = 'valhalla', spacingMeters = DEFAULT_SPACING_METERS, now = new Date(), apiKey, fetchImpl = fetch } = {}) {
  const { tripId = `trip-${now.getTime()}`, departAt, start: startIn, end: endIn } = parseTripRequest(request, now);
  const normalize = NORMALIZERS[provider];
  if (!normalize) {
    throw new Error(`Unknown provider "${provider}". Use one of: ${PROVIDERS.join(', ')}.`);
  }

  // Coordinates given: use them. Name only: look it up (the result carries
  // the lookup's own label, so a wrong match is visible in the output).
  const resolve = (place) => (place.lat !== undefined ? place : geocode(place.name, { apiKey, fetchImpl }));
  const start = await resolve(startIn);
  const destination = await resolve(endIn);

  const raw = await fetchDirections(start, destination, { provider, mode: 'driving', apiKey, fetchImpl });
  const route = normalize(raw);
  const trip = buildTripDetails({ route, tripId, departAt, origin: start, destination, spacingMeters });
  const mapRoute = buildMapRoute({ route, origin: start, destination });
  return { trip, mapRoute, raw, start };
}

// ---------------------------------------------------------------------------
// Small shared helpers
// ---------------------------------------------------------------------------

function requireKey(apiKey, purpose) {
  if (!apiKey) {
    throw new Error(`Missing key for ${purpose}. Set ORS_API_KEY in the server environment (.env).`);
  }
}

// Parses a response body as JSON and turns an error status into an Error that
// names the service and carries its own message.
async function readJson(response, label) {
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`${label} returned non-JSON (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const detail = body?.error?.message ?? body?.error ?? text.slice(0, 200);
    throw new Error(`${label} failed (HTTP ${response.status}): ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  }
  return body;
}
