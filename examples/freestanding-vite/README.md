# Import C, C++ or Zig into Vite

Import a single source file with `?vooya-wasm` to compile it to a browser
WASM asset and get its URL. The plugin runs Zig 0.15.2 on the development
or build machine. The browser only needs the emitted WASM and your app.
This experimental package is available from a Vooya checkout.

## Install in an existing app

From the Vooya checkout, build the local tarball:

```sh
npm ci
npm pack ./examples/freestanding-vite --pack-destination /tmp
```

In your Vite app, install that tarball:

```sh
npm install -D /tmp/vooya-labs-freestanding-vite-0.0.0.tgz
```

Add the plugin to your Vite configuration. It uses `zig` from PATH, or set
`ZIG` to the compiler executable.

```ts
import { defineConfig } from "vite";
import { freestandingWasm } from "@vooya-labs/freestanding-vite";

export default defineConfig({ plugins: [freestandingWasm()] });
```

For TypeScript, add the following reference to your app's `vite-env.d.ts`:

```ts
/// <reference types="@vooya-labs/freestanding-vite/client" />
```

## Call a guest function

Create `score.c` beside the importing module:

```c
int score(int completed, int bonus) { return completed * 10 + bonus; }
```

Then call it from your app:

```ts
import url from "./score.c?vooya-wasm";

const { instance } = await WebAssembly.instantiateStreaming(fetch(url));
const score = instance.exports.score;
if (typeof score !== "function") throw new Error("Missing score export");
console.log(score(4, 2)); // 42
```

For C++, put the exported function inside `extern "C"` to preserve its name.
In Zig use `export fn`. The same import accepts `.cpp` and `.zig`. During
development, editing the imported file recompiles it and reloads the page.
Production builds emit a separate asset under the configured Vite base path.
The plugin watches the imported translation unit. Projects with a separate
link step, generated inputs or a custom dependency graph need their own build.

## Use a Vooya Store

The optional counter binding works with the five exports in the
[C, C++ and Zig counter sources](../provider-stores/native/). Import any one
of those sources in a Vue or React app:

```ts
import url from "./counter.c?vooya-wasm";
import { createFreestandingCounter } from "@vooya-labs/freestanding-vite/counter";

export const createMyStore = () => createFreestandingCounter(url);
```

Use `createMyStore` with `useVooyaStore` from the framework adapter.
Every factory call creates a new WASM instance. The compiled module is shared,
and the Store supports snapshots, subscriptions, actions and disposal. See the
[complete Vue and React example](../provider-stores/README.md).

Run `npm run test:freestanding-vite` from the Vooya root with Zig available
to exercise a packed consumer on Vite 7.3.8 and 8.4.1.
