import { pgTable, text, integer, timestamp, jsonb, index, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const savedOutfitsTable = pgTable(
  "saved_outfits",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: text("user_id").notNull(),
    name: text("name"),
    occasion: text("occasion"),
    // JSON array of { wardrobeItemId, role }
    items: jsonb("items").notNull().$type<Array<{ wardrobeItemId: number; role: string }>>().default([]),
    isWorn: boolean("is_worn").notNull().default(false),
    wornAt: timestamp("worn_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [
    index("saved_outfits_user_id_idx").on(t.userId),
    index("saved_outfits_user_worn_idx").on(t.userId, t.isWorn),
  ]
);

export const insertSavedOutfitSchema = createInsertSchema(savedOutfitsTable).omit({
  createdAt: true,
  updatedAt: true,
});
export type InsertSavedOutfit = z.infer<typeof insertSavedOutfitSchema>;
export type SavedOutfit = typeof savedOutfitsTable.$inferSelect;
