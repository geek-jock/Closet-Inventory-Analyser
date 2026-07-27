import { pgTable, text, integer, timestamp, jsonb, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const pinterestReferencesTable = pgTable(
  "pinterest_references",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: text("user_id").notNull(),
    imageUrl: text("image_url").notNull(),
    styleDescriptors: text("style_descriptors").array().notNull().default([]),
    recreatedItems: jsonb("recreated_items")
      .$type<Array<{ wardrobeItemId: number; role: string }>>()
      .default([]),
    missingPieces: text("missing_pieces").array().notNull().default([]),
    analysisExplanation: text("analysis_explanation"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("pinterest_references_user_id_idx").on(t.userId)]
);

export const insertPinterestReferenceSchema = createInsertSchema(pinterestReferencesTable).omit({
  createdAt: true,
});
export type InsertPinterestReference = z.infer<typeof insertPinterestReferenceSchema>;
export type PinterestReference = typeof pinterestReferencesTable.$inferSelect;
