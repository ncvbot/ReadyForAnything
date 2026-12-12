// Route hazard check, command line. Prints a summary and saves everything to out/{trip_id}.json.
//
//   npm run check -- trips/oc-canyon.json --depart now+1h
//   npm run check -- trips/malibu-canyon.json --depart "tomorrow 07:30" --nearby 15
//   npm run check -- trips/oc-canyon.json --depart now+1h --record fixtures/oc-canyon.json --note "..."
//   npm run check -- trips/oc-canyon.json --depart now+1h --replay fixtures/oc-canyon.json
//
// --depart  "now+1h", "tomorrow 08:30", or an ISO time with offset. Moves the whole trip.
// --nearby  how far "near your route" reaches, 10-15 miles (default 10)
// --no-reports  fast path: official sources only (no destination profile, Tavily search or Claude step)
// --record  also save every outside response to a recording file
// --replay  answer every outside call from a recording; "now" is frozen at the recording time
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { DepartureOutOfRange, runCheck } from "./hazards.js";
import { errorText } from "./http.js";
import { printSummary } from "./print.js";
import { loadRecording, saveRecording, startRecording, useRecording } from "./recorder.js";
import { dayLabel } from "./time.js";
import { parseTrip } from "./trip.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      depart: { type: "string" },
      nearby: { type: "string" },
      "no-reports": { type: "boolean" },
      record: { type: "string" },
      replay: { type: "string" },
      note: { type: "string" },
    },
  });
  const tripFile = positionals[0];
  if (!tripFile || (values.record && values.replay)) {
    console.error(
      "Usage: npm run check -- <trip.json> [--depart now+1h | \"tomorrow 08:30\" | <ISO time>] [--record <file> | --replay <file>]",
    );
    process.exit(1);
  }
  try {
    process.loadEnvFile(path.join(ROOT, ".env"));
  } catch {
    // No .env: Tavily search is skipped with a message.
  }

  const trip = parseTrip(JSON.parse(await readFile(tripFile, "utf8")), tripFile);
  let now = new Date();
  let dataSource = "live";
  const recording = values.record ? startRecording(now, values.note) : undefined;
  if (values.replay) {
    const rec = await loadRecording(values.replay);
    useRecording(rec);
    now = new Date(rec.recorded_at);
    dataSource = `recording ${values.replay} (recorded ${dayLabel(now)}; "now" is frozen at that time)`;
  }

  const result = await runCheck({
    trip,
    depart: values.depart,
    now,
    tavilyKey: process.env.TAVILY_API_KEY,
    anthropicKey: process.env.ANTHROPIC_API_KEY,
    nearbyRadiusMiles: values.nearby ? Number(values.nearby) : undefined,
    localReports: !values["no-reports"],
  });
  printSummary(result, values.record ? `live, recording to ${values.record}` : dataSource);

  const outFile = path.join(ROOT, "out", `${result.trip_id.replace(/[^A-Za-z0-9_-]/g, "_")}.json`);
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, JSON.stringify(result, null, 2) + "\n");
  console.log(`\nSaved raw data -> ${path.relative(process.cwd(), outFile)}`);

  if (recording && values.record) {
    recording.command = `npm run check -- ${tripFile}${values.depart ? ` --depart "${values.depart}"` : ""}`;
    await saveRecording(values.record, recording);
    console.log(`Saved recording (${Object.keys(recording.responses).length} responses) -> ${values.record}`);
  }
}

main().catch((e) => {
  console.error(e instanceof DepartureOutOfRange ? `Can't check this trip: ${e.message}` : `Error: ${errorText(e)}`);
  process.exit(1);
});
