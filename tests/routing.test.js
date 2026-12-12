// Tests for the route builder.
//
// Two kinds of input are used:
//   - Small hand-written routes, where every expected time can be worked out
//     by hand. These are NOT recorded responses.
//   - Two real responses recorded on 2026-12-12 with `--save-raw` for
//     Irvine Spectrum Center -> Main Beach, Laguna Beach (tests/fixtures/).
//     They check that the code reads what the services actually send.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildMapRoute,
  buildTripDetails,
  createRoute,
  createRouteFromRequest,
  decodePolyline,
  formatWithOffset,
  normalizeOrs,
  normalizeValhalla,
  parseOffsetMinutes,
  parseTripRequest,
  resolveDeparture,
  resolvePlace,
  UNNAMED_ROAD,
} from '../server/services/routing.js';

// Recorded responses, named explicitly (never picked by pattern).
const ORS_FIXTURE = new URL('./fixtures/ors_directions_irvine_laguna_2026-12-12.json', import.meta.url);
const VALHALLA_FIXTURE = new URL('./fixtures/valhalla_route_irvine_laguna_2026-12-12.json', import.meta.url);
const readFixture = (url) => JSON.parse(readFileSync(url, 'utf8'));

const DEPART = '2026-11-26T07:15:00-08:00';
const destination = { name: 'Main Beach, Laguna Beach', lat: 33.63, lon: -117.75 };

// Hand-written route in the common shape. Four points: the first three are
// evenly spaced going south on one road (one step, 120 seconds); the last
// goes west on a second road (60 seconds); then a zero-length arrival step.
function sampleRoute() {
  return {
    coords: [
      [-117.74, 33.65],
      [-117.74, 33.64],
      [-117.74, 33.63],
      [-117.75, 33.63],
    ],
    steps: [
      { first: 0, last: 2, duration: 120, road: 'First Road' },
      { first: 2, last: 3, duration: 60, road: 'Second Road' },
      { first: 3, last: 3, duration: 0, road: null },
    ],
  };
}

// The same route as openrouteservice would send it.
function sampleOrsResponse() {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: sampleRoute().coords },
        properties: {
          summary: { distance: 3150, duration: 180 },
          segments: [
            {
              distance: 3150,
              duration: 180,
              steps: [
                { distance: 2224, duration: 120, type: 11, instruction: 'Head south on First Road', name: 'First Road', way_points: [0, 2] },
                { distance: 926, duration: 60, type: 1, instruction: 'Turn right onto Second Road', name: 'Second Road', way_points: [2, 3] },
                { distance: 0, duration: 0, type: 10, instruction: 'Arrive at your destination', name: '-', way_points: [3, 3] },
              ],
            },
          ],
        },
      },
    ],
  };
}

// --- Time helpers -----------------------------------------------------------

test('parseOffsetMinutes reads the offset and rejects a time without one', () => {
  assert.equal(parseOffsetMinutes('2026-11-26T07:15:00-08:00'), -480);
  assert.equal(parseOffsetMinutes('2026-11-26T07:15:00+05:30'), 330);
  assert.equal(parseOffsetMinutes('2026-11-26T15:15:00Z'), 0);
  assert.throws(() => parseOffsetMinutes('2026-11-26T07:15:00'), /no UTC offset/);
});

test('formatWithOffset writes local time for the given offset, crossing midnight', () => {
  const ms = Date.parse('2026-11-27T07:30:00Z');
  assert.equal(formatWithOffset(ms, -480), '2026-11-26T23:30:00-08:00');
  assert.equal(formatWithOffset(ms, 0), '2026-11-27T07:30:00+00:00');
});

// --- Route line decoding ----------------------------------------------------

test('decodePolyline decodes the published reference example', () => {
  // Reference string from the encoded polyline algorithm's documentation
  // (five decimal places): (38.5, -120.2), (40.7, -120.95), (43.252, -126.453).
  assert.deepEqual(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 1e5), [
    [-120.2, 38.5],
    [-120.95, 40.7],
    [-126.453, 43.252],
  ]);
  assert.throws(() => decodePolyline('_p~iF~ps|U_'), /cut short/);
});

