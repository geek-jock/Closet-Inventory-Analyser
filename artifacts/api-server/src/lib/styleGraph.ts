/**
 * Shared helpers for upserting nodes and edges in the style knowledge graph.
 * Called from both the image-upload flow and the URL-analysis flow.
 */
import { eq, and } from "drizzle-orm";
import { db, styleConceptNodesTable, styleGraphEdgesTable } from "@workspace/db";

export async function upsertConceptNode(
  userId: string,
  name: string,
  type: "concept" | "context",
): Promise<number> {
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [existing] = await db
    .select()
    .from(styleConceptNodesTable)
    .where(
      and(
        eq(styleConceptNodesTable.userId, userId),
        eq(styleConceptNodesTable.name, name),
        eq(styleConceptNodesTable.type, type),
      ),
    )
    .limit(1);

  if (existing) {
    const needsWindowReset = new Date(existing.recentWindowStart) < thirtyDaysAgo;
    await db
      .update(styleConceptNodesTable)
      .set({
        occurrenceCount: existing.occurrenceCount + 1,
        recentOccurrenceCount: needsWindowReset ? 1 : existing.recentOccurrenceCount + 1,
        recentWindowStart: needsWindowReset ? now : existing.recentWindowStart,
        lastSeenAt: now,
      })
      .where(eq(styleConceptNodesTable.id, existing.id));
    return existing.id;
  } else {
    const [inserted] = await db
      .insert(styleConceptNodesTable)
      .values({
        userId,
        name,
        type,
        occurrenceCount: 1,
        recentOccurrenceCount: 1,
        recentWindowStart: now,
        firstSeenAt: now,
        lastSeenAt: now,
      })
      .returning({ id: styleConceptNodesTable.id });
    return inserted.id;
  }
}

export async function insertInspirationEdges(
  userId: string,
  inspirationId: number,
  conceptNodeIds: number[],
  contextNodeIds: number[],
): Promise<void> {
  const edges = [
    ...conceptNodeIds.map((nodeId) => ({
      userId,
      sourceType: "inspiration",
      sourceId: inspirationId,
      targetType: "concept_node",
      targetId: nodeId,
      relationship: "represents",
      weight: 1.0,
    })),
    ...contextNodeIds.map((nodeId) => ({
      userId,
      sourceType: "inspiration",
      sourceId: inspirationId,
      targetType: "concept_node",
      targetId: nodeId,
      relationship: "suitable_for",
      weight: 1.0,
    })),
  ];

  if (edges.length > 0) {
    await db.insert(styleGraphEdgesTable).values(edges);
  }
}
