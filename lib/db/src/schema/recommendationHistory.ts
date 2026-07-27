import { pgTable, text, integer, timestamp, jsonb, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const recommendationHistoryTable = pgTable(
  "recommendation_history",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: text("user_id").notNull(),
    context: text("context").notNull(),
    extractedContext: jsonb("extracted_context")
      .$type<{
        occasion?: string | null;
        weather?: string | null;
        activity?: string | null;
        dresscode?: string | null;
        vibe?: string | null;
        comfort?: string | null;
      }>()
      .default({}),
    // JSON array of suggestion snapshots (wardrobeItemIds per suggestion)
    suggestions: jsonb("suggestions").default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("recommendation_history_user_id_idx").on(t.userId),
    index("recommendation_history_created_at_idx").on(t.createdAt),
  ]
);

export const insertRecommendationHistorySchema = createInsertSchema(recommendationHistoryTable).omit({
  createdAt: true,
});
export type InsertRecommendationHistory = z.infer<typeof insertRecommendationHistorySchema>;
export type RecommendationHistory = typeof recommendationHistoryTable.$inferSelect;
