# Compatibility matrix

This page records the supported paths and integration tests in this repository.
The beta table describes published packages; the additions below describe
the opt-in 0.2 alpha scope. Each entry covers its named
consumer path. Check [package versions](status.md) before applying a row;
[release lines](../maintainers/release-lines.md) explains the maintenance boundary.

## Beta framework capabilities

All four adapter packages first shipped at `0.1.0-beta.0` on the npm `beta`
channel. **Published** describes package availability; **supported** describes
the narrower integration contract. Beta does not mean every host-framework
feature is implemented.

| Capability / evidence | Vue 3 | React 19 | Solid 1.9 | Svelte 5 |
| --- | --- | --- | --- | --- |
| Beta support level | Supported | Supported | Experimental | Experimental |
| Rust-file Component mount, prop update, callback/event | Verified | Verified | Verified | Verified |
| Instance-scoped Store actions and reactive snapshots | `Ref` (`state.value`) | Snapshot (`state`) | `Accessor` (`state()`) | `Readable` (`$state`) |
| Generated component/Store declarations, owned struct and unit-enum types | Implemented | Implemented | Implemented | Implemented |
| Lifecycle coverage | Mount/unmount and late Store resolution | StrictMode cleanup and late Store resolution | Owner cleanup and late Store resolution in adapter tests | Component and Store disposed once on child unmount |
| Rust-file production browser fixture | Vite 7 + Chromium | Vite 7 + Chromium | Vite 7 + Chromium | Vite 7 + Chromium |
| Separate clean packed consumer acceptance in the published release | Verified | Verified | Not yet covered | Not yet covered |
| npm-registry consumer acceptance | Verified | Verified | Not yet covered | Not yet covered |
| SSR / hydration / slots in published beta | Not supported | Not supported | Not supported | Not supported |

