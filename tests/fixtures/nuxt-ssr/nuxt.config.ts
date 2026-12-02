import { vooya } from "@vooya/vite";

export default defineNuxtConfig({
  compatibilityDate: "2026-09-30",
  app: { baseURL: "/storefront/" },
  devtools: { enabled: false },
  hooks: {
    "build:manifest"(manifest) {
      // Nuxt normally prefetches dynamic JS discovered on the rendered page.
      // Keep this user-activated panel off the network until the button click.
      const panel = manifest["components/OptionalPanel.vue"];
      if (panel) panel.prefetch = false;
    },
  },
  vite: { plugins: [
    vooya(process.env.VOOYA_NUXT_SINGLE_ARTIFACT ? {} : { rust: { artifacts: {
      initial: { sourceRoot: "src/initial" },
      optional: { sourceRoot: "src/optional" },
    } } }),
    {
      name: "assert-client-only-rust-bindings",
      transform(_code, id, options) {
        const file = id.replaceAll("\\", "/");
        if ((options?.ssr ?? this.environment.config.consumer === "server") &&
            file.includes("/.vooya/") && file.endsWith("/vooya_app.js")) {
          this.error("Nuxt SSR imported the browser's Rust/WASM bindings");
        }
      },
    },
  ] },
});
