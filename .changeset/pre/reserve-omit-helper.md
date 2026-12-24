---
"@vooya/provider-rust": patch
---

Reserve `Omit` among generated declaration helpers so a Rust type named `Omit`
no longer shadows the TypeScript utility used by the generated Vue Store hook.
Legacy schema v1 types now avoid every helper name (`Omit`, `Readonly`,
`Promise`, ...) as well; such a type is renamed with its module prefix, or a
numeric suffix when it has no source group.
