---
"@vooya/provider-rust": patch
---

Remove build-lock candidate directories that a terminated build left in the
generated workspace. Retry what Windows refuses for a moment, so that acquiring,
releasing or recovering the build lock no longer fails with `EPERM`, `EACCES` or
`EBUSY` and leaves the lock behind. On Windows, no longer replace the PID file
that an older version still holds as its lock.
