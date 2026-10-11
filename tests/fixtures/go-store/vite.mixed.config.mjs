import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { vooya } from "@vooya/vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  plugins: [vooya({
    framework: "vue",
    workspace: { root: ".vooya/mixed" },
    rust: { sourceRoot: "rust" },
    go: { moduleRoot: "model", contractPath: "store.json" },
  })],
  build: { outDir: "dist/mixed", rollupOptions: { input: fileURLToPath(new URL("mixed.html", import.meta.url)) } },
});
