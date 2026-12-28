---
"@vooya/compiler": patch
---

Match `:host` and `:host-context` pseudo-class names case-insensitively so uppercase/mixed-case forms are scoped or rejected like their lowercase equivalents instead of leaking as ordinary unscoped selectors.
