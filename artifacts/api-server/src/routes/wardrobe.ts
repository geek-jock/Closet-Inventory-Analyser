import { Router, type IRouter } from "express";
import { eq, and, sql } from "drizzle-orm";
import { db, wardrobeItemsTable } from "@workspace/db";
import type { WardrobeItem } from "@workspace/db";
import { wardrobePublicColumns, toPublicItem } from "../lib/wardrobePublic";
import {
  CreateWardrobeItemBody,
  UpdateWardrobeItemBody,
  GetWardrobeItemParams,
  UpdateWardrobeItemParams,
  DeleteWardrobeItemParams,
  ExtractClothingAttributesBody,
  ListWardrobeItemsQueryParams,
  SemanticSearchWardrobeBody,
} from "@workspace/api-zod";
import { requireAuth, getUserId } from "../lib/auth";
import { ObjectNotFoundError, ObjectStorageService } from "../lib/objectStorage";
import { ObjectPermission } from "../lib/objectAcl";
import { openai, removeImageBackground, removeImageBackgroundWithRaw } from "@workspace/integrations-openai-ai-server";
import { buildItemEmbeddingText, embedText, cosineSimilarity } from "../lib/embeddings";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

/**
 * Fire-and-forget: compute and persist an embedding for the given item.
 * Skips if the item's embedding is already up-to-date.
 */
function scheduleEmbedding(item: WardrobeItem): void {
  const expectedText = buildItemEmbeddingText(item);
  if (item.embeddingText === expectedText && item.embeddingVector !== null) {
    return; // already current
  }

  Promise.resolve()
    .then(async () => {
      const embeddingVector = await embedText(expectedText);
      await db
        .update(wardrobeItemsTable)
        .set({ embeddingVector, embeddingText: expectedText })
        .where(eq(wardrobeItemsTable.id, item.id));
    })
    .catch((err) => {
      console.error(`[embeddings] Failed to embed wardrobe item ${item.id}:`, err);
    });
}

