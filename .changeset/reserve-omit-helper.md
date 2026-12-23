---
"@vooya/provider-rust": patch
---

Reserve `Omit` among generated declaration helpers so a Rust type named `Omit`
no longer shadows the TypeScript utility used by the generated Vue Store hook.
