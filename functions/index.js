// GET /api/translate (Hosting rewrite, see firebase.json)
//   ?type=alert&id=urn:oid:...&lang=es|vi|zh|ko
//   ?type=forecast&office=BOU&x=62&y=60&lang=es|vi|zh|ko
// Fetches the text from api.weather.gov, translates it with Google Cloud Translation (NMT),
// and caches each translated string in Firestore (collection "translations") so the same
// text is paid for once per language.
'use strict';

const { onRequest } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2/options');
const logger = require('firebase-functions/logger');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { TranslationServiceClient } = require('@google-cloud/translate').v3;
const { handle, HttpError } = require('./lib/core');

// maxInstances caps spend if traffic spikes; raise it when the site has real users.
setGlobalOptions({ region: 'us-central1', maxInstances: 5 });

initializeApp();
const db = getFirestore();
const translator = new TranslationServiceClient();

const NWS = 'https://api.weather.gov';
// NWS asks API clients to identify themselves in the User-Agent.
const USER_AGENT = '(ready4any.web.app, github.com/ncvbot/ReadyForAnything)';
const CACHE_DAYS = 90; // set a Firestore TTL policy on translations.expireAt to prune old entries
const MEMO_MAX = 2000;
const memo = new Map(); // per-instance memory cache in front of Firestore

async function fetchNws(path, accept) {
  const res = await fetch(`${NWS}${path}`, { headers: { Accept: accept, 'User-Agent': USER_AGENT } });
  if (res.status === 404) throw new HttpError(404, 'not found at NWS');
  if (!res.ok) throw new HttpError(502, `NWS ${res.status}`);
  return accept.includes('xml') ? res.text() : res.json();
}

async function cacheGet(keys) {
  const out = new Map();
  const need = [];
  for (const k of keys) (memo.has(k) ? out.set(k, memo.get(k)) : need.push(k));
  if (need.length) {
    const snaps = await db.getAll(...need.map((k) => db.collection('translations').doc(k)));
    snaps.forEach((s) => { if (s.exists) { out.set(s.id, s.get('translated')); remember(s.id, s.get('translated')); } });
  }
  return out;
}

async function cacheSet(entries) {
  const batch = db.batch();
  const expireAt = Timestamp.fromMillis(Date.now() + CACHE_DAYS * 864e5);
  for (const e of entries) {
    remember(e.key, e.translated);
    batch.set(db.collection('translations').doc(e.key), {
      target: e.target, text: e.text, translated: e.translated, createdAt: Timestamp.now(), expireAt,
    });
  }
  await batch.commit();
}

function remember(k, v) {
  if (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value);
  memo.set(k, v);
}

async function translateBatch(texts, target) {
  const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
  const [res] = await translator.translateText({
    parent: `projects/${projectId}/locations/global`,
    contents: texts,
    mimeType: 'text/plain',
    sourceLanguageCode: 'en',
    targetLanguageCode: target,
  });
  logger.info('translated', { target, strings: texts.length, chars: texts.reduce((n, s) => n + s.length, 0) });
  return res.translations.map((t) => t.translatedText);
}

exports.translate = onRequest({ cors: false, memory: '256MiB', timeoutSeconds: 30 }, async (req, res) => {
  if (req.method !== 'GET') { res.status(405).set('Allow', 'GET').send('GET only'); return; }
  try {
    const body = await handle(req.query, { fetchNws, cacheGet, cacheSet, translateBatch });
    // Firebase Hosting's CDN caches this per URL for 5 minutes, so repeat visitors cost nothing.
    res.set('Cache-Control', 'public, max-age=60, s-maxage=300').json(body);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 502;
    if (status >= 500) logger.error('translate failed', { error: e.message, query: req.query });
    res.set('Cache-Control', 'no-store').status(status).json({ error: e.message });
  }
});

// POST /trip: the trip hazard check (hazards/, bundled into build/trip.mjs by `npm run build:trip`).
// Routing + weather.gov/CAL FIRE/USGS/NOAA + Tavily local reports read and verified by Claude.
// Keys come from Google Secret Manager (set once, see README "Hazard check keys").
const { defineSecret } = require('firebase-functions/params');
const TAVILY_API_KEY = defineSecret('TAVILY_API_KEY');
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
const ORS_API_KEY = defineSecret('ORS_API_KEY');
const ALLOWED_ORIGINS = ['https://ready4any.web.app', 'https://wpwt.web.app', 'http://localhost:3000'];
let overviewCache = null;
const hits = new Map(); // per-instance rate limit: 10 checks per IP per 10 minutes (each costs Claude + Tavily calls)

exports.trip = onRequest(
  { secrets: [TAVILY_API_KEY, ANTHROPIC_API_KEY, ORS_API_KEY], timeoutSeconds: 120, memory: '512MiB', maxInstances: 3, cors: ALLOWED_ORIGINS },
  async (req, res) => {
    if (req.method === 'GET') {
      // SoCal overview for the home map (official sources only, cached 5 minutes per instance).
      if (!overviewCache || Date.now() - overviewCache.at > 300_000) {
        const { handleOverview } = await import('./build/trip.mjs');
        const out = await handleOverview();
        if (out.status !== 200) return res.status(out.status).json(out.body);
        overviewCache = { at: Date.now(), body: out.body };
      }
      return res.set('Cache-Control', 'public, max-age=120').json(overviewCache.body);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'bad_request', message: 'Use GET or POST.' });
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 600_000);
    if (recent.length >= 10) return res.status(429).json({ error: 'upstream_unavailable', message: 'Too many checks. Please wait a few minutes.' });
    hits.set(ip, [...recent, now]);
    process.env.TAVILY_API_KEY = TAVILY_API_KEY.value();
    process.env.ANTHROPIC_API_KEY = ANTHROPIC_API_KEY.value();
    process.env.ORS_API_KEY = ORS_API_KEY.value();
    const { handleTrip, handleCheck } = await import('./build/trip.mjs');
    const input = req.body || {};
    const fast = req.query.fast === '1';
    // One function for both checks: { location } is a place check, { from, to } a trip.
    const { status, body } = typeof input.location === 'string' ? await handleCheck(input, { fast }) : await handleTrip(input, { fast });
    res.set('Cache-Control', 'no-store').status(status).json(body);
  },
);
