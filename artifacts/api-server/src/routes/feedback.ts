import { Router, type IRouter } from "express";
import { db, outfitFeedbackTable } from "@workspace/db";
import { requireAuth, getUserId } from "../lib/auth";
import { SubmitOutfitFeedbackBody } from "@workspace/api-zod";

const router: IRouter = Router();

// POST /outfit-feedback
router.post("/outfit-feedback", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = SubmitOutfitFeedbackBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [feedback] = await db
    .insert(outfitFeedbackTable)
    .values({
      userId,
      historyId: parsed.data.historyId ?? null,
      wardrobeItemIds: parsed.data.wardrobeItemIds ?? [],
      changeType: parsed.data.changeType,
      note: parsed.data.note ?? null,
    })
    .returning();

  res.status(201).json(feedback);
});

export default router;
