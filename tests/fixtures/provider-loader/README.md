# A prebuilt Wasm counter in Vite

This [internal experiment](../../../docs/project/prebuilt-wasm.md) for
[#176](https://github.com/vooyajs/vooya/issues/176) uses a subset of the
fields discussed in [#110](https://github.com/vooyajs/vooya/pull/110). The
plugin and virtual module are private to the fixture.

After `npm ci`, run `npm run test:provider-loader` from the repository root
with Playwright Chromium installed. The [test](../../provider-loader.mjs)
builds the existing TypeScript runtime and checks the fixture types. It
launches Chromium before clearing `PATH` for Vite. The counter comes from a
byte literal, so the consumer needs no native toolchain.

## Read the results

The [host](index.html) runs the same loader under `/preview/lab/` in development
and production preview. HTTP caching is disabled. Each row counts the work
for that step alone.

| Step | Wasm requests | Data requests | `WebAssembly.compile` calls |
| --- | ---: | ---: | ---: |
| Two independent starts with `openDirect()` | 2 | 2 | 2 |
| Two shared starts with `open()`, data returns 503 | 1 | 1 | 0 |
| Both callers retry together | 1 | 1 | 1 |
| One new counter after both close | 0 | 0 | 0 |

Both counters start at 7 and reach 9 and 12 independently. After the first
closes, the second reaches 13. A new counter starts at 7.

## Where the work happens

- The [provider loader](loader.js) reads the seed byte, compiles the module
  and returns a factory. Each instance has its own mutable global.
- The host passes the same initializer function to `initializeWasm` from
  `@vooya/vite/runtime`. A failure allows retry. A successful result remains
  available after disposal of the last counter.
- The [fixture plugin](provider.ts) reads the declared inputs asynchronously
  and registers them with Vite. The revision covers format, provider version,
  mode, loader, roles and input digests. Vite handles JavaScript imports and
  production asset URLs. A missing data file fails the build.

Development keeps the last two binary snapshots. A page opened before a
save can still mount with the previous seed. A new page sees the update.
After another save the oldest data URL returns 404.

Only trusted, flat local releases are in scope. This does not make multi-file
updates atomic or replace a running instance. The synchronous Rust build API
is unchanged. Authors retain control over packaging. The [retired Vue
builder](../../../docs/rfcs/0006-precompiled-vue-artifacts.md) and its historical
formats are separate from this experiment.
