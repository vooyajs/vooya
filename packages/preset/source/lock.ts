import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";

const ownerPattern = /^([1-9]\d*)-[0-9a-f-]+\.owner$/;

// Publish an initialized nonempty directory. Reapers only unlink the exact
// dead owner's file; they never recursively remove a possibly replaced lock.
export async function acquireInstallLock(path: string, timeoutMs = 30 * 60_000): Promise<() => void> {
  const owner = `${process.pid}-${randomUUID()}.owner`;
  const candidate = `${path}.candidate-${owner}`;
  reapDeadCandidates(path);
  mkdirSync(candidate);
  writeFileSync(join(candidate, owner), "", { flag: "wx" });
  const deadline = Date.now() + timeoutMs;
  try {
    while (true) {
      try {
        renameSync(candidate, path);
        return () => removeOwner(path, owner);
      } catch (error) {
        if (!["EEXIST", "ENOTEMPTY", "EPERM", "EACCES"].includes(errorCode(error))) throw error;
        let owners: string[] = [];
        try { owners = readdirSync(path); } catch (cause) { if (errorCode(cause) !== "ENOENT") throw cause; }
        for (const name of owners) {
          const pid = ownerPattern.exec(name)?.[1];
          if (!pid || !isDead(Number(pid))) continue;
          removeOwner(path, name);
        }
        if (Date.now() >= deadline) throw new Error(`Timed out waiting for managed toolchain installation at ${path}.`);
        await setTimeout(100);
      }
    }
  } finally { removeOwner(candidate, owner); }
}
function reapDeadCandidates(path: string): void {
  const directory = dirname(path);
  const prefix = `${basename(path)}.candidate-`;
  let entries: string[];
  try { entries = readdirSync(directory); } catch { return; }
  for (const name of entries) {
    if (!name.startsWith(prefix)) continue;
    const owner = name.slice(prefix.length);
    const pid = ownerPattern.exec(owner)?.[1];
    if (!pid || !isDead(Number(pid))) continue;
    // Leftovers are harmless; failing to clean one must not block the install.
    try { removeOwner(join(directory, name), owner); } catch {}
  }
}
function isDead(pid: number): boolean {
  try { process.kill(pid, 0); return false; } catch (error) {
    return errorCode(error) === "ESRCH";
  }
}
function removeOwner(path: string, owner: string): void {
  try { unlinkSync(join(path, owner)); } catch (error) { if (errorCode(error) !== "ENOENT") throw error; }
  try { rmdirSync(path); } catch (error) { if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(errorCode(error))) throw error; }
}

function errorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : "";
}
