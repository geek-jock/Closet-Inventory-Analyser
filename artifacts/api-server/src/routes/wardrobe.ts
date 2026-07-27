import { Router, type IRouter } from "express";
import { eq, and, sql, isNull, lte } from "drizzle-orm";
import { db, wardrobeItemsTable } from "@workspace/db";
import {
  CreateWardrobeItemBody,
  UpdateWardrobeItemBody,
  GetWardrobeItemParams,
  UpdateWardrobeItemParams,
  DeleteWardrobeItemParams,
  ExtractClothingAttributesBody,
  ListWardrobeItemsQueryParams,
} from "@workspace/api-zod";
import { requireAuth, getUserId } from "../lib/auth";

const router: IRouter = Router();

// GET /wardrobe
router.get("/wardrobe", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const query = ListWardrobeItemsQueryParams.safeParse(req.query);
  const { category, search, limit = 50, offset = 0 } = query.success ? query.data : {};

  let conditions = [eq(wardrobeItemsTable.userId, userId)];

  if (category) {
    conditions.push(eq(wardrobeItemsTable.category, category));
  }

  if (search) {
    const term = `%${search.toLowerCase()}%`;
    conditions.push(
      sql`(
        lower(${wardrobeItemsTable.category}) like ${term} OR
        array_to_string(${wardrobeItemsTable.colors}, ' ') ilike ${term} OR
        array_to_string(${wardrobeItemsTable.styleDescriptors}, ' ') ilike ${term} OR
        ${wardrobeItemsTable.material} ilike ${term} OR
        (${search.toLowerCase().includes("haven't worn") || search.toLowerCase().includes("not worn")} AND ${wardrobeItemsTable.wornCount} = 0)
      )`
    );
  }

  const [items, countResult] = await Promise.all([
    db
      .select()
      .from(wardrobeItemsTable)
      .where(and(...conditions))
      .limit(limit ?? 50)
      .offset(offset ?? 0)
      .orderBy(wardrobeItemsTable.createdAt),
    db
      .select({ count: sql<number>`count(*)` })
      .from(wardrobeItemsTable)
      .where(and(...conditions)),
  ]);

  res.json({ items, total: Number(countResult[0]?.count ?? 0) });
});

// POST /wardrobe
router.post("/wardrobe", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = CreateWardrobeItemBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [item] = await db
    .insert(wardrobeItemsTable)
    .values({ ...parsed.data, userId })
    .returning();

  res.status(201).json(item);
});

// GET /wardrobe/stats
router.get("/wardrobe/stats", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const sevenMonthsAgo = new Date();
  sevenMonthsAgo.setMonth(sevenMonthsAgo.getMonth() - 7);

  const [allItems, recentItems, unwornItems, categoryRows] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(wardrobeItemsTable).where(eq(wardrobeItemsTable.userId, userId)),
    db.select({ count: sql<number>`count(*)` }).from(wardrobeItemsTable).where(
      and(eq(wardrobeItemsTable.userId, userId), sql`${wardrobeItemsTable.createdAt} >= ${thirtyDaysAgo}`)
    ),
    db.select({ count: sql<number>`count(*)` }).from(wardrobeItemsTable).where(
      and(eq(wardrobeItemsTable.userId, userId), eq(wardrobeItemsTable.wornCount, 0))
    ),
    db
      .select({ category: wardrobeItemsTable.category, count: sql<number>`count(*)` })
      .from(wardrobeItemsTable)
      .where(eq(wardrobeItemsTable.userId, userId))
      .groupBy(wardrobeItemsTable.category),
  ]);

  res.json({
    totalItems: Number(allItems[0]?.count ?? 0),
    unwornCount: Number(unwornItems[0]?.count ?? 0),
    recentlyAddedCount: Number(recentItems[0]?.count ?? 0),
    categoryBreakdown: categoryRows.map((r) => ({ category: r.category, count: Number(r.count) })),
  });
});

// GET /wardrobe/insights
router.get("/wardrobe/insights", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const sevenMonthsAgo = new Date();
  sevenMonthsAgo.setMonth(sevenMonthsAgo.getMonth() - 7);

  const [unwornItems, mostWornItems, forgottenTreasures, topRatedOutfitItems] = await Promise.all([
    // Items not worn in 7+ months
    db
      .select()
      .from(wardrobeItemsTable)
      .where(
        and(
          eq(wardrobeItemsTable.userId, userId),
          sql`(${wardrobeItemsTable.lastWornAt} IS NOT NULL AND ${wardrobeItemsTable.lastWornAt} <= ${sevenMonthsAgo})`
        )
      )
      .limit(10),
    // Most worn items
    db
      .select()
      .from(wardrobeItemsTable)
      .where(and(eq(wardrobeItemsTable.userId, userId), sql`${wardrobeItemsTable.wornCount} > 0`))
      .orderBy(sql`${wardrobeItemsTable.wornCount} DESC`)
      .limit(10),
    // Never worn items (forgotten treasures)
    db
      .select()
      .from(wardrobeItemsTable)
      .where(and(eq(wardrobeItemsTable.userId, userId), eq(wardrobeItemsTable.wornCount, 0)))
      .orderBy(wardrobeItemsTable.createdAt)
      .limit(10),
    // Top rated — for now return most recently worn
    db
      .select()
      .from(wardrobeItemsTable)
      .where(and(eq(wardrobeItemsTable.userId, userId), sql`${wardrobeItemsTable.lastWornAt} IS NOT NULL`))
      .orderBy(sql`${wardrobeItemsTable.lastWornAt} DESC`)
      .limit(5),
  ]);

  res.json({ unwornItems, mostWornItems, forgottenTreasures, topRatedOutfitItems });
});

// POST /wardrobe/extract-attributes
router.post("/wardrobe/extract-attributes", requireAuth, async (req, res): Promise<void> => {
  const parsed = ExtractClothingAttributesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // Placeholder — AI extraction is implemented in Task 2
  res.json({
    category: null,
    colors: [],
    silhouette: null,
    sleeveLength: null,
    neckline: null,
    material: null,
    seasons: [],
    warmthLevel: null,
    styleDescriptors: [],
  });
});

// GET /wardrobe/:id
router.get("/wardrobe/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const params = GetWardrobeItemParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [item] = await db
    .select()
    .from(wardrobeItemsTable)
    .where(and(eq(wardrobeItemsTable.id, params.data.id), eq(wardrobeItemsTable.userId, userId)));

  if (!item) {
    res.status(404).json({ error: "Item not found" });
    return;
  }

  res.json(item);
});

// PATCH /wardrobe/:id
router.patch("/wardrobe/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const params = UpdateWardrobeItemParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateWardrobeItemBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // Strip null values — DB columns use undefined (skip) not null (set to null)
  const updateData = Object.fromEntries(
    Object.entries(parsed.data).filter(([, v]) => v !== null)
  );

  const [item] = await db
    .update(wardrobeItemsTable)
    .set(updateData)
    .where(and(eq(wardrobeItemsTable.id, params.data.id), eq(wardrobeItemsTable.userId, userId)))
    .returning();

  if (!item) {
    res.status(404).json({ error: "Item not found" });
    return;
  }

  res.json(item);
});

// DELETE /wardrobe/:id
router.delete("/wardrobe/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const params = DeleteWardrobeItemParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [deleted] = await db
    .delete(wardrobeItemsTable)
    .where(and(eq(wardrobeItemsTable.id, params.data.id), eq(wardrobeItemsTable.userId, userId)))
    .returning();

  if (!deleted) {
    res.status(404).json({ error: "Item not found" });
    return;
  }

  res.sendStatus(204);
});

export default router;
