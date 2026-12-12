// Record / replay of every outside call (weather.gov, NOAA, OSRM, Tavily).
//
// live    (default) calls go out as normal
// record  calls go out, and each response is kept so it can be saved as a fixture
// replay  calls never go out; responses come from a saved recording, and "now" is
//         frozen at the recording time, so the same trip gives the same result every run
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface Recording {
  /** The moment the recording was made. Replays use it as "now". */
  recorded_at: string;
  /** Free text: what was happening, how it was made, any edits. */
  note?: string;
  /** The command that made it. */
  command?: string;
  /** Response bodies keyed by request ("GET <url>" or "tavily <query> <options>"). */
  responses: Record<string, unknown>;
}

type State =
  | { kind: "live" }
  | { kind: "record"; rec: Recording }
  | { kind: "replay"; rec: Recording; liveFor?: (key: string) => boolean };
let state: State = { kind: "live" };

export function startRecording(now: Date, note?: string): Recording {
  const rec: Recording = { recorded_at: now.toISOString(), note, responses: {} };
  state = { kind: "record", rec };
  return rec;
}

/**
 * Replay a recording. `liveFor` lets a few keys missing from it be called live and added to it, which is
 * only sound for calls whose answer depends on nothing but their input (the Claude calls), never for data
 * sources, whose answer depends on when they are asked.
 */
export function useRecording(rec: Recording, liveFor?: (key: string) => boolean) {
  state = { kind: "replay", rec, liveFor };
}

export function goLive() {
  state = { kind: "live" };
}

export const isReplaying = () => state.kind === "replay";

/**
 * Run a live call, or answer it from the recording.
 * `forRecording` can shrink what gets saved (the live caller still gets the full value).
 */
export async function recorded<T>(key: string, live: () => Promise<T>, forRecording?: (value: T) => T): Promise<T> {
  if (state.kind === "replay") {
    if (key in state.rec.responses) return structuredClone(state.rec.responses[key]) as T;
    if (!state.liveFor?.(key)) throw new Error(`not in the recording: ${key}`);
    const value = await live();
    state.rec.responses[key] = structuredClone(forRecording ? forRecording(value) : value);
    return value;
  }
  const value = await live();
  if (state.kind === "record") state.rec.responses[key] = structuredClone(forRecording ? forRecording(value) : value);
  return value;
}

export async function loadRecording(file: string): Promise<Recording> {
  return JSON.parse(await readFile(file, "utf8")) as Recording;
}

export async function saveRecording(file: string, rec: Recording) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(rec, null, 2) + "\n");
}
