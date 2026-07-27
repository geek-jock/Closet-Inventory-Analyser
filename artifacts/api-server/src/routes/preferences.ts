import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, userPreferencesTable } from "@workspace/db";
import { requireAuth, getUserId } from "../lib/auth";

const router: IRouter = Router();

// ── GET /preferences ──────────────────────────────────────────────────────────
router.get("/preferences", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const [prefs] = await db
    .select()
    .from(userPreferencesTable)
    .where(eq(userPreferencesTable.userId, userId));

  res.json(
    prefs ?? {
      userId,
      stylePersonality: [],
      occasions: [],
      preferredColors: [],
      avoidColors: [],
      fitNotes: null,
      updatedAt: null,
    },
  );
});

// ── PUT /preferences ──────────────────────────────────────────────────────────
router.put("/preferences", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const {
    stylePersonality = [],
    occasions = [],
    preferredColors = [],
    avoidColors = [],
    fitNotes = null,
  } = req.body as {
    stylePersonality?: string[];
    occasions?: string[];
    preferredColors?: string[];
    avoidColors?: string[];
    fitNotes?: string | null;
  };

  const [upserted] = await db
    .insert(userPreferencesTable)
    .values({ userId, stylePersonality, occasions, preferredColors, avoidColors, fitNotes })
    .onConflictDoUpdate({
      target: userPreferencesTable.userId,
      set: { stylePersonality, occasions, preferredColors, avoidColors, fitNotes },
    })
    .returning();

  res.json(upserted);
});

export default router;
