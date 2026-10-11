# Experimental Go Store provider

`@vooya/provider-go` compiles a standard Go `main` package to browser `js/wasm`
and exposes it through Vooya's existing Vue, React, Solid and Svelte Store adapters. It is an
unreleased experiment. Vooya's beta support matrix remains Rust-only.

This is useful for reusing a Go calculation or parsing library in a browser.
It does not establish a shared language-provider ABI or direct Rust-to-Go FFI.

## Run the example from this checkout

Requirements: Node.js 22, standard Go 1.23 or newer on PATH, and Chromium for
the browser tests. Go 1.25.7 is the tested compiler. Source dev/build uses Vite 7.3.6;
packed production consumers for all four frameworks also cover Vite 8.2.1. No Cargo, wasm-bindgen,
TinyGo, managed compiler download, or Go installation through the preset is
required for this path.

```sh
npm ci --ignore-scripts
npm run build --workspace @vooya/vite
npm run build --workspace @vooya/vue
npx vite --config tests/fixtures/go-store/vite.config.mjs
```

Open `/vue.html`. The Store uses Go's `math/big` to calculate an exact rational
number. For another framework, build its adapter (`@vooya/react`, `@vooya/solid`, or
`@vooya/svelte`), set `VOOYA_GO_FRAMEWORK` to `react`, `solid`, or `svelte`,
and open the corresponding `/react.html`, `/solid.html`, or `/svelte.html`.

## Consumer setup

Until these changes are released, build and pack `@vooya/vite`,
`@vooya/provider-go`, `@vooya/build-core`, `@vooya/provider-rust`,
`@vooya/compiler`, `@vooya/core`, and the chosen Vooya adapter from this checkout.
Install the matching tarballs alongside Vite and the chosen framework. `test:go-packed`
exercises this path in a clean temporary npm project. Preparing the complete
package graph includes building the Rust runtime and requires Cargo and
wasm-bindgen; a Go-only consumer build does not invoke them.

Put the Go main package in `model/`. Its `go.mod` references the SDK shipped
inside the installed npm package:

```go
module example.com/my-store

go 1.23

require github.com/vooyajs/vooya/provider-go v0.0.0

replace github.com/vooyajs/vooya/provider-go => ../node_modules/@vooya/provider-go/go
```

The replacement is relative to `model/go.mod`. Adjust it for your project
layout. It uses the SDK from the installed provider rather than downloading a
separately versioned Go module.

Implement `Snapshot() any` and `Dispatch(action string, arguments
json.RawMessage) error`, then call `vooya.Run(model)` from `main`. See the complete model at
`tests/fixtures/go-store/model/main.go` and its local `rational` dependency in
the checkout fixtures. Dispatch
callbacks must return promptly; blocking a `syscall/js` callback on I/O can
stall the Go runtime. The initial implementation supports synchronous Go
models with asynchronous JavaScript action wrappers.

Describe the boundary in `store.json`:

```json
{
  "schemaVersion": 1,
  "name": "Statistics",
  "snapshot": { "value": "i32", "label": "string" },
  "actions": { "add": [{ "name": "delta", "type": "i32" }], "reset": [] }
}
```

Configure Vite:

```js
import { vooya } from "@vooya/vite";

export default {
  plugins: [vooya({
    framework: "vue", // or "react", "solid", "svelte"
    go: {
      moduleRoot: "model",
      contractPath: "store.json",
    },
  })],
};
```

`vooya()` is the single Vite entry. Only `go` configured means only Go is
built; adding `rust: { sourceRoot: "src/rust" }` enables Rust alongside Go.
Calling `vooya()` without either language option keeps the existing Rust default.
`framework` and `workspace: { root: ".vooya" }` are shared options. Go output
normally lives in `<workspace.root>/go/<StoreName>`. A Vite `go.outputDir`
override must remain a dedicated subdirectory of `<workspace.root>/go/`, with
no symbolic links within that Go output tree. Use `workspace.root` to relocate
all generated state. `vooya clean` removes Go and Rust artifacts together;
with a custom workspace, run `vooya clean --workspace-root <path>`.
Go paths resolve from the Vite application root. `go.goPath` optionally selects
the Go executable. Language-specific build fields differ: Rust uses Cargo
options, while Go uses an authored module and a Store contract.

Go currently supports **Stores only**, with Vue, React, Solid and Svelte. Go Components are
not implemented. The shared entry does not imply identical capabilities for
every language.

Include `.vooya/go/Statistics/store.d.ts` in the application's TypeScript
configuration. The declaration is generated when the provider builds. The
module import is `virtual:vooya-go/Statistics`; it exports
`createStatisticsStore` and `useStatistics`.

```ts
import { createStatisticsStore } from "virtual:vooya-go/Statistics";

const store = await createStatisticsStore({ timeoutMs: 15_000 });
const unsubscribe = store.subscribe(() => console.log(store.getSnapshot()));
await store.add(2);
unsubscribe();
store.dispose();
const { graceful } = await store.closed;
```

The hook exposes the selected adapter's native `state` shape:

| Framework | Read the state | Container |
| --- | --- | --- |
| Vue | `store.state.value` | Readonly ref |
| React | `store.state` | Snapshot |
| Solid | `store.state()` | Accessor |
| Svelte | `$state` after `const { state } = useStatistics()` | Readable |

