import { pgTable, text, integer, timestamp, index, real, uniqueIndex } from "drizzle-orm/pg-core";

export const styleConceptNodesTable = pgTable(
  "style_concept_nodes",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    /** 'concept' | 'context' | 'attribute' */
    type: text("type").notNull().default("concept"),
    occurrenceCount: integer("occurrence_count").notNull().default(1),
    recentOccurrenceCount: integer("recent_occurrence_count").notNull().default(1),
    recentWindowStart: timestamp("recent_window_start", { withTimezone: true }).notNull().defaultNow(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("style_concept_nodes_user_id_idx").on(t.userId),
    uniqueIndex("style_concept_nodes_user_name_type_idx").on(t.userId, t.name, t.type),
  ],
);

export const styleGraphEdgesTable = pgTable(
  "style_graph_edges",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: text("user_id").notNull(),
    sourceType: text("source_type").notNull(), // 'inspiration'
    sourceId: integer("source_id").notNull(),  // pinterestReference id
    targetType: text("target_type").notNull(), // 'concept_node'
    targetId: integer("target_id").notNull(),  // styleConceptNode id
    relationship: text("relationship").notNull(), // 'represents' | 'suitable_for'
    weight: real("weight").notNull().default(1.0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("style_graph_edges_user_idx").on(t.userId),
    index("style_graph_edges_source_idx").on(t.sourceType, t.sourceId),
    index("style_graph_edges_target_idx").on(t.targetType, t.targetId),
  ],
);

export type StyleConceptNode = typeof styleConceptNodesTable.$inferSelect;
export type StyleGraphEdge = typeof styleGraphEdgesTable.$inferSelect;
