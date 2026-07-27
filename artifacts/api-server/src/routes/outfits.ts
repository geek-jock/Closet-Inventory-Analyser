import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { db, recommendationHistoryTable } from "@workspace/db";
import { requireAuth, getUserId } from "../lib/auth";
import {
  GenerateOutfitsBody,
  RefineOutfitBody,
  MatchPieceBody,
  GetRecentOutfitHistoryQueryParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

// POST /outfits/generate
router.post("/outfits/generate", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = GenerateOutfitsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // Record the request in history
  const [history] = await db
    .insert(recommendationHistoryTable)
    .values({
      userId,
      context: parsed.data.context,
      extractedContext: {},
      suggestions: [],
    })
    .returning();

  // AI generation is implemented in Task 3 — return empty suggestions for now
  res.json({
    suggestions: [],
    extractedContext: {},
    historyId: history.id,
  });
});

// POST /outfits/refine
router.post("/outfits/refine", requireAuth, async (req, res): Promise<void> => {
  const parsed = RefineOutfitBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // AI refinement implemented in Task 3
  res.json({
    items: parsed.data.currentItems,
    confidence: 0,
    explanations: [],
    occasion: null,
    weather: null,
    vibe: null,
  });
});

// POST /outfits/match-piece
router.post("/outfits/match-piece", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = MatchPieceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [history] = await db
    .insert(recommendationHistoryTable)
    .values({
      userId,
      context: `Match piece: item ${parsed.data.wardrobeItemId}`,
      extractedContext: {},
      suggestions: [],
    })
    .returning();

  // AI implementation in Task 3
  res.json({ suggestions: [], extractedContext: {}, historyId: history.id });
});

// GET /outfits/recent-history
router.get("/outfits/recent-history", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const query = GetRecentOutfitHistoryQueryParams.safeParse(req.query);
  const limit = query.success ? (query.data.limit ?? 10) : 10;

  const history = await db
    .select()
    .from(recommendationHistoryTable)
    .where(eq(recommendationHistoryTable.userId, userId))
    .orderBy(desc(recommendationHistoryTable.createdAt))
    .limit(limit);

  res.json(history);
});

export default router;
