import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Config documents and their copies can contain plaintext credentials. */
export const PRIVATE_CONFIG_FILE_MODE = 0o600;

// A replace can race with another process that still has the previous document
// open, which Windows reports as EPERM/EBUSY instead of waiting for it.
const TRANSIENT_PUBLISH_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const PUBLISH_RETRY_DELAYS_MS = [10, 20, 40, 80, 160];
// Publishing without replacing an existing document needs a hard link, which
// some volumes (FAT/exFAT, a few network shares) do not provide.
const LINK_UNSUPPORTED_CODES = new Set([
  "EPERM",
  "EACCES",
  "ENOSYS",
  "ENOTSUP",
  "EOPNOTSUPP",
  "EXDEV",
]);

/** Remove non-owner access without changing an owner's read-only policy. */
export function restrictConfigFileSync(filePath: string): void {
  if (process.platform === "win32") return;
  const mode = fs.statSync(filePath).mode;
  // Already-private files may live on read-only mounts or be immutable.
  if ((mode & 0o077) === 0) return;
  fs.chmodSync(filePath, mode & 0o700);
}

/**
 * Replace the document in one step: write a private temporary file beside the
 * target, then publish it. A reader sees either the previous document or the
 * new one, never a half-written file, and a failed write keeps the old one.
 */
export function writePrivateConfigFileSync(
  filePath: string,
  content: string | Buffer,
  exclusive = false,
): void {
  const target = exclusive ? filePath : resolveWriteTarget(filePath);
  const temporaryPath = path.join(
    path.dirname(target),
    `.config-tmp-${randomBytes(6).toString("hex")}`,
  );
  let created = false;
  try {
    const fd = fs.openSync(
      temporaryPath,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL,
      PRIVATE_CONFIG_FILE_MODE,
    );
    created = true;
    try {
      fs.fchmodSync(fd, PRIVATE_CONFIG_FILE_MODE);
      fs.writeFileSync(fd, content);
    } finally {
      fs.closeSync(fd);
    }
    publish(temporaryPath, target, exclusive);
  } finally {
    if (created) {
      try {
        fs.rmSync(temporaryPath, { force: true });
      } catch {
        // A leftover temporary file must not mask the outcome of the write.
      }
    }
  }
}

/** Renaming over a symlink would replace the link instead of its target. */
function resolveWriteTarget(filePath: string): string {
  try {
    return fs.realpathSync(filePath);
  } catch {
    return filePath;
  }
}

function publish(temporaryPath: string, target: string, exclusive: boolean): void {
  if (!exclusive) {
    replaceFile(temporaryPath, target);
    return;
  }
  try {
    fs.linkSync(temporaryPath, target);
  } catch (error) {
    if (!LINK_UNSUPPORTED_CODES.has(errorCode(error))) throw error;
    // COPYFILE_EXCL still refuses an existing target, so exclusivity survives.
    fs.copyFileSync(temporaryPath, target, fs.constants.COPYFILE_EXCL);
  }
}

function replaceFile(temporaryPath: string, target: string): void {
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(temporaryPath, target);
      return;
    } catch (error) {
      const delay = PUBLISH_RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !TRANSIENT_PUBLISH_CODES.has(errorCode(error))) throw error;
      sleepSync(delay);
    }
  }
}

function errorCode(error: unknown): string {
  return (error as NodeJS.ErrnoException | null)?.code ?? "";
}

/** `Atomics.wait` is the only synchronous sleep Node offers. */
function sleepSync(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}
