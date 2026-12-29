---
"@vooya/vue": patch
---

Narrow the hook returned by `defineVooyaStore` to omit `disposeOnUnmount`, matching the generated declaration and runtime behavior where the hook always owns and disposes its instance. Use `useVooyaStore` directly for manual disposal ownership.