// ── GET /wardrobe ─────────────────────────────────────────────────────────────
router.get("/wardrobe", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const query = ListWardrobeItemsQueryParams.safeParse(req.query);
  const { category, search, limit = 50, offset = 0 } = query.success ? query.data : {};

  const conditions: ReturnType<typeof eq>[] = [eq(wardrobeItemsTable.userId, userId)];

  if (category) {
    conditions.push(eq(wardrobeItemsTable.category, category) as any);
  }

  if (search) {
    const term = `%${search.toLowerCase()}%`;
    conditions.push(
      sql`(
        lower(${wardrobeItemsTable.category}) like ${term} OR
        array_to_string(${wardrobeItemsTable.colors}, ' ') ilike ${term} OR
        array_to_string(${wardrobeItemsTable.styleDescriptors}, ' ') ilike ${term} OR
        ${wardrobeItemsTable.material} ilike ${term} OR
        ${wardrobeItemsTable.silhouette} ilike ${term} OR
        ${wardrobeItemsTable.neckline} ilike ${term} OR
        array_to_string(${wardrobeItemsTable.seasons}, ' ') ilike ${term} OR
        (${search.toLowerCase().includes("haven't worn") || search.toLowerCase().includes("not worn")} AND ${wardrobeItemsTable.wornCount} = 0)
      )` as any
    );
  }

  const [items, countResult] = await Promise.all([
    db
      .select(wardrobePublicColumns)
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

// ── POST /wardrobe ────────────────────────────────────────────────────────────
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

  // Background: embed the new item so future searches are fast
  scheduleEmbedding(item);

  res.status(201).json(toPublicItem(item));
});

// ── GET /wardrobe/stats ───────────────────────────────────────────────────────
router.get("/wardrobe/stats", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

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

// ── GET /wardrobe/insights ────────────────────────────────────────────────────
router.get("/wardrobe/insights", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const sevenMonthsAgo = new Date();
  sevenMonthsAgo.setMonth(sevenMonthsAgo.getMonth() - 7);

  const [unwornItems, mostWornItems, forgottenTreasures, topRatedOutfitItems] = await Promise.all([
    db
      .select(wardrobePublicColumns)
      .from(wardrobeItemsTable)
      .where(
        and(
          eq(wardrobeItemsTable.userId, userId),
          sql`(${wardrobeItemsTable.lastWornAt} IS NOT NULL AND ${wardrobeItemsTable.lastWornAt} <= ${sevenMonthsAgo})`
        )
      )
      .limit(10),
    db
      .select(wardrobePublicColumns)
      .from(wardrobeItemsTable)
      .where(and(eq(wardrobeItemsTable.userId, userId), sql`${wardrobeItemsTable.wornCount} > 0`))
      .orderBy(sql`${wardrobeItemsTable.wornCount} DESC`)
      .limit(10),
    db
      .select(wardrobePublicColumns)
      .from(wardrobeItemsTable)
      .where(and(eq(wardrobeItemsTable.userId, userId), eq(wardrobeItemsTable.wornCount, 0)))
      .orderBy(wardrobeItemsTable.createdAt)
      .limit(10),
    db
      .select(wardrobePublicColumns)
      .from(wardrobeItemsTable)
      .where(and(eq(wardrobeItemsTable.userId, userId), sql`${wardrobeItemsTable.lastWornAt} IS NOT NULL`))
      .orderBy(sql`${wardrobeItemsTable.lastWornAt} DESC`)
      .limit(5),
  ]);

  res.json({ unwornItems, mostWornItems, forgottenTreasures, topRatedOutfitItems });
});

// ── POST /wardrobe/process-image ──────────────────────────────────────────────
// Remove background from an uploaded garment image using AI.
router.post("/wardrobe/process-image", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const { objectPath } = req.body as { objectPath?: string };

  if (!objectPath || typeof objectPath !== "string") {
    res.status(400).json({ error: "objectPath is required" });
    return;
  }

  try {
    // Resolve object — uniform 404 for missing or unauthorized (no existence oracle)
    let objectFile;
    try {
      objectFile = await objectStorageService.getObjectEntityFile(objectPath);
    } catch {
      res.status(404).json({ error: "Image not found" });
      return;
    }

    const canAccess = await objectStorageService.canAccessObjectEntity({
      userId,
      objectFile,
      requestedPermission: ObjectPermission.READ,
    });
    if (!canAccess) {
      res.status(404).json({ error: "Image not found" });
      return;
    }

    const [[buffer], [metadata]] = await Promise.all([
      objectFile.download(),
      objectFile.getMetadata(),
    ]);

    const contentType = (metadata.contentType as string) || "image/jpeg";

    // Remove background via OpenAI gpt-image-1, capturing both raw and corrected buffers
    const { raw: rawBuffer, corrected: processedBuffer } = await removeImageBackgroundWithRaw(buffer, contentType);

    // Upload corrected image and raw (pre-correction) image in parallel
    const [processedEntityId, uncorrectedEntityId] = await Promise.all([
      objectStorageService.uploadObjectBuffer(processedBuffer, "image/png", userId, "processed"),
      objectStorageService.uploadObjectBuffer(rawBuffer, "image/png", userId, "processed-raw"),
    ]);

    res.json({
      processedObjectPath: processedEntityId,
      originalObjectPath: objectPath,
      uncorrectedObjectPath: uncorrectedEntityId,
    });
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Image not found" });
      return;
    }
    (req as any).log?.error?.({ err: error }, "Failed to process image");
    console.error("process-image error:", error);
    res.status(500).json({ error: "Failed to process image" });
  }
});

