import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import { db, pinterestReferencesTable, wardrobeItemsTable } from "@workspace/db";
import { requireAuth, getUserId } from "../lib/auth";
import { AnalyzePinterestImageBody, DeletePinterestReferenceParams } from "@workspace/api-zod";

const router: IRouter = Router();

// GET /pinterest
router.get("/pinterest", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const refs = await db
    .select()
    .from(pinterestReferencesTable)
    .where(eq(pinterestReferencesTable.userId, userId))
    .orderBy(pinterestReferencesTable.createdAt);
  res.json(refs);
});

// POST /pinterest/analyze
router.post("/pinterest/analyze", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = AnalyzePinterestImageBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // Store the reference first
  const [ref] = await db
    .insert(pinterestReferencesTable)
    .values({
      userId,
      imageUrl: parsed.data.imageObjectPath,
      styleDescriptors: [],
      recreatedItems: [],
      missingPieces: [],
      analysisExplanation: null,
    })
    .returning();

  // AI analysis implemented in Task 4
  res.json({
    referenceId: ref.id,
    styleDescriptors: [],
    recreatedItems: [],
    missingPieces: [],
    explanation: "Analysis will be available once the AI stylist is configured.",
  });
});

// DELETE /pinterest/:id
router.delete("/pinterest/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const params = DeletePinterestReferenceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [deleted] = await db
    .delete(pinterestReferencesTable)
    .where(and(eq(pinterestReferencesTable.id, params.data.id), eq(pinterestReferencesTable.userId, userId)))
    .returning();

  if (!deleted) {
    res.status(404).json({ error: "Reference not found" });
    return;
  }

  res.sendStatus(204);
});

export default router;
