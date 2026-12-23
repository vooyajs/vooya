---
"@vooya/core": minor
"@vooya/provider-rust": minor
---

Allow `async fn` Store actions. An async action takes `store: voo::Store<Self>` instead of a `self` receiver, commits through `store.dispatch`, and is declared to the host as returning a `Promise`. Argument, handle and action errors reject that promise.

Update core and provider together. Async actions do not run off the main thread.
