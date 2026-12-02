# Compatibility matrix

This page records the supported paths and integration tests in this repository.
The beta table describes published packages; the additions below describe
the opt-in 0.2 alpha scope. Each entry covers its named
consumer path. Check [package versions](status.md) before applying a row;
[release lines](../maintainers/release-lines.md) explains the maintenance boundary.

## Language Store examples

`npm run test:provider-stores` exercises standard Go, TinyGo, C, C++, and Zig
Stores through Vue and React in a clean Vite consumer. Development and
production Chromium both load prebuilt assets from a non-root base. The
[example scope](language-provider-research.md#browser-store-examples) covers
one counter and its loaders on the source branch. npm packages provide the
Rust source-authoring path.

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

`npm run test:vite7-experimental-frameworks` installs current-source tarballs
in separate Vite 7.3.6 Solid and Svelte apps. It checks scoped CSS, Store and
component lifecycle, declarations and recovery after a Rust error in Chromium.
The verified framework versions were Solid 1.9.20 and Svelte 5.60.0.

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

For released packages, `npm run test:registry-rust-bundlers` installs the
exact 0.2 alpha graph for each of Webpack 5.109.2 and Rspack 2.1.10 with
Vue 3.5.30 and React 19.0.0. The four clean production consumers type-check,
request JS/CSS/WASM at `/fixture/` and exercise scoped styles, props/events,
Store updates and cleanup in Chromium. Development watch and recovery use the
source-tarball commands above.

Rslib 0.23.2
has production-library-output evidence, not Store/library-consumer acceptance.
Rspack path-dependency edits still require a development-server restart.
Solid/Svelte on these bundlers, SSR/Next.js, hydration, Module Federation,
and state-preserving Rust HMR remain outside this supported contract. Wider OS/browser
coverage is not inferred from the named fixtures.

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
| Vite+ | `0.2.9`, matching core alias `0.2.9` (Vite `8.2.1`) | `npm run test:vite-plus-frameworks`; `npm run test:vite-plus` | Packed Vue/React/Solid/Svelte `.rs` production builds and Chromium interactions, strict declarations, dev rebuilds, Rust error recovery, rapid saves and host component edits. Rust edits use full reload. Normal npm installation uses the documented alias/overrides. |
| Rspack / Rsbuild | Rspack `>=2.1.10`; Rsbuild `>=2.1.13` | `npm run test:rspack` | Packed Rust Vue/React/Rslib/native-Rspack fixtures with WASM, scoped CSS, lifecycle checks, mapped diagnostics, and rebuild recovery. `test:rust-bundlers` adds packed Vue/React `.rs` production builds, Stores, props/events, scoped CSS, and unmount/remount; Vue/React Rust-file watch covers failure recovery, style edits, new modules and convergence; both frameworks also have development-server recovery checks. Solid/Svelte remain outside this support contract. |
| Webpack | `>=5` | `npm run test:webpack` | Packed Rust Vue/React production and watch fixtures with emitted WASM, scoped CSS, lifecycle checks, mapped diagnostics, and recovery. `test:rust-bundlers` adds packed Vue/React `.rs` production builds, Stores, props/events, scoped CSS, and unmount/remount; Vue/React Rust-file watch covers failure recovery, style edits, new modules and convergence; both frameworks also have development-server recovery checks. Solid/Svelte remain outside this support contract. |

## Unreleased Current-Source Evidence

These rows require matching packages built from the checkout. They are not part
of the published alpha registry graph in [project status](status.md), and no
consumer should infer a registry, SSR or non-Vite support claim from them.

| Capability | Tested boundary | Evidence | Exclusions |
| --- | --- | --- | --- |
| Typed synchronous Store action results | Vue, React, Solid, and Svelte Vite 7 Rust-file consumers verify owned return values and generated declarations. A mutation may publish before an action reports an error. | `npm run test:rust-vue`, `npm run test:rust-react`, `npm run test:rust-solid`, `npm run test:rust-svelte` | Async actions, automatic rollback, and published registry packages |
| Typed Store domain notifications | Vue and React Vite browser fixtures exercise owned events, snapshot independence and cleanup. All four generated adapter declarations are type-checked. | `npm run test:rust-domain-events` | Generated hook convenience, async actions and published registry packages |
| Opt-in isolated Rust/WASM artifacts | Packed Vue, React, Solid and Svelte consumers on Vite 7/8 verify lazy light/heavy groups, isolated types, failure recovery, and disposal/remount. Packed Webpack and Rspack consumers verify the Vite-only rejection. | `npm run test:rust-artifacts`, `npm run test:rust-artifacts-experimental`, `npm run test:rust-bundlers` | Solid/Svelte remain experimental. The Nuxt client-island case is recorded below. Server-rendered Rust HTML, precompiled packages, state-preserving HMR, and registry packages remain outside this evidence. |

## 0.2 alpha SSR additions

Current source keeps Vue Store creation in the browser and preserves React
client boundaries. Adapter tests cover server rendering and hydration; the
Nuxt packed consumer covers WASM loading, props/events, independent Stores and
route cleanup. Current-source `npm run test:nuxt-ssr` exercises the default build and two
isolated groups under `/storefront/`. Node renders Vue host containers while
Chromium loads one WASM file at hydration and the second on demand. The
production fixture also checks compiler failure and recovery.
Next.js remains unverified. See the [SSR scope](./ssr-roadmap.md) for the API boundaries.

## Windows Chromium acceptance

The Vue production fixture ran in Chromium Headless Shell 151.0.7922.34 on
Windows 11 x64 build 26200. The transferred Vite 7.3.6 output was built on
macOS and checked by SHA-256 on Windows. The browser exercised Vue 3.5.40,
typed events and Store actions, including one Rust Store drop per unmount and
fresh state on remount. Node was 24.22.3 and Playwright was 1.62.0.

On that Windows machine, application control blocked the native Rust tools
and a system MSVC SDK was unavailable. The manual **Windows Rust Vue browser**
workflow defines the native MSVC production and rebuild checks on a hosted
runner. A successful hosted run is still needed for that build-path claim.

## Firefox Rust-file acceptance

`npm run test:rust-firefox` runs two independent packed consumers in Firefox.
It checks WASM requests, scoped styles, props/events, Store updates and
unmount/remount. The React development fixture also exercises StrictMode,
Rust compile-error recovery and host edits. The local run used Firefox 153.0,
Playwright 1.62.0, Vite 7.3.8 for the production consumers, Vue 3.5.46,
React 19.3.1, Node 26.14.0, Rust 1.94.0 and wasm-bindgen 0.2.115.
The Firefox workflow is available by manual dispatch.

## Not verified / not supported yet

- WebKit/Safari and mobile browsers have no current compatibility claim.
- Solid on Rspack/Webpack, or browsers other than the named Chromium
  fixture has no current compatibility claim.
- Svelte 3/4, SvelteKit, Svelte SSR/hydration, and Svelte
  through Rspack/Webpack have no current compatibility claim. The Svelte row
  above is limited to its named Vite 7/8 + Chromium fixtures.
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
