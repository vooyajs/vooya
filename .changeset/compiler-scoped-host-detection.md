---
"@vooya/compiler": patch
---

Detect `:host` and `:host-context` pseudo nodes instead of substring matching. Scoped selectors whose text contains `:host` (for example attribute values) now keep their scope prefix, and `:host` forms nested inside functional pseudo-classes are rejected with a source-oriented error.
