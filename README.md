# Wrong Place Wrong Time

A free public-service website with **up-to-date, city-wide information on weather, disasters and similar emergencies** for wherever you are right now: active alerts, hazard maps, shelters, and what to do.

> Status: planning. See the [project plan](docs/PLAN.md).

## Quick links
- [Project plan](docs/PLAN.md): features, data sources, stack, milestones, team split
- [Contributing](CONTRIBUTING.md): branch, PR and review workflow for the 4-dev team
- [Architecture decisions](docs/adr/)
- [Route builder](docs/route-map.md): requirements and how to run the route builder and its test tool page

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
- `frontend/`: the Next.js site (static demo with sample data on the test sites). `npm run dev --prefix frontend`
- `server/`: routing API (`npm start`); with the hazard check, `npm install --prefix hazards && npm run start:trip` adds `POST /trip`
- `hazards/`: route hazard check for Southern California (see `hazards/INTEGRATION.md`)
- `functions/`: translate Cloud Function (not deployed yet)

Every PR runs all packages' tests in CI (`.github/workflows/ci.yml`).

## Test site
https://ready4any.web.app and https://wpwt.web.app (sites `ready4any` and `wpwt` in Firebase project `ncweblink`, see `firebase.json`) serve the front-end prototype from `frontend/` as a static demo with sample data: `npm run build:static --prefix frontend` exports it to `frontend/out/`, with the mock backend running in the browser. The earlier NWS placeholder page is still in `public/` but is no longer deployed.

Preview locally: `npx serve public` (or any static server).
Deploys run automatically on every merge to `main` (`.github/workflows/deploy-hosting.yml`), or from the Actions tab with "Run workflow". The workflow needs:
- repo secret `FIREBASE_SERVICE_ACCOUNT`: a service account JSON key for the Firebase project
- the Firebase project ID, from `.firebaserc` (`ncweblink`), or repo variable `FIREBASE_PROJECT_ID` to override it

Manual deploy, if you have access to the Firebase project: `npx firebase-tools login`, then `npx firebase-tools deploy --only hosting --project <firebase-project-id>`.

## Languages
The site is in English, Spanish, Vietnamese, Chinese (Simplified) and Korean. See [ADR 0002](docs/adr/0002-translation.md).
- **Site text** (buttons, labels, notices) lives in `public/i18n/<lang>.json`. Edit those files to fix wording; no API is involved. Add a key to `en.json` and every other file together.
- **Live NWS text** (alerts, forecast) goes through `GET /api/translate`, a Cloud Function in `functions/` that fetches the text from api.weather.gov, translates it with Google Cloud Translation and caches each string in Firestore (`translations` collection). Translations are labelled as automatic, and the official English text always stays on the page.
- **Official Spanish:** for alerts sent to phones as Wireless Emergency Alerts, NWS includes an official Spanish message in the CAP alert. Spanish readers see it first, marked as official.

Run the function tests: `npm ci --prefix functions && npm test --prefix functions`.

### Translation setup (one time, in the Firebase project)
1. Put the project on the **Blaze** (pay as you go) plan. Cloud Functions need it. Google Translate gives 500,000 characters a month free, then $20 per million.
2. Enable the **Cloud Translation API** and create a **Firestore** database (Native mode).
3. Give the service account in `FIREBASE_SERVICE_ACCOUNT` these roles so the deploy workflow can ship functions: Cloud Functions Admin, Cloud Run Admin, Service Account User, Cloud Build Editor, Artifact Registry Admin, Firebase Rules Admin and Service Usage Consumer.
4. Give the functions runtime service account (`<project-number>-compute@developer.gserviceaccount.com` by default) the **Cloud Translation API User** role.
5. Optional: add a Firestore TTL policy on `translations.expireAt` so cached strings older than 90 days are deleted.

## Hazard check keys (live trip check on the deployed site)
The trip check runs in Cloud Function `trip` (functions/index.js, code from hazards/). Keys live in Google Secret Manager, never in the repo or the browser. One time, in Firebase project ncweblink:
1. Upgrade to the Blaze plan (Firebase console > Usage and billing).
2. In Google Cloud console > Security > Secret Manager (project ncweblink), create three secrets, named exactly `TAVILY_API_KEY`, `ANTHROPIC_API_KEY`, `ORS_API_KEY`, each with the key as its value. Or run `firebase functions:secrets:set TAVILY_API_KEY --project ncweblink` (and the same for the other two).
3. Give the deploy service account (FIREBASE_SERVICE_ACCOUNT) these roles in IAM: Cloud Functions Admin, Cloud Run Admin, Secret Manager Admin, Service Account User, Artifact Registry Administrator, Cloud Build Editor, Service Usage Consumer.
4. Re-run the "Deploy to Firebase Hosting" workflow. It deploys the function, and the site switches from sample data to live checks.

## License
To be decided (MIT suggested for code, CC BY 4.0 for curated content).
