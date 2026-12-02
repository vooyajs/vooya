import { defineConfig } from "vite";
import { freestandingWasm } from "@vooya-labs/freestanding-vite";

export default defineConfig({
  base: "/fixtures/native/",
  plugins: [freestandingWasm()],
});