// ── POST /wardrobe/extract-attributes ─────────────────────────────────────────
// Use OpenAI Vision (gpt-5) to extract clothing attributes from a stored image.
router.post("/wardrobe/extract-attributes", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = ExtractClothingAttributesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { imageUrl } = parsed.data;

  let base64Image: string;
  let contentType: string;

  try {
    // Entity ID only — arbitrary remote URL fetching is not supported (SSRF risk).
    // The upload flow always provides a GCS entity ID; enforce ownership ACL.
    let objectFile;
    try {
      objectFile = await objectStorageService.getObjectEntityFile(imageUrl);
    } catch {
      res.status(404).json({ error: "Image not found" });
      return;
    }

    const canAccess = await objectStorageService.canAccessObjectEntity({
      userId,
      objectFile,
      requestedPermission: ObjectPermission.READ,
    });
    if (!canAccess) {
      res.status(404).json({ error: "Image not found" });
      return;
    }

    const [[buffer], [metadata]] = await Promise.all([
      objectFile.download(),
      objectFile.getMetadata(),
    ]);
    base64Image = buffer.toString("base64");
    contentType = (metadata.contentType as string) || "image/jpeg";
  } catch (error) {
    (req as any).log?.error?.({ err: error }, "Failed to fetch image for attribute extraction");
    // Return empty attributes instead of failing — user can fill in manually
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
    return;
  }

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-5",
      response_format: { type: "json_object" },
      max_tokens: 600,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: { url: `data:${contentType};base64,${base64Image}` },
            },
            {
              type: "text",
              text: `Analyze this clothing item and return a JSON object with exactly these fields:
- category: one of "tops", "bottoms", "dresses", "gym_wear", "swimwear", "shoes", "outerwear", "accessories"
- colors: array of specific color names (e.g. ["navy blue", "white stripe"])
- silhouette: overall shape/fit (e.g. "slim fit", "oversized", "relaxed", "A-line", "fitted") or null
- sleeveLength: for tops/dresses only — "sleeveless", "short sleeve", "3/4 sleeve", or "long sleeve" — null otherwise
- neckline: for tops/dresses only — "crew neck", "v-neck", "scoop neck", "turtleneck", "collar", "off-shoulder" — null otherwise
- material: primary fabric (e.g. "cotton", "linen", "denim", "silk", "wool", "polyester", "knit") or null
- seasons: array of suitable seasons from ["spring", "summer", "fall", "winter"]
- warmthLevel: integer 1-5 (1=very light/summer, 3=medium, 5=very warm/winter) or null
- styleDescriptors: array of 2-4 style tags (e.g. ["casual", "minimal", "preppy", "streetwear", "classic", "bohemian"])

Return only valid JSON. Use null for unknown fields, empty arrays for unknown arrays.`,
            },
          ],
        },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "{}";
    let attrs: Record<string, unknown> = {};
    try {
      attrs = JSON.parse(content) as Record<string, unknown>;
    } catch {
      // ignore parse errors — return empty below
    }

    res.json({
      category: typeof attrs.category === "string" ? attrs.category : null,
      colors: Array.isArray(attrs.colors) ? attrs.colors : [],
      silhouette: typeof attrs.silhouette === "string" ? attrs.silhouette : null,
      sleeveLength: typeof attrs.sleeveLength === "string" ? attrs.sleeveLength : null,
      neckline: typeof attrs.neckline === "string" ? attrs.neckline : null,
      material: typeof attrs.material === "string" ? attrs.material : null,
      seasons: Array.isArray(attrs.seasons) ? attrs.seasons : [],
      warmthLevel: typeof attrs.warmthLevel === "number" ? Math.round(attrs.warmthLevel) : null,
      styleDescriptors: Array.isArray(attrs.styleDescriptors) ? attrs.styleDescriptors : [],
    });
  } catch (error) {
    (req as any).log?.error?.({ err: error }, "OpenAI attribute extraction failed");
    console.error("extract-attributes OpenAI error:", error);
    // Soft failure — return empty so user can fill in manually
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
  }
});

