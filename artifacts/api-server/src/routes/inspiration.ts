/**
 * /inspiration routes — URL-based inspiration analysis.
 *
 * POST /inspiration/analyze-url  — detect URL type, fetch image, run AI analysis
 * GET  /inspiration              — list all inspirations (superset of GET /pinterest)
 * DELETE /inspiration/:id        — delete an inspiration entry
 */
import { Router, type IRouter } from "express";
import { eq, and, desc } from "drizzle-orm";
import {
  db,
  pinterestReferencesTable,
  wardrobeItemsTable,
  styleConceptNodesTable,
} from "@workspace/db";
import { requireAuth, getUserId } from "../lib/auth";
import { openai } from "@workspace/integrations-openai-ai-server";
import {
  detectUrlType,
  resolveUrl,
  resolvePrimaryImage,
  fetchPinterestBoardImages,
  fetchImageAsBase64,
} from "../lib/urlExtraction";
import { upsertConceptNode, insertInspirationEdges } from "../lib/styleGraph";
import { AnalyzeInspirationUrlBody, DeleteInspirationParams } from "@workspace/api-zod";

const router: IRouter = Router();

// ── Types ─────────────────────────────────────────────────────────────────────
type WardrobeRow = typeof wardrobeItemsTable.$inferSelect;

function describeItem(item: WardrobeRow) {
  return {
    id: item.id,
    category: item.category,
    colors: item.colors ?? [],
    silhouette: item.silhouette,
    material: item.material,
    seasons: item.seasons ?? [],
    styleDescriptors: item.styleDescriptors ?? [],
  };
}

// ── Shared: build OpenAI image_url message part ───────────────────────────────
async function buildImagePart(
  imageUrl: string,
): Promise<{ type: "image_url"; image_url: { url: string } }> {
  // Try downloading the image ourselves for reliability
  const downloaded = await fetchImageAsBase64(imageUrl);
  if (downloaded) {
    return {
      type: "image_url",
      image_url: { url: `data:${downloaded.contentType};base64,${downloaded.base64}` },
    };
  }
  // Fallback: pass URL directly to OpenAI
  return { type: "image_url", image_url: { url: imageUrl } };
}

// ── Shared: upsert style graph nodes for an inspiration ───────────────────────
async function upsertGraphNodes(
  userId: string,
  inspirationId: number,
  styleDescriptors: string[],
  contexts: string[],
): Promise<void> {
  const conceptIds = await Promise.all(
    styleDescriptors.map((d) => upsertConceptNode(userId, d, "concept")),
  );
  const contextIds = await Promise.all(
    contexts.map((c) => upsertConceptNode(userId, c, "context")),
  );
  await insertInspirationEdges(userId, inspirationId, conceptIds, contextIds);
}

// ── Analysis: single outfit image (pin / instagram / tiktok) ─────────────────
async function analyzeOutfitImage(
  imageUrl: string,
  wardrobeItems: WardrobeRow[],
): Promise<{
  styleDescriptors: string[];
  contexts: string[];
  recreatedItems: Array<{ wardrobeItemId: number; role: string }>;
  missingPieces: string[];
  explanation: string;
}> {
  const itemDescriptions = wardrobeItems.map(describeItem);
  const wardrobeContext =
    wardrobeItems.length > 0
      ? `\n\nAvailable wardrobe items (use ONLY these IDs):\n${JSON.stringify(itemDescriptions)}`
      : "\n\nThe user has no wardrobe items yet.";

  const imagePart = await buildImagePart(imageUrl);

  const aiResponse = await openai.chat.completions.create({
    model: "gpt-5",
    response_format: { type: "json_object" },
    max_completion_tokens: 1500,
    messages: [
      {
        role: "system",
        content:
          "You are an expert AI fashion stylist. Analyse inspiration images and recreate the look using the user's wardrobe. Return only valid JSON.",
      },
      {
        role: "user",
        content: [
          imagePart,
          {
            type: "text",
            text: `Analyse this inspiration image.${wardrobeContext}

Return JSON:
{
  "styleDescriptors": ["3-6 style tags, e.g. 'casual chic', 'minimalist'"],
  "contexts": ["1-4 occasion tags, e.g. 'Work', 'Date Night', 'Weekend'"],
  "recreatedItems": [{ "wardrobeItemId": <id>, "role": "top|bottom|dress|shoes|outerwear|accessory" }],
  "missingPieces": ["Plain-language description of missing item (max 4)"],
  "explanation": "2-3 sentence explanation of the look and wardrobe recreation"
}
Rules:
- recreatedItems must only use IDs from the provided wardrobe list
- contexts are occasion/setting labels, not style adjectives`,
          },
        ],
      },
    ],
  });

  const raw = JSON.parse(aiResponse.choices[0]?.message?.content ?? "{}") as {
    styleDescriptors?: string[];
    contexts?: string[];
    recreatedItems?: Array<{ wardrobeItemId: number; role: string }>;
    missingPieces?: string[];
    explanation?: string;
  };

  const validIds = new Set(wardrobeItems.map((i) => i.id));
  return {
    styleDescriptors: Array.isArray(raw.styleDescriptors) ? raw.styleDescriptors : [],
    contexts: Array.isArray(raw.contexts) ? raw.contexts : [],
    recreatedItems: (raw.recreatedItems ?? []).filter((i) => validIds.has(i.wardrobeItemId)),
    missingPieces: Array.isArray(raw.missingPieces) ? raw.missingPieces : [],
    explanation: typeof raw.explanation === "string" ? raw.explanation : "",
  };
}

