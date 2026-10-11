# `@vooya/vite`

Compile Rust components and stores from ordinary `.rs` files with Vite `>=7 <9`
and import them as Vue, React, Solid, or Svelte modules. The retired `.voo`
path remains in repository regression fixtures only and is not a supported
authoring format.

```sh
npm install --save-dev @vooya/vite@beta
npm install @vooya/vue@beta
```

```js
import vue from "@vitejs/plugin-vue";
import { vooya } from "@vooya/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [vue(), vooya()],
});
```

The plugin builds one application-local WASM module in the disposable
`.vooya/` workspace and mirrors declarations under `.vooya/types`. TypeScript
projects must configure `allowArbitraryExtensions: true` and
`rootDirs: [".", ".vooya/types"]`. Source compilation currently requires Cargo,
the `wasm32-unknown-unknown` target, and the matching `wasm-bindgen` CLI.

Rust dependency defaults are read from the nearest `Cargo.toml`. Values passed
to `vooya({ rust })` override same-named manifest dependencies; without either,
the generated crate uses Vooya's defaults. Manifest paths are relative to that
manifest, while explicit plugin paths are relative to the application root.
Regular packages and workspace dependencies are supported. Vooya still owns
the exact generated `vooya`/`vooya-core`, `wasm-bindgen`, `js-sys`, and
`web-sys` versions or sources; inherited `web-sys` features remain available.

Rust schema generation produces a framework-neutral Component/Store bridge.
The selected Vue, React, Solid, or Svelte adapter supplies native lifecycle and
reactivity semantics; the bridge is generated output, not a stable IR for
applications to author directly.

Multi-file components keep one importable, schema-owning Rust root such as
`src/MathLab.rs`. That file may use normal `mod` declarations backed by
`src/MathLab/spec.rs`, `src/MathLab/axes.rs`, or deeper module directories.
Vooya copies and watches the complete source tree, maps Cargo diagnostics back
to those authored helpers, and exposes only files containing a Component or
Store schema to JavaScript. Nested public components are also supported when a
conventional `mod.rs` chain makes them reachable from the configured source
root. Use `rust.entry` when the application already owns a crate root.

Use `npx vooya clean` to remove generated state.

Format components with `npx voo-format src` or check them with
`npx voo-format --check src`.

## Experimental Go Stores (unreleased)

The current source branch also accepts Go through the same entry:

```js
vooya({
  framework: "vue", // or "react", "solid", "svelte"
  go: { moduleRoot: "model", contractPath: "store.json" },
  // rust: { sourceRoot: "src/rust" }, // enable both languages when needed
  workspace: { root: ".vooya" },
});
```

With only `go`, no Rust toolchain is selected or invoked. Configuring both
`rust` and `go` builds both providers with the shared framework and workspace.
With neither, the existing Rust default is preserved. Go outputs live under
`<workspace.root>/go/<StoreName>`. A `go.outputDir` override must stay in a
dedicated subdirectory of `<workspace.root>/go/` without symbolic links in that
Go output tree. Use `workspace.root` to relocate generated state; `vooya clean
--workspace-root <path>` removes both Go and Rust artifacts from that workspace.
Go currently supports Vue/React/Solid/Svelte Stores only; Go Components are not implemented.
See the [Go Store guide](../provider-go/README.md) for the SDK and contract.

Use `vooya doctor --provider go [--go-path <path>]` for the Go compiler and its
matching browser runtime. The default `vooya doctor` continues to inspect Rust.