// --- Shaping the output -----------------------------------------------------

test('buildTripDetails produces the fields of the check route', () => {
  const trip = buildTripDetails({
    route: sampleRoute(),
    tripId: 'demo-thanksgiving',
    departAt: DEPART,
    destination,
  });

  assert.deepEqual(Object.keys(trip), ['trip_id', 'depart_at', 'stops', 'path']);
  assert.deepEqual(Object.keys(trip.stops[0]), ['name', 'lat', 'lon', 'arrive_at']);
  assert.deepEqual(Object.keys(trip.path[0]), ['lat', 'lon', 'eta', 'road']);

  assert.equal(trip.trip_id, 'demo-thanksgiving');
  assert.equal(trip.depart_at, DEPART);
  assert.deepEqual(trip.stops, [
    {
      name: 'Main Beach, Laguna Beach',
      lat: 33.63,
      lon: -117.75,
      arrive_at: '2026-11-26T07:18:00-08:00',
    },
  ]);
});

test('with spacing 0 the path has one entry per route point, with interpolated times and road names', () => {
  const trip = buildTripDetails({ route: sampleRoute(), tripId: 't', departAt: DEPART, destination, spacingMeters: 0 });

  assert.deepEqual(trip.path, [
    // Starts at the departure time.
    { lat: 33.65, lon: -117.74, eta: '2026-11-26T07:15:00-08:00', road: 'First Road' },
    // Halfway along a 120-second step.
    { lat: 33.64, lon: -117.74, eta: '2026-11-26T07:16:00-08:00', road: 'First Road' },
    // Shared by both steps: takes the road it starts.
    { lat: 33.63, lon: -117.74, eta: '2026-11-26T07:17:00-08:00', road: 'Second Road' },
    // Last point keeps its road; the zero-length arrival step must not blank it.
    { lat: 33.63, lon: -117.75, eta: '2026-11-26T07:18:00-08:00', road: 'Second Road' },
  ]);
});

test('buildTripDetails rejects steps that point outside the route line or leave a gap', () => {
  const outside = sampleRoute();
  outside.steps[1].last = 9;
  assert.throws(() => buildTripDetails({ route: outside, tripId: 't', departAt: DEPART, destination }), /outside the route line/);

  const gap = sampleRoute();
  gap.steps = [gap.steps[0]]; // point 3 is no longer covered
  assert.throws(() => buildTripDetails({ route: gap, tripId: 't', departAt: DEPART, destination }), /do not cover route point 3/);
});

// --- The two outputs: check route (thinned) and map route (full line) --------

// A straight road going north with a point every 0.001 degrees of latitude
// (about 111 metres), 101 points and 11.1 km in all, driven in 1,000 seconds.
function longStraightRoute() {
  const coords = Array.from({ length: 101 }, (_, i) => [-117.7, 33.5 + i * 0.001]);
  return { coords, steps: [{ first: 0, last: 100, duration: 1000, road: 'Long Road' }] };
}

test('by default the check route keeps every point of the line', () => {
  const trip = buildTripDetails({ route: longStraightRoute(), tripId: 't', departAt: DEPART, destination });
  assert.equal(trip.path.length, 101);
});

test('with spacing 1500 the check route keeps the first point, one about every 1.5 km, and the last', () => {
  const trip = buildTripDetails({ route: longStraightRoute(), tripId: 't', departAt: DEPART, destination, spacingMeters: 1500 });

  // 11.1 km at 1.5 km spacing: points at 0, 1.56, 3.11, ... 10.9 km, plus the end.
  assert.equal(trip.path.length, 9);
  assert.deepEqual([trip.path[0].lat, trip.path.at(-1).lat], [33.5, 33.6]);
  // 1.5 km needs 14 steps of 111 m (13 steps is 1,446 m, just short).
  assert.equal(trip.path[1].lat, 33.514);
  // Each kept point still carries its own time and road. Point 14 of 100 is
  // 14% of the way along a 1,000-second step: 140 seconds after 07:15:00.
  assert.equal(trip.path[1].eta, '2026-11-26T07:17:20-08:00');
  assert.equal(trip.path[1].road, 'Long Road');
  // The stop still arrives when the full route ends.
  assert.equal(trip.stops[0].arrive_at, '2026-11-26T07:31:40-08:00');
});