// ── Analysis: shopping URL ────────────────────────────────────────────────────
async function analyzeShoppingUrl(
  imageUrl: string,
  wardrobeItems: WardrobeRow[],
  topConceptNames: string[],
): Promise<{
  styleDescriptors: string[];
  shoppingData: {
    productName: string | null;
    brand: string | null;
    category: string | null;
    compatibilityScore: number;
    newOutfitCount: number;
    styleAlignmentScore: number;
    bestPairingItemIds: number[];
    explanation: string;
  };
}> {
  const itemDescriptions = wardrobeItems.map(describeItem);
  const wardrobeContext =
    wardrobeItems.length > 0
      ? `\nUser wardrobe (${wardrobeItems.length} items):\n${JSON.stringify(itemDescriptions)}`
      : "\nUser has no wardrobe items yet.";
  const styleHint =
    topConceptNames.length > 0
      ? `\nUser's established style concepts: ${topConceptNames.join(", ")}`
      : "";

  const imagePart = await buildImagePart(imageUrl);

  const aiResponse = await openai.chat.completions.create({
    model: "gpt-5",
    response_format: { type: "json_object" },
    max_completion_tokens: 1200,
    messages: [
      {
        role: "system",
        content:
          "You are an expert AI fashion stylist and personal shopper. Analyse shopping product images and score their fit with the user's wardrobe. Return only valid JSON.",
      },
      {
        role: "user",
        content: [
          imagePart,
          {
            type: "text",
            text: `Analyse this product image.${wardrobeContext}${styleHint}

Return JSON:
{
  "productName": "Short product name or null",
  "brand": "Brand name or null",
  "category": "tops|bottoms|dresses|shoes|outerwear|accessories or null",
  "styleDescriptors": ["2-4 style tags for this item"],
  "compatibilityScore": <0-100, how well this item integrates with the wardrobe>,
  "newOutfitCount": <estimated number of new outfit combinations this item would enable, integer>,
  "styleAlignmentScore": <0-100, how well this matches the user's existing style concepts>,
  "bestPairingItemIds": [<up to 4 wardrobe item IDs that pair best with this product>],
  "explanation": "2-3 sentences on why this item works (or doesn't) with the wardrobe"
}
Rules:
- bestPairingItemIds must only use IDs from the provided wardrobe list
- compatibilityScore: 0=no match, 100=perfect match
- styleAlignmentScore: 0=totally different style, 100=perfect alignment with user's aesthetic`,
          },
        ],
      },
    ],
  });

  const raw = JSON.parse(aiResponse.choices[0]?.message?.content ?? "{}") as {
    productName?: string | null;
    brand?: string | null;
    category?: string | null;
    styleDescriptors?: string[];
    compatibilityScore?: number;
    newOutfitCount?: number;
    styleAlignmentScore?: number;
    bestPairingItemIds?: number[];
    explanation?: string;
  };

  const validIds = new Set(wardrobeItems.map((i) => i.id));
  return {
    styleDescriptors: Array.isArray(raw.styleDescriptors) ? raw.styleDescriptors : [],
    shoppingData: {
      productName: raw.productName ?? null,
      brand: raw.brand ?? null,
      category: raw.category ?? null,
      compatibilityScore: Math.min(100, Math.max(0, Number(raw.compatibilityScore) || 50)),
      newOutfitCount: Math.max(0, Number(raw.newOutfitCount) || 0),
      styleAlignmentScore: Math.min(100, Math.max(0, Number(raw.styleAlignmentScore) || 50)),
      bestPairingItemIds: (raw.bestPairingItemIds ?? []).filter((id) => validIds.has(id)),
      explanation: typeof raw.explanation === "string" ? raw.explanation : "",
    },
  };
}


