# One WASM Store in five toolchains

Run the same counter in Vue and React and change either one independently.
The selector chooses the guest implementation. Each compiler builds real WASM
from the source in this example. Both hosts use the existing Vooya adapters.

## Run from a checkout

Install Node and npm as described in the repository contribution guide.
Install Zig **0.15.2**, standard Go **1.25+** and TinyGo **0.45.0** with a
compatible Go toolchain. Go 1.26.2 works for both Go compilers here.
The native builder uses Zig's C and C++ drivers. Set `ZIG` or `TINYGO` to
the executable path if either compiler is outside PATH.

```sh
npm ci
npm run build --workspace @vooya/vue
npm run build --workspace @vooya/react
npm run dev:provider-stores
```

Open Vite's localhost URL. Choose a language and click **Add** in Vue.
React keeps its count. **Unmount** and **Mount** create a fresh instance.
Editing a guest source file rebuilds that provider and reloads the page.
Build for production with `npm exec -- vite build examples/provider-stores`.

## The Store boundary

| Guest | Compiler and loader | How an instance is released |
| --- | --- | --- |
| [Standard Go](go/README.md) | `GOOS=js GOARCH=wasm`, matching `wasm_exec.js`, explicit readiness registration | Releases the Store callback. The last user closes the shared Go runtime. |
| [TinyGo](tinygo/README.md) | Browser reactor with TinyGo's own `wasm_exec.js`, one instance per Store | Drops the reactor exports. This guest has no scheduled work or registered callbacks. |
| C and C++ | Zig `cc` and `c++`, freestanding WASM, named C ABI exports | Drops the instance and its linear memory. C++ keeps a counter object in that memory. |
| Zig | `wasm32-freestanding`, `ReleaseSmall`, no entry point | Shares compiled code and drops each Store's private instance and memory. |

The guest owns a `u32` count. `add(delta: i32)` rejects underflow and overflow
before mutation. `reset()` returns the count to zero. The host copies the label
and count into an immutable snapshot. Each changed snapshot notifies subscribers
once. A no-op preserves its identity.

The [counter contract](contract.ts) describes the snapshot fields and the
`add` parameter. TypeScript infers their JS types from the same scalar readers
that validate guest snapshots and action input. For example,
`{ count: 4, label: "counter" }` is accepted. Returning `{ count: -1, label: "counter" }`
raises `Counter.snapshot.count must be a u32`. Passing a fractional delta raises
`Counter.add.delta must be an i32` before the guest runs. A failed snapshot
read preserves the previously visible snapshot and sends no notification.

The freestanding ABI uses a pointer and byte length for a static UTF-8 label. The host copies those bytes
while the instance is alive.

The frontend imports the selected loader on demand. A consumer can copy the
loaders, shared Store and generated assets into an ordinary Vite app.
The producer configuration belongs to this example. Guest-authored UI
components, generated bindings for arbitrary types and a public compiler
configuration shared by all five paths remain open.

## Use your own C, C++ or Zig counter in an app

For source imports, install the [local Vite plugin](../freestanding-vite/README.md).
It compiles your source and includes the counter binding in the tarball:

```ts
import url from "./counter.c?vooya-wasm";
import { createFreestandingCounter } from "@vooya-labs/freestanding-vite/counter";

export const createMyStore = () => createFreestandingCounter(url);
```

### Use a prebuilt module without the plugin

Copy `contract.ts`, `store.ts` and `native/from-wasm.ts` into the same
directory structure in your Vite app. Compile your source to a freestanding
WASM file and import its URL. The three checked-in native sources are small
implementations of the five required exports in `native/build.mjs`.

```ts
import counterUrl from "./my-counter.wasm?url";
import { loadFreestandingCounter } from "./native/from-wasm";
import { createCounter } from "./store";

export const createMyStore = () => createCounter(() => loadFreestandingCounter(counterUrl));
```

Pass `createMyStore` to Vue's `useVooyaStore(createMyStore, { disposeOnUnmount: true })`
or React's `useVooyaStore(createMyStore, undefined)`. This path takes a URL
you supply and only needs your own WASM at runtime. The example selector,
its compilers and the other four guests are optional for this consumer.

## Verify a prebuilt consumer

```sh
npm run build:provider-stores
npm run test:provider-stores
```

The test installs packed Vooya adapters in a temporary Vite app and copies
only the browser code and prebuilt assets. It exercises development and
production Chromium at `/nested/stores/` with both hosts. Cases cover
independent instances, boundary values, failed loads, retry, unmount before
readiness, reentrant disposal and remount. Both Go runtimes load in the same
page. With the compilers available, add `-- --source-edits` to the test
command to exercise recovery from a C compiler error in both hosts.
The [Go runtime test](go/README.md#reproduce-the-runtime-checks) separately
checks that its main goroutine can exit.