test('map route is the full line as GeoJSON, longitude first, with both labels', () => {
  const route = sampleRoute();
  const mapRoute = buildMapRoute({ route, origin: { name: 'Start place', lat: 33.65, lon: -117.74 }, destination });

  // The shape of the front end's contract: from, to, route.
  assert.deepEqual(Object.keys(mapRoute), ['from', 'to', 'route']);
  assert.deepEqual(mapRoute.from, { label: 'Start place', lat: 33.65, lng: -117.74 });
  assert.deepEqual(mapRoute.to, { label: 'Main Beach, Laguna Beach', lat: 33.63, lng: -117.75 });
  assert.deepEqual(Object.keys(mapRoute.route), ['geometry', 'distance_miles', 'duration_minutes']);
  assert.deepEqual(Object.keys(mapRoute.route.geometry), ['type', 'coordinates']); // a bare line, no Feature envelope
  assert.equal(mapRoute.route.geometry.type, 'LineString');
  // Two legs of 0.01 degrees of latitude (1.112 km each) and one of 0.01
  // degrees of longitude at latitude 33.63 (0.926 km): 3.15 km, 1.96 miles.
  assert.equal(mapRoute.route.distance_miles, 2);
  // The sample route's steps take 180 seconds.
  assert.equal(mapRoute.route.duration_minutes, 3);
  // Every point of the line, each as [longitude, latitude].
  assert.deepEqual(mapRoute.route.geometry.coordinates, [
    [-117.74, 33.65],
    [-117.74, 33.64],
    [-117.74, 33.63],
    [-117.75, 33.63],
  ]);
});

test('check route writes "(unnamed road)" where the routing service has no name', () => {
  const route = sampleRoute();
  route.steps[1].road = null; // the second stretch has no name
  const trip = buildTripDetails({ route, tripId: 't', departAt: DEPART, destination, spacingMeters: 0 });

  assert.equal(UNNAMED_ROAD, '(unnamed road)'); // the hazard check matches this exact text
  assert.deepEqual(trip.path.map((p) => p.road), ['First Road', 'First Road', '(unnamed road)', '(unnamed road)']);
  // `road` is always text, never null.
  assert.ok(trip.path.every((p) => typeof p.road === 'string' && p.road !== ''));
});

// --- Converting provider responses -----------------------------------------

test('normalizeOrs reads steps and turns the "-" placeholder into null', () => {
  assert.deepEqual(normalizeOrs(sampleOrsResponse()), sampleRoute());
  assert.throws(() => normalizeOrs({ features: [] }), /no route geometry/);
});

test('normalizeValhalla joins a road\'s names and offsets later legs', () => {
  // Two legs of two points each; shapes are encoded at six decimal places.
  // "_ibE_ibE_ibE_ibE" decodes to (0.1, 0.1) then (0.2, 0.2).
  const body = {
    trip: {
      legs: [
        { shape: '_ibE_ibE_ibE_ibE', maneuvers: [{ begin_shape_index: 0, end_shape_index: 1, time: 10, street_names: ['CA 1', 'Coast Highway'] }] },
        { shape: '_ibE_ibE_ibE_ibE', maneuvers: [{ begin_shape_index: 0, end_shape_index: 1, time: 20 }] },
      ],
    },
  };
  const route = normalizeValhalla(body);
  assert.equal(route.coords.length, 4);
  assert.deepEqual(route.coords[1], [0.2, 0.2]);
  assert.deepEqual(route.steps, [
    { first: 0, last: 1, duration: 10, road: 'CA 1 / Coast Highway' },
    { first: 2, last: 3, duration: 20, road: null },
  ]);
  assert.throws(() => normalizeValhalla({ trip: { legs: [] } }), /no route/);
});

