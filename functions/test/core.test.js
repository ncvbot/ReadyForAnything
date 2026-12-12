'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../lib/core');

const fx = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
const ALERT_ID = 'urn:oid:2.49.0.1.840.0.test.001.1';

function fakeDeps({ geo = JSON.parse(fx('alert.geo.json')), cap = fx('alert.cap.xml'), forecast } = {}) {
  const store = new Map();
  const calls = { translate: [], nws: [] };
  return {
    calls, store,
    async fetchNws(p, accept) {
      calls.nws.push([p, accept]);
      if (p.startsWith('/gridpoints/')) return forecast;
      if (accept.includes('xml')) { if (cap instanceof Error) throw cap; return cap; }
      return geo;
    },
    async cacheGet(keys) { return new Map(keys.filter((k) => store.has(k)).map((k) => [k, store.get(k)])); },
    async cacheSet(entries) { entries.forEach((e) => store.set(e.key, e.translated)); },
    async translateBatch(texts, target) { calls.translate.push([texts, target]); return texts.map((t) => `[${target}] ${t}`); },
  };
}

test('parseRequest validates input', () => {
  assert.deepEqual(core.parseRequest({ type: 'alert', id: ALERT_ID, lang: 'vi' }), { type: 'alert', lang: 'vi', id: ALERT_ID });
  assert.deepEqual(core.parseRequest({ type: 'forecast', office: 'HGX', x: '65', y: '97', lang: 'ko' }), { type: 'forecast', lang: 'ko', office: 'HGX', x: 65, y: 97 });
  assert.throws(() => core.parseRequest({ type: 'alert', id: ALERT_ID, lang: 'fr' }), /lang/);
  assert.throws(() => core.parseRequest({ type: 'alert', id: '../../etc', lang: 'es' }), /alert id/);
  assert.throws(() => core.parseRequest({ type: 'forecast', office: 'hgx', x: 1, y: 1, lang: 'es' }), /grid/);
  assert.throws(() => core.parseRequest({ type: 'text', lang: 'es' }), /type/);
});

test('unwrap joins hard-wrapped NWS lines but keeps paragraphs and bullets', () => {
  assert.equal(core.unwrap('* WHAT...Flash flooding is expected to\nbegin shortly.\n\n* WHERE...Harris\ncounty.'),
    '* WHAT...Flash flooding is expected to begin shortly.\n\n* WHERE...Harris county.');
  assert.equal(core.unwrap(''), '');
  assert.equal(core.unwrap(null), '');
});

test('officialSpanishFromCap reads CMAMlongtext from the es-US info block', () => {
  const o = core.officialSpanishFromCap(fx('alert.cap.xml'));
  assert.match(o.text, /^Servicio Meteorologico Nacional: AVISO DE INUNDACIONES REPENTINAS/);
  assert.equal(core.officialSpanishFromCap('<alert><info><language>en-US</language></info></alert>'), null);
  assert.equal(core.officialSpanishFromCap('not xml <<'), null);
  assert.equal(core.officialSpanishFromCap(null), null);
});

test('Spanish alert: official text plus machine translation of every field', async () => {
  const d = fakeDeps();
  const r = await core.handle({ type: 'alert', id: ALERT_ID, lang: 'es' }, d);
  assert.equal(r.official.source, 'nws-cap-es-US');
  assert.equal(r.machine.event, '[es] Flash Flood Warning');
  assert.match(r.machine.description, /^\[es\] \* WHAT\.\.\.Flash flooding caused by excessive rainfall is expected to begin shortly\./);
  assert.equal(d.calls.translate.length, 1);
  assert.equal(d.calls.translate[0][1], 'es');
});

test('non-Spanish alert skips the CAP fetch and uses zh-CN for Chinese', async () => {
  const d = fakeDeps();
  const r = await core.handle({ type: 'alert', id: ALERT_ID, lang: 'zh' }, d);
  assert.equal(r.official, null);
  assert.ok(d.calls.nws.every(([, a]) => !a.includes('xml')));
  assert.equal(d.calls.translate[0][1], 'zh-CN');
});

test('a failed CAP fetch still returns the machine translation', async () => {
  const d = fakeDeps({ cap: new Error('boom') });
  const r = await core.handle({ type: 'alert', id: ALERT_ID, lang: 'es' }, d);
  assert.equal(r.official, null);
  assert.ok(r.machine.headline.startsWith('[es] '));
});

test('cache: second request translates nothing', async () => {
  const d = fakeDeps();
  await core.handle({ type: 'alert', id: ALERT_ID, lang: 'ko' }, d);
  await core.handle({ type: 'alert', id: ALERT_ID, lang: 'ko' }, d);
  assert.equal(d.calls.translate.length, 1);
});

test('forecast: repeated strings are translated once', async () => {
  const forecast = { properties: { updateTime: 'x', periods: [
    { number: 1, name: 'Today', shortForecast: 'Sunny' },
    { number: 2, name: 'Tonight', shortForecast: 'Clear' },
    { number: 3, name: 'Saturday', shortForecast: 'Sunny' },
  ] } };
  const d = fakeDeps({ forecast });
  const r = await core.handle({ type: 'forecast', office: 'BOU', x: '62', y: '60', lang: 'vi' }, d);
  assert.deepEqual(r.periods[2], { number: 3, name: '[vi] Saturday', shortForecast: '[vi] Sunny' });
  assert.deepEqual(d.calls.translate[0][0], ['Today', 'Sunny', 'Tonight', 'Clear', 'Saturday']);
  assert.deepEqual(d.calls.nws[0], ['/gridpoints/BOU/62,60/forecast', 'application/geo+json']);
});

test('alert not found maps to 404', async () => {
  const d = fakeDeps({ geo: {} });
  await assert.rejects(core.handle({ type: 'alert', id: ALERT_ID, lang: 'es' }, d), (e) => e.status === 404);
});
