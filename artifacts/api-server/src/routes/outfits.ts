import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { db, recommendationHistoryTable, wardrobeItemsTable, styleConceptNodesTable } from "@workspace/db";
import { toPublicItem } from "../lib/wardrobePublic";
import { requireAuth, getUserId } from "../lib/auth";
import {
  GenerateOutfitsBody,
  RefineOutfitBody,
  MatchPieceBody,
  GetRecentOutfitHistoryQueryParams,
} from "@workspace/api-zod";
import { openai } from "@workspace/integrations-openai-ai-server";

const router: IRouter = Router();

// ── Helpers ───────────────────────────────────────────────────────────────────

type WardrobeRow = typeof wardrobeItemsTable.$inferSelect;

/** Lean JSON description of a wardrobe item for prompt injection */
function describeItem(item: WardrobeRow) {
  return {
    id: item.id,
    category: item.category,
    colors: item.colors ?? [],
    silhouette: item.silhouette,
    sleeveLength: item.sleeveLength,
    neckline: item.neckline,
    material: item.material,
    seasons: item.seasons ?? [],
    warmthLevel: item.warmthLevel,
    styleDescriptors: item.styleDescriptors ?? [],
    wornCount: item.wornCount ?? 0,
  };
}

/** Attach wardrobeItem details to outfit item list, dropping unknown IDs */
function populateItems(
  raw: Array<{ wardrobeItemId: number; role: string }>,
  itemMap: Map<number, WardrobeRow>,
) {
  return raw
    .map((i) => {
      const w = itemMap.get(i.wardrobeItemId);
      return { ...i, wardrobeItem: w ? toPublicItem(w) : undefined };
    })
    .filter((i): i is typeof i & { wardrobeItem: NonNullable<ReturnType<typeof toPublicItem<WardrobeRow>>> } => !!i.wardrobeItem);
}

// ── POST /outfits/generate ────────────────────────────────────────────────────
router.post("/outfits/generate", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = GenerateOutfitsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { context, count = 3 } = parsed.data;

  // Fetch full wardrobe
  const items = await db
    .select()
    .from(wardrobeItemsTable)
    .where(eq(wardrobeItemsTable.userId, userId));

  // Not enough items to style — return gracefully with empty suggestions
  if (items.length < 5) {
    const [history] = await db
      .insert(recommendationHistoryTable)
      .values({ userId, context, extractedContext: {}, suggestions: [] })
      .returning();
    res.json({ suggestions: [], extractedContext: {}, historyId: history.id });
    return;
  }

  const itemMap = new Map(items.map((i) => [i.id, i]));
  const itemDescriptions = items.map(describeItem);

  // Fetch top 3 style concepts to bias suggestions toward the user's aesthetic
  const topConcepts = await db
    .select({ name: styleConceptNodesTable.name })
    .from(styleConceptNodesTable)
    .where(eq(styleConceptNodesTable.userId, userId))
    .orderBy(desc(styleConceptNodesTable.occurrenceCount))
    .limit(3);

  const styleProfileHint =
    topConcepts.length > 0
      ? `\n\nUser's proven aesthetic (bias towards these styles): ${topConcepts.map((c) => c.name).join(", ")}`
      : "";

  // ── OpenAI: extract context + generate outfits in one call ──
  let aiData: {
    extractedContext?: {
      occasion?: string | null;
      weather?: string | null;
      activity?: string | null;
      dresscode?: string | null;
      vibe?: string | null;
      comfort?: string | null;
    };
    outfits?: Array<{
      items: Array<{ wardrobeItemId: number; role: string }>;
      confidence: number;
      explanations: string[];
      occasion?: string | null;
      weather?: string | null;
      vibe?: string | null;
    }>;
  } = {};

  try {
    const aiResponse = await openai.chat.completions.create({
      model: "gpt-5",
      response_format: { type: "json_object" },
      max_tokens: 2000,
      messages: [
        {
          role: "system",
          content:
            "You are an expert AI fashion stylist. Create cohesive outfit suggestions from a user's real wardrobe. Return only valid JSON.",
        },
        {
          role: "user",
          content: `Context: "${context}"${styleProfileHint}

Wardrobe items (use ONLY these IDs — do not invent new ones):
${JSON.stringify(itemDescriptions)}

Generate exactly ${count} outfit suggestions. Rules:
- Each outfit must have 2–5 items with roles: top | bottom | dress | shoes | outerwear | accessory
- Dresses replace the top+bottom pair
- Match occasion, weather, season, and colour harmony
- Prefer items with wornCount === 0 (unworn gems) when they suit the context
- Each outfit needs 3–4 specific explanation bullets (colour story, occasion fit, silhouette balance, etc.)
- Vary the looks — each outfit should feel distinctly different

Return JSON exactly:
{
  "extractedContext": {
    "occasion": "string or null",
    "weather": "string or null",
    "activity": "string or null",
    "dresscode": "string or null",
    "vibe": "string or null",
    "comfort": "string or null"
  },
  "outfits": [
    {
      "items": [{ "wardrobeItemId": 123, "role": "top" }],
      "confidence": 0.85,
      "explanations": ["Why this works..."],
      "occasion": "string or null",
      "weather": "string or null",
      "vibe": "string or null"
    }
  ]
}`,
        },
      ],
    });

    aiData = JSON.parse(aiResponse.choices[0]?.message?.content ?? "{}") as typeof aiData;
  } catch (err) {
    console.error("OpenAI outfit generation error:", err);
  }

  const extractedContext = aiData.extractedContext ?? {};
  const outfits = aiData.outfits ?? [];

  const suggestions = outfits
    .map((o) => ({
      items: populateItems(o.items ?? [], itemMap),
      confidence: Math.min(1, Math.max(0, Number(o.confidence) || 0.7)),
      explanations: Array.isArray(o.explanations) ? o.explanations : [],
      occasion: o.occasion ?? null,
      weather: o.weather ?? null,
      vibe: o.vibe ?? null,
    }))
    .filter((s) => s.items.length > 0);

  const [history] = await db
    .insert(recommendationHistoryTable)
    .values({
      userId,
      context,
      extractedContext,
      suggestions: suggestions.map((s) => ({
        itemIds: s.items.map((i) => i.wardrobeItemId),
      })),
    })
    .returning();

  res.json({ suggestions, extractedContext, historyId: history.id });
});

