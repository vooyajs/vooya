# Rust-file authoring

Rust-file authoring is the beta path for components and stores. It uses
ordinary `.rs` files.

## Vooya attribute markers

Vooya attribute macros do not introduce a second template language. They mark
ordinary Rust items as a Component or Store and make the compiler emit a
versioned schema. The bundler uses that schema to generate WASM bindings,
framework modules, and TypeScript declarations. Unmarked Rust files remain
ordinary internal modules.

| Marker | Applies to | Purpose | Required companion |
| --- | --- | --- | --- |
| `#[voo::component]` | Function | Declare a Rust-owned local DOM Component | `(&voo::View, Props) -> Result<voo::ViewElement, JsValue>` |
| `#[voo::props]` | Struct | Declare the host-facing props schema | Usually `#[derive(voo::FromJs)]` |
| `#[voo::events]` | Trait | Declare event names and parameters sent to the host | Emit with `View::emit` inside the Component |
| `#[voo::store]` | `impl` block | Declare a DOM-free instance-scoped Store | Exactly one `#[voo::snapshot]` method |
| `#[voo::action]` | Store method | Expose a synchronous state transition | Parameters must use ABI v1 values |
| `#[voo::snapshot]` | Store method | Define the state shape read by the host | Return type implements `ToJs + PartialEq` |
| `#[voo::style("./x.css"[, scoped])]` | Component | Declare a bundler-managed stylesheet | Repeatable; `scoped` is optional |

Markers accept schema metadata: `id = "..."` overrides the default schema id and
`group = "..."` overrides the source group. Most applications can omit both;
the defaults come from the item name and source path.

### Component marker composition

```rust
use wasm_bindgen::JsValue;
use vooya as voo;

#[voo::props]
#[derive(voo::FromJs)]
pub struct GreetingProps {
    pub name: String,
}

#[voo::events]
pub trait GreetingEvents {
    fn selected(value: u32);
}

#[voo::component]
#[voo::style("./Greeting.css", scoped)]
pub fn Greeting(
    view: &voo::View,
    props: GreetingProps,
) -> Result<voo::ViewElement, JsValue> {
    Ok(voo::rsx!(view, <p>{format!("Hello, {}", props.name)}</p>)?)
}
```

`FromJs` and `ToJs` are derive macros rather than attributes: `FromJs` decodes
host ABI values into Rust types, while `ToJs` encodes Rust values for the host.
`#[voo::events]` declares the event schema; the actual notification uses
`view.emit("selected", payload)` and remains a non-bubbling event on the
Component host.

### Store marker composition

```rust
#[derive(voo::ToJs, PartialEq, Clone)]
pub struct CartSnapshot {
    pub count: u32,
}

#[derive(Default)]
pub struct Cart {
    count: u32,
}

#[voo::store]
impl Cart {
    #[voo::action]
    pub fn add(&mut self, amount: u32) {
        self.count += amount;
    }

    #[voo::snapshot]
    pub fn snapshot(&self) -> CartSnapshot {
        CartSnapshot { count: self.count }
    }
}
```

`#[voo::store]` does not create DOM or turn the Store into a global singleton.
The bundler generates `createCartStore()` and a `useCart()` entry with the same
names and fields for the first-party adapters. Its `state` container remains
framework-native; see the [Store concept](../concepts/store.md).

Ordinary Rust files keep rust-analyzer, Cargo diagnostics, schema derives,
and generated bindings on one source of truth. The former custom-format
implementation and fixtures have been removed from this development line;
see [migration](../project/retired-authoring.md).

## Roles

An attribute declares a framework-facing role:

```rust
use wasm_bindgen::JsValue;

#[voo::component]
pub fn Counter(
    view: &voo::View,
    props: CounterProps,
) -> Result<voo::ViewElement, JsValue> {
    voo::rsx!(view, <button>"Counter"</button>)
}

#[voo::store]
impl Cart {
    #[voo::action]
    pub fn add(&mut self, quantity: u32) { /* ... */ }

    #[voo::snapshot]
    pub fn snapshot(&self) -> CartView { /* ... */ }
}
```

`#[voo::props]` and `#[voo::events]` describe the public contract associated
with a component in the same source file. A file may contain at most one of
each public role. Ordinary unmarked Rust files remain internal modules.

The compiler emits versioned schema records into the WASM custom section
`__voo_schema`. Build tooling reads those records to validate the contract,
generate declarations, and create framework bindings. Users do not write or
edit schema records.

The component record includes the authored function's return type. The
generated DOM wrapper currently requires the explicit signature above. It
exposes `mount`, an atomic `update_props`, and `dispose` exports; this check
happens at the build boundary rather than being silently guessed by the Vite
plugin.

