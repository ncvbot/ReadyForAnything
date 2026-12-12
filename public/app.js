// Ready for Anything: test build.
// Reads live NWS alerts and forecast straight from api.weather.gov in the browser.
// The real app will move these calls behind server-side adapters (see docs/PLAN.md section 6).
// UI strings come from i18n.js. In other languages, live NWS text is translated by /api/translate
// (functions/), and the official English text always stays on the page.
'use strict';

const { t } = I18N;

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
  if (!iso) return t('unknown');
  return new Date(iso).toLocaleString(I18N.locale, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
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

// Last data loaded, so a language change can re-render without refetching NWS.
const last = { features: null, periods: null, grid: null, place: null, alertsError: null, forecastError: null };
let gen = 0; // bumps on every load or language change; stale translation responses are dropped

async function getTranslation(params) {
  const res = await fetch(`/api/translate?${new URLSearchParams({ ...params, lang: I18N.lang })}`);
  if (!res.ok) throw new Error(`translate ${res.status}`);
  return res.json();
}

function preBlock(text) {
  return text ? `<pre>${esc(text)}</pre>` : '';
}

function renderAlertTranslation(el, p, tr) {
  let html = '';
  if (tr.official?.text) {
    html += `<div class="official" lang="es"><span class="tr-label">${esc(t('officialSpanish'))}</span>${preBlock(tr.official.text)}</div>`;
  }
  const m = tr.machine || {};
  if (m.headline || m.description || m.instruction) {
    html += `<div class="tr" lang="${esc(document.documentElement.lang)}">
      <span class="tr-label">${esc(t('machineLabel'))}</span>
      ${m.event ? `<h3>${esc(m.event)}</h3>` : ''}
      ${m.headline ? `<p>${esc(m.headline)}</p>` : ''}
      ${m.instruction ? `<p><strong>${esc(t('whatToDo'))}</strong></p>${preBlock(m.instruction)}` : ''}
      ${m.description ? `<details><summary>${esc(t('fullText'))}</summary>${preBlock(m.description)}</details>` : ''}
    </div>`;
  }
  el.innerHTML = html;
}

function translateAlerts(features) {
  const myGen = gen;
  features.forEach(({ properties: p }, i) => {
    const el = $(`tr-${i}`);
    if (!el) return;
    getTranslation({ type: 'alert', id: p.id })
      .then((tr) => {
        if (myGen !== gen) return;
        renderAlertTranslation(el, p, tr);
        // Top alert drives the status banner: show its event name in the reader's language too.
        const strong = i === 0 && tr.machine?.event && document.querySelector('#status strong');
        if (strong) strong.textContent = `${tr.machine.event} (${p.event})`;
      })
      .catch(() => { if (myGen === gen) el.innerHTML = `<p class="tr small">${esc(t('translateFailed'))}</p>`; });
  });
}

function renderAlerts(features) {
  const box = $('alerts');
  if (!features.length) {
    box.innerHTML = `<p>${esc(t('noAlerts'))}</p>`;
    setStatus('ok', `<strong>${esc(t('noAlertsStatus'))}</strong>`);
    return;
  }
  features.sort((a, b) => SEVERITY_ORDER.indexOf(a.properties.severity) - SEVERITY_ORDER.indexOf(b.properties.severity));
  const top = features[0].properties;
  const kind = (top.severity || 'minor').toLowerCase();
  setStatus(SEVERITY_ORDER.includes(top.severity) && top.severity !== 'Unknown' ? kind : 'minor',
    `<strong>${esc(top.event)}</strong> (${esc(top.severity)}) ${esc(t('until', { time: fmtTime(top.ends || top.expires) }))}` +
    (features.length > 1 ? ` · ${esc(t('activeCount', { n: features.length }))}` : ''));

  const translating = I18N.lang !== 'en';
  // The English NWS text is always shown in full. In other languages the translation sits above it.
  box.innerHTML = features.map(({ properties: p }, i) => `
    <article class="alert ${esc(p.severity)}">
      <div class="sev" lang="en">${esc(p.severity)} · ${esc(p.urgency)} · ${esc(p.certainty)}</div>
      ${translating ? `<div id="tr-${i}"><p class="tr small muted">${esc(t('translating'))}</p></div>
      <div class="orig-label">${esc(t('englishOriginal'))}</div>` : ''}
      <div lang="en">
        <h3>${esc(p.event)}</h3>
        <p>${esc(p.headline)}</p>
        ${p.instruction ? `<p><strong>What to do:</strong></p><pre>${esc(p.instruction)}</pre>` : ''}
        <details><summary>Full official text</summary><pre>${esc(p.description)}</pre></details>
      </div>
      <p class="small muted">${esc(t('issuedBy', { sent: fmtTime(p.sent), sender: p.senderName, expires: fmtTime(p.ends || p.expires) }))}</p>
    </article>`).join('');
  if (translating) translateAlerts(features);
}

function renderForecast(periods, translated) {
  const tr = new Map((translated || []).map((p) => [p.number, p]));
  $('forecast').innerHTML = (translated ? `<p class="small muted">${esc(t('forecastMachine'))}</p>` : '') +
    '<ul class="periods">' + periods.slice(0, 8).map((p) => {
      const x = tr.get(p.number) || {};
      return `
    <li>
      <div class="name">${esc(x.name || p.name)}</div>
      <div class="temp">${esc(p.temperature)}°${esc(p.temperatureUnit)}</div>
      <div>${esc(x.shortForecast || p.shortForecast)}</div>
      <div class="small muted">${esc(t('wind', { speed: p.windSpeed, dir: p.windDirection }))}</div>
    </li>`;
    }).join('') + '</ul>';
}

function showForecast() {
  if (last.forecastError) {
    $('forecast').innerHTML = `<p>${esc(t('forecastError', { error: last.forecastError }))}</p>`;
    return;
  }
  if (!last.periods) return;
  renderForecast(last.periods);
  if (I18N.lang === 'en' || !last.grid) return;
  const myGen = gen;
  getTranslation({ type: 'forecast', ...last.grid })
    .then((r) => { if (myGen === gen) renderForecast(last.periods, r.periods); })
    .catch(() => { /* keep English forecast; it is not safety-critical text */ });
}

function showAlerts() {
  if (last.alertsError) {
    $('alerts').innerHTML = `<p>${esc(t('alertsError', { error: last.alertsError }))}</p>`;
    setStatus('error', `<strong>${esc(t('alertsErrorStatus'))}</strong>`);
    return;
  }
  if (last.features) renderAlerts(last.features);
}

function showPlace() {
  $('place').textContent = last.place ? t('showing', last.place) : '';
}

async function load(lat, lon, label) {
  lat = round(lat); lon = round(lon);
  gen++;
  $('alerts').innerHTML = `<p class="muted">${esc(t('loading'))}</p>`;
  $('forecast').innerHTML = `<p class="muted">${esc(t('loading'))}</p>`;
  setStatus('loading', `<strong>${esc(t('checking'))}</strong>`);

  const alertsP = getJSON(`${NWS}/alerts/active?point=${lat},${lon}`)
    .then((d) => { last.features = d.features || []; last.alertsError = null; })
    .catch((e) => { last.features = null; last.alertsError = e.message; })
    .then(showAlerts);

  const forecastP = getJSON(`${NWS}/points/${lat},${lon}`)
    .then((pt) => {
      const p = pt.properties;
      const rel = p.relativeLocation?.properties;
      last.place = rel ? { place: label || `${rel.city}, ${rel.state}`, office: p.gridId } : null;
      last.grid = { office: p.gridId, x: p.gridX, y: p.gridY };
      showPlace();
      return getJSON(p.forecast);
    })
    .then((fc) => { last.periods = fc.properties.periods || []; last.forecastError = null; })
    .catch((e) => { last.periods = null; last.grid = null; last.place = null; last.forecastError = e.message; showPlace(); })
    .then(showForecast);

  await Promise.allSettled([alertsP, forecastP]);
  last.updated = new Date();
  showUpdated();
}

function showUpdated() {
  if (!last.updated) return;
  $('updated').textContent = t('updated', { time: last.updated.toLocaleTimeString(I18N.locale, { hour: 'numeric', minute: '2-digit' }) });
}

let current = CITIES[0];

async function init() {
  await I18N.init();
  document.addEventListener('langchange', () => {
    gen++;
    showAlerts(); showForecast(); showPlace(); showUpdated();
  });

  const sel = $('city');
  sel.innerHTML = CITIES.map((c, i) => `<option value="${i}">${esc(c.name)}</option>`).join('');
  sel.addEventListener('change', () => {
    current = CITIES[sel.value];
    load(current.lat, current.lon, current.name);
  });

  $('locate').addEventListener('click', () => {
    if (!navigator.geolocation) { $('place').textContent = t('noGeo'); return; }
    $('place').textContent = t('finding');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        current = { lat: pos.coords.latitude, lon: pos.coords.longitude, name: null };
        load(current.lat, current.lon, null);
      },
      () => { $('place').textContent = t('geoFailed'); },
      { timeout: 10000, maximumAge: 600000 }
    );
  });

  load(current.lat, current.lon, current.name);
  setInterval(() => load(current.lat, current.lon, current.name), 5 * 60 * 1000);
}

init();