// ── POST /outfits/refine ──────────────────────────────────────────────────────
router.post("/outfits/refine", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = RefineOutfitBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { currentItems, request, originalContext } = parsed.data;

  const items = await db
    .select()
    .from(wardrobeItemsTable)
    .where(eq(wardrobeItemsTable.userId, userId));

  const itemMap = new Map(items.map((i) => [i.id, i]));
  const itemDescriptions = items.map(describeItem);

  const currentDetails = currentItems
    .map((i) => {
      const item = itemMap.get(i.wardrobeItemId);
      if (!item) return null;
      return { role: i.role, item: describeItem(item) };
    })
    .filter(Boolean);

  let aiData: {
    items?: Array<{ wardrobeItemId: number; role: string }>;
    confidence?: number;
    explanations?: string[];
    occasion?: string | null;
    weather?: string | null;
    vibe?: string | null;
  } = {};

  try {
    const aiResponse = await openai.chat.completions.create({
      model: "gpt-5",
      response_format: { type: "json_object" },
      max_tokens: 1000,
      messages: [
        {
          role: "system",
          content:
            "You are an expert AI fashion stylist. Refine an outfit based on user feedback, making the smallest targeted change. Return only valid JSON.",
        },
        {
          role: "user",
          content: `Original styling context: "${originalContext ?? ""}"
Refinement request: "${request}"

Current outfit:
${JSON.stringify(currentDetails)}

All available items (use ONLY these IDs):
${JSON.stringify(itemDescriptions)}

Make only the minimal targeted change needed to address the feedback. Keep unchanged items. Choose replacements from the available list only.

Return JSON:
{
  "items": [{ "wardrobeItemId": 123, "role": "top" }],
  "confidence": 0.85,
  "explanations": ["What changed and why it now works..."],
  "occasion": "string or null",
  "weather": "string or null",
  "vibe": "string or null"
}`,
        },
      ],
    });

    aiData = JSON.parse(aiResponse.choices[0]?.message?.content ?? "{}") as typeof aiData;
  } catch (err) {
    console.error("OpenAI outfit refinement error:", err);
  }

  const refinedItems = populateItems(aiData.items ?? [], itemMap);

  res.json({
    // Fall back to original items if AI returned nothing usable
    items:
      refinedItems.length > 0
        ? refinedItems
        : populateItems(
            currentItems.map((i) => ({ wardrobeItemId: i.wardrobeItemId, role: i.role })),
            itemMap,
          ),
    confidence: Math.min(1, Math.max(0, Number(aiData.confidence) || 0.7)),
    explanations: Array.isArray(aiData.explanations) ? aiData.explanations : [],
    occasion: aiData.occasion ?? null,
    weather: aiData.weather ?? null,
    vibe: aiData.vibe ?? null,
  });
});