Styles are declared separately and may be repeated on a component:

```rust
#[voo::component]
#[voo::style("./Counter.css", scoped)]
fn Counter(/* ... */) { /* ... */ }
```

The bundler owns CSS loading, preprocessing, and HMR. `scoped` adds the same
component scope marker used by the host adapters; CSS is never embedded in
WASM.

Inside `rsx!`, an expression of the form `{count.get()}` where `count` is a
`Signal<T>` creates a text or attribute binding. The binding updates
synchronously and its subscription is released when the owning root is
removed:

```rust
let count = voo::signal(0u32);
let root = voo::rsx!(view, <span data-count={count.get()}>{count.get()}</span>)?;
```

Multiple synchronous writes can share one notification boundary with
`voo::batch(|| { ... })`; subscribers run once after the outermost batch.
If an effect writes a signal that synchronously re-enters the same effect, the
runtime suppresses that re-entrant invocation instead of recursing indefinitely.
`voo::tracked_effect` is available for code that wants automatic dependency
collection: each `Signal::get()` during the callback is subscribed, and the
next run replaces the previous dependency set. The current `rsx!` macro still
uses explicit bindings, so this is a runtime API rather than implicit template
syntax.

Event listeners can use the same owned-root syntax, for example
`on-click={move |_| count.set(1)}`. The listener is removed with the root.
The runtime also exposes `insert_before`, `remove_child`, and `replace_child`
for branch and keyed-list reconciliation; these APIs preserve the child's
cleanup ownership while moving or replacing DOM roots.
`KeyedChildren<K>` builds on those primitives to reuse roots by stable key and
release roots whose keys disappear. Duplicate keys are rejected.
This is the first explicit reactive/event binding layer; the `rsx!` loop form
`for item in items.get() { <Row key={item.id} /> }` now provides keyed list
identity. Conditional branches use ordinary Rust-style `if`/`else` blocks:
`if visible.get() { <Shown /> } else { <Hidden /> }`; the branch root is
replaced at a comment anchor and its owned resources are released.

Rust-to-host events use an events schema plus the host-bound `View::emit` API:

```rust
#[voo::events]
pub trait CounterEvents {
    fn selected(value: u32);
}

// Inside the component function:
view.emit("selected", wasm_bindgen::JsValue::from_f64(value as f64))?;
```

`View::emit` dispatches the non-bubbling `vooya-selected` CustomEvent on the
framework host. Vue, React, Solid, and Svelte adapters decode the declared event
parameters and deliver them to the framework callback. The v1 API accepts a `JsValue` at
this call site; users should encode values with the shared owned ABI helpers.

## Component and store boundaries

Components and stores have different host contracts:

- a component owns a DOM subtree and receives `mount`, atomic prop updates,
  events, and `dispose` calls;
- a store owns an instance-scoped state machine and exposes a snapshot,
  subscriptions, actions, and disposal;
- Vue, React, Solid, and Svelte adapters consume the same Rust/WASM ABI but do not share a
  component lifecycle wrapper with stores.

When a `.rs` file contains a `#[voo::store]`, the first-party adapters expose
the same generated names and fields. A `Cart` Store generates `useCart()`
alongside the framework-neutral factory:

```vue
<script setup lang="ts">
import { useCart } from "./Store.rs";

const { state, add } = useCart();
</script>

<template>
  <button type="button" @click="add(1)">{{ state?.count ?? 0 }}</button>
</template>
```

```tsx
import { useCart } from "./Store.rs";

export function CartButton() {
  const { state, add } = useCart();
  return <button onClick={() => add(1)}>{state?.count ?? 0}</button>;
}
```

In Solid, `state` is an accessor rather than a snapshot value:

```tsx
const { state, add } = useCart();
return <button onClick={() => add(1)}>{state()?.count ?? 0}</button>;
```

In Svelte, `state` is a `Readable`; templates use `$state`:

```svelte
<script>
  const { state, add } = useCart();
</script>

<button onclick={() => add(1)}>{$state?.count ?? 0}</button>
```

The generated module also exports an async factory. Its name follows the Rust
Store type, not the file name: `Cart` generates `createCartStore`, while
`ShoppingCart` generates `createShoppingCartStore`:

```ts
import createCartStore from "./Store.rs";

const cartStore = await createCartStore();
cartStore.add(1);
console.log(cartStore.getSnapshot());
cartStore.dispose();
```

The generated `useName()` entry creates one instance for its framework owner
and disposes it on cleanup. The lower-level `useVooyaStore` export from the
selected adapter remains available for custom integrations, shared instances,
and adapter authors; it is not the ordinary application entry point.

