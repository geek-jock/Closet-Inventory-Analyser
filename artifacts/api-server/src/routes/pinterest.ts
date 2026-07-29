import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import { db, pinterestReferencesTable, wardrobeItemsTable, styleConceptNodesTable, styleGraphEdgesTable } from "@workspace/db";
import { requireAuth, getUserId } from "../lib/auth";
import { AnalyzePinterestImageBody, DeletePinterestReferenceParams } from "@workspace/api-zod";
import { openai } from "@workspace/integrations-openai-ai-server";
import { ObjectStorageService, ObjectNotFoundError } from "../lib/objectStorage";
import { ObjectPermission } from "../lib/objectAcl";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

// ── GET /pinterest ────────────────────────────────────────────────────────────
router.get("/pinterest", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);

  // Fetch references and populate recreated items with wardrobe item details
  const refs = await db
    .select()
    .from(pinterestReferencesTable)
    .where(eq(pinterestReferencesTable.userId, userId))
    .orderBy(pinterestReferencesTable.createdAt);

  if (refs.length === 0) {
    res.json([]);
    return;
  }

  // Collect all referenced wardrobe item IDs across all references
  const allItemIds = new Set<number>();
  for (const ref of refs) {
    for (const item of (ref.recreatedItems ?? [])) {
      allItemIds.add(item.wardrobeItemId);
    }
  }

  // Fetch all needed wardrobe items in one query
  let wardrobeMap = new Map<number, typeof wardrobeItemsTable.$inferSelect>();
  if (allItemIds.size > 0) {
    const ids = [...allItemIds];
    const wardrobeItems = await db
      .select()
      .from(wardrobeItemsTable)
      .where(and(eq(wardrobeItemsTable.userId, userId)));
    wardrobeItems.forEach((w) => wardrobeMap.set(w.id, w));
  }

  const populated = refs.map((ref) => ({
    ...ref,
    recreatedItems: (ref.recreatedItems ?? []).map((item) => ({
      ...item,
      wardrobeItem: wardrobeMap.get(item.wardrobeItemId),
    })),
  }));

  res.json(populated);
});

