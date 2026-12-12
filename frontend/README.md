# Ready for Anything — web prototype

A mobile-first web app that checks a place, or a drive, in Southern California for natural-hazard advisories. It runs in five languages, and every advisory links to its source.

It runs on **sample data** until you point it at the real backend.

```bash
npm install
npm run dev          # http://localhost:3000
```

## Connecting the backend

Set `BACKEND_URL` in `.env.local` (see `.env.example`). The full contract is in [`../docs/API.md`](../docs/API.md), and the schemas are in `src/lib/contract.ts`. Every backend response is validated, so a mismatch shows up as a `contract_violation` that names the bad fields.

## Where things are

| Path | What |
|---|---|
| `src/lib/contract.ts` | API types and zod schemas (the source of truth) |
| `src/lib/backend.ts` | Proxies to `BACKEND_URL` or the mock, and validates responses |
| `src/lib/mock-backend.ts`, `mock-data.ts` | Sample responses for every state |
| `src/app/api/{overview,check,trip}/route.ts` | The three API routes the browser calls |
| `src/components/App.tsx` | Screen state: home → loading → place / trip, plus the live map |
| `src/components/Results.tsx` | Status, map, "Traveling there?", departure chips, cards, the "in the area" section |
| `src/components/AdvisoryCard.tsx` | One advisory with its source block |
| `src/components/AdvisoryMap.tsx` | MapLibre + OpenFreeMap; labels follow the chosen language |
| `src/locales/*.json` | UI copy in en, es, vi, zh (Simplified), ko |

## Notes

- The map tiles come from OpenFreeMap: free, no API key. `npm run copy-map-worker` (run automatically on install, dev and build) copies MapLibre's worker into `public/`, because the bundler doesn't serve it.
- The loading checklist runs on a timer (at least 1.8 s). To show real progress later, have the backend stream progress events.
- Hazard icons are placeholder strokes. Swap in the UN OCHA Humanitarian Icons (front-end PRD §11).