// --- Recorded live responses ------------------------------------------------

// Checks that hold for any real route: every point has a time, times never go
// backwards, the trip starts at depart_at and ends at the stop's arrive_at.
function assertSoundTrip(trip, expectedPoints) {
  assert.equal(trip.path.length, expectedPoints);
  assert.equal(trip.path[0].eta, DEPART);
  assert.equal(trip.path.at(-1).eta, trip.stops[0].arrive_at);
  for (let i = 1; i < trip.path.length; i++) {
    assert.ok(trip.path[i].eta >= trip.path[i - 1].eta, `eta goes backwards at point ${i}`);
  }
}

test('recorded Valhalla response: sound trip with freeway and state route names', () => {
  const raw = readFixture(VALHALLA_FIXTURE);
  const route = normalizeValhalla(raw);
  const trip = buildTripDetails({ route, tripId: 't', departAt: DEPART, destination, spacingMeters: 0 });

  assertSoundTrip(trip, route.coords.length);
  // Arrival = departure + the service's own total time (within a second of rounding).
  const tookSeconds = (Date.parse(trip.stops[0].arrive_at) - Date.parse(DEPART)) / 1000;
  assert.ok(Math.abs(tookSeconds - raw.trip.summary.time) <= 1);

  const roads = new Set(trip.path.map((p) => p.road));
  assert.ok(roads.has('I 405 North / San Diego Freeway'));
  assert.ok(roads.has('CA 133'));
  // Only the last few metres to the door are unnamed.
  const unnamed = trip.path.filter((p) => p.road === UNNAMED_ROAD).length;
  assert.ok(unnamed / trip.path.length < 0.05, `${unnamed} of ${trip.path.length} points unnamed`);
});

test('recorded Valhalla response: a 1.5 km check route, and a map route with every point', () => {
  const route = normalizeValhalla(readFixture(VALHALLA_FIXTURE));
  const origin = { name: 'Irvine Spectrum', lat: 33.656466, lon: -117.749109 };
  // By default the check route has every point, the same as the map line.
  assert.equal(buildTripDetails({ route, tripId: 't', departAt: DEPART, destination }).path.length, route.coords.length);
  const trip = buildTripDetails({ route, tripId: 't', departAt: DEPART, destination, spacingMeters: 1500 });
  const mapRoute = buildMapRoute({ route, origin, destination });

  // A 16.2 km drive: about a dozen check points instead of several hundred.
  assert.ok(trip.path.length >= 10 && trip.path.length <= 14, `${trip.path.length} check points`);
  assertSoundTrip(trip, trip.path.length);
  // Neighbouring check points are at least 1.5 km apart in a straight line
  // only where the road is straight, so test the other side: never more than
  // 2 km apart (1.5 km plus the longest gap between two points on the line).
  for (let i = 1; i < trip.path.length; i++) {
    const a = trip.path[i - 1];
    const b = trip.path[i];
    const km = Math.hypot((b.lat - a.lat) * 111.2, (b.lon - a.lon) * 111.2 * Math.cos((a.lat * Math.PI) / 180));
    assert.ok(km <= 2, `points ${i - 1} and ${i} are ${km.toFixed(2)} km apart`);
  }
  // The check route's ends are the map route's ends.
  // The recorded drive is 16.2 km (10.1 miles) and about 15 minutes.
  assert.ok(Math.abs(mapRoute.route.distance_miles - 10.1) <= 0.2, `${mapRoute.route.distance_miles} miles`);
  assert.equal(mapRoute.route.duration_minutes, 15);
  const line = mapRoute.route.geometry.coordinates;
  assert.equal(line.length, route.coords.length);
  assert.deepEqual([trip.path[0].lon, trip.path[0].lat], line[0]);
  assert.deepEqual([trip.path.at(-1).lon, trip.path.at(-1).lat], line.at(-1));
});

