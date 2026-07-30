import { pgTable, text, integer, timestamp, unique } from "drizzle-orm/pg-core";

export const pieceCategoryOverridesTable = pgTable(
  "piece_category_overrides",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: text("user_id").notNull(),
    pieceLabel: text("piece_label").notNull(),
    category: text("category").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("piece_category_overrides_user_label_uniq").on(t.userId, t.pieceLabel)],
);

export type PieceCategoryOverride = typeof pieceCategoryOverridesTable.$inferSelect;