// ── POST /pinterest/analyze ───────────────────────────────────────────────────
router.post("/pinterest/analyze", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = AnalyzePinterestImageBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { imageObjectPath } = parsed.data;

  // ── ACL check: verify the user owns this uploaded image ──
  let base64Image: string;
  let contentType: string;

  try {
    let objectFile;
    try {
      objectFile = await objectStorageService.getObjectEntityFile(imageObjectPath);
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
  } catch (err) {
    console.error("Pinterest: failed to download image:", err);
    res.status(500).json({ error: "Failed to download image" });
    return;
  }

  // Create the record first so we can return a referenceId even if AI fails
  const [ref] = await db
    .insert(pinterestReferencesTable)
    .values({
      userId,
      imageUrl: imageObjectPath,
      styleDescriptors: [],
      recreatedItems: [],
      missingPieces: [],
      analysisExplanation: null,
    })
    .returning();

  // ── Fetch user's wardrobe ──
  const wardrobeItems = await db
    .select()
    .from(wardrobeItemsTable)
    .where(eq(wardrobeItemsTable.userId, userId));

  const itemDescriptions = wardrobeItems.map((item) => ({
    id: item.id,
    category: item.category,
    colors: item.colors ?? [],
    silhouette: item.silhouette,
    sleeveLength: item.sleeveLength,
    neckline: item.neckline,
    material: item.material,
    seasons: item.seasons ?? [],
    styleDescriptors: item.styleDescriptors ?? [],
  }));

  // ── OpenAI Vision: analyse + recreate in one call ──
  let aiData: {
    styleDescriptors?: string[];
    contexts?: string[];
    recreatedItems?: Array<{ wardrobeItemId: number; role: string }>;
    missingPieces?: string[];
    explanation?: string;
  } = {};

  try {
    const wardrobeContext =
      wardrobeItems.length > 0
        ? `\n\nAvailable wardrobe items (use ONLY these IDs):\n${JSON.stringify(itemDescriptions)}`
        : "\n\nThe user has no wardrobe items yet.";

    const aiResponse = await openai.chat.completions.create({
      model: "gpt-5",
      response_format: { type: "json_object" },
      max_tokens: 1500,
      messages: [
        {
          role: "system",
          content:
            "You are an expert AI fashion stylist. Analyse inspiration images and recreate the look using the user's own wardrobe. Return only valid JSON.",
        },
        {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: { url: `data:${contentType};base64,${base64Image}` },
            },
            {
              type: "text",
              text: `Analyse this inspiration image and recreate the aesthetic using the user's wardrobe.${wardrobeContext}

Return JSON:
{
  "styleDescriptors": ["3-6 style tags describing the look's aesthetic, e.g. 'casual chic', 'monochrome', 'minimalist'"],
  "contexts": ["1-4 occasion or setting tags for this look, e.g. 'Museum', 'Brunch', 'Work', 'Date Night', 'Airport', 'Weekend'"],
  "recreatedItems": [
    { "wardrobeItemId": <id from list>, "role": "top|bottom|dress|shoes|outerwear|accessory" }
  ],
  "missingPieces": [
    "Plain-language description of a specific missing item needed to complete the look, e.g. 'A lightweight cream linen blazer for the structured outerwear layer'"
  ],
  "explanation": "2-3 sentence explanation of the inspiration look and how the wardrobe recreation captures its essence"
}

Rules:
- recreatedItems must only use IDs from the provided wardrobe list
- missingPieces should list specific items the user doesn't own that would complete the look (max 4)
- If the wardrobe is empty, recreatedItems = [] and missingPieces should describe the full outfit needed
- Keep styleDescriptors concise and fashion-forward
- contexts should be specific occasion/setting labels, not style adjectives`,
            },
          ],
        },
      ],
    });

    aiData = JSON.parse(aiResponse.choices[0]?.message?.content ?? "{}") as typeof aiData;
  } catch (err) {
    console.error("Pinterest: OpenAI analysis failed:", err);
    // Soft fail — return the stored reference with empty analysis
    res.json({
      referenceId: ref.id,
      styleDescriptors: [],
      recreatedItems: [],
      missingPieces: [],
      explanation: "Analysis could not be completed. Please try again.",
    });
    return;
  }

  // Validate wardrobeItemIds against real wardrobe
  const validIds = new Set(wardrobeItems.map((i) => i.id));
  const recreatedItems = (aiData.recreatedItems ?? []).filter((i) =>
    validIds.has(i.wardrobeItemId),
  );
  const styleDescriptors = Array.isArray(aiData.styleDescriptors)
    ? aiData.styleDescriptors
    : [];
  const missingPieces = Array.isArray(aiData.missingPieces) ? aiData.missingPieces : [];
  const explanation = typeof aiData.explanation === "string" ? aiData.explanation : "";

  const contexts = Array.isArray(aiData.contexts) ? aiData.contexts : [];

  // Update the stored reference with results
  await db
    .update(pinterestReferencesTable)
    .set({ styleDescriptors, recreatedItems, missingPieces, analysisExplanation: explanation })
    .where(eq(pinterestReferencesTable.id, ref.id));

  // ── Upsert style concept + context nodes into the knowledge graph ──
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const upsertNode = async (name: string, type: "concept" | "context") => {
    const [existing] = await db
      .select()
      .from(styleConceptNodesTable)
      .where(
        and(
          eq(styleConceptNodesTable.userId, userId),
          eq(styleConceptNodesTable.name, name),
          eq(styleConceptNodesTable.type, type),
        )
      )
      .limit(1);

    if (existing) {
      // Reset recent window if it's older than 30 days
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
        .values({ userId, name, type, occurrenceCount: 1, recentOccurrenceCount: 1, recentWindowStart: now, firstSeenAt: now, lastSeenAt: now })
        .returning({ id: styleConceptNodesTable.id });
      return inserted.id;
    }
  };

  // Upsert all concept + context nodes, then create edges linking them to this inspiration
  const conceptNodeIds = await Promise.all(styleDescriptors.map((d) => upsertNode(d, "concept")));
  const contextNodeIds = await Promise.all(contexts.map((c) => upsertNode(c, "context")));

  const edgesToInsert = [
    ...conceptNodeIds.map((nodeId) => ({
      userId, sourceType: "inspiration", sourceId: ref.id,
      targetType: "concept_node", targetId: nodeId, relationship: "represents", weight: 1.0,
    })),
    ...contextNodeIds.map((nodeId) => ({
      userId, sourceType: "inspiration", sourceId: ref.id,
      targetType: "concept_node", targetId: nodeId, relationship: "suitable_for", weight: 1.0,
    })),
  ];

  if (edgesToInsert.length > 0) {
    await db.insert(styleGraphEdgesTable).values(edgesToInsert);
  }

  // Populate wardrobe item details for the response
  const wardrobeMap = new Map(wardrobeItems.map((i) => [i.id, i]));
  const populatedRecreated = recreatedItems.map((item) => ({
    ...item,
    wardrobeItem: wardrobeMap.get(item.wardrobeItemId),
  }));

  res.json({
    referenceId: ref.id,
    styleDescriptors,
    contexts,
    recreatedItems: populatedRecreated,
    missingPieces,
    explanation,
  });
});

// ── DELETE /pinterest/:id ─────────────────────────────────────────────────────
router.delete("/pinterest/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const params = DeletePinterestReferenceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [deleted] = await db
    .delete(pinterestReferencesTable)
    .where(
      and(
        eq(pinterestReferencesTable.id, params.data.id),
        eq(pinterestReferencesTable.userId, userId),
      ),
    )
    .returning();

  if (!deleted) {
    res.status(404).json({ error: "Reference not found" });
    return;
  }

  res.sendStatus(204);
});

export default router;
