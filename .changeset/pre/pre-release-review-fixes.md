---
"@vooya/core": patch
"@vooya/provider-rust": patch
"@vooya/preset": patch
---

Fix defects found in the pre-release review.

- core: a Store action parameter named `handle` no longer selects another Store instance, and one named `state` compiles. Destructured or `_` parameters are now a compile error instead of producing declarations that disagree with the export. An async action whose first parameter is not a `Store` handle gets the intended diagnostic.
- provider-rust: `vooya clean` also removes isolated artifact output under `artifacts/`. A `.rs` file declaring more than one Component or Store now fails with a user-facing error naming the file; previously the later declaration silently replaced the earlier one.
- preset: failing to reap a leftover install-lock candidate no longer aborts the install, and a failure to clear the cache destination no longer ends the rename retry early.