test('recorded openrouteservice response: sound trip, but most points unnamed', () => {
  const raw = readFixture(ORS_FIXTURE);
  const route = normalizeOrs(raw);
  const trip = buildTripDetails({ route, tripId: 't', departAt: DEPART, destination, spacingMeters: 0 });

  assertSoundTrip(trip, route.coords.length);
  const tookSeconds = (Date.parse(trip.stops[0].arrive_at) - Date.parse(DEPART)) / 1000;
  assert.ok(Math.abs(tookSeconds - raw.features[0].properties.summary.duration) <= 1);

  // Documents why openrouteservice is not the default: the freeway and canyon
  // stretch comes back without a name.
  const unnamed = trip.path.filter((p) => p.road === UNNAMED_ROAD).length;
  assert.ok(unnamed / trip.path.length > 0.5);
});

// --- Network functions, with a stand-in for fetch ---------------------------

test('resolvePlace uses "lat,lon" as given without a network call', async () => {
  const place = await resolvePlace('33.65, -117.74', {
    fetchImpl: () => { throw new Error('should not be called'); },
  });
  assert.deepEqual(place, { name: '33.65, -117.74', lat: 33.65, lon: -117.74 });
});

// Answers the geocoder, then whichever directions provider is asked.
function fakeFetch(calls, directionsBody) {
  return async (url, options) => {
    const href = String(url);
    calls.push({ url: href, options });
    if (href.includes('/pelias/v1/search')) {
      const isStart = href.includes('Irvine');
      return jsonResponse({
        features: [
          {
            geometry: { coordinates: isStart ? [-117.74, 33.65] : [-117.75, 33.63] },
            properties: { label: isStart ? 'Irvine, CA, USA' : 'Main Beach, Laguna Beach, CA, USA' },
          },
        ],
      });
    }
    return jsonResponse(directionsBody);
  };
}

test('createRoute (default provider) geocodes both ends and asks Valhalla without sending the key', async () => {
  const calls = [];
  const { trip } = await createRoute({
    from: 'Irvine, CA',
    to: 'Main Beach, Laguna Beach',
    departAt: DEPART,
    tripId: 'demo',
    apiKey: 'test-key',
    fetchImpl: fakeFetch(calls, readFixture(VALHALLA_FIXTURE)),
  });

  assert.equal(calls.length, 3);
  const directions = calls[2];
  assert.equal(directions.url, 'https://valhalla1.openstreetmap.de/route');
  assert.deepEqual(JSON.parse(directions.options.body), {
    locations: [{ lat: 33.65, lon: -117.74 }, { lat: 33.63, lon: -117.75 }],
    costing: 'auto',
    units: 'kilometers',
  });
  // The address lookup key must not travel to the other service.
  assert.ok(!JSON.stringify(directions).includes('test-key'));
  assert.ok(directions.options.headers['User-Agent']);
  assert.equal(trip.stops[0].name, 'Main Beach, Laguna Beach, CA, USA');
});

test('createRoute with provider "ors" sends longitude first and the key in the header', async () => {
  const calls = [];
  const { trip } = await createRoute({
    from: 'Irvine, CA',
    to: 'Main Beach, Laguna Beach',
    departAt: DEPART,
    provider: 'ors',
    mode: 'walking',
    apiKey: 'test-key',
    fetchImpl: fakeFetch(calls, sampleOrsResponse()),
  });

  const directions = calls[2];
  assert.equal(directions.url, 'https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson');
  assert.equal(directions.options.headers.Authorization, 'test-key');
  assert.deepEqual(JSON.parse(directions.options.body), {
    coordinates: [[-117.74, 33.65], [-117.75, 33.63]],
  });
  assert.equal(trip.path.length, 4);
});