// ── POST /inspiration/analyze-url ─────────────────────────────────────────────
router.post("/inspiration/analyze-url", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = AnalyzeInspirationUrlBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }

  const { url: rawUrl } = parsed.data;

  // Validate URL
  try {
    const p = new URL(rawUrl);
    if (!["http:", "https:"].includes(p.protocol)) throw new Error("bad protocol");
  } catch {
    res.status(400).json({ error: "Invalid URL. Please provide a valid http/https URL." });
    return;
  }

  // Resolve short-links (pin.it, bit.ly, etc.) before type detection
  const url = await resolveUrl(rawUrl);

  const sourceType = detectUrlType(url);
  if (sourceType === "unknown") {
    res.status(400).json({
      error:
        "Unsupported URL. Paste a link from Pinterest, Instagram, TikTok, or a supported shopping site (ASOS, Zara, etc.).",
    });
    return;
  }

  // Fetch wardrobe and style concepts in parallel
  const [wardrobeItems, topConcepts] = await Promise.all([
    db.select().from(wardrobeItemsTable).where(eq(wardrobeItemsTable.userId, userId)),
    db
      .select({ name: styleConceptNodesTable.name })
      .from(styleConceptNodesTable)
      .where(
        and(
          eq(styleConceptNodesTable.userId, userId),
          eq(styleConceptNodesTable.type, "concept"),
        ),
      )
      .orderBy(desc(styleConceptNodesTable.occurrenceCount))
      .limit(5),
  ]);

  const topConceptNames = topConcepts.map((c) => c.name);

  try {
    if (sourceType === "pinterest_board") {
      // ── Board branch: analyse each pin individually ───────────────────────
      const pinImages = await fetchPinterestBoardImages(url, 10);
      const imagesToAnalyse = pinImages.slice(0, 6); // cap to keep latency reasonable

      if (imagesToAnalyse.length === 0) {
        res.status(422).json({
          error:
            "Could not extract images from this Pinterest board. Make sure the board is public.",
        });
        return;
      }

      // Analyse each pin with the same single-pin analyser, save individually
      const pinResults = await Promise.allSettled(
        imagesToAnalyse.map(async (imageUrl) => {
          const analysis = await analyzeOutfitImage(imageUrl, wardrobeItems);
          const [ref] = await db
            .insert(pinterestReferencesTable)
            .values({
              userId,
              imageUrl,
              styleDescriptors: analysis.styleDescriptors,
              recreatedItems: analysis.recreatedItems,
              missingPieces: analysis.missingPieces,
              analysisExplanation: analysis.explanation,
              sourceUrl: url,
              sourceType: "pinterest_pin",
            })
            .returning();
          await upsertGraphNodes(userId, ref.id, analysis.styleDescriptors, analysis.contexts);
          return { ref, analysis, imageUrl };
        }),
      );

      type PinSaved = { ref: typeof pinterestReferencesTable.$inferSelect; analysis: Awaited<ReturnType<typeof analyzeOutfitImage>>; imageUrl: string };
      const saved = pinResults
        .filter((r): r is PromiseFulfilledResult<PinSaved> => r.status === "fulfilled")
        .map((r) => r.value);

      if (saved.length === 0) {
        res.status(422).json({ error: "Could not analyse any pins from this board." });
        return;
      }

      const recurringConcepts = [
        ...new Set(saved.flatMap((s) => s.analysis.styleDescriptors)),
      ].slice(0, 8);

      res.json({
        referenceId: saved[0].ref.id,
        sourceType: "pinterest_board",
        sourceUrl: url,
        imageUrl: saved[0].imageUrl,
        styleDescriptors: recurringConcepts,
        boardSummary: {
          pinCount: pinImages.length,
          analysedCount: imagesToAnalyse.length,
          savedCount: saved.length,
          recurringConcepts,
          topMatchingItemIds: [],
          explanation: `Saved ${saved.length} pin${saved.length !== 1 ? "s" : ""} from this board to your inspiration feed.`,
        },
      });
      return;
    }

    if (sourceType === "shopping") {
      // ── Shopping branch ───────────────────────────────────────────────────
      const imageUrl = await resolvePrimaryImage(url, sourceType);
      if (!imageUrl) {
        res.status(422).json({
          error: "Could not extract a product image from this URL. The page may require a login.",
        });
        return;
      }

      const shoppingResult = await analyzeShoppingUrl(imageUrl, wardrobeItems, topConceptNames);

      const [ref] = await db
        .insert(pinterestReferencesTable)
        .values({
          userId,
          imageUrl,
          styleDescriptors: shoppingResult.styleDescriptors,
          recreatedItems: [],
          missingPieces: [],
          analysisExplanation: shoppingResult.shoppingData.explanation,
          sourceUrl: url,
          sourceType: "shopping",
          shoppingData: shoppingResult.shoppingData,
        })
        .returning();

      res.json({
        referenceId: ref.id,
        sourceType: "shopping",
        sourceUrl: url,
        imageUrl,
        styleDescriptors: shoppingResult.styleDescriptors,
        shoppingData: shoppingResult.shoppingData,
      });
      return;
    }

    // ── Single-image branch (pinterest_pin / instagram / tiktok) ─────────────
    const imageUrl = await resolvePrimaryImage(url, sourceType);
    if (!imageUrl) {
      res.status(422).json({
        error: `Could not extract an image from this ${sourceType === "instagram" ? "Instagram post" : sourceType === "tiktok" ? "TikTok" : "Pinterest pin"}. Make sure it is public.`,
      });
      return;
    }

    const outfitResult = await analyzeOutfitImage(imageUrl, wardrobeItems);

    const [ref] = await db
      .insert(pinterestReferencesTable)
      .values({
        userId,
        imageUrl,
        styleDescriptors: outfitResult.styleDescriptors,
        recreatedItems: outfitResult.recreatedItems,
        missingPieces: outfitResult.missingPieces,
        analysisExplanation: outfitResult.explanation,
        sourceUrl: url,
        sourceType,
      })
      .returning();

    await upsertGraphNodes(
      userId,
      ref.id,
      outfitResult.styleDescriptors,
      outfitResult.contexts,
    );

    const wardrobeMap = new Map(wardrobeItems.map((i) => [i.id, i]));
    const populatedRecreated = outfitResult.recreatedItems.map((item) => ({
      ...item,
      wardrobeItem: wardrobeMap.get(item.wardrobeItemId),
    }));

    res.json({
      referenceId: ref.id,
      sourceType,
      sourceUrl: url,
      imageUrl,
      styleDescriptors: outfitResult.styleDescriptors,
      contexts: outfitResult.contexts,
      recreatedItems: populatedRecreated,
      missingPieces: outfitResult.missingPieces,
      explanation: outfitResult.explanation,
    });
  } catch (err) {
    console.error("inspiration/analyze-url error:", err);
    res.status(500).json({ error: "Analysis failed. Please try again." });
  }
});

