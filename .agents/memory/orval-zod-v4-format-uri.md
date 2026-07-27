---
name: Orval codegen with zod v4 — avoid format:uri
description: OpenAPI fields with format:uri cause Orval to emit zod.url() which doesn't exist in zod v4 (only z.string().url() does). Remove format:uri to get plain zod.string().
---

## Rule
Do not use `format: uri` in OpenAPI spec fields when the project uses Orval with zod v4 (zod ^3.x with v4 API). Orval generates `zod.url()` which does not exist in this version.

**Why:** zod v4 has `.url()` as a method on `.string()`, not a top-level function. Orval generates `zod.url()` for `format: uri`, which causes a TS2339 compile error.

**How to apply:** Remove `format: uri` from any OpenAPI string fields. Add a `description` comment instead if the URL intent needs to be documented.
