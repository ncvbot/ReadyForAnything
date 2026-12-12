// Page logic: build a trip request (start, end, start time) from the form or
// from a loaded file, send it to our own server, then draw the returned route
// on the map and summarise it. The trip request is the format described in
// trip_request_format.txt; trips are always by car.
//
// The page talks only to this app's server (POST /api/route). The start and
// destination travel in the request body, never in the web address, and
// nothing is saved in the browser (PRD 7.7).

import * as maplibregl from '/vendor/maplibre/maplibre-gl.mjs';

// Map imagery: OpenFreeMap's public style (no key). It carries the required
// OpenStreetMap credit, which MapLibre shows in the corner of the map.
const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const ROUTE_COLOR = '#1746a2';

const form = document.getElementById('route-form');
const fromInput = document.getElementById('from');
const toInput = document.getElementById('to');
const departInput = document.getElementById('depart');
const submitButton = document.getElementById('submit');
const locationButton = document.getElementById('use-location');
const statusLine = document.getElementById('status');
const resultBox = document.getElementById('result');
const downloadButton = document.getElementById('download');
const downloadMapButton = document.getElementById('download-map');
const fileInput = document.getElementById('request-file');

// The last result shown, kept only for the two download buttons.
let currentTrip = null;     // check route: trip details, a point about every 1.5 km
let currentMapRoute = null; // map route: the full line as GeoJSON
let markers = [];       // start and destination pins currently on the map

// ---------------------------------------------------------------------------
// Map setup
// ---------------------------------------------------------------------------

const map = new maplibregl.Map({
  container: 'map',
  style: MAP_STYLE,
  center: [-98.5, 39.8], // middle of the continental United States
  zoom: 3,
});
map.addControl(new maplibregl.NavigationControl(), 'top-right');

// Resolves once the map style has loaded and layers can be added.
const mapReady = new Promise((resolve) => map.on('load', resolve));

// Draws the route line and the two pins, then zooms to fit them.
// The line comes from the map route, which is already GeoJSON and goes to
// MapLibre untouched. (The check route's path is too sparse to draw.)
async function drawTrip(trip, mapRoute) {
  await mapReady;
  const data = mapRoute.line;
  const line = data.geometry.coordinates; // [longitude, latitude] pairs

  const source = map.getSource('route');
  if (source) {
    source.setData(data);
  } else {
    map.addSource('route', { type: 'geojson', data });
    // A white outline under the coloured line keeps it readable on any road colour.
    map.addLayer({
      id: 'route-outline', type: 'line', source: 'route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 9 },
    });
    map.addLayer({
      id: 'route-line', type: 'line', source: 'route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ROUTE_COLOR, 'line-width': 5 },
    });
  }

  markers.forEach((m) => m.remove());
  const stop = trip.stops[0];
  markers = [
    addPin(line[0], 'start', `Start: ${mapRoute.from_label}`),
    addPin([stop.lon, stop.lat], 'end', stop.name),
  ];

  const bounds = line.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(line[0], line[0]));
  map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 600 });
}

function addPin(lngLat, kind, label) {
  const el = document.createElement('div');
  el.className = `pin ${kind}`;
  el.title = label;
  return new maplibregl.Marker({ element: el })
    .setLngLat(lngLat)
    .setPopup(new maplibregl.Popup({ offset: 14 }).setText(label))
    .addTo(map);
}

// ---------------------------------------------------------------------------
// Time and distance helpers
// ---------------------------------------------------------------------------

// Turns the value of a datetime-local input ("2026-12-12T11:05") into ISO 8601
// with this device's UTC offset ("2026-12-12T11:05:00-08:00"), the form the
// trip details format uses.
function withLocalOffset(localValue) {
  const date = new Date(localValue);
  const offset = -date.getTimezoneOffset(); // minutes east of UTC
  const sign = offset < 0 ? '-' : '+';
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  return `${localValue.slice(0, 16)}:00${sign}${pad(offset / 60)}${':'}${pad(offset % 60)}`;
}

// The current local time in the form a datetime-local input expects.
function nowForInput() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

// "2026-11-26T07:30:04-08:00" -> "7:30 AM". Reads the clock time straight
// from the text, so it is shown in the trip's own time zone.
function clockTime(iso) {
  const hours = Number(iso.slice(11, 13));
  const minutes = iso.slice(14, 16);
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`;
}

function formatDuration(seconds) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// Great-circle distance in metres between two path points.
function metersBetween(a, b) {
  const R = 6_371_000;
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Neither output carries a total distance, so add it up along the map
// route's full line ([longitude, latitude] pairs).
function formatDistance(line) {
  let meters = 0;
  for (let i = 1; i < line.length; i++) {
    meters += metersBetween({ lon: line[i - 1][0], lat: line[i - 1][1] }, { lon: line[i][0], lat: line[i][1] });
  }
  const miles = meters / 1609.344;
  return `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;
}

