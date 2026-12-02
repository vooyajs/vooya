import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

for (const provider of ["native", "go", "tinygo"]) {
  const script = fileURLToPath(new URL(`./${provider}/build.mjs`, import.meta.url));
  execFileSync(process.execPath, [script], { stdio: "inherit" });
}
