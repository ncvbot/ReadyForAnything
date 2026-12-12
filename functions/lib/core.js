// Translation logic for /api/translate, kept free of Firebase and Google clients so it can be unit tested.
// The function only translates text it fetches from api.weather.gov itself, so it can't be used
// as an open translation proxy that runs up the bill.
'use strict';

const crypto = require('node:crypto');
const { XMLParser } = require('fast-xml-parser');

// Our language code -> Google Cloud Translation target code.
const TARGETS = { es: 'es', vi: 'vi', zh: 'zh-CN', ko: 'ko' };
const CACHE_VERSION = 'v1';
const MAX_FORECAST_PERIODS = 14;
const MAX_BATCH_CHARS = 25000; // Google recommends under 30K code points per request

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function parseRequest(q) {
  const lang = String(q.lang || '');
  if (!TARGETS[lang]) throw new HttpError(400, `lang must be one of ${Object.keys(TARGETS).join(', ')}`);
  if (q.type === 'alert') {
    const id = String(q.id || '');
    if (!/^urn:oid:[0-9A-Za-z.\-]{5,200}$/.test(id)) throw new HttpError(400, 'bad alert id');
    return { type: 'alert', lang, id };
  }
  if (q.type === 'forecast') {
    const office = String(q.office || '');
    const x = Number(q.x); const y = Number(q.y);
    if (!/^[A-Z]{3}$/.test(office) || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x > 999 || y > 999) {
      throw new HttpError(400, 'bad forecast grid');
    }
    return { type: 'forecast', lang, office, x, y };
  }
  throw new HttpError(400, 'type must be alert or forecast');
}

// NWS text is hard-wrapped at about 70 columns. Join lines inside each paragraph so the
// translator sees whole sentences, and keep blank lines and bullet starts ("* WHAT...").
function unwrap(text) {
  if (!text) return '';
  return String(text)
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((para) => para.split('\n').reduce((out, line) => {
      const l = line.trim();
      if (!l) return out;
      if (!out || /^(\*|-|\d+\.)\s/.test(l)) return out ? `${out}\n${l}` : l;
      return `${out} ${l}`;
    }, ''))
    .filter(Boolean)
    .join('\n\n');
}

function cacheKey(target, text) {
  return crypto.createHash('sha256').update(`${CACHE_VERSION}|${target}|${text}`).digest('hex');
}

// Translate many strings, reusing cached ones. deps.cacheGet(keys) -> Map(key -> translated),
// deps.cacheSet([{ key, target, text, translated }]), deps.translateBatch(texts, target) -> [translated].
async function translateStrings(texts, lang, deps) {
  const target = TARGETS[lang];
  const unique = [...new Set(texts.filter((s) => s && s.trim()))];
  const keys = unique.map((s) => cacheKey(target, s));
  const cached = await deps.cacheGet(keys);
  const missing = unique.filter((s, i) => !cached.has(keys[i]));

  const fresh = new Map();
  let batch = []; let size = 0;
  const flush = async () => {
    if (!batch.length) return;
    const out = await deps.translateBatch(batch, target);
    batch.forEach((s, i) => fresh.set(s, out[i]));
    batch = []; size = 0;
  };
  for (const s of missing) {
    if (size + s.length > MAX_BATCH_CHARS) await flush();
    batch.push(s); size += s.length;
  }
  await flush();

  if (fresh.size) {
    await deps.cacheSet([...fresh].map(([text, translated]) => ({ key: cacheKey(target, text), target, text, translated })));
  }
  const result = new Map();
  unique.forEach((s, i) => result.set(s, cached.get(keys[i]) ?? fresh.get(s)));
  return (s) => (s && s.trim() ? result.get(s) : s);
}

const xml = new XMLParser({ ignoreAttributes: true, isArray: (name) => ['info', 'parameter'].includes(name) });

// The NWS CAP message for a Wireless Emergency Alert carries a second <info> block with
// <language>es-US</language> whose CMAMlongtext / CMAMtext parameters hold the official Spanish
// phone alert text. See https://www.weather.gov/documentation/tb-alerts-CAP-Supporting-360-Character-and-Spanish-WEA
function officialSpanishFromCap(capXml) {
  if (!capXml) return null;
  let doc;
  try { doc = xml.parse(capXml); } catch { return null; }
  const infos = doc?.alert?.info || [];
  const es = infos.find((i) => String(i.language || '').toLowerCase().startsWith('es'));
  if (!es) return null;
  const params = Object.fromEntries((es.parameter || []).map((p) => [p.valueName, p.value]));
  const text = params.CMAMlongtext || params.CMAMtext;
  return text ? { text: String(text).trim(), source: 'nws-cap-es-US' } : null;
}

async function translateAlert({ id, lang }, deps) {
  const enc = encodeURIComponent(id);
  const [geo, cap] = await Promise.all([
    deps.fetchNws(`/alerts/${enc}`, 'application/geo+json'),
    lang === 'es' ? deps.fetchNws(`/alerts/${enc}`, 'application/cap+xml').catch(() => null) : null,
  ]);
  const p = geo?.properties;
  if (!p) throw new HttpError(404, 'alert not found');
  const fields = {
    event: p.event || '',
    headline: p.headline || '',
    instruction: unwrap(p.instruction),
    description: unwrap(p.description),
  };
  const tr = await translateStrings(Object.values(fields), lang, deps);
  return {
    type: 'alert',
    id,
    lang,
    provider: 'google-cloud-translation',
    official: lang === 'es' ? officialSpanishFromCap(cap) : null,
    machine: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, tr(v)])),
    sent: p.sent || null,
  };
}

async function translateForecast({ office, x, y, lang }, deps) {
  const fc = await deps.fetchNws(`/gridpoints/${office}/${x},${y}/forecast`, 'application/geo+json');
  const periods = (fc?.properties?.periods || []).slice(0, MAX_FORECAST_PERIODS);
  const tr = await translateStrings(periods.flatMap((p) => [p.name, p.shortForecast]), lang, deps);
  return {
    type: 'forecast',
    lang,
    provider: 'google-cloud-translation',
    updated: fc?.properties?.updateTime || null,
    periods: periods.map((p) => ({ number: p.number, name: tr(p.name), shortForecast: tr(p.shortForecast) })),
  };
}

async function handle(query, deps) {
  const req = parseRequest(query);
  return req.type === 'alert' ? translateAlert(req, deps) : translateForecast(req, deps);
}

module.exports = { TARGETS, HttpError, parseRequest, unwrap, cacheKey, translateStrings, officialSpanishFromCap, translateAlert, translateForecast, handle };