In ABI v1, a store is created from Rust's `Default` implementation and does not
accept constructor props. The optional argument to `useCart` is the adapter
options object (for example `onError`); state that must change after
construction belongs in an explicit `#[voo::action]` method.

Actions are synchronous unless declared `async fn`; unreleased source adds
async actions, which take `store: voo::Store<Self>` instead of `&mut self` and
return a `Promise` ([RFC 0013](../rfcs/0013-async-store-actions.md)). A unit-returning action is exposed as a void host
operation; an action returning `Result<(), JsValue>` propagates its error to
the generated binding. Failed actions do not roll back mutations made before
the error.

### Failed actions keep prior mutations

A fallible action may change the snapshot before it returns an error:

```rust
use wasm_bindgen::JsValue;

#[voo::action]
pub fn checked_add(&mut self, amount: u32, fail: bool) -> Result<(), JsValue> {
    self.count += amount;
    if fail { Err(JsValue::from_str("action failed")) } else { Ok(()) }
}
```

The action boundary also accepts the fully qualified spellings
`std::result::Result<(), JsValue>` and `::core::result::Result<(), JsValue>`.
These are the supported path spellings for this result shape; this does not
promise resolution of arbitrary type aliases.

The generated host action throws when it receives `Err`, but the mutation made
before the error remains observable. This unit-returning action exposes `void`:

```js
import createCartStore from "./Store.rs";

const store = await createCartStore();
let notifications = 0;
const unsubscribe = store.subscribe(() => notifications++);

const success = store.checked_add(2, false);
try {
  store.checked_add(3, true);
} catch (error) {
  console.log(String(error));
}

console.log(success); // undefined
console.log(store.getSnapshot().count); // 5
console.log(notifications); // 2

try {
  store.checked_add(0, true);
} catch {}
console.log(notifications); // still 2: the snapshot did not change

unsubscribe();
store.dispose();
```

Subscribers are notified when the snapshot changes, even if the action then
returns `Err`. An error by itself does not notify subscribers when the snapshot
is unchanged.

