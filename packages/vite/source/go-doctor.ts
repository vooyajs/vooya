import { resolveGoToolchain, type GoToolchainOptions } from "@vooya/provider-go";
import { resolveVooyaWorkspace } from "@vooya/build-core";

export async function inspectGoToolchain({ cwd = process.cwd(), workspaceRoot, ...options }: Partial<GoToolchainOptions> & { workspaceRoot?: string } = {}) {
  const workspace = resolveVooyaWorkspace(cwd, workspaceRoot);
  try {
    const toolchain = await resolveGoToolchain({ ...options, cwd });
    return { schemaVersion: 1, provider: "go", ok: true, workspaceRoot: workspace.root,
      target: { goos: "js", goarch: "wasm" }, toolchain,
      results: [
        { name: "Go compiler", status: "ok", detail: `${toolchain.path} (${toolchain.version})` },
        { name: "Go WASM runtime", status: "ok", detail: toolchain.supportScript },
      ] };
  } catch (cause) {
    return { schemaVersion: 1, provider: "go", ok: false, workspaceRoot: workspace.root,
      target: { goos: "js", goarch: "wasm" },
      results: [{ name: "Go toolchain", status: "error", detail: cause instanceof Error ? cause.message : String(cause) }] };
  }
}

export function formatGoToolchainReport(report: Awaited<ReturnType<typeof inspectGoToolchain>>): string {
  return ["Vooya doctor (Go)", "", ...report.results.map(({ name, status, detail }) => `[${status}] ${name}: ${detail}`),
    "", "target: js/wasm", `workspace: ${report.workspaceRoot}`].join("\n");
}
