# Standard Go counter Store

This example connects a Go-owned counter to the Vue and React Store adapters.
Each Store has independent state, and the two frameworks can share one Go
runtime on a page. The producer builds ordinary browser assets ahead of time.

## Run

From the repository root, with Go 1.25 or newer and the repository's Node
dependencies and framework adapters installed and built, run:

```sh
node examples/provider-stores/go/build.mjs
npm run dev:provider-stores
```

Open the Vite URL with `?language=go`. Both panels start at `counter: 0`.
Try changing one panel, unmounting it and using the other panel. Remounting
creates a new counter. Serve the example over HTTPS or localhost for Web Crypto.
The full multi-language demo also has build instructions in the
[parent example](../README.md).

The producer selects the installed standard Go compiler and its own
`GOROOT/lib/wasm/wasm_exec.js`. It compiles with `GOOS=js GOARCH=wasm`,
`-trimpath` and no external module dependencies. An optional output path,
for example `node examples/provider-stores/go/build.mjs /tmp/go-counter`,
writes the asset set there. For the supplied loader, place that set in
`go/generated/` beside `loader.ts`. Vite follows the ESM entry and its WASM
URL under the application's base path. A consumer with the prebuilt assets
can run without Go, Rust or Cargo.

## Ownership and lifetime

Go stores each count as a `uint32` and checks a signed 32-bit delta before
mutation. Underflow, overflow and invalid inputs leave the count unchanged.
Go returns `{ count, label }` as JavaScript-owned values. The common
`store.ts` creates immutable snapshots and delivers a notification when a
value changes. The independent TypeScript bridge is handwritten for this
experiment.

The loader verifies the WASM digest before instantiation. The generated entry
references the specific WASM and runtime files by content hash. The upstream
support script runs with instance-local globals so its constructor and
browser shims can coexist with TinyGo's. `main` explicitly registers two
callbacks, one to create counters and one to stop the Go runtime. That
registration resolves readiness. Concurrent loads share the pending runtime.

Each counter has one `syscall/js.Func` dispatch callback. Disposal releases
the callback and drops the host reference. The last consumer also signals
`main` to release both runtime callbacks and return, so `Go.run` completes.
A subsequent mount starts a fresh instance. A failed WASM request or digest
check releases the pending load, allowing the next attempt to retry.

## Reproduce the runtime checks

With Node 22.13+ and Go installed:

```sh
node --experimental-strip-types --test --test-timeout=30000 examples/provider-stores/go/runtime.test.mjs
```

The test builds into a temporary directory, loads the resulting WASM, checks
missing and corrupted assets, concurrent loading, independent state, overflow,
runtime ownership during an overlapping dispose/create, remount, and completion
of the real `Go.run` promise.

One local macOS arm64 build with Go 1.25.7 produced a 1,803,656-byte WASM
module (535,449 bytes gzip) and an 18,761-byte ESM support script with its
license (5,263 bytes gzip). The original `wasm_exec.js` SHA-256 was
`0c949f4996f9a89698e4b5c586de32249c3b69b7baadb64d220073cc04acba14`.
In one Chromium Vite production preview on localhost at `/demo/`, first
Store readiness took 15.4 ms, 1,000 synchronous adds took 20.4 ms, and 20
sequential start/dispose cycles took 93.6 ms. Those observations cover the
Store with a warm local server, without framework rendering or remote network
latency. Browser GC controls reclamation after Go exits.

See [Go's WebAssembly instructions](https://go.dev/wiki/WebAssembly) and
[the syscall/js callback lifetime](https://pkg.go.dev/syscall/js#Func.Release).
