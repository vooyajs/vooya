# Hosting a prebuilt Wasm bundle

**Research only.** Vooya supports [Rust `.rs` authoring](../guide/rust-file-authoring.md).
There is no public prebuilt loader or provider registration API.

The lobby shows **100% downloaded**. The game is still restoring a save.
Only the game can tell the lobby when the player can take control.

Teams integrating microfrontends face a similar question. An iframe can
display a page, but who coordinates startup, communication, and cleanup?

## What changes for the second game?

The game team would deliver its JavaScript entry, Wasm, and data files.
The host wouldn't need the source code or have to rebuild the game. If the
export format stays the same, the goal is to adapt only the behavior that
differs between games.

- **A shared adapter** would locate the files and start and stop the runtime
  for that format. React and Vue apps could reuse it.
- **The host app** could keep its progress display, retry button, and cleanup
  logic. It would request a pause when the shop opens and end the session
  when the player leaves.
- **Each game** would signal when it's playable and define how to pause,
  resume, and exit.

In a [separate Draco experiment](https://github.com/vooyajs/vooya/issues/183#issuecomment-8195766548),
the server still saw an open Wasm download after React unmounted the
component. Having the adapter terminate its Worker canceled the request.

## Try shared startup with two counters

The internal Vite test for [#176](https://github.com/vooyajs/vooya/issues/176) uses
a trusted local JavaScript loader, a prebuilt Wasm counter, and a data file.
Run these commands from the repository root to test both development and
production preview in Chromium.

```sh
npm ci
npx playwright install chromium
npm run test:provider-loader
```

With HTTP caching disabled, two independent calls to the same loader made
two Wasm requests, two data requests, and two `WebAssembly.compile` calls.
When both callers shared the same initializer through Vooya, a simulated
HTTP 503 on the data file reached both. On retry they made **one request
per file and one call** to `WebAssembly.compile`. The test counts the failed
attempt separately.

Closing one counter left the other running. After both closed, a fresh
counter started at its original value without fetching either file again.

A hand-written shared promise can also avoid duplicate work. These counts
measure requests and API calls. They do not measure browser-internal
compilation, time, or memory.

The game remains a design example. See [provider research](./language-provider-research.md)
and the [scope discussion](https://github.com/vooyajs/vooya/issues/245).
