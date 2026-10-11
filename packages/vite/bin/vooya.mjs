#!/usr/bin/env node
import { createToolchainJsonReport, formatToolchainReport, inspectToolchain } from "../dist/doctor.js";
import { inspectGoToolchain, formatGoToolchainReport } from "../dist/go-doctor.js";
import { cleanVooyaWorkspace } from "@vooya/build-core";

const parsed = parseDoctorArguments(process.argv.slice(2));
if (parsed.help) {
  console.log(usage());
} else if (parsed.error) {
  console.error(parsed.error);
  console.error(usage());
  process.exitCode = 1;
} else if (parsed.command === "clean") {
  const workspace = cleanVooyaWorkspace(process.cwd(), parsed.workspaceRoot);
  console.log(`Removed generated Vooya state from ${workspace.root}.`);
} else if (parsed.provider === "go") {
  const report = await inspectGoToolchain({ goPath: parsed.goPath, workspaceRoot: parsed.workspaceRoot });
  console.log(parsed.json ? JSON.stringify(report) : formatGoToolchainReport(report));
  if (!report.ok) process.exitCode = 1;
} else {
  const report = inspectToolchain({
    cargoPath: parsed.cargoPath,
    mode: parsed.mode,
    workspaceRoot: parsed.workspaceRoot,
  });
  console.log(parsed.json ? JSON.stringify(createToolchainJsonReport(report), null, 2) : formatToolchainReport(report));
  if (!report.ok) process.exitCode = 1;
}

export function parseDoctorArguments(args) {
  if (args[0] === "--help" || args[0] === "-h") return { help: true };
  if (args[0] !== "doctor" && args[0] !== "clean") return { error: "Unknown command." };

  let json = false;
  let provider;
  let goPath;
  let cargoPath;
  let mode;
  let workspaceRoot;
  for (let index = 1; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--help" || argument === "-h") return { help: true };
    if (argument === "--json") {
      if (args[0] !== "doctor") return { error: "--json is only available for vooya doctor." };
      json = true;
      continue;
    }
    if (argument === "--provider" || argument.startsWith("--provider=")) {
      const value = argument === "--provider" ? args[++index] : argument.slice("--provider=".length);
      if (args[0] !== "doctor" || provider !== undefined || !["rust", "go"].includes(value)) return { error: "--provider requires rust or go and may be used once with doctor." };
      provider = value;
      continue;
    }
    if (argument === "--go-path" || argument.startsWith("--go-path=")) {
      const value = argument === "--go-path" ? args[++index] : argument.slice("--go-path=".length);
      if (!value || value.startsWith("--") || goPath !== undefined) return { error: "--go-path requires a path and may be used once." };
      goPath = value;
      continue;
    }
    if (argument === "--toolchain") {
      const value = args[++index];
      if (args[0] !== "doctor" || !["auto", "system", "managed"].includes(value) || mode !== undefined) return { error: "--toolchain requires auto, system, or managed and may be used once with doctor." };
      mode = value;
      continue;
    }
    if (argument === "--cargo-path") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) return { error: "--cargo-path requires a path." };
      if (cargoPath !== undefined) return { error: "--cargo-path may be specified only once." };
      cargoPath = value;
      index += 1;
      continue;
    }
    if (argument.startsWith("--cargo-path=")) {
      const value = argument.slice("--cargo-path=".length);
      if (!value) return { error: "--cargo-path requires a path." };
      if (cargoPath !== undefined) return { error: "--cargo-path may be specified only once." };
      cargoPath = value;
      continue;
    }
    if (argument === "--workspace-root") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) return { error: "--workspace-root requires a path." };
      if (workspaceRoot !== undefined) return { error: "--workspace-root may be specified only once." };
      workspaceRoot = value;
      index += 1;
      continue;
    }
    if (argument.startsWith("--workspace-root=")) {
      const value = argument.slice("--workspace-root=".length);
      if (!value) return { error: "--workspace-root requires a path." };
      if (workspaceRoot !== undefined) return { error: "--workspace-root may be specified only once." };
      workspaceRoot = value;
      continue;
    }
    return { error: `Unknown argument: ${argument}` };
  }
  if (args[0] === "clean" && cargoPath !== undefined) {
    return { error: "--cargo-path is only available for vooya doctor." };
  }
  if (goPath !== undefined && (args[0] !== "doctor" || provider !== "go")) return { error: "--go-path requires doctor --provider go." };
  if (provider === "go" && (cargoPath !== undefined || mode !== undefined)) return { error: "--cargo-path and --toolchain apply only to the Rust provider." };
  return { command: args[0], cargoPath, workspaceRoot, json, ...(mode ? { mode } : {}), ...(provider ? { provider } : {}), ...(goPath ? { goPath } : {}) };
}

function usage() {
  return [
    "Usage:",
    "  vooya doctor [--toolchain auto|system|managed] [--json] [--cargo-path <path>] [--workspace-root <path>]",
    "  vooya doctor --provider go [--go-path <path>] [--json] [--workspace-root <path>]",
    "  vooya clean [--workspace-root <path>]",
  ].join("\n");
}
