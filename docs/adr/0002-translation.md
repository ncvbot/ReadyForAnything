# 2. Translate the site into Spanish, Vietnamese, Chinese and Korean

Date: 2026-12-12

## Status
Proposed

## Context
Many people in our cities read Spanish, Vietnamese, Chinese or Korean better than English. Emergency text is high stakes: a wrong translation can mislead. NWS publishes an official Spanish message only for alerts sent to phones as Wireless Emergency Alerts (an `es-US` block in the CAP alert). Its AI-translated product site (Spanish, Simplified Chinese, Vietnamese) is experimental, covers few offices and has no API. No official source covers Korean.

We compared Google Cloud Translation, DeepL, Azure Translator, Amazon Translate and self-hosted LibreTranslate (Dec 2026). Google had the best quality on emergency text in a 2026 benchmark, supports all four languages well, and bills through the same Google Cloud project as Firebase (500K characters a month free, then $20 per million).

## Decision
- Site text uses static `public/i18n/<lang>.json` files, reviewed by a native speaker. No API at runtime.
- Live NWS text uses Google Cloud Translation (NMT) through the `translate` Cloud Function, which only translates text it fetches from api.weather.gov itself, so it can't be used as an open translation proxy.
- Each translated string is cached in Firestore by a hash of language and text, and responses are cached by the Hosting CDN for 5 minutes.
- Official NWS Spanish text is shown first when the alert has it.
- Machine translations are always labelled, and the official English text always stays visible.

## Consequences
Needs the Blaze plan and the Cloud Translation API. Expected cost is $0 to $10 a month for a few cities. The i18n files need a native-speaker review before launch. Switching providers means changing `translateBatch` in `functions/index.js` and bumping `CACHE_VERSION` in `functions/lib/core.js`.
