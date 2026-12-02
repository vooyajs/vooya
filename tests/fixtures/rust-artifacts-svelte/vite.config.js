import { svelte } from "@sveltejs/vite-plugin-svelte";
import { vooya } from "@vooya/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    svelte(),
    vooya({
      framework: "svelte",
      rust: {
        artifacts: {
          light: { sourceRoot: "src/light" },
          heavy: {
            sourceRoot: "src/heavy",
            dependencies: {
              bevy_ecs: { version: "=0.18.1", defaultFeatures: false, features: ["std"] },
            },
          },
        },
      },
    }),
  ],
});
