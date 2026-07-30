import { pgTable, text, integer, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * Stores Pinterest OAuth tokens per user.
 * Created when a user connects their Pinterest account via OAuth.
 * Deleted on disconnect.
 */
export const pinterestAccountsTable = pgTable(
  "pinterest_accounts",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    /** Clerk/app user ID */
    userId: text("user_id").notNull(),
    /** Pinterest OAuth access token (Bearer) */
    accessToken: text("access_token").notNull(),
    /** Pinterest OAuth refresh token */
    refreshToken: text("refresh_token"),
    /** When the access token expires (null = never / unknown) */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** Pinterest user ID (numeric string) */
    pinterestUserId: text("pinterest_user_id"),
    /** Pinterest username (e.g. "jane_doe") */
    username: text("username"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("pinterest_accounts_user_id_idx").on(t.userId)],
);

export type PinterestAccount = typeof pinterestAccountsTable.$inferSelect;
