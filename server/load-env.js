// Loads the project's `.env` file (KEY=value lines) into process.env.
//
// Done here, inside the program, so the key never passes through a shell
// command. A missing file is not an error: the app still runs, and only the
// features that need a key (typed addresses) report that it is absent.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The one place the env file is expected: the project root, next to package.json.
const ENV_FILE = fileURLToPath(new URL('../.env', import.meta.url));

// Returns true if the file was found and loaded, false if it does not exist.
// Variables already set in the environment are left as they are.
export function loadEnv() {
  if (!existsSync(ENV_FILE)) return false;
  process.loadEnvFile(ENV_FILE);
  return true;
}