test('createRoute reports bad inputs and failed requests clearly', async () => {
  // Address text needs the lookup key.
  await assert.rejects(
    createRoute({ from: 'Irvine, CA', to: '33.63,-117.75', departAt: DEPART }),
    /Missing key for address lookup/
  );
  await assert.rejects(
    createRoute({ from: '33.65,-117.74', to: '33.63,-117.75', departAt: DEPART, provider: 'nope' }),
    /Unknown provider "nope"/
  );
  await assert.rejects(
    createRoute({ from: '33.65,-117.74', to: '33.63,-117.75', departAt: DEPART, mode: 'flying' }),
    /Unknown mode "flying"/
  );
  // Valhalla's error body carries its message in "error".
  await assert.rejects(
    createRoute({
      from: '33.65,-117.74',
      to: '33.63,-117.75',
      departAt: DEPART,
      fetchImpl: async () => jsonResponse({ error_code: 171, error: 'No suitable edges near location', status_code: 400 }, 400),
    }),
    /Valhalla directions failed \(HTTP 400\): No suitable edges near location/
  );
});

// --- Trip request (the input format) ----------------------------------------

// The example in trip_request_format.txt, which the front end will send.
const SAMPLE_REQUEST = new URL('../trip_request_format.txt', import.meta.url);

test('parseTripRequest accepts the documented example', () => {
  assert.deepEqual(parseTripRequest(readFixture(SAMPLE_REQUEST)), {
    tripId: 'demo-thanksgiving',
    departAt: '2026-11-26T07:15:00-08:00',
    start: { name: 'Irvine Spectrum Center, Irvine, CA' },
    end: { name: 'Main Beach, Laguna Beach, CA', lat: 33.5427, lon: -117.7854 },
  });
});

test('parseTripRequest says which field is wrong', () => {
  const good = readFixture(SAMPLE_REQUEST);
  const bad = (change) => () => parseTripRequest({ ...good, ...change });

  assert.throws(() => parseTripRequest('not an object'), /must be a JSON object/);
  assert.throws(bad({ start: undefined }), /"start" must be an object/);
  assert.throws(bad({ start: 'Irvine' }), /"start" must be an object/);
  assert.throws(bad({ end: { lat: 33.5, lon: -117.7 } }), /"end.name" is missing/);
  assert.throws(bad({ end: { name: 'x', lat: 33.5 } }), /only one of "lat" and "lon"/);
  assert.throws(bad({ end: { name: 'x', lat: '33.5', lon: -117.7 } }), /invalid "lat" or "lon"/);
  assert.throws(bad({ end: { name: 'x', lat: 133.5, lon: -117.7 } }), /invalid "lat" or "lon"/);
  assert.throws(bad({ depart_at: undefined }), /"depart_at" is missing/);
  assert.throws(bad({ depart_at: '2026-11-26T07:15:00' }), /no UTC offset/);
  assert.throws(bad({ depart_at: 'tomorrow-08:00' }), /not a valid ISO 8601 time/);
  assert.throws(bad({ trip_id: 42 }), /"trip_id" must be/);
  // trip_id is optional.
  assert.equal(parseTripRequest({ ...good, trip_id: undefined }).tripId, undefined);
});

// --- The front end's request: { from, to, depart } ---------------------------

// A fixed clock: 12:20 pm on December 12, 2026, Southern California time.
const NOON_ISH = new Date('2026-12-12T12:20:00-08:00');

test('depart "now" is the current time, written in Southern California time', () => {
  assert.equal(resolveDeparture('now', NOON_ISH), '2026-12-12T12:20:00-08:00');
  // The same instant given in UTC still comes out in region time.
  assert.equal(resolveDeparture('now', new Date('2026-12-12T20:20:00Z')), '2026-12-12T12:20:00-08:00');
  // Summer: Pacific Daylight Time.
  assert.equal(resolveDeparture('now', new Date('2026-07-04T15:00:00-07:00')), '2026-07-04T15:00:00-07:00');
});

