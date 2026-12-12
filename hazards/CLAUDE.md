# hazards/ (route hazard check)

Read HANDOFF.md first: product decisions, design, data contract, known issues and next steps. Scope comes from the front-end PRD (`docs/front-end-prd.md` on branch `docs/front-end-prd`); `docs/PLAN.md` on main is outdated.

- Commands (run in `hazards/`): `npm test` (offline, replays fixtures), `npm run typecheck`, `npm run check -- trips/oc-canyon.json --depart now+1h` (live; needs TAVILY_API_KEY in `.env`).
- New hazard = a new `HazardSource` in `src/sources/` returning `Finding`s, plus one line in `SOURCES` in `src/hazards.ts`. Don't special-case a hazard in hazards.ts or print.ts.
- Nothing location-specific outside `src/region.ts` (test trips and fixtures excepted).
- Fixtures are real recordings (`--record`). Make made-up cases as `TEST EDIT`s in tests, never by editing fixture files.
- Never print, log or commit API keys. `.env` and `out/` are gitignored.
- Keep official alert text verbatim; no invented safety advice.
