---
"@vooya/provider-rust": patch
---

Release every acquired artifact build lock in `buildApplicationBatch` even when one lock release is refused, and report the failure(s) after all other locks have been released.