test('depart "later_today" is halfway between now and midnight tonight', () => {
  // 12:20 pm: 11 h 40 min to midnight, half is 5 h 50 min -> 6:10 pm.
  assert.equal(resolveDeparture('later_today', NOON_ISH), '2026-12-12T18:10:00-08:00');
  // 9:00 pm: 3 h to midnight, half is 1 h 30 min -> 10:30 pm.
  assert.equal(resolveDeparture('later_today', new Date('2026-12-12T21:00:00-08:00')), '2026-12-12T22:30:00-08:00');
  // Just after midnight: about noon.
  assert.equal(resolveDeparture('later_today', new Date('2026-12-12T00:01:00-08:00')), '2026-12-12T12:00:00-08:00');
  // In the last minute of the day it is never earlier than now.
  assert.equal(resolveDeparture('later_today', new Date('2026-12-12T23:59:30-08:00')), '2026-12-12T23:59:30-08:00');
});

test('depart "tomorrow" is noon tomorrow, including across a clock change', () => {
  assert.equal(resolveDeparture('tomorrow', NOON_ISH), '2026-12-13T12:00:00-08:00');
  assert.equal(resolveDeparture('tomorrow', new Date('2026-12-12T23:50:00-08:00')), '2026-12-13T12:00:00-08:00');
  // Clocks go forward on March 8, 2026 and back on November 1, 2026.
  assert.equal(resolveDeparture('tomorrow', new Date('2026-03-07T20:00:00-08:00')), '2026-03-08T12:00:00-07:00');
  assert.equal(resolveDeparture('tomorrow', new Date('2026-10-31T20:00:00-07:00')), '2026-11-01T12:00:00-08:00');
});

test('a picked time is used exactly as given; anything else is refused', () => {
  assert.equal(resolveDeparture('2026-12-13T08:30:00-08:00', NOON_ISH), '2026-12-13T08:30:00-08:00');
  assert.throws(() => resolveDeparture('soon', NOON_ISH), /depart "soon" is not "now", "later_today", "tomorrow"/);
  assert.throws(() => resolveDeparture('2026-12-13T08:30:00', NOON_ISH), /exact time with an offset/);
  assert.throws(() => resolveDeparture(undefined, NOON_ISH), /"depart" is missing/);
});

test('parseTripRequest accepts the front end shape: typed text, a start-time word, lang ignored', () => {
  const parsed = parseTripRequest(
    { from: ' Irvine Spectrum Center ', to: '33.5427, -117.7854', depart: 'tomorrow', lang: 'es' },
    NOON_ISH
  );
  assert.deepEqual(parsed, {
    tripId: undefined,
    departAt: '2026-12-13T12:00:00-08:00',
    start: { name: 'Irvine Spectrum Center' },                        // text: looked up later
    end: { name: '33.5427, -117.7854', lat: 33.5427, lon: -117.7854 }, // "lat,lon": used as given
  });
  assert.throws(() => parseTripRequest({ from: '', to: 'b', depart: 'now' }, NOON_ISH), /"from" is missing/);
  assert.throws(() => parseTripRequest({ from: 'a', depart: 'now' }, NOON_ISH), /"to" is missing/);
});

test('createRouteFromRequest builds a route from the front end shape', async () => {
  const calls = [];
  const { trip, mapRoute } = await createRouteFromRequest(
    { from: 'Irvine Spectrum Center', to: 'Main Beach, Laguna Beach', depart: 'later_today', lang: 'es' },
    { apiKey: 'test-key', now: NOON_ISH, fetchImpl: fakeFetch(calls, readFixture(VALHALLA_FIXTURE)) }
  );
  // Two lookups (both places are text) and one directions call.
  assert.equal(calls.length, 3);
  assert.equal(trip.depart_at, '2026-12-12T18:10:00-08:00');
  assert.equal(trip.path[0].eta, '2026-12-12T18:10:00-08:00');
  assert.ok(trip.trip_id.startsWith('trip-'));
  // The check route has every point, so it matches the map line point for point.
  assert.equal(mapRoute.route.geometry.coordinates.length, trip.path.length);
});

