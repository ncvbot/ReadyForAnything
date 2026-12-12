// Ready for Anything: test build.
// Reads live NWS alerts and forecast straight from api.weather.gov in the browser.
// The real app will move these calls behind server-side adapters (see docs/PLAN.md section 6).
'use strict';

const CITIES = [
  { name: 'Denver, CO', lat: 39.74, lon: -104.99 },
  { name: 'Houston, TX', lat: 29.76, lon: -95.37 },
  { name: 'Miami, FL', lat: 25.76, lon: -80.19 },
  { name: 'Los Angeles, CA', lat: 34.05, lon: -118.24 },
  { name: 'Chicago, IL', lat: 41.88, lon: -87.63 },
  { name: 'New York, NY', lat: 40.71, lon: -74.01 },
  { name: 'Seattle, WA', lat: 47.61, lon: -122.33 },
  { name: 'New Orleans, LA', lat: 29.95, lon: -90.07 },
];
const SEVERITY_ORDER = ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'];
const NWS = 'https://api.weather.gov';

const $ = (id) => document.getElementById(id);

// Round to 2 decimals (~1 km) before the location leaves the browser.
const round = (n) => Math.round(n * 100) / 100;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtTime(iso) {
  if (!iso) return 'unknown';
  return new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

async function getJSON(url) {
  const res = await fetch(url, { headers: { Accept: 'application/geo+json' } });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).pathname}`);
  return res.json();
}

function setStatus(kind, html) {
  const el = $('status');
  el.className = `status status-${kind}`;
  el.innerHTML = `<div class="wrap">${html}</div>`;
}

function renderAlerts(features) {
  const box = $('alerts');
  if (!features.length) {
    box.innerHTML = '<p>No active weather alerts for this location.</p>';
    setStatus('ok', '<strong>No active alerts</strong> for this location right now.');
    return;
  }
  features.sort((a, b) => SEVERITY_ORDER.indexOf(a.properties.severity) - SEVERITY_ORDER.indexOf(b.properties.severity));
  const top = features[0].properties;
  const kind = (top.severity || 'minor').toLowerCase();
  setStatus(SEVERITY_ORDER.includes(top.severity) && top.severity !== 'Unknown' ? kind : 'minor',
    `<strong>${esc(top.event)}</strong> (${esc(top.severity)}) until ${esc(fmtTime(top.ends || top.expires))}` +
    (features.length > 1 ? ` · ${features.length} active alerts` : ''));

  box.innerHTML = features.map(({ properties: p }) => `
    <article class="alert ${esc(p.severity)}">
      <div class="sev">${esc(p.severity)} · ${esc(p.urgency)} · ${esc(p.certainty)}</div>
      <h3>${esc(p.event)}</h3>
      <p>${esc(p.headline)}</p>
      <p class="small muted">Issued ${esc(fmtTime(p.sent))} by ${esc(p.senderName)} · Expires ${esc(fmtTime(p.ends || p.expires))}</p>
      ${p.instruction ? `<p><strong>What to do:</strong></p><pre>${esc(p.instruction)}</pre>` : ''}
      <details><summary>Full official text</summary><pre>${esc(p.description)}</pre></details>
    </article>`).join('');
}

function renderForecast(periods) {
  $('forecast').innerHTML = '<ul class="periods">' + periods.slice(0, 8).map((p) => `
    <li>
      <div class="name">${esc(p.name)}</div>
      <div class="temp">${esc(p.temperature)}°${esc(p.temperatureUnit)}</div>
      <div>${esc(p.shortForecast)}</div>
      <div class="small muted">Wind ${esc(p.windSpeed)} ${esc(p.windDirection)}</div>
    </li>`).join('') + '</ul>';
}

async function load(lat, lon, label) {
  lat = round(lat); lon = round(lon);
  $('alerts').innerHTML = '<p class="muted">Loading…</p>';
  $('forecast').innerHTML = '<p class="muted">Loading…</p>';
  setStatus('loading', '<strong>Checking for alerts…</strong>');

  const alertsP = getJSON(`${NWS}/alerts/active?point=${lat},${lon}`)
    .then((d) => renderAlerts(d.features || []))
    .catch((e) => {
      $('alerts').innerHTML = `<p>Couldn't load alerts (${esc(e.message)}). Check <a href="https://www.weather.gov/">weather.gov</a>.</p>`;
      setStatus('error', '<strong>Alert data unavailable.</strong> Check weather.gov or local officials.');
    });

  const forecastP = getJSON(`${NWS}/points/${lat},${lon}`)
    .then((pt) => {
      const rel = pt.properties.relativeLocation?.properties;
      $('place').textContent = rel ? `Showing: ${label || `${rel.city}, ${rel.state}`} (NWS office ${pt.properties.gridId})` : '';
      return getJSON(pt.properties.forecast);
    })
    .then((fc) => renderForecast(fc.properties.periods || []))
    .catch((e) => {
      $('forecast').innerHTML = `<p>Couldn't load the forecast (${esc(e.message)}). NWS covers US locations only.</p>`;
    });

  await Promise.allSettled([alertsP, forecastP]);
  $('updated').textContent = `Last updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Refreshes every 5 minutes.`;
}

let current = CITIES[0];

function init() {
  const sel = $('city');
  sel.innerHTML = CITIES.map((c, i) => `<option value="${i}">${esc(c.name)}</option>`).join('');
  sel.addEventListener('change', () => {
    current = CITIES[sel.value];
    load(current.lat, current.lon, current.name);
  });

  $('locate').addEventListener('click', () => {
    if (!navigator.geolocation) { $('place').textContent = 'Location is not available in this browser.'; return; }
    $('place').textContent = 'Finding your location…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        current = { lat: pos.coords.latitude, lon: pos.coords.longitude, name: null };
        load(current.lat, current.lon, null);
      },
      () => { $('place').textContent = 'Could not get your location. Pick a city instead.'; },
      { timeout: 10000, maximumAge: 600000 }
    );
  });

  load(current.lat, current.lon, current.name);
  setInterval(() => load(current.lat, current.lon, current.name), 5 * 60 * 1000);
}

init();
