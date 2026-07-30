import { pgTable, text, integer, timestamp, jsonb, index, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export type BoardSummaryData = {
  pinCount: number;
  analysedCount: number;
  recurringConcepts: string[];
  topMatchingItemIds: number[];
  explanation: string;
};

export type ShoppingAnalysisData = {
  productName: string | null;
  brand: string | null;
  category: string | null;
  compatibilityScore: number;
  newOutfitCount: number;
  styleAlignmentScore: number;
  bestPairingItemIds: number[];
  explanation: string;
};

export const INSPIRATION_SOURCE_TYPES = [
  "upload",
  "shopping",
  "pinterest_pin",
  "pinterest_board",
  "instagram",
  "tiktok",
] as const;
export type InspirationSourceType = (typeof INSPIRATION_SOURCE_TYPES)[number];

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
    // URL-sourced inspirations
    sourceUrl: text("source_url"),
    sourceType: text("source_type").notNull().default("upload"),
    boardSummary: jsonb("board_summary").$type<BoardSummaryData | null>(),
    shoppingData: jsonb("shopping_data").$type<ShoppingAnalysisData | null>(),
    /**
     * Set to true when the stored imageUrl fails health checks and no better
     * image could be found via resolvePrimaryImage.  The UI renders a
     * "couldn't load image" placeholder instead of a broken tile.
     */
    imageBroken: boolean("image_broken").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("pinterest_references_user_id_idx").on(t.userId)]
);

export const insertPinterestReferenceSchema = createInsertSchema(pinterestReferencesTable).omit({
  createdAt: true,
});
export type InsertPinterestReference = z.infer<typeof insertPinterestReferenceSchema>;
export type PinterestReference = typeof pinterestReferencesTable.$inferSelect;
