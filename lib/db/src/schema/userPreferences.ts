import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const userPreferencesTable = pgTable("user_preferences", {
  userId: text("user_id").primaryKey(),
  stylePersonality: text("style_personality").array().notNull().default([]),
  occasions: text("occasions").array().notNull().default([]),
  preferredColors: text("preferred_colors").array().notNull().default([]),
  avoidColors: text("avoid_colors").array().notNull().default([]),
  fitNotes: text("fit_notes"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertUserPreferencesSchema = createInsertSchema(
  userPreferencesTable,
).omit({ updatedAt: true });
export type InsertUserPreferences = z.infer<typeof insertUserPreferencesSchema>;
export type UserPreferences = typeof userPreferencesTable.$inferSelect;