// ── POST /wardrobe/search ─────────────────────────────────────────────────────
// Semantic natural-language search using cached embeddings + cosine similarity.
// Falls back to GPT ranking when fewer than half of items have embeddings.
router.post("/wardrobe/search", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = SemanticSearchWardrobeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { query } = parsed.data;

  // Fetch all items for this user
  const allItems = await db
    .select()
    .from(wardrobeItemsTable)
    .where(eq(wardrobeItemsTable.userId, userId))
    .orderBy(wardrobeItemsTable.createdAt);

  if (allItems.length === 0) {
    res.json({ items: [], total: 0 });
    return;
  }

  // Determine how many items already have embeddings cached
  const embeddedItems = allItems.filter((item) => item.embeddingVector !== null);
  const coverageRatio = embeddedItems.length / allItems.length;

  // ── Fast path: cosine similarity via cached embeddings ────────────────────
  // Use embeddings when at least half of items are covered.
  if (coverageRatio >= 0.5) {
    try {
      // Embed the query with the same model used for items
      const queryVector = await embedText(query);

      // Items without an embedding fall back to 0 similarity (won't appear unless threshold is very low)
      const scored = allItems.map((item) => {
        const similarity =
          item.embeddingVector !== null
            ? cosineSimilarity(queryVector, item.embeddingVector as number[])
            : -1;
        return { item, similarity };
      });

      // Keep items above a relevance threshold, sorted by descending similarity
      const SIMILARITY_THRESHOLD = 0.25;
      const rankedItems = scored
        .filter(({ similarity }) => similarity >= SIMILARITY_THRESHOLD)
        .sort((a, b) => b.similarity - a.similarity)
        .map(({ item }) => item);

      // Schedule background embedding for any items still missing one
      for (const item of allItems) {
        if (item.embeddingVector === null) {
          scheduleEmbedding(item);
        }
      }

      res.json({ items: rankedItems.map(toPublicItem), total: rankedItems.length });
      return;
    } catch (error) {
      // Embedding call failed — fall through to GPT fallback
      console.error("[search] Embedding similarity failed, falling back to GPT:", error);
    }
  } else {
    // Coverage too low — schedule embeddings in the background for all un-embedded items
    for (const item of allItems) {
      if (item.embeddingVector === null) {
        scheduleEmbedding(item);
      }
    }
  }

  // ── Slow path: GPT-4o ranking ─────────────────────────────────────────────
  const summaries = allItems.map((item) => {
    const parts: string[] = [`ID:${item.id}`, item.category];
    if (item.colors?.length) parts.push(`colors:${item.colors.join(",")}`);
    if (item.material) parts.push(`material:${item.material}`);
    if (item.silhouette) parts.push(`silhouette:${item.silhouette}`);
    if (item.sleeveLength) parts.push(`sleeves:${item.sleeveLength}`);
    if (item.neckline) parts.push(`neckline:${item.neckline}`);
    if (item.seasons?.length) parts.push(`seasons:${item.seasons.join(",")}`);
    if (item.warmthLevel) parts.push(`warmth:${item.warmthLevel}/5`);
    if (item.styleDescriptors?.length) parts.push(`style:${item.styleDescriptors.join(",")}`);
    if (item.wornCount === 0) parts.push("never-worn");
    return parts.join(" | ");
  });

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-5",
      response_format: { type: "json_object" },
      max_tokens: 500,
      messages: [
        {
          role: "system",
          content:
            "You are a personal stylist assistant. Given a user's search query and their wardrobe items, return the IDs of matching items ranked by relevance. Only include items that genuinely match the query. Return a JSON object with a single key 'ids' containing an array of integer item IDs in relevance order (most relevant first). If no items match, return an empty array.",
        },
        {
          role: "user",
          content: `Search query: "${query}"\n\nWardrobe items:\n${summaries.join("\n")}`,
        },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "{}";
    let result: { ids?: unknown } = {};
    try {
      result = JSON.parse(content) as { ids?: unknown };
    } catch {
      // Parse error — fall back to empty results
    }

    const rankedIds: number[] = Array.isArray(result.ids)
      ? (result.ids as unknown[]).filter((id): id is number => typeof id === "number")
      : [];

    const itemById = new Map(allItems.map((item) => [item.id, item]));
    const rankedItems = rankedIds
      .map((id) => itemById.get(id))
      .filter((item): item is NonNullable<typeof item> => item !== undefined);

    res.json({ items: rankedItems.map(toPublicItem), total: rankedItems.length });
  } catch (error) {
    (req as any).log?.error?.({ err: error }, "Semantic search OpenAI call failed");
    console.error("semantic search error:", error);
    res.status(500).json({ error: "Semantic search failed" });
  }
});

