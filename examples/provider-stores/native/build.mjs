import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL(".", import.meta.url));
const output = join(cwd, "generated");
const zig = process.env.ZIG || "zig";
const version = execFileSync(zig, ["version"], { encoding: "utf8" }).trim();
if (version !== "0.15.2") {
  throw new Error(`Use Zig 0.15.2 to reproduce the native Store examples (found ${version})`);
}
mkdirSync(output, { recursive: true });
const stage = mkdtempSync(join(output, "build-"));
const symbols = ["counter_count", "counter_add", "counter_reset", "counter_label", "counter_label_len"];
try {
  for (const [name, compiler] of [["zig", "build-exe"], ["c", "cc"], ["cpp", "c++"]]) {
    const source = `counter.${name}`;
    const dest = join(stage, name + ".wasm");
    const args = name === "zig"
      ? [compiler, source, "-target", "wasm32-freestanding", "-O", "ReleaseSmall", "-fno-entry",
        ...symbols.map(symbol => "--export=" + symbol), "-femit-bin=" + dest]
      : [compiler, "-target", "wasm32-freestanding", "-Oz", "-nostdlib", "-Wl,--no-entry",
        ...symbols.map(symbol => "-Wl,--export=" + symbol), "-Wl,--strip-all", source, "-o", dest];
    execFileSync(zig, args, { cwd, stdio: "inherit" });
  }
  for (const name of ["zig", "c", "cpp"]) {
    renameSync(join(stage, name + ".wasm"), join(output, name + ".wasm"));
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
