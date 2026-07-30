import { pgTable, text, integer, timestamp, index } from "drizzle-orm/pg-core";

/**
 * Persists individual pin failures from board imports so users can review
 * and retry them from the UI even after a server restart.
 *
 * A failure row is deleted once the pin is successfully re-imported.
 * Rows older than 30 days are pruned automatically by the cleanup helper.
 */
export const boardImportFailuresTable = pgTable(
  "board_import_failures",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: text("user_id").notNull(),
    /** CDN image URL that was being processed when the failure occurred. */
    imageUrl: text("image_url").notNull(),
    /** Individual pin URL (e.g. pinterest.com/pin/123/) — null for HTML-fallback imports. */
    pinUrl: text("pin_url"),
    /** The board URL that was being imported. */
    boardUrl: text("board_url").notNull(),
    /** Short human-readable reason string (error message or "analysis_failed"). */
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("board_import_failures_user_id_idx").on(t.userId)],
);

export type BoardImportFailure = typeof boardImportFailuresTable.$inferSelect;