// ── POST /outfits/match-piece ─────────────────────────────────────────────────
router.post("/outfits/match-piece", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const parsed = MatchPieceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { wardrobeItemId, count = 3 } = parsed.data;

  const items = await db
    .select()
    .from(wardrobeItemsTable)
    .where(eq(wardrobeItemsTable.userId, userId));

  const anchorItem = items.find((i) => i.id === wardrobeItemId);
  if (!anchorItem) {
    res.status(404).json({ error: "Wardrobe item not found" });
    return;
  }

  const itemMap = new Map(items.map((i) => [i.id, i]));
  const itemDescriptions = items.map(describeItem);

  const [history] = await db
    .insert(recommendationHistoryTable)
    .values({
      userId,
      context: `Match piece: ${anchorItem.category} (id ${wardrobeItemId})`,
      extractedContext: {},
      suggestions: [],
    })
    .returning();

  if (items.length < 2) {
    res.json({ suggestions: [], extractedContext: {}, historyId: history.id });
    return;
  }

  let aiData: {
    outfits?: Array<{
      items: Array<{ wardrobeItemId: number; role: string }>;
      confidence: number;
      explanations: string[];
      occasion?: string | null;
      weather?: string | null;
      vibe?: string | null;
    }>;
  } = {};

  try {
    const aiResponse = await openai.chat.completions.create({
      model: "gpt-5",
      response_format: { type: "json_object" },
      max_tokens: 1500,
      messages: [
        {
          role: "system",
          content:
            "You are an expert AI fashion stylist. Build complete outfit suggestions around a single anchor garment. Return only valid JSON.",
        },
        {
          role: "user",
          content: `Anchor item — must appear in every outfit:
${JSON.stringify(describeItem(anchorItem))}

All available wardrobe items (use ONLY these IDs):
${JSON.stringify(itemDescriptions)}

Generate exactly ${count} outfits, each built around the anchor item. The anchor must appear in all ${count} outfits. Vary the styling direction (e.g. casual, smart-casual, dressed-up). Each outfit needs 3 explanation bullets.

Return JSON:
{
  "outfits": [
    {
      "items": [{ "wardrobeItemId": 123, "role": "top" }],
      "confidence": 0.85,
      "explanations": ["Why this works..."],
      "occasion": "string or null",
      "weather": "string or null",
      "vibe": "string or null"
    }
  ]
}`,
        },
      ],
    });

    aiData = JSON.parse(aiResponse.choices[0]?.message?.content ?? "{}") as typeof aiData;
  } catch (err) {
    console.error("OpenAI match-piece error:", err);
  }

  const outfits = aiData.outfits ?? [];
  const suggestions = outfits
    .map((o) => ({
      items: populateItems(o.items ?? [], itemMap),
      confidence: Math.min(1, Math.max(0, Number(o.confidence) || 0.7)),
      explanations: Array.isArray(o.explanations) ? o.explanations : [],
      occasion: o.occasion ?? null,
      weather: o.weather ?? null,
      vibe: o.vibe ?? null,
    }))
    .filter((s) => s.items.length > 0);

  // Update history with suggestions
  await db
    .update(recommendationHistoryTable)
    .set({
      suggestions: suggestions.map((s) => ({
        itemIds: s.items.map((i) => i.wardrobeItemId),
      })),
    })
    .where(eq(recommendationHistoryTable.id, history.id));

  res.json({ suggestions, extractedContext: {}, historyId: history.id });
});

// ── GET /outfits/recent-history ───────────────────────────────────────────────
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
