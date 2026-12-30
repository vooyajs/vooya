import { defineConfig } from "vite";
import { prebuilt } from "./provider.js";

export default defineConfig({
  base: "/preview/lab/",
  plugins: [prebuilt({
    formatVersion: 1,
    provider: "counter-fixture@1",
    loader: "loader.js",
    assets: [
      { path: "loader.js", kind: "javascript", required: true, loadAs: "module" },
      { path: "counter.wasm", kind: "wasm", required: true, loadAs: "bytes" },
      { path: "seed.data", kind: "data", required: true, loadAs: "bytes" },
    ],
    watchFiles: [],
  })],
});
