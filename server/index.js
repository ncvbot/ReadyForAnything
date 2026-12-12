// Web server for the routing and mapping workstream.
//
// POST /api/route is the part other code calls. The page it also serves is a
// test tool for looking at a route on a map, not the product's front end.
//
//   GET  /                 the test tool page (web/index.html)
//   GET  /app.js, /styles.css
//   GET  /vendor/maplibre/<file>   the pinned MapLibre files from node_modules
//   POST /api/route        a trip request, in either accepted shape:
//                            { from, to, depart }   (the front end's; depart is "now",
//                                                    "later_today", "tomorrow" or an ISO time)
//                            { start: {name, lat?, lon?}, end: {...}, depart_at, trip_id? }
//                          -> { trip: <check route: trip details JSON>,
//                               map_route: <map route: from, to, route, as in the front end's contract>,
//                               start: { name, lat, lon } }
//   POST /trip, /api/trip  the front end's TripRequest -> routing -> hazard check (hazards/)
//                          -> TripResponse (frontend/src/lib/contract.ts). Point the front
//                          end's BACKEND_URL here. Needs `npm run start:trip` (tsx) and
//                          `npm install --prefix hazards`; add ?fast=1 for official sources only.
//
// Keys stay on the server: the browser only ever talks to this server, which
// calls the address lookup and routing services itself.
//
// Privacy (PRD 7.7): start and destination arrive in the POST body, never in
// a web address; nothing about a request is stored or written to the log.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRouteFromRequest, UserInputError } from './services/routing.js';
import { loadEnv } from './load-env.js';

// Read keys from the project's env file, if there is one, before anything
// looks at process.env.
const envFileFound = loadEnv();

const PORT = Number(process.env.PORT ?? 3000);
const HOST = '127.0.0.1'; // local only; change deliberately when deploying

// The only files this server will hand out, each named explicitly so a request
// can never reach anything else on disk.
const WEB_DIR = new URL('../web/', import.meta.url);
const MAPLIBRE_DIR = new URL('../node_modules/maplibre-gl/dist/', import.meta.url);
const STATIC_FILES = {
  '/': { file: new URL('index.html', WEB_DIR), type: 'text/html; charset=utf-8' },
  '/app.js': { file: new URL('app.js', WEB_DIR), type: 'text/javascript; charset=utf-8' },
  '/styles.css': { file: new URL('styles.css', WEB_DIR), type: 'text/css; charset=utf-8' },
  '/vendor/maplibre/maplibre-gl.mjs': { file: new URL('maplibre-gl.mjs', MAPLIBRE_DIR), type: 'text/javascript; charset=utf-8' },
  '/vendor/maplibre/maplibre-gl-shared.mjs': { file: new URL('maplibre-gl-shared.mjs', MAPLIBRE_DIR), type: 'text/javascript; charset=utf-8' },
  '/vendor/maplibre/maplibre-gl-worker.mjs': { file: new URL('maplibre-gl-worker.mjs', MAPLIBRE_DIR), type: 'text/javascript; charset=utf-8' },
  '/vendor/maplibre/maplibre-gl.css': { file: new URL('maplibre-gl.css', MAPLIBRE_DIR), type: 'text/css; charset=utf-8' },
};

const MAX_BODY_BYTES = 10_000; // a route request is a few short strings

// The public Valhalla server allows at most one request a second. Route
// requests are therefore handled one at a time, with a gap between them.
const MIN_GAP_MS = 1100;
let queue = Promise.resolve();
let lastFinished = 0;
function inTurn(task) {
  const run = queue.then(async () => {
    const wait = lastFinished + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      return await task();
    } finally {
      lastFinished = Date.now();
    }
  });
  // Keep the queue going even if this task fails.
  queue = run.catch(() => {});
  return run;
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store', // routes contain locations; never cache them
  });
  res.end(JSON.stringify(body));
}

// Reads and parses a small JSON request body.
async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new UserInputError('Request is too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new UserInputError('Request body is not valid JSON.');
  }
}

async function handleRoute(req, res) {
  try {
    const body = await readJsonBody(req);
    // The body is a trip request in either accepted shape; it is checked
    // inside createRouteFromRequest before any outside service is called.
    const { trip, mapRoute, start } = await inTurn(() =>
      createRouteFromRequest(body, { apiKey: process.env.ORS_API_KEY })
    );
    // Two routes come back from one request:
    //   trip       the check route: the team's trip details format, with a
    //              every point of the line (for the hazard check)
    //   map_route  from, to and route in the front end's contract form; the
    //              line is GeoJSON, longitude first (for the map)
    // `start` is the place the start text was matched to.
    sendJson(res, 200, { trip, map_route: mapRoute, start });
  } catch (error) {
    // Errors use the names in the front end's contract: `error` is the name,
    // `message` is a sentence for developers and logs.
    if (error instanceof UserInputError) {
      sendJson(res, 400, { error: error.code, message: error.message });
    } else {
      // Log the reason for the operator, but not the request (it holds
      // locations). The services' own messages do not echo addresses or keys.
      console.error(`Route request failed: ${error.message}`);
      sendJson(res, 502, {
        error: 'upstream_unavailable',
        message: 'The routing service could not produce a route. Check the two places and try again.',
      });
    }
  }
}

// The hazard check is TypeScript (hazards/), so it only loads when the server runs under tsx
// (`npm run start:trip`). Loaded on first use so `npm start` keeps working without it.
let tripHandler;
async function loadTripHandler() {
  tripHandler ??= import('../hazards/examples/trip-handler.mjs').then((m) => m.handleTrip);
  return tripHandler;
}

async function handleTripRequest(req, res, fast) {
  let handleTrip;
  try {
    handleTrip = await loadTripHandler();
  } catch (error) {
    tripHandler = undefined;
    console.error(`Hazard check unavailable: ${error.message}`);
    return sendJson(res, 503, {
      error: 'upstream_unavailable',
      message: 'The hazard check is not running. Run "npm install --prefix hazards", then start with "npm run start:trip".',
    });
  }
  try {
    const body = await readJsonBody(req);
    const route = (request, options) => inTurn(() => createRouteFromRequest(request, options));
    const { status, body: out } = await handleTrip(body, { fast, route });
    sendJson(res, status, out);
  } catch (error) {
    if (error instanceof UserInputError) return sendJson(res, 400, { error: error.code, message: error.message });
    console.error(`Trip request failed: ${error.message}`);
    sendJson(res, 502, { error: 'upstream_unavailable', message: "We couldn't check this trip right now. Please try again in a minute." });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;

  if (req.method === 'POST' && path === '/api/route') {
    return handleRoute(req, res);
  }
  if (req.method === 'POST' && (path === '/trip' || path === '/api/trip')) {
    return handleTripRequest(req, res, url.searchParams.get('fast') === '1');
  }

  const entry = req.method === 'GET' ? STATIC_FILES[path] : undefined;
  if (!entry) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }
  try {
    const content = await readFile(fileURLToPath(entry.file));
    res.writeHead(200, { 'Content-Type': entry.type });
    res.end(content);
  } catch {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Missing file for ${path}. Run "npm install" if it is a /vendor file.`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Route map running at http://localhost:${PORT}`);
  if (!process.env.ORS_API_KEY) {
    const reason = envFileFound
      ? 'ORS_API_KEY is not set in the .env file'
      : 'No .env file was found in the project root (next to package.json)';
    console.log(`Note: ${reason}, so typed addresses cannot be looked up. Entering "lat,lon" still works.`);
    console.log('      To fix: create .env in the project root with one line, ORS_API_KEY=<your key>, and restart.');
  }
});
