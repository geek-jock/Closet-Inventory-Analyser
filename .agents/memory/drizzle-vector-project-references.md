---
name: Drizzle vector column TypeScript project references
description: The vector() column from drizzle-orm/pg-core doesn't propagate through TypeScript project-reference .d.ts boundaries — the inferred row type drops embeddingVector/embeddingText when seen from a downstream package.
---

# Drizzle vector() columns and TypeScript project references

## The rule
When a `vector()` column is added to a Drizzle table in `lib/db`, the column's type is NOT included in `$inferSelect` when seen from a downstream package (e.g. `artifacts/api-server`) that reads the db package via TypeScript project references.

**Why:** `vector()` from `drizzle-orm/pg-core` returns a `PgCustomColumn` variant whose TypeScript type declaration doesn't survive the `.d.ts` emit step cleanly. The db package compiles fine in isolation but the downstream package sees a row type missing those fields.

## How to apply
Whenever adding a `vector()` column to any table, explicitly define the exported row type as an intersection that hard-codes the embedding fields:

```ts
// In lib/db/src/schema/wardrobeItems.ts
export type WardrobeItem = Omit<typeof wardrobeItemsTable.$inferSelect, "embeddingVector" | "embeddingText"> & {
  embeddingVector: number[] | null;
  embeddingText: string | null;
};
```

Also rebuild the db package's .d.ts output after any schema change:
```bash
cd lib/db && pnpm exec tsc --build
```

Without the rebuild, the API server will still see the old cached .d.ts regardless of source changes.

The same pattern applies to any other `customType`-based columns that don't propagate cleanly.