// ── GET /inspiration ──────────────────────────────────────────────────────────
router.get("/inspiration", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);

  const refs = await db
    .select()
    .from(pinterestReferencesTable)
    .where(eq(pinterestReferencesTable.userId, userId))
    .orderBy(desc(pinterestReferencesTable.createdAt));

  if (refs.length === 0) {
    res.json([]);
    return;
  }

  // Collect all wardrobe IDs referenced across all entries
  const allItemIds = new Set<number>();
  for (const ref of refs) {
    for (const item of ref.recreatedItems ?? []) allItemIds.add(item.wardrobeItemId);
    const boardTopIds = (ref.boardSummary as any)?.topMatchingItemIds ?? [];
    for (const id of boardTopIds) allItemIds.add(id);
    const shoppingIds = (ref.shoppingData as any)?.bestPairingItemIds ?? [];
    for (const id of shoppingIds) allItemIds.add(id);
  }

  let wardrobeMap = new Map<number, typeof wardrobeItemsTable.$inferSelect>();
  if (allItemIds.size > 0) {
    const items = await db
      .select()
      .from(wardrobeItemsTable)
      .where(eq(wardrobeItemsTable.userId, userId));
    items.forEach((w) => wardrobeMap.set(w.id, w));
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

// ── DELETE /inspiration/:id ───────────────────────────────────────────────────
router.delete("/inspiration/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const params = DeleteInspirationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid id" });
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
    res.status(404).json({ error: "Inspiration not found" });
    return;
  }

  res.sendStatus(204);
});

export default router;