The [beta.0 release run](https://github.com/vooyajs/vooya/actions/runs/36614375254)
passed `verify:release`, including `test:rust-vue`, `test:rust-react`,
`test:rust-solid`, and `test:rust-svelte`. Adapter tests and the shared
build-core declaration tests supplement these browser fixtures. Publishing all
ten packages and checking their registry metadata does not substitute for the
separate Vue/React clean-consumer tests (`test:packed-release` and `test:registry`).

Beta.0 also preserves React's ready `null` Store snapshot and Vue's omitted
optional Boolean prop (`Option::None`, rather than `Some(false)`). Solid and
Svelte already preserve those values; the React/Vue fixes do not imply those
adapters were absent from earlier builds.

**Alpha source-fixture evidence:** `test:vite8-frameworks` installs Vue, React, Solid and
Svelte in separate clean tarball consumers on Vite 8.2.1. It covers production
Chromium interactions, strict generated declarations, development Rust edits,
compiler-error recovery, rapid saves and host component edits.
Svelte uses `@sveltejs/vite-plugin-svelte` 7.1.2 on Vite 8. These are packed source fixtures, not independent npm-registry browser evidence
for Solid/Svelte; both adapters remain experimental. SvelteKit is not covered.
See [Getting started](../guide/getting-started.md) for all four configurations.

## Framework and host-tool minimums

These rows combine published minimums with explicitly marked source-only
experiments. Octane and the newer Vapor fixture are not additions to the
published beta support table above.

| Layer | Minimum version | Status | Evidence and boundary |
| --- | --- | --- | --- |
| Node.js | `^20.19.0 \|\| >=22.12.0` | Supported | Source quickstarts run on Ubuntu + Node 20, macOS + Node 22, Windows + Node 22; the full release gate runs on Ubuntu + Node 22 |
| Vue | `>=3.5.2 <4` | Supported | Strict adapter declaration checks pass from 3.5.2 through 3.5.41; current-source Vue 3.6/Vapor evidence is listed separately below; 3.5.0 and 3.5.1 are outside the supported type boundary |
| React | `>=19` | Supported | Browser fixtures cover 19.0.0 and 19.2.0; React 18 is below the supported minimum |
| Solid | `>=1.9 <2` | Experimental | Vite 7 production browser fixture covers a Rust-file component, callback event, and Accessor-backed Store update; adapter unit tests cover owner cleanup and late resolution |
| Svelte | `>=5 <6` | Experimental | Svelte 5 + Vite 7 production Chromium fixture covers Component mount/callback, Store action, Component prop update, generated `Readable` declarations, and Component/Store owner cleanup |
| Octane | `0.9.0` | Private workspace experiment; excluded from 0.2 | Independent packed fixture with `@octanejs/vite-plugin` 0.2.1 on Vite 8.0.16 covers Component/Store isolation, props/events, disposal/remount and strict declarations; Node >=22.22.2; no npm release or SSR claim |
| React 19 Rust-file authoring | Vite 7 | Supported beta path | Production build and browser interaction cover an instance-scoped store, `useSyncExternalStore`, atomic component prop updates, and StrictMode cleanup |
| Vue Vapor | Vue 3.6 experimental | Current-source fixture, experimental | Vite 8 + Vue 3.6.0-beta.17 mounts a Rust-file component when the app uses Vue's `vaporInteropPlugin`; Vapor remains an upstream Vue opt-in |

## Current-source browser fixtures

Commands in this section run the checkout; later main commits may include unpublished changes.
Only the release evidence above establishes the npm beta boundary.

| Consumer path | Verified behavior | Evidence |
| --- | --- | --- |
| Vue 3 Rust-file component/store | Vite 7 production build, scoped CSS, store action and snapshot-driven component update | `npm run test:rust-vue`; packed source quickstarts run on the OS/Node jobs in `.github/workflows/verify.yml` |
| React 19 Rust-file component/store | Vite 7 production build, StrictMode mount, store action and snapshot-driven component update | `npm run test:rust-react` |
| Solid 1.9 Rust-file component/store | Vite 7 production build, callback event, Store action, and signal/Accessor-driven DOM update; adapter tests cover owner-scoped disposal | `npm run test:rust-solid`; `npm run test:solid` |
| Svelte 5 Rust-file component/store | Vite 7 production build, callback event, Store action, prop update, `Readable` declaration, no Chromium runtime error, and exactly one Component handle plus generated Store disposal after child unmount | `npm run test:rust-svelte` |
| Octane 0.9 Rust-file component/store | Native client components and Stores, independent instances, prop/event updates, generated types and unmount/remount | `npm run test:rust-octane` (independent private experiment, outside the public release gate) |
| Rust-file Vite development path | Rust source edit, failed rebuild recovery, subsequent successful rebuild, and full reload | `npm run test:rust-hmr` |
| Rust `rsx!` DOM runtime | Signal text/attribute updates, owned events, conditional `if`/`else`, keyed `for` reorder and DOM identity, disposal | `npm run test:rsx` |
| Vue TaskList | Reactive state, keyed rows, filtering, validation error state | `npm run test:e2e` (tasks target) |
| Vue DataGrid | Filter, sort, virtual scroll, local measurement control | `npm run test:e2e` (benchmark target) |
| Vue Canvas scatter | 150,000-point initial island, point-count update, zoom/reset, no page or console error | `npm run test:e2e:scatter` |

## Unreleased current-source evidence

The capabilities below keep a current-source evidence boundary: their named
fixtures run against packages built from this checkout, not a clean npm-registry
consumer. A row records source fixture evidence, not a broader published support
claim; check [project status](status.md) for published package versions.

| Capability | Status | Evidence | Package / framework / bundler boundary | Behavior covered | Known exclusions |
| --- | --- | --- | --- | --- | --- |
| Typed synchronous Store action results ([contract](../concepts/store.md#contract)) | Current-source alpha evidence | `npm run test:rust-vue`; `npm run test:rust-react` (Vite 7 production Chromium fixtures); `node tests/adapter-store-types.mjs` | Source-built core, compiler, provider and Vue/React adapter packages on Vite 7; generated declarations from the Rust provider | Generated result declarations for `()`, owned scalar/struct values and the recognized `Result` spellings; successful values, mutation-then-error dispatch (the snapshot and notifications update before the error is thrown), unchanged-snapshot identity, and listener/Store disposal | Solid/Svelte typed-result browser evidence is not yet established; typed Store domain events are not supported; no automatic rollback on error; aliases of the whole `Result` type and handwritten conversions without metadata are outside the contract; no clean npm-registry consumer evidence |
| Copied typed arrays through `voo::Buffer<T>` ([RFC 0012](../rfcs/0012-typed-buffers.md)) | Current-source alpha evidence | `npm run test:rust-react` (Vite 7 production Chromium fixture); `npm run test:build-core` schema/declaration tests | Source-built core, compiler, provider and React adapter packages on Vite 7; generated declarations from the Rust provider | `Buffer<u8>`/`Buffer<f32>` action parameters and results copy into/from `Uint8Array`/`Float32Array`; wrong JS input is rejected with an ABI error; schema and declaration tests cover the eight numeric element types | Vue/Solid/Svelte browser buffer evidence and browser verification of component props/events, snapshots and struct fields are not established; zero-copy views, 64-bit integer element types and `Uint8ClampedArray` are excluded; no clean npm-registry consumer evidence |
| Async Store actions (`async fn`) ([RFC 0013](../rfcs/0013-async-store-actions.md)) | Current-source alpha evidence | `npm run test:rust-react` (Vite 7 production Chromium fixture); `npm run test:build-core` declaration/macro tests | Source-built core, compiler, provider and React adapter packages on Vite 7; generated declarations from the Rust provider | `async fn` actions take `store: voo::Store<Self>` and return a `Promise`; commits go through `store.dispatch`; `Err`, invalid arguments and disposed-handle calls reject; promises settle after disposal without notifying; async schema flag and receiver rejection are checked | Vue/Solid/Svelte async browser evidence and typed Store domain events are not established; work stays on the main thread (no Worker offload); no `&mut self` receiver; no clean npm-registry consumer evidence |
| Independent Rust/WASM artifact groups ([guide](../guide/isolated-artifacts.md)) | Current-source alpha evidence | `npm run test:rust-artifacts` (packed source consumers on Vite 7 and Vite 8); `npm run test:rust-artifacts-bundler-rejection` | Source-built core, compiler, provider, Vite plugin and `artifact-config` capability; Vite 7/8 only | Two isolated groups with separate Cargo inputs and type graphs, a light initial group plus a lazily loaded second group, production lazy requests/initialization, a failed group preserving a live sibling, development rebuild isolation, and route disposal/remount; packed Webpack 5 and Rspack 2 consumers reject `rust.artifacts` with the `artifact-config` Vite-only diagnostic without emitting WASM | Vite-only: Webpack/Rspack isolated artifacts, SSR/server-Rust rendering, precompiled component format, state-preserving HMR or arbitrary artifact-graph guarantee; Vue-only framework coverage (React/Solid/Svelte isolated-artifact support is unverified; see [#253](https://github.com/vooyajs/vooya/issues/253)); no clean npm-registry consumer evidence |

## Supported Rust-file bundlers

Rspack and Webpack are **supported first-party integrations for Vue and React**.
This is a compatibility commitment for the paths below; npm packages remain on
the [0.2 alpha graph](next-release.md). The older non-Vite beta packages do not
provide this Rust-file path. Supporting an integration does not imply a stable
npm version or every feature of its host bundler.

| Integration | Supported path | Acceptance |
| --- | --- | --- |
| Rspack / Rsbuild | Vue/React Rust Components and Stores on Rspack; Vue/React component development through Rsbuild | Rspack 2.1.10, Rsbuild 2.1.13; `test:rust-bundlers` and `test:rspack` |
| Webpack 5 | Vue/React Rust Components and Stores, production and development | Webpack 5.109.2 production/watch/dev-server browser tests and 5.101.0 production regression; `test:rust-bundlers` and `test:webpack` |

The packed consumers check emitted WASM and scoped CSS, generated declarations,
Store actions, props/events, unmount/remount, and `rust.sourceRoot: "."`.
**Both Vue and React** watch fixtures cover invalid Rust and recovery, linked
CSS updates, new `.rs` files, saves during compilation, deletion recovery, and
idle convergence without generated-output rebuild loops. Rsbuild and Webpack Dev
Server fixtures also check browser updates after Rust edits and recovery for both
frameworks; Webpack additionally checks path-dependency edits and rapid saves.
These three acceptance commands run on pull requests in the integration
compatibility workflow. Applications supply their normal framework transforms,
HTML and CSS rules.

These are fresh source-tarball consumers with Chromium coverage. Rslib 0.23.2
has production-library-output evidence, not Store/library-consumer acceptance.
The two bundlers differ on Cargo path-dependency watching: Webpack 5 observes
edits to an application-local Cargo path dependency and rebuilds without a
restart, while the current Rspack Vue/React watch coverage verifies invalid
Rust and recovery, CSS updates, new modules, saves during compilation, deletion
recovery and convergence but still requires a development-server restart after
a path-dependency edit. That difference is tracked in #243 and is not a claim
that Rspack cannot support path-dependency watching in a future revision.
SSR/Next.js, hydration, Module Federation,
state-preserving Rust HMR, and a separate exact-registry browser matrix for each
bundler combination remain outside this supported contract. Wider OS/browser
coverage is not inferred from the named fixtures.

### Experimental Solid and Svelte production builds

`npm run test:rust-bundlers` also builds separate source-tarball consumers for
Solid 1.9.15 and Svelte 5.56.10 on Webpack 5.109.2 and Rspack 2.1.10. Chromium
checks a Rust Store action, the resulting prop and event, scoped CSS, and a
fresh counter after unmount/remount. The Solid consumer uses `solid-js/h`.
The Svelte consumer uses `svelte-loader` 3.2.4 for both the app and the
`.svelte` host in `@vooya/svelte`. These four checks cover production only.
Watch, dev servers, Rsbuild and npm registry installs remain unverified for
these combinations.

## Why some implemented integrations remain experimental

| Integration | Implemented and exercised | Remaining acceptance gaps |
| --- | --- | --- |
| Managed preset | Pinned tools, isolated cache, checksums, locking and retries; three-platform packed consumers and [fresh-cache registry consumers](https://github.com/vooyajs/vooya/actions/runs/37583146228) | Physically Rust-free hosts and interrupted full-install recovery; native SDK/linker remains required; musl Linux and Windows arm64 are not managed targets |

The [current alpha release record](../maintainers/releases/0.2-alpha-refresh.md#verification-and-evidence)
separates source-tarball and exact-registry evidence. These are implemented
features with bounded evidence. Removing the custom source
format does not fill the unrelated acceptance gaps or change an old npm release.

## Current-source bundler/toolchain matrix

These entries run against tarballs built from the checkout in a fresh temporary
consumer. They are source evidence, not proof that installing npm `@beta`
provides Vite+ four-framework support or Webpack/Rspack Rust-file integration.
The evidence and boundary columns state the exact checks exercised by each
toolchain; a production smoke does not imply development-server or HMR support.

| Toolchain | Version range / tested version | Evidence | Boundary |
| --- | --- | --- | --- |
| Vite | `>=7 <9` | `npm run test:vite8-frameworks`; `npm run test:vite8` | Vite 8.2.1: separate packed Vue/React/Solid/Svelte production, strict types and dev/error-recovery checks. Vite 7 remains a required regression path; the older compatibility smoke is separate. |
| Vite 8 + Vue Vapor | Vite `8.2.1`; Vue `3.6.0-beta.17` | `npm run test:vite8-vapor` | Rust-file component mounts in a Vapor app with `vaporInteropPlugin`; experimental evidence only |
| Vite+ | `1.9.0`, core alias `@voidzero-dev/vite-plus-core@8.4.0` (Vite `8.4.0`) | `npm run test:vite-plus-frameworks`; `npm run test:vite-plus` | Packed Vue/React/Solid/Svelte `.rs` production builds and Chromium interactions, strict declarations, dev rebuilds, Rust error recovery, rapid saves and host component edits. Rust edits use full reload. Normal npm installation uses the documented alias/overrides. |
| Rspack / Rsbuild | Rspack `>=2.1.10`; Rsbuild `>=2.1.13` | `npm run test:rspack` | Packed Rust Vue/React/Rslib/native-Rspack fixtures with WASM, scoped CSS, lifecycle checks, mapped diagnostics, and rebuild recovery. `test:rust-bundlers` adds packed Vue/React `.rs` production builds, Stores, props/events, scoped CSS, and unmount/remount; Vue/React Rust-file watch covers failure recovery, style edits, new modules and convergence; both frameworks also have development-server recovery checks. Solid/Svelte have [experimental production coverage](#experimental-solid-and-svelte-production-builds). |
| Webpack | `>=5` | `npm run test:webpack` | Packed Rust Vue/React production and watch fixtures with emitted WASM, scoped CSS, lifecycle checks, mapped diagnostics, and recovery. `test:rust-bundlers` adds packed Vue/React `.rs` production builds, Stores, props/events, scoped CSS, and unmount/remount; Vue/React Rust-file watch covers failure recovery, style edits, new modules and convergence; both frameworks also have development-server recovery checks. Solid/Svelte have [experimental production coverage](#experimental-solid-and-svelte-production-builds). |

## 0.2 alpha SSR additions

Current source keeps Vue Store creation in the browser and preserves React
client boundaries. Adapter tests cover server rendering and hydration; the
Nuxt packed consumer covers WASM loading, props/events, independent Stores and
route cleanup. The server renders host containers, not Rust component content.
Next.js remains unverified. See the [SSR scope](./ssr-roadmap.md) for the API boundaries.

## Not verified / not supported yet

- WebKit/Safari and mobile browsers have no current compatibility claim. Firefox evidence is limited to the named Vue source
  component path above; the Rust-file Vue, React, Solid and Svelte browser fixtures are Chromium-only, so a Rust-file Firefox
  acceptance is tracked in [#241](https://github.com/vooyajs/vooya/issues/241).
- Svelte 3/4, SvelteKit and Svelte SSR/hydration have no current compatibility claim.
- The dedicated precompiled component-package builder and its Vue fixture are
  retired on the current development line. Authors own component packaging;
  see the [retirement record](../rfcs/0006-precompiled-vue-artifacts.md).
- Webpack 4, Rspack versions below 2.1.10, Rollup, Turbopack, and other unlisted
  bundlers have no compatibility claim. The Turbopack API evidence and remaining integration questions are
  recorded in [Turbopack research](turbopack-research.md); exact Rspack evidence
  is limited to the versions named in the row above.
- Vite+ adds a CLI, runtime/package-manager management, and a Vite core alias;
  it uses the normal `vooya()` Vite plugin. The pinned dev/build fixtures do not
  cover every bundled Vite+ tool or other Vite+ versions. See the
  [Vite+ setup](../guide/other-integrations.md#vite) for alias and override configuration.
- Current development accepts Rust sources only. Historical release behavior
  is recorded separately in the [migration guide](retired-authoring.md).
- Prerelease ABI revisions may be breaking. Use the documented package graph for
  the chosen channel and retain the lockfile; package versions are independent
  and internal dependencies are exact.
- Vapor applications must use Vue's Vapor runtime, `createVaporApp`, and
  `vaporInteropPlugin`; Vooya does not replace that host-framework setup.

## Updating this matrix

Add an entry only with an automated command that runs against a fresh browser
or packed consumer. State the exact framework and browser project; do not turn
a passing Chromium fixture into a general browser-support statement.
