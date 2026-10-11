import { fileURLToPath } from "node:url";
import { vooya } from "@vooya/vite";
const framework = process.env.VOOYA_GO_FRAMEWORK ?? "vue";
export default {
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  plugins: [vooya({
    framework,
    // Go-only builds must never try to select a Rust toolchain.
    toolchain: { cargoPath: "/vooya-test-no-rust/cargo", mode: "system" },
    go: { moduleRoot: "model", contractPath: "store.json", outputDir: `.vooya/go/${framework}` },
  })],
  build: { outDir: `dist/${framework}`, rollupOptions: { input: fileURLToPath(new URL(`${framework}.html`, import.meta.url)) } },
};
