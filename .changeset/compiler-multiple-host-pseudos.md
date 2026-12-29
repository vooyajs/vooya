---
"@vooya/compiler": patch
---

Reject scoped selectors containing more than one `:host` or `:host-context` pseudo and report the source location. Use one host pseudo per selector to avoid duplicated scope attributes or unintended descendant matches.
