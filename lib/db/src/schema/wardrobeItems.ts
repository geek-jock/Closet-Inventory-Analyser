import { pgTable, text, integer, timestamp, index, vector } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const wardrobeItemsTable = pgTable(
  "wardrobe_items",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: text("user_id").notNull(),
    imageUrl: text("image_url").notNull(),
    originalImageUrl: text("original_image_url"),
    category: text("category").notNull(),
    colors: text("colors").array().notNull().default([]),
    silhouette: text("silhouette"),
    sleeveLength: text("sleeve_length"),
    neckline: text("neckline"),
    material: text("material"),
    seasons: text("seasons").array().notNull().default([]),
    warmthLevel: integer("warmth_level"),
    styleDescriptors: text("style_descriptors").array().notNull().default([]),
    lastWornAt: timestamp("last_worn_at", { withTimezone: true }),
    wornCount: integer("worn_count").notNull().default(0),
    embeddingVector: vector("embedding_vector", { dimensions: 1536 }),
    embeddingText: text("embedding_text"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [
    index("wardrobe_items_user_id_idx").on(t.userId),
    index("wardrobe_items_category_idx").on(t.category),
    index("wardrobe_items_user_category_idx").on(t.userId, t.category),
  ]
);

export const insertWardrobeItemSchema = createInsertSchema(wardrobeItemsTable).omit({
  createdAt: true,
  updatedAt: true,
});
export type InsertWardrobeItem = z.infer<typeof insertWardrobeItemSchema>;
// Explicit type so the embedding columns survive TypeScript project-reference
// boundaries (the vector() column type doesn't always propagate via .d.ts inference).
export type WardrobeItem = Omit<typeof wardrobeItemsTable.$inferSelect, "embeddingVector" | "embeddingText"> & {
  embeddingVector: number[] | null;
  embeddingText: string | null;
};
