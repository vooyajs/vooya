import { fileURLToPath } from "node:url";
import { vooya } from "@vooya/vite";
import solid from "vite-plugin-solid";
import { svelte } from "@sveltejs/vite-plugin-svelte";
const framework = process.env.VOOYA_GO_FRAMEWORK ?? "vue";
export default {
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  ssr: { noExternal: ["@vooya/svelte"] },
  plugins: [...(framework === "solid" ? [solid({ ssr: true })] : framework === "svelte" ? [svelte()] : []), vooya({
    framework,
    // Go-only builds must never try to select a Rust toolchain.
    toolchain: { cargoPath: "/vooya-test-no-rust/cargo", mode: "system" },
    go: { moduleRoot: "model", contractPath: "store.json", outputDir: `.vooya/go/${framework}` },
  })],
  build: { outDir: `dist/${framework}`, rollupOptions: { input: fileURLToPath(new URL(`${framework}.html`, import.meta.url)) } },
};
