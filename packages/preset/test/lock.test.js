import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { acquireInstallLock } from "../lib/lock.js";

const temporary = () => mkdtempSync(join(tmpdir(), "vooya-lock-test-"));

function deadPid() {
  const child = spawnSync(process.execPath, ["-e", ""]);
  if (!child.pid) throw new Error("Could not start a short-lived child process.");
  return child.pid;
}

test("reaps orphaned lock candidates from dead processes", async () => {
  const root = temporary();
  const path = join(root, "install.lock");
  try {
    const pid = deadPid();
    const owner = `${pid}-${randomUUID()}.owner`;
    const candidate = `${path}.candidate-${owner}`;
    mkdirSync(candidate);
    writeFileSync(join(candidate, owner), "");
    const emptyOwner = `${pid}-${randomUUID()}.owner`;
    mkdirSync(`${path}.candidate-${emptyOwner}`);

    const release = await acquireInstallLock(path);
    release();

    assert.deepEqual(readdirSync(root), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("preserves lock candidates owned by live processes", async () => {
  const root = temporary();
  const path = join(root, "install.lock");
  try {
    const owner = `${process.pid}-${randomUUID()}.owner`;
    const candidate = `${path}.candidate-${owner}`;
    mkdirSync(candidate);
    writeFileSync(join(candidate, owner), "");

    const release = await acquireInstallLock(path);
    release();

    assert.deepEqual(readdirSync(root), [`install.lock.candidate-${owner}`]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
