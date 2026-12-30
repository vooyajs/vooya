# Loading a prebuilt provider in a Vite application

This is an internal experiment for [#176](https://github.com/vooyajs/vooya/issues/176).
It uses a small subset of the fields discussed in [#110](https://github.com/vooyajs/vooya/pull/110).
The configuration and virtual module here are private to the fixture. The
existing Rust provider and the synchronous build entry points stay unchanged.

After `npm ci`, run `npm run test:provider-loader` from the repository root with
Playwright Chromium installed. The command builds the existing TypeScript
runtime, checks the fixture types and exercises development and production
under `/preview/lab/`. The browser launches before the test clears PATH for
Vite. The prebuilt module is a byte literal with its WebAssembly text shown
in the test. The consuming application has no Rust sources or source compiler
step. Vite still builds the host JavaScript.

## Ownership

- The provider declares the entry, required files and extra watch inputs.
  Its [loader](loader.js) knows how to interpret the auxiliary byte and how
  to instantiate the module. Each mounted instance has its own mutable global.
- The [fixture plugin](provider.ts) prepares local files asynchronously. One
  set of inputs drives watch registration and the development revision. The
  revision covers format, provider version, mode, loader, roles and input
  digests. Both development and production use the binary bytes from these
  reads. Vite handles the JavaScript graph and production asset URLs.
- The host uses the existing `initializeWasm` from `@vooya/vite/runtime`.
  Concurrent callers join one initialization, and a failed attempt can be
  retried. Disposing an instance drops its reference to its Wasm state. The
  successful initialization remains available to other callers of that
  initializer, even after the last unmount.

The test holds a page open while changing the auxiliary file. Its first
mount must still see the previous seed. A new page sees the updated seed.
After the next update, a request for the oldest URL must return 404. The
test also rejects a missing asset at build time. In the browser, two callers
share a failed data request. On retry they make one request per binary and
one call to `WebAssembly.compile`. Remounting after both instances have
been disposed starts from the original seed without repeating those steps.

## Limits

Only trusted, flat local releases with explicit JavaScript, Wasm and data
files are in scope. This experiment keeps two development snapshots of the
binary inputs. It does not replace a running instance, make a multi-file save
atomic, or detect compatibility from a Wasm binary. The generated runtime
module forwards named JavaScript exports so a provider can preserve its own
binding contract. Contract design remains with [#175](https://github.com/vooyajs/vooya/issues/175).

Rust remains the implemented authoring language. Authors own their npm
packages. The [retired Vue builder](../../../docs/rfcs/0006-precompiled-vue-artifacts.md)
and historical published formats are independent of this loading experiment.
