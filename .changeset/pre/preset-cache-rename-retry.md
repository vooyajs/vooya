---
"@vooya/preset": patch
---

Retry publishing the managed toolchain cache on transient Windows rename errors
(`EPERM`/`EBUSY`/`EACCES`/`ENOTEMPTY`/`EEXIST`) so a completed install is not
discarded when the destination directory is still held briefly.