The snapshot is initially undefined. In Solid and Svelte, Store creation starts
on client mount, so server rendering does not start a Go Worker. Await actions and
handle rejections. Pass `onError` to the hook to handle loading errors. Generated
hooks own their Store and always dispose it on unmount; they do not support
opting out with `disposeOnUnmount: false`. For a manually managed instance,
use `createStatisticsStore()` directly and call `dispose()` when finished.

## Runtime and build behavior

- Each instance owns a Worker and a Go runtime. One instance cannot mutate
  another instance's globals. Many tiny Stores may be expensive.
- Readiness waits for the Go SDK registration, independently of `Go.run()`
  completing. Dispose requests SDK cleanup, releases `js.Func` callbacks, and
  waits for Go to exit before terminating the Worker. `closed.graceful` reports
  whether this handshake completed; a 500 ms fallback terminates a stuck worker.
- `signal` on the generated factory cancels loading. Action and loading
  deadlines terminate the runtime on timeout. There is no rollback guarantee
  for an action whose runtime is terminated.
- Flat snapshots and action inputs support `i32`, finite `f64`, `bool`, and
  `string`. Values are checked in both directions without coercion. Arrays,
  nested objects, `i64`, return values, and Go-driven background notifications
  are outside the first contract. Snapshot types must match Go JSON output.
- Subscribers receive one notification when the snapshot changes after an
  action. Unchanged snapshots retain object identity. Go action errors reject
  the action; a panic, malformed snapshot, or transport failure closes the
  runtime. An action that mutates before returning an error still publishes its
  resulting valid snapshot.
- The build copies `wasm_exec.js` from the selected Go installation, alongside
  the wasm and generated Worker entry. Vite emits those assets together;
  production loading needs no Go compiler on the user's machine.
- Go dependencies, embedded files, module/workspace manifests and local
  replacements are watch inputs. Source changes rebuild and reload the page.
  Compile errors preserve the last successful artifacts and show a Vite error;
  a corrected build reloads into fresh instances. This is reload recovery,
  not state-preserving hot replacement.
- `buildGoStore` exposes the same Go-specific build without Vite. Its
  `artifact.json` contains local absolute paths and is build metadata, not a
  portable precompiled distribution contract. Builds always compile; the
  fingerprint is informational and is not a persistent cache.

Go libraries must support `GOOS=js GOARCH=wasm`; OS services and cgo-dependent
libraries may require changes. Browser Workers cannot access the DOM. This
provider runs trusted application code and does not constitute a sandbox for
untrusted plugins. CSP must permit same-origin workers and WebAssembly
compilation. No COOP/COEP or shared-memory threading is required by this
single-threaded baseline. Offline reload requires the application to cache
all emitted assets; the provider does not install a service worker.

The current `math/big` fixture compiled with Go 1.25.7 produces approximately
3.34 MB of wasm (949 KB gzip), before the JS runtime and framework. This is a
measured fixture cost, not a speedup claim or a prediction for other Go libraries.

## Validation

```sh
npm run test:provider-go  # contract and host lifecycle tests, no Go required
npx playwright install chromium
npm run test:go-store     # four frameworks: types, real Go builds, browser and dev recovery
npm run test:go-packed    # clean consumer of the unified plugin, provider and SDK
npm run test:go-mixed     # Rust + Go in one app (requires Rust tools too)
npm run test:go-ssr       # Solid/Svelte server rendering and browser hydration
```

The browser fixtures cover `math/big`, Unicode, notifications, stable
snapshots, independent instances, model errors, strict numeric inputs, loading
cancellation, cooperative runtime exit, unmount/remount, compile-error artifact
retention, local dependency invalidation, panic cleanup, and development recovery. The packed suite covers all four frameworks on Vite 7.3.6 and Vite 8.2.1, including generated types, actions and disposal.
The mixed suite also verifies both languages in one application, a shared
workspace override, production actions and development rebuild recovery. The
experimental integration workflow runs these checks separately from Rust
release acceptance.

## Diagnose the Go installation

Use the common CLI with an explicit provider:

```sh
npx vooya doctor --provider go
npx vooya doctor --provider go --go-path /path/to/go --json
```

This uses the same compiler selection, minimum version and matching
`wasm_exec.js` checks as Go builds, with `GOOS=js`, `GOARCH=wasm` and
`GOTOOLCHAIN=local`. It does not invoke Cargo or download a compiler. It checks
the installation, not whether a particular application or dependency compiles.
The command does not load Vite configuration; pass `--go-path` to match a
configured `go.goPath` and `--workspace-root` to match `workspace.root`.
Omitting `--provider` retains Rust diagnostics.

## Current source support matrix

All Go support below is experimental and unreleased.

| Path | Evidence / boundary |
| --- | --- |
| Vue, React, Solid, Svelte + Vite | Store types, production browser behavior, packed consumers on Vite 7/8 |
| Development rebuilds | Vue, Solid, Svelte compile-error recovery and dependency invalidation |
| Solid/Svelte SSR | Server rendering without Workers, browser hydration, actions and unmount/remount in Vite fixtures |
| Rust + Go in one application | Vue production and development fixture |
| Octane | Go integration not implemented; adapter remains a private Rust experiment |
| Webpack / Rspack | Go integration not implemented |
| Nuxt / Astro / framework-specific SSR deployments | No Go acceptance fixtures yet; existing Rust evidence does not cover Go |
| Go Components | Not implemented |

SSR evidence here covers the dedicated Vite fixtures, not all framework servers
or deployment platforms. Go remains a browser Worker runtime; it does not
execute Store actions during server rendering.
