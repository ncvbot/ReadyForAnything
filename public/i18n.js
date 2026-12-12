// Ready for Anything: UI translations.
// Static UI strings live in /i18n/<lang>.json (human-reviewed, no API calls).
// Live NWS text is translated by /api/translate (see functions/), never here.
'use strict';

const I18N = (() => {
  // code: our key and file name; html: <html lang>; locale: dates and numbers.
  const LANGS = [
    { code: 'en', label: 'English', html: 'en', locale: 'en-US' },
    { code: 'es', label: 'Español', html: 'es', locale: 'es-US' },
    { code: 'vi', label: 'Tiếng Việt', html: 'vi', locale: 'vi-VN' },
    { code: 'zh', label: '中文（简体）', html: 'zh-Hans', locale: 'zh-CN' },
    { code: 'ko', label: '한국어', html: 'ko', locale: 'ko-KR' },
  ];
  const STORE_KEY = 'rfa.lang';
  let lang = 'en';
  let strings = {};
  let fallback = {};

  function pick() {
    const saved = (() => { try { return localStorage.getItem(STORE_KEY); } catch { return null; } })();
    const url = new URLSearchParams(location.search).get('lang');
    const wanted = [url, saved, ...(navigator.languages || [navigator.language])].filter(Boolean);
    for (const w of wanted) {
      const base = String(w).toLowerCase().split('-')[0];
      if (LANGS.some((l) => l.code === base)) return base;
    }
    return 'en';
  }

  async function loadStrings(code) {
    const res = await fetch(`/i18n/${code}.json`);
    if (!res.ok) throw new Error(`i18n ${code}: ${res.status}`);
    return res.json();
  }

  function t(key, vars = {}) {
    const s = strings[key] ?? fallback[key] ?? key;
    return s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
  }

  function apply() {
    const meta = LANGS.find((l) => l.code === lang);
    document.documentElement.lang = meta.html;
    document.title = t('title');
    document.querySelector('meta[name="description"]')?.setAttribute('content', t('metaDescription'));
    document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  }

  async function set(code) {
    if (!LANGS.some((l) => l.code === code)) code = 'en';
    try {
      strings = code === 'en' ? fallback : await loadStrings(code);
      lang = code;
    } catch {
      strings = fallback; lang = 'en';
    }
    try { localStorage.setItem(STORE_KEY, lang); } catch { /* private mode */ }
    apply();
    document.dispatchEvent(new CustomEvent('langchange', { detail: { lang } }));
  }

  async function init() {
    fallback = await loadStrings('en').catch(() => ({}));
    strings = fallback;
    const sel = document.getElementById('lang');
    sel.innerHTML = LANGS.map((l) => `<option value="${l.code}" lang="${l.html}">${l.label}</option>`).join('');
    const start = pick();
    sel.value = start;
    sel.addEventListener('change', () => set(sel.value));
    if (start !== 'en') await set(start); else apply();
  }

  return {
    init,
    t,
    get lang() { return lang; },
    get locale() { return LANGS.find((l) => l.code === lang).locale; },
  };
})();
