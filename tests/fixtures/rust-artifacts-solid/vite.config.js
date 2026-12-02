import solid from "vite-plugin-solid";
import { vooya } from "@vooya/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    solid(),
    vooya({
      framework: "solid",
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
