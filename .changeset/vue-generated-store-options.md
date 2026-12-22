---
"@vooya/provider-rust": patch
---

Narrow the generated Vue `useName(options?)` hook options type to omit `disposeOnUnmount`. The generated hook always owns and disposes its instance, so the option was silently ignored; `useVooyaStore` keeps the explicit `disposeOnUnmount` option for manual ownership.
