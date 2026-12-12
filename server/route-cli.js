// Command-line entry point for the route builder.
//
//   npm run route -- --from "Irvine Spectrum Center, Irvine, CA" \
//                    --to "Main Beach, Laguna Beach, CA" \
//                    --depart 2026-11-26T07:15:00-08:00 \
//                    --trip-id demo-thanksgiving
//
// Prints the trip details JSON to standard output, or writes it to --out.
// The address lookup key is read from the ORS_API_KEY environment variable
// (loaded from the env file in the project root); it is never printed.

import { parseArgs } from 'node:util';
import { writeFile } from 'node:fs/promises';
import { createRoute, MODES, PROVIDERS } from './services/routing.js';
import { loadEnv } from './load-env.js';

// Read keys from the project's env file, if there is one.
loadEnv();

const { values } = parseArgs({
  options: {
    from: { type: 'string' },
    to: { type: 'string' },
    depart: { type: 'string' },
    leave: { type: 'string' },
    'trip-id': { type: 'string' },
    mode: { type: 'string', default: 'driving' },
    provider: { type: 'string', default: 'valhalla' },
    out: { type: 'string' },
    'save-raw': { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});

if (values.help || !values.from || !values.to) {
  console.error(`Usage: npm run route -- --from <address or "lat,lon"> --to <address or "lat,lon"> [options]

Options:
  --depart <time>     Departure time with offset, e.g. 2026-11-26T07:15:00-08:00 (default: now)
  --leave <time>      When the traveller leaves the destination (default: null)
  --trip-id <id>      Value for trip_id (default: generated)
  --mode <mode>       ${Object.keys(MODES).join(' | ')} (default: driving)
  --provider <name>   ${PROVIDERS.join(' | ')} (default: valhalla; it names freeways, ors mostly does not)
  --out <file>        Write the trip JSON to a new file instead of printing it
  --save-raw <file>   Also write the provider's untouched response to a new file
                      (for test fixtures; it contains the route's coordinates)`);
  process.exit(values.help ? 0 : 1);
}

try {
  const { trip, raw } = await createRoute({
    from: values.from,
    to: values.to,
    departAt: values.depart,
    leaveAt: values.leave ?? null,
    tripId: values['trip-id'],
    mode: values.mode,
    provider: values.provider,
    apiKey: process.env.ORS_API_KEY,
  });

  const json = JSON.stringify(trip, null, 2);
  // The 'wx' flag makes the write fail if the file exists, so an earlier
  // result is never silently overwritten.
  if (values['save-raw']) {
    await writeFile(values['save-raw'], JSON.stringify(raw, null, 2), { flag: 'wx' });
  }
  if (values.out) {
    await writeFile(values.out, json + '\n', { flag: 'wx' });
    console.error(`Wrote ${trip.path.length} path points to ${values.out}`);
  } else {
    console.log(json);
  }
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exit(1);
}
