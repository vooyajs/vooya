import { fileURLToPath } from "node:url";
import { vooyaGo } from "@vooya/provider-go/vite";
const framework = process.env.VOOYA_GO_FRAMEWORK ?? "vue";
export default {
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  plugins: [vooyaGo({ moduleRoot: "model", contractPath: "store.json", framework, outputDir: `.vooya/go/${framework}` })],
  build: { outDir: `dist/${framework}`, rollupOptions: { input: fileURLToPath(new URL(`${framework}.html`, import.meta.url)) } },
};
