# Store

A `Store` is a headless Rust/WASM capability. It owns an instance-scoped state
machine and exposes a snapshot, subscriptions, declared actions, and disposal.
It does not own a DOM subtree; the host application remains responsible for
rendering the snapshot.

Snapshot subscriptions publish state changes. Actions can also opt in to
[typed domain notifications](#typed-domain-notifications) for occurrences such
as a save that may leave the snapshot unchanged.

## Basic usage

Declare the public role and keep the Rust implementation in an ordinary `.rs`
module:

```rust
#[voo::store]
impl Cart {
    #[voo::snapshot]
    pub fn snapshot(&self) -> CartSnapshot { /* ... */ }

    #[voo::action]
    pub fn add(&mut self, quantity: u32) { /* ... */ }
}
```

The generated module exposes an independent store instance and a framework
convenience primitive. Vue, React, Solid, and Svelte receive the same generated
names and fields. For a `Cart` store, the exports are `createCartStore()` and
`useCart()`:

```vue
<script setup lang="ts">
import { useCart } from "./Cart.rs";

const { state, add } = useCart();
</script>

<template>
  <button type="button" @click="add(1)">Store {{ state?.count ?? 0 }}</button>
</template>
```

```tsx
import { useCart } from "./Cart.rs";

export function CartButton() {
  const { state, add } = useCart();
  return <button onClick={() => add(1)}>Store {state?.count ?? 0}</button>;
}
```

Solid keeps the same generated name but exposes state as an accessor:

```tsx
import { useCart } from "./Cart.rs";

export function CartButton() {
  const { state, add } = useCart();
  return <button onClick={() => add(1)}>Store {state()?.count ?? 0}</button>;
}
```

Svelte exposes state as a `Readable`, with template auto-subscription through
`$state`:

```svelte
<script>
  import { useCart } from "./Cart.rs";
  const { state, add } = useCart();
</script>

<button onclick={() => add(1)}>Store {$state?.count ?? 0}</button>
```

The generated entry name follows the Rust Store type, not the file name:
`ShoppingCart` generates `useShoppingCart`. Vue exposes `state` as a reactive
`Ref` (automatically unwrapped in templates), React exposes the current snapshot
value, Solid exposes an `Accessor`, and Svelte exposes a `Readable`.
`undefined` means that the asynchronous WASM Store is not ready yet. The
generated names, actions, ownership, and error contract are otherwise aligned.

Internally, generation stops at one framework-neutral Store bridge containing
the factory and declared actions. Each adapter wraps that bridge with its native
reactivity and lifecycle primitives. This keeps framework branching out of the
Rust/WASM generator without forcing Vue, React, Solid, and Svelte into an
unnatural shared reactive container.

The lower-level `useVooyaStore` exports remain available from the framework adapters for
custom integrations, shared instances, and adapter authors. They are not the primary API
for ordinary application code.

The current ABI creates state from Rust's `Default` implementation. Constructor
props and async actions are outside ABI v1. Snapshot fields, action arguments,
and return values must use the shared owned ABI mapping. See the [API
reference](../reference/api.md) for adapter options and the [Rust authoring
guide](../guide/rust-file-authoring.md) for the complete role syntax.

## Snapshot diagnostics

Current source rejects unrepresentable fields and recursive references in a
resolved, named `ToJs` Store snapshot schema before replacing the last successful build
output. The error identifies the snapshot field path and its Rust source location
when supplied by the authoring macros. Older schema-v1 producers remain readable;
without position metadata, the diagnostic reports the known source file and field
path rather than inventing a line number. These diagnostics are published in
`@vooya/provider-rust@0.2.0-alpha.1`, with source positions from
`@vooya/core@0.2.0-alpha.0`; see the [release graph](../project/next-release.md).

Use owned ABI-v1 values, such as `String` instead of `&str`, and keep snapshot
schemas nonrecursive. Generic public derives continue to fail at the Rust macro.
These checks do not change snapshot identity, subscriptions, actions or disposal.

In schema v2, a manual conversion explicitly defaults to opaque metadata and
produces `unknown` with an explanatory comment. A missing record for an explicit
named reference is a build error. The legacy v1 reader still uses `unknown` for
missing metadata because that format cannot distinguish the two cases.

Input-only `FromJs` metadata never supplies a manual `ToJs` output shape. The
snapshot stays `unknown` unless the output conversion supplies metadata. See the
[Rust schema design](../contribute/rust-schema.md) for the directional graph.

## Contract

| Part | Direction | Purpose | Current boundary |
| --- | --- | --- | --- |
| Snapshot | Rust → Host | Read current serializable state | Cached output is published through the store subscription |
| Subscription | Rust → Host | Notify the adapter after a snapshot change | Every subscription is disposable |
| Action | Host → Rust | Run a declared synchronous state transition | Arguments and successful results use owned ABI v1; async actions are not supported |
| Dispose | Host → Rust | Release listeners and owned resources | The owner must call it for shared instances |

Custom Store factories can use adapter-specific `onNotify` callbacks for
untyped notifications in React, Solid, Svelte, and current Vue source.
See the [adapter API reference](../reference/api.md) for each factory signature.

Stores are instance-scoped by default. A component or host service may own one
store, or several consumers may share one when a separate owner controls its
lifetime. Generated `useName()` entries own and dispose the instance they create;
the lower-level Vue `disposeOnUnmount` option remains explicit for custom
integrations. A store is not a global singleton by implication.

Generated actions return their successful owned `ToJs` value. `()` returns
`undefined`; `Result<T, JsValue>` returns `T` on success and throws the error on
failure. The recognized fallible spellings are `Result`, `std::result::Result`,
and `core::result::Result` (also with a leading `::` for the qualified paths).
Aliases of the successful type are resolved by Rust. An alias of the entire
`Result` is not a supported fallible action signature.

The same output types appear on `createNameStore()` instances and generated
hooks. React/Solid hooks may return `undefined` while their instance is not
ready, so their non-void action declarations include `undefined`; Vue/Svelte
throw when called before readiness. Call after the snapshot becomes available.
Errors and serialization failures do not roll back state changes: dispatch
updates the snapshot and notifies changed-state subscribers before returning or
throwing. An unchanged snapshot retains its identity and sends no notification.

Named result types use their output conversion metadata, including when input
and output shapes differ. Unsupported borrowed or recursive result schemas
produce source-mapped build errors. A handwritten conversion without metadata
remains explicitly `unknown`. Update the core and Rust provider together and
rebuild generated bindings to use this unreleased capability.

## Typed domain notifications

In current source, opt in on a synchronous action with
`#[voo::action(event = "saved")]`. Its first parameter after `self` is an
injected `&mut StoreEvents<Receipt>`. Each annotated action declares one event
name. Names start with an ASCII lowercase letter, use letters and digits, and
must be unique within their Store. The action can emit that event more than once.

```rust
use vooya as voo;
use vooya::StoreEvents;
use wasm_bindgen::JsValue;

#[derive(voo::ToJs)]
pub struct Receipt {
    quantity: u32,
}

#[derive(Default)]
struct Cart {
    quantity: u32,
}

#[voo::store]
impl Cart {
    #[voo::snapshot]
    fn snapshot(&self) -> u32 {
        self.quantity
    }

    #[voo::action(event = "saved")]
    fn save(&mut self, events: &mut StoreEvents<Receipt>) -> Result<(), JsValue> {
        events.emit(Receipt { quantity: self.quantity })
    }
}
```

The direct factory exposes `subscribeDomain` on the instance. The generated
`CartDomainEvent` type narrows `payload` by its `name` field. The host supplies the
action's ordinary arguments only. This instance API is shared by Vue, React,
Solid and Svelte. Generated `useName()` hooks continue to expose state and actions.

```ts
import { createCartStore } from "./Cart.rs";

const cart = await createCartStore();
const unsubscribe = cart.subscribeDomain((event) => {
  if (event.name === "saved") console.log(event.payload.quantity);
});
try {
  cart.save();
} finally {
  unsubscribe();
  cart.dispose();
}
```

Payloads use supported owned ABI types with output conversion metadata.
Borrowed, recursive, and opaque payload schemas are rejected.
`emit` encodes a payload and queues it for delivery. The Store refreshes its snapshot first, then delivers queued
notifications synchronously in order before the action returns to JavaScript.
An action that emits successfully and later reports an error still delivers
that event. Unsubscribing or disposing stops future delivery, and domain events
leave the snapshot cache and change subscriptions alone.

## Why signals?

Signals are the Rust runtime primitive for a value that can change and notify
owned work. They are useful inside a Store for local state and derived
computation, while the public Store boundary stays deliberately smaller:
snapshot, subscription, action, and dispose.

| Runtime tool | What it does today | Why it matters for a Store |
| --- | --- | --- |
| `Signal<T>` | Synchronous `get`, `set`, and `update` | Keeps Rust-owned state explicit and type-checked |
| `effect` | Runs an explicitly subscribed callback | Makes the notification relationship visible |
| `tracked_effect` | Collects signals read during a callback and replaces stale subscriptions on rerun | Supports dynamic derived work without asking the author to maintain every subscription |
| `batch` | Coalesces synchronous writes until the outer transaction completes | Prevents observers from seeing intermediate combinations of one logical update |
| `SignalSubscription` | Unsubscribes on `drop` | Gives branches, components, and stores deterministic cleanup |

This split follows the discussion in [Issue #60](https://github.com/vooyajs/vooya/issues/60)
and [RFC 0002](../rfcs/0002-reactive-component-model.md): static structure can
be known by a compiler, but arbitrary Rust helpers and runtime branches need
runtime dependency tracking. The current runtime provides explicit bindings and
opt-in tracking. It does not promise that every Store action automatically
becomes a fine-grained UI update, and it does not make a Store a second host
renderer.

## When to choose Store

Choose a `Store` when Rust should own reusable state or computation without
owning markup: parsing state, a data model, validation, or a domain operation
shared by several host views. Choose a [Component](./component.md) when Rust
also needs to create or update a local rendered tree. They can be composed, but
they do not implicitly share ownership or lifecycle.
