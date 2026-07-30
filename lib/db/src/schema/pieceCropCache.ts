import { pgTable, text, integer, timestamp, index } from "drizzle-orm/pg-core";

/**
 * Caches AI-cropped piece images so we never crop the same
 * (imageUrl + pieceLabel) pair twice.  The entityId points to the
 * user-owned object in object storage that holds the JPEG crop.
 */
export const pieceCropCacheTable = pgTable(
  "piece_crop_cache",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: text("user_id").notNull(),
    /** SHA-256 hex of imageUrl + "||" + pieceLabel (lower-cased) */
    cacheKey: text("cache_key").notNull(),
    /** Legacy: Object-storage entity ID (may be null for newer rows) */
    entityId: text("entity_id"),
    /** Base64 JPEG data URL — returned directly in the API response to avoid a second GCS round-trip */
    imageData: text("image_data"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("piece_crop_cache_user_key_idx").on(t.userId, t.cacheKey),
  ],
);

export type PieceCropCache = typeof pieceCropCacheTable.$inferSelect;