test('errors carry the names in the front end contract', async () => {
  const codeOf = (fn) => { try { fn(); } catch (error) { return error.code; } return 'no error'; };
  // A blank start or destination.
  assert.equal(codeOf(() => parseTripRequest({ from: '  ', to: 'b', depart: 'now' }, NOON_ISH)), 'empty_query');
  assert.equal(codeOf(() => parseTripRequest({ from: 'a', depart: 'now' }, NOON_ISH)), 'empty_query');
  assert.equal(codeOf(() => parseTripRequest({ start: { name: '' }, end: { name: 'b' }, depart_at: DEPART })), 'empty_query');
  // Anything else wrong with the request.
  assert.equal(codeOf(() => parseTripRequest({ from: 'a', to: 'b', depart: 'soon' }, NOON_ISH)), 'bad_request');
  assert.equal(codeOf(() => parseTripRequest('not an object')), 'bad_request');
  // A place the lookup cannot find.
  await assert.rejects(
    createRouteFromRequest(
      { from: 'zzzz', to: 'Main Beach', depart: 'now' },
      { apiKey: 'test-key', now: NOON_ISH, fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ features: [] }) }) }
    ),
    (error) => error.code === 'location_not_found'
  );
});

test('createRouteFromRequest looks up a name-only place and uses given coordinates as they are', async () => {
  const calls = [];
  const { trip, mapRoute, start } = await createRouteFromRequest(readFixture(SAMPLE_REQUEST), {
    apiKey: 'test-key',
    fetchImpl: fakeFetch(calls, readFixture(VALHALLA_FIXTURE)),
  });

  // One lookup (the start, which has only a name) and one directions call.
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/pelias\/v1\/search/);
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    locations: [{ lat: 33.65, lon: -117.74 }, { lat: 33.5427, lon: -117.7854 }],
    costing: 'auto',
    units: 'kilometers',
  });

  assert.equal(start.name, 'Irvine, CA, USA'); // the lookup's label
  // The start is written in the check route as `origin`, before the stops.
  assert.deepEqual(Object.keys(trip), ['trip_id', 'depart_at', 'origin', 'stops', 'path']);
  assert.deepEqual(trip.origin, { name: 'Irvine, CA, USA', lat: 33.65, lon: -117.74 });
  assert.equal(trip.trip_id, 'demo-thanksgiving');
  assert.equal(trip.depart_at, '2026-11-26T07:15:00-08:00');
  // The end had coordinates, so its name and position come straight from the request.
  assert.deepEqual(
    { name: trip.stops[0].name, lat: trip.stops[0].lat, lon: trip.stops[0].lon },
    { name: 'Main Beach, Laguna Beach, CA', lat: 33.5427, lon: -117.7854 }
  );
  // The stop has no leave time: the trip is one way, A to B.
  assert.equal('leave_at' in trip.stops[0], false);
  // The map route carries the looked-up start label and the given end name.
  assert.deepEqual(mapRoute.from, { label: 'Irvine, CA, USA', lat: 33.65, lng: -117.74 });
  assert.deepEqual(mapRoute.to, { label: 'Main Beach, Laguna Beach, CA', lat: 33.5427, lng: -117.7854 });
  assert.equal(mapRoute.route.geometry.coordinates.length, trip.path.length);
});

test('createRouteFromRequest needs no key when both places have coordinates', async () => {
  const calls = [];
  const request = {
    depart_at: '2026-11-26T07:15:00-08:00',
    start: { name: 'Start', lat: 33.656, lon: -117.749 },
    end: { name: 'End', lat: 33.543, lon: -117.787 },
  };
  const { trip } = await createRouteFromRequest(request, { fetchImpl: fakeFetch(calls, readFixture(VALHALLA_FIXTURE)) });
  assert.equal(calls.length, 1);
  assert.match(trip.trip_id, /^trip-\d+$/); // generated when not supplied
});

// Minimal stand-in for a fetch Response.
function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}