// ── GET /wardrobe/:id ─────────────────────────────────────────────────────────
router.get("/wardrobe/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const params = GetWardrobeItemParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [item] = await db
    .select(wardrobePublicColumns)
    .from(wardrobeItemsTable)
    .where(and(eq(wardrobeItemsTable.id, params.data.id), eq(wardrobeItemsTable.userId, userId)));

  if (!item) {
    res.status(404).json({ error: "Item not found" });
    return;
  }

  res.json(item);
});

// ── PATCH /wardrobe/:id ───────────────────────────────────────────────────────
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

  // Filter out explicit nulls — DB columns use undefined (omit) not null (set)
  const updateData = Object.fromEntries(
    Object.entries(parsed.data).filter(([, v]) => v !== null)
  );

  const [item] = await db
    .update(wardrobeItemsTable)
    .set({ ...updateData, updatedAt: new Date() })
    .where(and(eq(wardrobeItemsTable.id, params.data.id), eq(wardrobeItemsTable.userId, userId)))
    .returning();

  if (!item) {
    res.status(404).json({ error: "Item not found" });
    return;
  }

  // Background: re-embed if clothing attributes changed
  scheduleEmbedding(item);

  res.json(toPublicItem(item));
});

// ── POST /wardrobe/:id/reprocess ──────────────────────────────────────────────
// Retry background removal on an item whose original image was saved.
router.post("/wardrobe/:id/reprocess", requireAuth, async (req, res): Promise<void> => {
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

  if (!item.originalImageUrl) {
    res.status(400).json({ error: "No original image available for reprocessing" });
    return;
  }

  try {
    let objectFile;
    try {
      objectFile = await objectStorageService.getObjectEntityFile(item.originalImageUrl);
    } catch {
      res.status(404).json({ error: "Original image not found in storage" });
      return;
    }

    const canAccess = await objectStorageService.canAccessObjectEntity({
      userId,
      objectFile,
      requestedPermission: ObjectPermission.READ,
    });
    if (!canAccess) {
      res.status(404).json({ error: "Original image not found in storage" });
      return;
    }

    const [[buffer], [metadata]] = await Promise.all([
      objectFile.download(),
      objectFile.getMetadata(),
    ]);
    const contentType = (metadata.contentType as string) || "image/jpeg";

    const processedBuffer = await removeImageBackground(buffer, contentType);

    const processedEntityId = await objectStorageService.uploadObjectBuffer(
      processedBuffer,
      "image/png",
      userId,
      "processed",
    );

    const [updated] = await db
      .update(wardrobeItemsTable)
      .set({ imageUrl: processedEntityId, updatedAt: new Date() })
      .where(and(eq(wardrobeItemsTable.id, params.data.id), eq(wardrobeItemsTable.userId, userId)))
      .returning();

    res.json(toPublicItem(updated));
  } catch (error) {
    (req as any).log?.error?.({ err: error }, "Failed to reprocess image");
    console.error("reprocess error:", error);
    res.status(500).json({ error: "Background removal failed. Please try again." });
  }
});

// ── DELETE /wardrobe/:id ──────────────────────────────────────────────────────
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
