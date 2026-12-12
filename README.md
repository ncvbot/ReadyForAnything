# Ready for Anything

A free public-service website with **up-to-date, city-wide information on weather, disasters and similar emergencies** for wherever you are right now: active alerts, hazard maps, shelters, and what to do.

> Status: planning. See the [project plan](docs/PLAN.md).

## Quick links
- [Project plan](docs/PLAN.md): features, data sources, stack, milestones, team split
- [Contributing](CONTRIBUTING.md): branch, PR and review workflow for the 4-dev team
- [Architecture decisions](docs/adr/)
- [Route map](docs/route-map.md): requirements and how to run the route builder and map page

## Team
Developers: @fireup924, @rivacoit, @fringe-create, @wildblue-ai (area owners to be assigned).

| Role | Owner |
|---|---|
| Platform + reliability (shell, CI/CD, offline, load, monitoring) | TBD |
| Alerts (NWS, IPAWS, status banner) | TBD |
| Weather + hazards (forecast, quakes, fire, air, floods) | TBD |
| Map + community (PostGIS, shelters, prep guides, local notices) | TBD |

> **In an emergency, call 911 and follow instructions from local officials.** This site supplements, and never replaces, official alerts.

## Getting started
The app skeleton lands in milestone M0. Until then, contribute to the plan through PRs against `docs/`.

## Test site
A static placeholder lives in `public/` and is served by Firebase Hosting at https://ready4any.web.app (site `ready4any` in Firebase project `ncweblink`, see `firebase.json`). It reads live NWS alerts and the forecast in the browser for a few sample cities or your location.

Preview locally: `npx serve public` (or any static server).
Deploys run automatically on every merge to `main` (`.github/workflows/deploy-hosting.yml`), or from the Actions tab with "Run workflow". The workflow needs:
- repo secret `FIREBASE_SERVICE_ACCOUNT`: a service account JSON key for the Firebase project
- the Firebase project ID, from `.firebaserc` (`ncweblink`), or repo variable `FIREBASE_PROJECT_ID` to override it

Manual deploy, if you have access to the Firebase project: `npx firebase-tools login`, then `npx firebase-tools deploy --only hosting --project <firebase-project-id>`.

## License
To be decided (MIT suggested for code, CC BY 4.0 for curated content).
