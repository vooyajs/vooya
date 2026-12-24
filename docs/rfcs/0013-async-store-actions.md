# RFC 0013: async Store actions

Status: implemented in current source for the 0.2 line.

## Decision

A `#[voo::action]` may be an `async fn`. It takes the Store handle as its
first parameter instead of a `self` receiver, and the host receives a
`Promise`:

```rust
#[voo::action]
pub async fn load(store: voo::Store<Self>, id: u32) -> Result<u32, JsValue> {
    let total = fetch_total(id).await?;
    Ok(store.dispatch(|cart| cart.add_total(total)))
}
```

```ts
const total: number = await store.load(7);
```

State changes go through `store.dispatch`, which is the existing synchronous
commit: it mutates, refreshes the snapshot, and notifies subscribers. An
action may call it any number of times.

## Why no `&mut self`

A future holding `&mut self` across an await would keep the Store borrowed
while the host calls other actions, which fails at run time. Passing the handle
makes each commit a short synchronous borrow. The macro rejects an async action
with a `self` receiver.

## Boundaries

- The handle parameter is not part of the host signature or the schema.
- Invalid arguments, an invalid or disposed handle, and `Err` results all
  reject the promise; nothing throws synchronously.
- An action already running when its Store is disposed runs to completion.
  Its later commits do not notify, and its promise still settles.
- Hook-level actions called before the Store is ready return `undefined` in
  React, Solid and Octane and throw in Vue and Svelte, exactly as synchronous
  actions do; neither case is a rejected promise.
- Async actions do not move work off the main thread. CPU-bound work still
  blocks the page; Workers are out of scope.
- The schema action record gains an optional `"async": true`. Update core and
  provider together.
