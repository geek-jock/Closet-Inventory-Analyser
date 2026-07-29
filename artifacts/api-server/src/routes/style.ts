import { Router, type IRouter } from "express";
import { eq, desc, gte, and } from "drizzle-orm";
import { db, styleConceptNodesTable, styleGraphEdgesTable, pinterestReferencesTable } from "@workspace/db";
import { requireAuth, getUserId } from "../lib/auth";

const router: IRouter = Router();

// ── GET /style/profile ────────────────────────────────────────────────────────
// Returns the user's dynamic style profile derived from the knowledge graph.
router.get("/style/profile", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  // Fetch all concept nodes for this user, ordered by strength
  const nodes = await db
    .select()
    .from(styleConceptNodesTable)
    .where(eq(styleConceptNodesTable.userId, userId))
    .orderBy(desc(styleConceptNodesTable.occurrenceCount));

  if (nodes.length === 0) {
    res.json({ concepts: [], contexts: [] });
    return;
  }

  // For each node, pull up to 3 linked inspiration image URLs via edges
  const nodeIds = nodes.map((n) => n.id);

  // Batch-load edges for all nodes
  const edges = await db
    .select()
    .from(styleGraphEdgesTable)
    .where(
      and(
        eq(styleGraphEdgesTable.userId, userId),
        eq(styleGraphEdgesTable.targetType, "concept_node"),
      )
    );

  // Build map: nodeId → [inspirationId]
  const nodeInspirationIds = new Map<number, number[]>();
  for (const edge of edges) {
    if (!nodeInspirationIds.has(edge.targetId)) {
      nodeInspirationIds.set(edge.targetId, []);
    }
    nodeInspirationIds.get(edge.targetId)!.push(edge.sourceId);
  }

  // Collect all unique inspiration IDs we need
  const allInspirationIds = new Set<number>();
  for (const ids of nodeInspirationIds.values()) {
    ids.slice(0, 3).forEach((id) => allInspirationIds.add(id));
  }

  // Fetch inspiration records in one query
  let inspirationMap = new Map<number, string>();
  if (allInspirationIds.size > 0) {
    const refs = await db
      .select({ id: pinterestReferencesTable.id, imageUrl: pinterestReferencesTable.imageUrl })
      .from(pinterestReferencesTable)
      .where(eq(pinterestReferencesTable.userId, userId));
    refs.forEach((r) => inspirationMap.set(r.id, r.imageUrl));
  }

  // Determine trend direction per node
  const now = new Date();
  function getTrend(node: typeof nodes[0]): "growing" | "stable" | "declining" {
    const daysSinceSeen = (now.getTime() - new Date(node.lastSeenAt).getTime()) / (1000 * 60 * 60 * 24);
    const recentWindowDays = (now.getTime() - new Date(node.recentWindowStart).getTime()) / (1000 * 60 * 60 * 24);

    if (daysSinceSeen > 60) return "declining";
    // Reset recent window every 30 days
    if (recentWindowDays > 30) return "stable";
    if (node.recentOccurrenceCount >= 2 && daysSinceSeen <= 14) return "growing";
    return "stable";
  }

  // Enrich nodes with example images + trend
  const enriched = nodes.map((node) => {
    const inspirationIds = (nodeInspirationIds.get(node.id) ?? []).slice(0, 3);
    const exampleImages = inspirationIds
      .map((id) => inspirationMap.get(id))
      .filter(Boolean) as string[];
    return {
      id: node.id,
      name: node.name,
      type: node.type,
      occurrenceCount: node.occurrenceCount,
      trend: getTrend(node),
      exampleImages,
      lastSeenAt: node.lastSeenAt,
    };
  });

  const concepts = enriched.filter((n) => n.type === "concept");
  const contexts = enriched.filter((n) => n.type === "context");

  res.json({ concepts, contexts });
});

export default router;