// ---------------------------------------------------------------------------
// Showing the result
// ---------------------------------------------------------------------------

// Collapses the check route's path into one entry per stretch of road, with
// the time of the first check point on it. With a point about every 1.5 km, a
// road shorter than that may not appear.
function roadStretches(path) {
  const stretches = [];
  for (const point of path) {
    const last = stretches[stretches.length - 1];
    if (!last || last.road !== point.road) stretches.push({ road: point.road, eta: point.eta });
  }
  return stretches;
}

function showSummary(trip, mapRoute) {
  const stop = trip.stops[0];
  const seconds = (Date.parse(stop.arrive_at) - Date.parse(trip.depart_at)) / 1000;
  document.getElementById('arrive').textContent = clockTime(stop.arrive_at);
  document.getElementById('duration').textContent = formatDuration(seconds);
  document.getElementById('distance').textContent = formatDistance(mapRoute.line.geometry.coordinates);
  // Show what each typed place was matched to, so a wrong match is easy to spot.
  document.getElementById('start-name').textContent = mapRoute.from_label;
  document.getElementById('destination-name').textContent = stop.name;

  const list = document.getElementById('roads');
  list.replaceChildren(
    ...roadStretches(trip.path).map(({ road, eta }) => {
      const item = document.createElement('li');
      const time = document.createElement('span');
      time.className = 'time';
      time.textContent = clockTime(eta);
      const name = document.createElement('span');
      name.textContent = road ?? 'Unnamed road';
      if (!road) name.className = 'unnamed';
      item.append(time, name);
      return item;
    })
  );
  resultBox.hidden = false;
}

function setStatus(message, isError = false) {
  statusLine.textContent = message;
  statusLine.classList.toggle('error', isError);
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

departInput.value = nowForInput();

// Turns the text in a place field into the "start" or "end" part of a trip
// request. Text of the form "lat,lon" becomes coordinates (no lookup needed);
// anything else is sent as a name for the server to look up.
function placeFromText(text) {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (match) return { name: text, lat: Number(match[1]), lon: Number(match[2]) };
  return { name: text };
}

// Sends a trip request to the server and shows the route it returns.
async function showRouteFor(request) {
  submitButton.disabled = true;
  setStatus('Finding route…');
  try {
    const response = await fetch('/api/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'Could not get a route.');

    currentTrip = body.trip;
    currentMapRoute = body.map_route;
    showSummary(body.trip, body.map_route);
    setStatus('');
    await drawTrip(body.trip, body.map_route);
  } catch (error) {
    resultBox.hidden = true;
    setStatus(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const from = fromInput.value.trim();
  const to = toInput.value.trim();
  if (!from || !to) {
    setStatus('Enter a start and a destination.', true);
    return;
  }
  showRouteFor({
    depart_at: withLocalOffset(departInput.value || nowForInput()),
    start: placeFromText(from),
    end: placeFromText(to),
  });
});

// Loads a trip request file and shows its route. The file is sent to the
// server exactly as it is, so this exercises the same path the front end
// will use. The form fields are filled in only to show what was loaded.
fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  if (!file) return;
  let request;
  try {
    request = JSON.parse(await file.text());
  } catch {
    setStatus(`"${file.name}" is not valid JSON.`, true);
    return;
  } finally {
    fileInput.value = ''; // allow the same file to be chosen again
  }
  fromInput.value = request?.start?.name ?? '';
  toInput.value = request?.end?.name ?? '';
  if (typeof request?.depart_at === 'string') departInput.value = request.depart_at.slice(0, 16);
  showRouteFor(request);
});

// Fills the start field with the device's coordinates. The position goes only
// into the field; it is sent to the server when the form is submitted.
locationButton.addEventListener('click', () => {
  if (!navigator.geolocation) {
    setStatus('This browser cannot share a location. Type a start address.', true);
    return;
  }
  setStatus('Getting your location…');
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      fromInput.value = `${coords.latitude.toFixed(6)},${coords.longitude.toFixed(6)}`;
      setStatus('');
    },
    () => setStatus('Could not get your location. Type a start address.', true),
    { enableHighAccuracy: true, timeout: 10_000 }
  );
});

// Saves an object as a JSON file.
function downloadJson(data, fileName) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(link.href);
}

// Both files are saved exactly as the server returned them.
downloadButton.addEventListener('click', () => {
  if (currentTrip) downloadJson(currentTrip, `${currentTrip.trip_id}-check-route.json`);
});
downloadMapButton.addEventListener('click', () => {
  if (currentMapRoute && currentTrip) downloadJson(currentMapRoute, `${currentTrip.trip_id}-map-route.json`);
});
