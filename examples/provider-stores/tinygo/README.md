# TinyGo counter Store

This example builds a stateful counter in Go with TinyGo and loads it as a WebAssembly reactor. Each Store owns an instance with its own count. The Go guest checks additions using a wider integer before updating its unsigned 32-bit state. It exports the UTF-8 label from linear memory alongside the count.

## Build

Install TinyGo and a Go toolchain supported by that release. This example was tested with TinyGo 0.45.0 and Go 1.26.2 on macOS arm64. Run the following from the repository root. Set `TINYGO` to the path of your compiler if it is outside `PATH`. [TinyGo installation](https://tinygo.org/getting-started/install/)

```sh
node examples/provider-stores/tinygo/build.mjs
```

The command writes `generated/counter.wasm` and wraps the same compiler's `targets/wasm_exec.js` in a private JavaScript module. The standard Go example can load its own support script in the same page. Serve the browser fixture on localhost or HTTPS so the runtime can access Web Crypto. [TinyGo WebAssembly guide](https://tinygo.org/docs/guides/webassembly/wasm/)

## Lifetime

`loadCounter()` initializes a fresh reactor and returns its backend to the shared framework example. The guest uses the `none` scheduler and registers no goroutines, callbacks or timers. Disposing the backend releases its exported functions and memory for garbage collection. This lifetime applies to the counter shown here. A library using timers or JavaScript callbacks would need its own shutdown logic.
