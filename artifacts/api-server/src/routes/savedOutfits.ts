import { Router, type IRouter } from "express";
import { eq, and, sql } from "drizzle-orm";
import { db, savedOutfitsTable, wardrobeItemsTable } from "@workspace/db";
import { toPublicItem } from "../lib/wardrobePublic";
import { requireAuth, getUserId } from "../lib/auth";
import {
  SaveOutfitBody,
  UpdateSavedOutfitBody,
  UpdateSavedOutfitParams,
  DeleteSavedOutfitParams,
  ListSavedOutfitsQueryParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

async function populateOutfitItems(userId: string, items: Array<{ wardrobeItemId: number; role: string }>) {
  if (!items || items.length === 0) return [];
  const itemIds = items.map((i) => i.wardrobeItemId);
  const wardrobeItems = await db
    .select()
    .from(wardrobeItemsTable)
    .where(and(eq(wardrobeItemsTable.userId, userId), sql`${wardrobeItemsTable.id} = ANY(${itemIds}::int[])`));
  const itemMap = new Map(wardrobeItems.map((w) => [w.id, w]));
  return items.map((i) => {
    const w = itemMap.get(i.wardrobeItemId);
    return { ...i, wardrobeItem: w ? toPublicItem(w) : undefined };
  });
}

// GET /saved-outfits
router.get("/saved-outfits", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const query = ListSavedOutfitsQueryParams.safeParse(req.query);
  const worn = query.success ? query.data.worn : undefined;

  let conditions = [eq(savedOutfitsTable.userId, userId)];
  if (worn !== undefined) {
    conditions.push(eq(savedOutfitsTable.isWorn, worn));
  }

  const rows = await db
    .select()
    .from(savedOutfitsTable)
    .where(and(...conditions))
    .orderBy(savedOutfitsTable.createdAt);

  const populated = await Promise.all(
    rows.map(async (row) => ({
      ...row,
      items: await populateOutfitItems(userId, (row.items as any) ?? []),
    }))
  );

  res.json(populated);
});

// POST /saved-outfits
router.post("/saved-outfits", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = SaveOutfitBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const rawItems = (parsed.data.items ?? []).map((i) => ({
    wardrobeItemId: i.wardrobeItemId,
    role: i.role,
  }));

  const [row] = await db
    .insert(savedOutfitsTable)
    .values({
      userId,
      name: parsed.data.name ?? null,
      occasion: parsed.data.occasion ?? null,
      items: rawItems,
    })
    .returning();

  const populated = { ...row, items: await populateOutfitItems(userId, rawItems) };
  res.status(201).json(populated);
});

// PATCH /saved-outfits/:id
router.patch("/saved-outfits/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const params = UpdateSavedOutfitParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateSavedOutfitBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const updateData: any = {};
  if (parsed.data.name !== undefined) updateData.name = parsed.data.name;
  if (parsed.data.occasion !== undefined) updateData.occasion = parsed.data.occasion;
  if (parsed.data.isWorn !== undefined) updateData.isWorn = parsed.data.isWorn;
  if (parsed.data.wornAt !== undefined) updateData.wornAt = parsed.data.wornAt ? new Date(parsed.data.wornAt) : null;

  const [row] = await db
    .update(savedOutfitsTable)
    .set(updateData)
    .where(and(eq(savedOutfitsTable.id, params.data.id), eq(savedOutfitsTable.userId, userId)))
    .returning();

  if (!row) {
    res.status(404).json({ error: "Saved outfit not found" });
    return;
  }

  const populated = { ...row, items: await populateOutfitItems(userId, (row.items as any) ?? []) };
  res.json(populated);
});

// DELETE /saved-outfits/:id
router.delete("/saved-outfits/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const params = DeleteSavedOutfitParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [deleted] = await db
    .delete(savedOutfitsTable)
    .where(and(eq(savedOutfitsTable.id, params.data.id), eq(savedOutfitsTable.userId, userId)))
    .returning();

  if (!deleted) {
    res.status(404).json({ error: "Saved outfit not found" });
    return;
  }

  res.sendStatus(204);
});

export default router;
