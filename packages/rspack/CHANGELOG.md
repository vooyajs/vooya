# Changelog

Historical entries were reconstructed from published package metadata and release
snapshots; see [release history evidence](../../docs/maintainers/release-history.md).

## 0.2.0-alpha.2

### Patch Changes

- 4beedf4: Reject `rust.artifacts` in the Webpack and Rspack integrations before resolving the Rust toolchain, so a configuration that only Vite supports fails with the `artifact-config` diagnostic naming the Vite-only boundary instead of a toolchain error or a silently merged build. The shared guard is exported as `assertSingleRustArtifact` from `@vooya/provider-rust` and re-exported by `@vooya/build-core`; the single-artifact path is unchanged.
- 60a25c0: Promote the Vue/React Rust-file integrations from experimental to supported. Update package descriptions and setup guidance, and extend packed watch and development-server recovery acceptance to React alongside Vue. The supported contract covers production WASM/CSS, generated declarations, Components/Stores, props/events, lifecycle and rebuild recovery within the documented matrix.
  
  Use the current 0.2 alpha package graph; this support decision does not change npm release channels. Solid/Svelte on these bundlers, SSR, hydration, Module Federation and state-preserving Rust HMR remain outside the supported contract.
- Updated dependencies [3579265]
- Updated dependencies [4a407ca]
  - @vooya/compiler@0.2.0-alpha.1
  - @vooya/build-core@0.2.0-alpha.2

## 0.2.0-alpha.1

### Minor Changes

- ffdb8ce: Retire the custom component source format from the current development line.
  Compile ordinary Rust Components and Stores through schema-driven bindings in
  Vite, Webpack, and Rspack. Remove the old parser, formatter, loader branches,
  declaration exports, and `buildApplication({ components })` input. Migrate
  examples and acceptance fixtures to Rust and referenced CSS. Schema-generated
  React declarations retain the host `className` prop. Existing
  applications using removed inputs or APIs must follow the migration guide;
  historical releases retain their original behavior.

### Patch Changes

- Updated dependencies [040fef3]
- Updated dependencies [ffdb8ce]
  - @vooya/compiler@0.2.0-alpha.0
  - @vooya/build-core@0.2.0-alpha.1

## 0.2.0-alpha.0

### Minor Changes

- 9bb6287: Support Rust-file components and Stores in Webpack/Rspack with shared adapter module generation, scoped CSS and centralized declarations. Keep the legacy .voo path and verify Vue/React in clean packed production consumers.

  Normalize sourceRoot dot paths when selecting Rust modules and resolving schema imports, and exclude installed node_modules from Rust source discovery. Add clean packed Solid/Svelte browser and strict declaration acceptance on Vite 8.

  Keep Rust-file watch builds stable by preserving unchanged generated CSS and comparing only authored Rust/Cargo/style inputs. Verify Rust error recovery and new module detection without restarting the watcher.

### Patch Changes

- 9153983: Resolve Rust file mappings only when a Rust module is imported, keeping legacy component builds independent of those mappings. Preserve Rust edits made during Webpack and Rspack builds so watch mode compiles the latest source.
- Updated dependencies [4230642]
- Updated dependencies [0c50316]
- Updated dependencies [e17b0cc]
- Updated dependencies [9bb6287]
- Updated dependencies [6859de4]
  - @vooya/build-core@0.2.0-alpha.0

## 0.1.0-beta.0

### Patch Changes

- cca8100: Prepare the first 0.1 beta package set for Rust-file authoring. Keep internal
  dependencies aligned with the reviewed beta versions. Vue and React with Vite
  remain the supported path; experimental adapters retain their documented limits.
  Authors still provide a Rust/WASM toolchain; managed preset installation is
  planned separately for 0.2.
- Updated dependencies [cca8100]
- Updated dependencies [c4a2698]
- Updated dependencies [c4a2698]
- Updated dependencies [1e3e000]
  - @vooya/build-core@0.1.0-beta.0
  - @vooya/compiler@0.1.0-beta.0

## 0.1.0-alpha.13

- Use build-core alpha.13 for conventional multi-file Rust module lookup and authored diagnostic locations.
- Published internal dependencies: `@vooya/build-core@0.1.0-alpha.13`, `@vooya/compiler@0.1.0-alpha.12`.

## 0.1.0-alpha.12

- Generate Vue/React components using the shared component bridge object. This release does not add Solid/Svelte source authoring to Rspack.
- Published internal dependencies: `@vooya/build-core@0.1.0-alpha.12`, `@vooya/compiler@0.1.0-alpha.12`.

## 0.1.0-alpha.11

- Update the shared compiler/build-core dependencies for alpha.11; Rspack adapter implementation is unchanged from alpha.10.
- Published internal dependencies: `@vooya/build-core@0.1.0-alpha.11`, `@vooya/compiler@0.1.0-alpha.11`.

## 0.1.0-alpha.10

- Update shared build dependencies for Rust authoring and scoped-style fixes; the adapter support boundary remains experimental Vue/React `.voo` authoring.
- Remove the deprecated `cacheRoot` option; use `workspaceRoot`.
- Published internal dependencies: `@vooya/build-core@0.1.0-alpha.10`, `@vooya/compiler@0.1.0-alpha.10`.

## 0.1.0-alpha.9

- Use the disposable `.vooya/` workspace and generated declaration paths.
- Published internal dependencies: `@vooya/build-core@0.1.0-alpha.9`, `@vooya/compiler@0.1.0-alpha.9`.

## 0.1.0-alpha.8

- First experimental Rspack 2.1/Rsbuild integration for Vue/React source `.voo` components using the shared Rust/WASM build core.
- Support watched Rust dependencies, content-addressed WASM/runtime modules, development reload, and mapped diagnostics.
- Published internal dependencies: `@vooya/build-core@0.1.0-alpha.8`, `@vooya/compiler@0.1.0-alpha.8`.
