---
"@vooya/core": minor
"@vooya/provider-rust": minor
---

Preserve synchronous Store action return values through Rust exports and generated TypeScript bindings. Owned scalar, container and named results use output conversion metadata; standard `Result<T, JsValue>` signatures return the successful value and propagate errors. Unit actions continue to return undefined. State commits, change notifications and disposal keep their existing behavior.

Breaking: an action's return value is now always converted, so an action that returned a type without `ToJs` (for example `&mut Self` for chaining, `&str`, or an alias of `Result<(), JsValue>`) no longer compiles. Return `()` or an owned ABI value.

Update core and provider together and rebuild. Unsupported borrowed/recursive results produce authored-source diagnostics. React/Solid hook result declarations always include `undefined`, which is what a call before readiness returns; direct factories declare the concrete result type. Generic actions and aliases of the entire fallible Result signature remain outside this contract.
