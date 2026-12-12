// Command-line entry point for the route builder.
//
//   npm run route -- --from "Irvine Spectrum Center, Irvine, CA" \
//                    --to "Main Beach, Laguna Beach, CA" \
//                    --depart 2026-11-26T07:15:00-08:00 \
//                    --trip-id demo-thanksgiving
//
// Or, from a trip request file (trip_request_format.txt):
//
//   npm run route -- --input docs/sample_trip_request.json --out trip.json
//
// Prints the check route (trip details JSON) to standard output, or writes it
// to --out. --map-out also writes the map route (GeoJSON line) to a file.
// The address lookup key is read from the ORS_API_KEY environment variable
// (loaded from the env file in the project root); it is never printed.

import { parseArgs } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { createRoute, createRouteFromRequest, MODES, PROVIDERS, UserInputError } from './services/routing.js';
import { loadEnv } from './load-env.js';

// Read keys from the project's env file, if there is one.
loadEnv();

const { values } = parseArgs({
  options: {
    input: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    depart: { type: 'string' },
    leave: { type: 'string' },
    'trip-id': { type: 'string' },
    mode: { type: 'string', default: 'driving' },
    provider: { type: 'string', default: 'valhalla' },
    out: { type: 'string' },
    'map-out': { type: 'string' },
    spacing: { type: 'string' },
    'save-raw': { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});

const haveFlags = Boolean(values.from && values.to);
if (values.help || (!values.input && !haveFlags)) {
  console.error(`Usage: npm run route -- --input <trip request file> [--out <file>]
   or: npm run route -- --from <address or "lat,lon"> --to <address or "lat,lon"> [options]

Options:
  --input <file>      Trip request JSON with start, end and depart_at (see trip_request_format.txt).
                      When given, --from, --to, --depart, --leave, --trip-id and --mode are not used
  --depart <time>     Departure time with offset, e.g. 2026-11-26T07:15:00-08:00 (default: now)
  --leave <time>      When the traveller leaves the destination (default: null)
  --trip-id <id>      Value for trip_id (default: generated)
  --mode <mode>       ${Object.keys(MODES).join(' | ')} (default: driving)
  --provider <name>   ${PROVIDERS.join(' | ')} (default: valhalla; it names freeways, ors mostly does not)
  --out <file>        Write the check route (trip details JSON) to a new file instead of printing it
  --map-out <file>    Also write the map route (full line as GeoJSON, longitude first) to a new file
  --spacing <metres>  Distance between check route points (default: 1500; 0 keeps every point)
  --save-raw <file>   Also write the provider's untouched response to a new file
                      (for test fixtures; it contains the route's coordinates)`);
  process.exit(values.help ? 0 : 1);
}

// --spacing must be a number of metres, zero or more.
const spacingMeters = values.spacing === undefined ? undefined : Number(values.spacing);
if (spacingMeters !== undefined && !(Number.isFinite(spacingMeters) && spacingMeters >= 0)) {
  console.error(`Error: --spacing must be a number of metres, 0 or more (got "${values.spacing}").`);
  process.exit(1);
}

try {
  const { trip, mapRoute, raw } = values.input
    ? await createRouteFromRequest(await readRequestFile(values.input), {
        provider: values.provider,
        spacingMeters,
        apiKey: process.env.ORS_API_KEY,
      })
    : await createRoute({
    from: values.from,
    to: values.to,
    departAt: values.depart,
    leaveAt: values.leave ?? null,
    tripId: values['trip-id'],
    mode: values.mode,
    provider: values.provider,
    spacingMeters,
    apiKey: process.env.ORS_API_KEY,
  });

  const json = JSON.stringify(trip, null, 2);
  // The 'wx' flag makes the write fail if the file exists, so an earlier
  // result is never silently overwritten.
  if (values['save-raw']) {
    await writeFile(values['save-raw'], JSON.stringify(raw, null, 2), { flag: 'wx' });
  }
  if (values['map-out']) {
    await writeFile(values['map-out'], JSON.stringify(mapRoute, null, 2) + '\n', { flag: 'wx' });
    console.error(`Wrote map route (${mapRoute.line.geometry.coordinates.length} points) to ${values['map-out']}`);
  }
  if (values.out) {
    await writeFile(values.out, json + '\n', { flag: 'wx' });
    console.error(`Wrote check route (${trip.path.length} path points) to ${values.out}`);
  } else {
    console.log(json);
  }
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exit(1);
}

// Reads and parses a trip request file, with a clear message if it is
// missing or is not JSON.
async function readRequestFile(path) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new UserInputError(`Cannot read the trip request file "${path}".`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new UserInputError(`"${path}" is not valid JSON: ${error.message}`);
  }
}
