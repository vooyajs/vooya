---
"@vooya/compiler": patch
---

Rewrite `:host` / `:host-context` pseudo nodes in scoped styles via the selector AST instead of string replacement, so matching text inside attribute values is preserved and the real host pseudo is rewritten correctly.
