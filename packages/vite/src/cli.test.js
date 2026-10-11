import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const cli = resolve(import.meta.dirname, "../bin/vooya.mjs");

test("vooya clean removes only generated workspace entries", () => {
  const root = mkdtempSync(resolve(tmpdir(), "vooya-clean-"));
  try {
    mkdirSync(resolve(root, ".vooya/build"), { recursive: true });
    writeFileSync(resolve(root, ".vooya/build/generated.txt"), "generated");
    writeFileSync(resolve(root, ".vooya/keep.txt"), "user-owned");
    const result = spawnSync(process.execPath, [cli, "clean"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Removed generated Vooya state/);
    assert.equal(existsSync(resolve(root, ".vooya/build")), false);
    assert.equal(existsSync(resolve(root, ".vooya/keep.txt")), true);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("vooya clean honors an explicit workspace root", () => {
  const root = mkdtempSync(resolve(tmpdir(), "vooya-clean-"));
  try {
    mkdirSync(resolve(root, ".generated/build"), { recursive: true });
    const result = spawnSync(
      process.execPath,
      [cli, "clean", "--workspace-root", ".generated"],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(resolve(root, ".generated")), false);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("doctor --json emits a parseable failure report without exposing the environment", () => {
  const root = mkdtempSync(resolve(tmpdir(), "vooya-doctor-json-"));
  try {
    const canary = "not-a-real-secret-cli-canary";
    const result = spawnSync(process.execPath, [cli, "doctor", "--json", "--cargo-path", resolve(root, "missing-cargo")], {
      cwd: root, encoding: "utf8", env: { ...process.env, VOOYA_REVIEW_CANARY: canary },
    });
    assert.equal(result.status, 1);
    const report = JSON.parse(result.stdout);
    assert.equal(report.schemaVersion, 1);
    assert.equal(report.ok, false);
    assert.equal(report.cargo.path, resolve(root, "missing-cargo"));
    assert.equal(result.stdout.includes(canary), false);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("clean rejects --json before removing generated files", () => {
  const root = mkdtempSync(resolve(tmpdir(), "vooya-clean-json-"));
  try {
    mkdirSync(resolve(root, ".vooya/build"), { recursive: true });
    const result = spawnSync(process.execPath, [cli, "clean", "--json"], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--json is only available for vooya doctor/);
    assert.equal(existsSync(resolve(root, ".vooya/build")), true);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("Go diagnostics report missing Go without probing Rust or exposing environment", () => {
  const root = mkdtempSync(resolve(tmpdir(), "vooya-doctor-go-"));
  try {
    const canary = "go-doctor-environment-canary";
    const result = spawnSync(process.execPath, [cli, "doctor", "--provider", "go", "--json", "--go-path", resolve(root, "missing-go")], {
      cwd: root, encoding: "utf8", env: { ...process.env, VOOYA_REVIEW_CANARY: canary, PATH: "" },
    });
    assert.equal(result.status, 1);
    const report = JSON.parse(result.stdout);
    assert.equal(report.provider, "go");
    assert.equal(report.ok, false);
    assert.deepEqual(report.target, { goos: "js", goarch: "wasm" });
    assert.match(report.results[0].detail, /missing-go/);
    assert.doesNotMatch(result.stdout, /cargo|rustc|wasm-bindgen|go-doctor-environment-canary/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("doctor rejects conflicting provider options and protects clean", () => {
  for (const args of [
    ["doctor", "--provider", "go", "--cargo-path", "cargo"],
    ["doctor", "--provider", "go", "--toolchain", "system"],
    ["doctor", "--go-path", "go"], ["doctor", "--provider", "unknown"],
    ["doctor", "--provider", "go", "--provider", "rust"],
    ["clean", "--provider", "go"], ["clean", "--go-path", "go"],
  ]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /requires|apply only/);
  }
});
