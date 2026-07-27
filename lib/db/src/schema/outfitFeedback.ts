import { pgTable, text, integer, timestamp, jsonb, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const outfitFeedbackTable = pgTable(
  "outfit_feedback",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: text("user_id").notNull(),
    historyId: integer("history_id"),
    wardrobeItemIds: integer("wardrobe_item_ids").array().default([]),
    changeType: text("change_type").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("outfit_feedback_user_id_idx").on(t.userId),
    index("outfit_feedback_history_id_idx").on(t.historyId),
  ]
);

export const insertOutfitFeedbackSchema = createInsertSchema(outfitFeedbackTable).omit({
  createdAt: true,
});
export type InsertOutfitFeedback = z.infer<typeof insertOutfitFeedbackSchema>;
export type OutfitFeedback = typeof outfitFeedbackTable.$inferSelect;
