import fs from "node:fs";
import path from "node:path";

import lockfile from "proper-lockfile";

import { PRIVATE_CONFIG_FILE_MODE } from "./private-config-file.js";

const LOCK_STALE_MS = 10_000;
// proper-lockfile rejects `retries` on its synchronous API, so back off here.
const LOCK_RETRY_DELAYS_MS = [
  5, 10, 15, 20, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25,
];

/**
 * Serialize a synchronous read-modify-write of a config document against other
 * processes. Not reentrant: never call it while already holding this lock for
 * the same path, because the nested attempt waits out the retry budget and then
 * fails.
 */
export function withConfigFileLockSync<T>(filePath: string, operation: () => T): T {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  // Locking needs the target to exist; appending keeps an existing document.
  fs.writeFileSync(filePath, "", { flag: "a", mode: PRIVATE_CONFIG_FILE_MODE });
  const release = acquire(filePath);
  try {
    return operation();
  } finally {
    try {
      release();
    } catch {
      // A lock that is already gone must not mask the operation's own error.
    }
  }
}

function acquire(filePath: string): () => void {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return lockfile.lockSync(filePath, { stale: LOCK_STALE_MS });
    } catch (error) {
      const delay = LOCK_RETRY_DELAYS_MS[attempt];
      const held = (error as NodeJS.ErrnoException | null)?.code === "ELOCKED";
      if (!held || delay === undefined) throw error;
      sleepSync(delay);
    }
  }
}

/** `Atomics.wait` is the only synchronous sleep Node offers. */
function sleepSync(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}
