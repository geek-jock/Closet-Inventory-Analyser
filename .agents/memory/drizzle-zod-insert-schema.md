---
name: Drizzle-zod insert schema with generatedAlwaysAsIdentity
description: When a PG column uses generatedAlwaysAsIdentity(), drizzle-zod excludes it from insert schemas automatically — omitting it again throws in zod v4.
---

## Rule
Never include auto-identity columns (e.g. `id: integer().generatedAlwaysAsIdentity()`) in the `.omit()` call on `createInsertSchema`. Drizzle-zod already excludes them; zod v4's `.omit()` throws "Unrecognized key" if you try to omit a non-existent field.

**Why:** Zod v4 strict-checks `.omit()` keys against the actual schema shape. Auto-identity columns are stripped before the Zod schema is created, so the key simply doesn't exist.

**How to apply:** For any table with `generatedAlwaysAsIdentity()`, only omit timestamp fields (`createdAt`, `updatedAt`) — never `id`.

```typescript
// WRONG — throws "Unrecognized key: id"
export const insertSchema = createInsertSchema(table).omit({ id: true, createdAt: true });

// CORRECT
export const insertSchema = createInsertSchema(table).omit({ createdAt: true, updatedAt: true });
```
