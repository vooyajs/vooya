import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

import { VooyaUserError } from "./errors.js";

const sleepCell = new Int32Array(new SharedArrayBuffer(4));
const ownerPattern = /^([1-9]\d*)-[0-9a-f-]{36}\.owner$/;
/** Windows can briefly refuse to read or remove a path that another handle still holds. */
const transientCodes = new Set(["EPERM", "EACCES", "EBUSY"]);
const maxAttempts = 10;

/** A local-filesystem, same-host lock. Publish only initialized, nonempty
 * directories. Never recursively remove the shared pathname: another process
 * may already have installed its own directory there. PID reuse deliberately
 * fails closed; age alone is not evidence that a build has stopped.
 * `timeoutMs` bounds the wait for another build, not the brief retries of a
 * call that the file system refuses. */
export function acquireBuildLock(
  workspaceRoot: string,
  { timeoutMs = 30_000, retryMs = 50 }: { timeoutMs?: number; retryMs?: number } = {},
): () => void {
  mkdirSync(workspaceRoot, { recursive: true });
  const lockPath = resolve(workspaceRoot, ".build.lock");
  const owner = `${process.pid}-${randomUUID()}.owner`;
  const candidate = `${lockPath}.candidate-${owner}`;
  reapDeadCandidates(lockPath);
  mkdirSync(candidate);
  try {
    writeFileSync(resolve(candidate, owner), "", { flag: "wx" });
    const deadline = performance.now() + timeoutMs;
    while (true) {
      try {
        // Windows renames a directory over a file, even over the PID file of a live build.
        if (statLock(lockPath)?.isFile()) throw Object.assign(new Error(`${lockPath} is a PID file`), { code: "EEXIST" });
        renameSync(candidate, lockPath);
        let released = false;
        return () => {
          if (released) return;
          released = true;
          removeOwner(lockPath, owner);
        };
      } catch (cause) {
        // Windows can report EPERM/EACCES for an existing destination directory.
        // A concurrently removed destination is retried on the next iteration.
        if (!["EEXIST", "ENOTEMPTY", "EPERM", "EACCES", "EISDIR", "ENOTDIR"].includes(errorCode(cause))) throw cause;
        recoverDeadOwner(lockPath);
        if (performance.now() >= deadline) {
          throw new VooyaUserError(`Timed out waiting for the Vooya build workspace at ${workspaceRoot}. Another build may still be running.`, { kind: "workspace-lock", cause });
        }
        Atomics.wait(sleepCell, 0, 0, retryMs);
      }
    }
  } finally {
    // A successfully renamed candidate no longer exists. Only our private
    // directory is cleaned here, including an initialization/write failure.
    removeOwner(candidate, owner);
  }
}

/** A process that dies before its rename leaves its private directory behind,
 * empty when it had not written the owner file yet. */
function reapDeadCandidates(lockPath: string): void {
  const workspaceRoot = dirname(lockPath);
  const prefix = `${basename(lockPath)}.candidate-`;
  let entries;
  try { entries = readdirSync(workspaceRoot, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const { name } = entry;
    // A link of that name is not ours, and a removal through it would reach another directory.
    if (!entry.isDirectory() || !name.startsWith(prefix)) continue;
    const owner = name.slice(prefix.length);
    const match = ownerPattern.exec(owner);
    if (!match || !isDead(Number(match[1]))) continue;
    // A leftover is harmless: one that cannot be removed now must neither
    // block nor delay this build. The next acquisition tries again.
    try { removeOwner(resolve(workspaceRoot, name), owner, 1); } catch {}
  }
}

function statLock(lockPath: string) {
  return retryRefused(() => lstatSync(lockPath), ["ENOENT"]);
}

function recoverDeadOwner(lockPath: string): void {
  const stat = statLock(lockPath);
  if (!stat) return;
  if (stat.isFile()) {
    // Migration from the original PR's PID file. unlink cannot delete a newly
    // installed directory, even if another reaper replaced the stale file.
    let pid;
    try { pid = Number(readFileSync(lockPath, "utf8").trim()); } catch (cause) {
      if (["ENOENT", "EISDIR", "EACCES", "EPERM"].includes(errorCode(cause))) return;
      throw cause;
    }
    if (Number.isSafeInteger(pid) && pid > 0 && isDead(pid)) {
      try { unlinkSync(lockPath); } catch (cause) {
        if (!["ENOENT", "EISDIR", "EPERM", "EACCES"].includes(errorCode(cause))) throw cause;
      }
    }
    return;
  }
  if (!stat.isDirectory()) return;
  const owners = retryRefused(() => readdirSync(lockPath), ["ENOENT", "ENOTDIR"]);
  if (!owners) return;
  for (const owner of owners) {
    const match = ownerPattern.exec(owner);
    if (match && isDead(Number(match[1]))) removeOwner(lockPath, owner);
  }
  removeEmptyDirectory(lockPath);
}

function isDead(pid: number): boolean {
  try { process.kill(pid, 0); return false; } catch (cause) {
    // EPERM and unknown failures are not proof of death.
    return errorCode(cause) === "ESRCH";
  }
}

function removeOwner(directory: string, owner: string, attempts = maxAttempts): void {
  retryRefused(() => unlinkSync(resolve(directory, owner)), ["ENOENT", "ENOTDIR"], attempts);
  removeEmptyDirectory(directory, attempts);
}

function removeEmptyDirectory(directory: string, attempts = maxAttempts): void {
  retryRefused(() => rmdirSync(directory), ["ENOENT", "ENOTEMPTY", "EEXIST", "ENOTDIR"], attempts);
}

/** The result of `call`, or undefined when it fails with a `settled` code. Both
 * removals are safe to repeat: the owner's file name is unique, and rmdir
 * refuses a directory in which another process has installed its own lock. */
function retryRefused<T>(call: () => T, settled: string[], attempts = maxAttempts): T | undefined {
  for (let attempt = 1; ; attempt += 1) {
    try { return call(); } catch (cause) {
      const code = errorCode(cause);
      if (settled.includes(code)) return undefined;
      if (!transientCodes.has(code) || attempt >= attempts) throw cause;
      Atomics.wait(sleepCell, 0, 0, 20 * attempt);
    }
  }
}

function errorCode(cause: unknown): string {
  return (cause as NodeJS.ErrnoException)?.code ?? "";
}