`#[voo::events]` currently declares Component callbacks. A Store cannot yet
attach that trait to generated Rust-to-host notifications, and `useCart()` does
not accept generated `onEventName` callbacks. The runtime's internal domain
listener helpers are not a public Store event API. Typed Store notifications,
including payload schema, subscription cleanup, and generated host callbacks,
are tracked in [Issue #153](https://github.com/vooyajs/vooya/issues/153).

In the unreleased source batch, synchronous actions expose supported owned
return values through `ToJs` and generated TypeScript result types. For
`Result<T, JsValue>`, `Ok(value)` returns the converted value and `Err(error)`
throws; unit success still returns `void`/`undefined`. The standard qualified
`Result` paths above also support non-unit `T`. Aliases of `T` are resolved by
Rust, while aliases of the whole `Result` are outside this contract. See the
[Store action contract](../concepts/store.md) for framework readiness behavior.

The generated `.d.rs.ts` declaration mirrors both sides of the module. It
includes the factory, default export, snapshot/store types, and the generated
hook for the selected framework. Store snapshots use the same standalone type
schema as component props and events. A named `ToJs` snapshot struct therefore
generates a concrete TypeScript interface, reused by the store factory and every
framework hook. The declaration remains framework-neutral; Vue wraps it in a
`Ref`, Solid in an `Accessor`, and Svelte in a `Readable`.

`#[derive(FromJs)]` and `#[derive(ToJs)]` make named structs and ABI-v1 unit
enums available both at runtime and in generated declarations. Schema v2 lets
Rust resolve each ABI field, event parameter, action parameter, and snapshot
through its actual conversion trait. `use` aliases, type aliases, inline modules,
and `#[path]` layouts therefore retain their Rust type identity. Source file names
and authored type spellings are diagnostic information, not lookup keys.

Only transitively referenced types appear in each declaration. When two resolved
types share a short name, module prefixes distinguish them: `models::Selection`
and `filters::Selection` become `ModelsSelection` and `FiltersSelection`. Naming
is independent of schema record order. Longer prefixes and numeric suffixes
resolve remaining collisions. Input and output declarations merge only for the
same Rust identity with equivalent reachable shapes. Different conversions retain
separate `Input` and `Output` names.

A hand-written conversion has opaque metadata by default and produces `unknown`
at that leaf, preserving precise surrounding containers. An input derive never
claims the shape of a manual output conversion. A named reference whose metadata
is missing fails the build; it cannot fall back to an unrelated same-name type.
Unsupported values fail declaration generation. Store snapshot errors retain the
field's Rust location and preserve the last successful output; see
[snapshot diagnostics](../concepts/store.md#snapshot-diagnostics). Public values
remain owned and non-generic; recursive public schemas, payload enums, borrowed
snapshots and zero-copy transport are outside ABI v1.

**0.2 alpha migration:** update `@vooya/core` and `@vooya/provider-rust` together
and rebuild generated artifacts. The provider still reads schema v1 with its
legacy source-group resolution; older providers reject schema v2. Runtime ABI v1
and conversion functions are unchanged. `ToJs` now has a default metadata
associated constant, so it is no longer dyn-compatible. Existing concrete manual
implementations need no extra member; replace `dyn ToJs` usage with a generic
`T: ToJs` boundary or an application-owned object-safe conversion interface.

Component role ownership still follows the same-file props/events contract above.
These changes resolve ABI value types; they do not introduce a new component
registration mechanism. See the [schema v2 design](../contribute/rust-schema.md)
for identity scope, wire records and compatibility details.

```ts
import type { Ref } from "vue";
import type { VooyaStoreOptions } from "@vooya/vue";

export declare function createCartStore(): Promise<CartStore>;
export default createCartStore;
export declare function useCart(options?: Omit<VooyaStoreOptions, "disposeOnUnmount">): {
  state: Readonly<Ref<CartSnapshot | undefined>>;
  add(...args: [number]): void;
};
```

Snapshots returned by the generated Rust store keep JavaScript identity until
the Rust snapshot actually changes. This stable identity is required by
React's `useSyncExternalStore` contract.

## ABI v1 value boundary

Props, event payloads, action arguments, and snapshots use one shared mapping:

| Rust value | TypeScript value | Notes |
| --- | --- | --- |
| `i8`–`u32`, `isize`, `usize`, `f32`, `f64` | `number` | Integers are finite, integral, and range checked. |
| `i64`, `u64`, `i128`, `u128` | `bigint` | Exact conversion; never pass these through `number`. |
| `bool`, `String` | `boolean`, `string` | Owned values only. |
| `Vec<T>` | `T[]` | Every element must be supported. |
| `Option<T>` | `T \| null` | `undefined` and `null` input decode as `None`; output is `null`. |
| `(A, B, ...)` | `[A, B, ...]` | Fixed-length tuples. |
| `HashMap<String, T>` / `BTreeMap<String, T>` | `Record<string, T>` | Only string keys are supported. |
| `voo::Buffer<T>` (unreleased source) | Matching typed array, e.g. `Uint8Array` | One copy per crossing; see [RFC 0012](../rfcs/0012-typed-buffers.md). |
| Named struct/enum with `FromJs`/`ToJs` | Generated interface/unit union | Fields must remain owned ABI-v1 values; resolution uses the source group or a qualified Rust module path, and ambiguity is rejected. |

Borrowed values, recursive public types, arbitrary generics, non-string-key
maps, and zero-copy `TypedArray` transport are outside ABI v1. Keep those
values behind an owned Rust boundary or encode them using a supported fallback;
the build must reject them rather than silently coerce them.

Named public ABI types derived with `FromJs` or `ToJs` emit build metadata, so
component declarations can use their exact TypeScript shape. Named structs map
to interfaces and ABI-v1 unit enums map to `{ type: "Variant" }` unions. A
type derived in both directions is emitted once. Payload enums, borrowed fields,
generic types, recursive types, and zero-copy array transport remain outside
this first schema slice.

The composable mirrors `getSnapshot()` after each `subscribe()` notification;
it does not deep-proxy the Rust state or invent a second notification queue.
`disposeOnUnmount` is explicit on `useVooyaStore` because a store may be shared
by multiple Vue components. The generated `useCart()` hook always owns and
disposes its instance, so its options type omits `disposeOnUnmount`; use
`useVooyaStore` directly when manual ownership is needed. The generated
TypeScript declaration describes the same
`getSnapshot/subscribe/action/dispose` boundary.

The initial Vite integration targets Vue 3.5+, React 19+, and Vite 7/8. Vue 3.6
Vapor is experimentally verified with the Vue runtime's `vaporInteropPlugin`.
Vapor setup remains a Vue concern: use `createVaporApp`, the Vapor runtime
build, and `vaporInteropPlugin` in the host application.

## Generated files

Vooya owns generated Rust roots, WASM output, and TypeScript declarations under
`.vooya/`. Source directories are not polluted with generated `.d.ts` files.
The generated Cargo application depends on the public `vooya` authoring crate,
so Rust files can write `use vooya as voo;`; users do not need to add a Cargo
manifest or maintain the generated crate root. An existing `Cargo.toml` is optional and,
when present, supplies dependency defaults to the generated crate.
The generated root is reconciled on each build, so removed or renamed `.rs`
files cannot remain as stale modules in the application crate.
