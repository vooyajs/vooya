import { renameSync, rmSync } from "node:fs";

/** Windows can transiently block renaming over a directory whose handle is still closing. */
const TRANSIENT_RENAME_CODES = new Set(["EPERM", "EBUSY", "EACCES", "ENOTEMPTY", "EEXIST"]);

export interface RenameIntoPlaceOptions {
  attempts?: number;
  baseDelayMs?: number;
  rename?: (from: string, to: string) => void;
  remove?: (path: string) => void;
  sleep?: (ms: number) => void;
}

/**
 * Publish a completed staging directory as the cache directory. On Windows the
 * destination can still be held briefly after removal, so retry transient
 * rename failures with a bounded backoff instead of aborting a finished install.
 */
export function renameIntoPlace(from: string, to: string, options: RenameIntoPlaceOptions = {}): void {
  const attempts = options.attempts ?? 20;
  const rename = options.rename ?? renameSync;
  const remove = options.remove ?? ((path: string) => rmSync(path, { recursive: true, force: true }));
  const sleep = options.sleep ?? sleepSync;
  for (let attempt = 0; ; attempt += 1) {
    try {
      rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!code || !TRANSIENT_RENAME_CODES.has(code) || attempt + 1 >= attempts) throw error;
      // Clear a residual destination and back off before retrying. The
      // destination may still be held, so the next rename decides the outcome.
      try { remove(to); } catch {}
      sleep((options.baseDelayMs ?? 50) * (attempt + 1));
    }
  }
}

function sleepSync(ms: number): void {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
