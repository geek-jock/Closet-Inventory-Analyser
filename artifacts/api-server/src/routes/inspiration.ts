/**
 * /inspiration routes — URL-based inspiration analysis.
 *
 * POST /inspiration/analyze-url  — detect URL type, fetch image, run AI analysis
 * GET  /inspiration              — list all inspirations (superset of GET /pinterest)
 * DELETE /inspiration/:id        — delete an inspiration entry
 */
import { Router, type IRouter } from "express";
import { eq, and, desc, inArray, lt } from "drizzle-orm";
import crypto from "node:crypto";
import sharp from "sharp";
import {
  db,
  pinterestReferencesTable,
  wardrobeItemsTable,
  styleConceptNodesTable,
  boardImportFailuresTable,
  pieceCropCacheTable,
  pieceCategoryOverridesTable,
  pinterestAccountsTable,
} from "@workspace/db";
import { requireAuth, getUserId } from "../lib/auth";
import { toPublicItem } from "../lib/wardrobePublic";
import { openai, extractPieceFromOutfit, generatePieceConcept } from "@workspace/integrations-openai-ai-server";
import {
  detectUrlType,
  resolveUrl,
  resolvePrimaryImage,
  fetchPinterestBoardImages,
  fetchPinterestBoardImagesWithToken,
  fetchImageAsBase64,
  fetchOgImage,
  checkImageHealth,
  type PinterestPinData,
} from "../lib/urlExtraction";
import { upsertConceptNode, insertInspirationEdges } from "../lib/styleGraph";
import { AnalyzeInspirationUrlBody, DeleteInspirationParams } from "@workspace/api-zod";

const router: IRouter = Router();

// ── Image deduplication helpers ───────────────────────────────────────────────

/**
 * Canonical key for an image URL.
 * For Pinterest CDN URLs, strip the resolution segment so that
 * the same pin at 736x vs 474x vs originals maps to the same key.
 *   https://i.pinimg.com/736x/ab/cd/ef/hash.jpg  →  "ab/cd/ef/hash.jpg"
 *   https://example.com/photo.jpg                →  "https://example.com/photo.jpg"
 */
function imageCanonicalKey(imageUrl: string): string {
  const m = imageUrl.match(/i\.pinimg\.com\/[^/]+\/(.+)/);
  return m ? m[1] : imageUrl;
}

/** Resolution rank — higher wins (we keep the best copy). */
function pinimgResolutionRank(imageUrl: string): number {
  if (imageUrl.includes("/originals/")) return 5;
  if (imageUrl.includes("/736x/")) return 4;
  if (imageUrl.includes("/564x/")) return 3;
  if (imageUrl.includes("/474x/")) return 2;
  if (imageUrl.includes("/236x/")) return 1;
  return 0;
}

/**
 * Deduplicate pinterestReferences for a user.
 * Groups rows by canonical image key, keeps the best-resolution copy
 * (falling back to the earliest ID), deletes the rest.
 * Returns the number of rows removed.
 */
async function deduplicateInspirations(userId: string): Promise<number> {
  const allRefs = await db
    .select({ id: pinterestReferencesTable.id, imageUrl: pinterestReferencesTable.imageUrl })
    .from(pinterestReferencesTable)
    .where(eq(pinterestReferencesTable.userId, userId));

  // key → { id, rank }
  const best = new Map<string, { id: number; rank: number }>();
  const deleteIds: number[] = [];

  for (const { id, imageUrl } of allRefs) {
    const key = imageCanonicalKey(imageUrl);
    const rank = pinimgResolutionRank(imageUrl);
    const existing = best.get(key);
    if (!existing) {
      best.set(key, { id, rank });
    } else if (rank > existing.rank || (rank === existing.rank && id < existing.id)) {
      // This row is better — evict the previous winner
      deleteIds.push(existing.id);
      best.set(key, { id, rank });
    } else {
      deleteIds.push(id);
    }
  }

  if (deleteIds.length > 0) {
    await db
      .delete(pinterestReferencesTable)
      .where(
        and(
          eq(pinterestReferencesTable.userId, userId),
          inArray(pinterestReferencesTable.id, deleteIds),
        ),
      );
  }
  return deleteIds.length;
}

// ── Perceptual (visual) deduplication ─────────────────────────────────────────

/**
 * Downloads an image and computes a 64-bit difference hash (dhash).
 * Resizes to 9×8 grayscale, then for each of the 8 rows compares each pixel
 * to the one to its right — 1 bit if left is brighter, 0 otherwise.
 * Returns null when the download or processing fails.
 */
async function computeDhash(imageUrl: string): Promise<bigint | null> {
  try {
    const res = await fetch(imageUrl, {
      signal: AbortSignal.timeout(8_000),
      headers: { "User-Agent": "Mozilla/5.0", "Referer": "https://www.pinterest.com/" },
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const { data } = await sharp(buf)
      .resize(9, 8, { fit: "fill" })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let hash = 0n;
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const idx = row * 9 + col;
        if ((data as unknown as Uint8Array)[idx] < (data as unknown as Uint8Array)[idx + 1]) {
          hash |= 1n << BigInt(row * 8 + col);
        }
      }
    }
    return hash;
  } catch {
    return null;
  }
}

function hammingDistance(a: bigint, b: bigint): number {
  let diff = a ^ b;
  let dist = 0;
  while (diff > 0n) {
    dist += Number(diff & 1n);
    diff >>= 1n;
  }
  return dist;
}

/** Hamming distance threshold — ≤10 out of 64 bits → visually the same image. */
const VISUAL_DEDUP_THRESHOLD = 10;

/**
 * Finds and deletes visually identical saves using perceptual hashing.
 * When `candidateUrls` is provided, only those images are compared against the
 * full set — used after a board import to check the new batch.
 * When omitted, every save is compared (full wardrobe scan).
 * Returns the number of rows deleted.
 */
async function deduplicateVisuallySimilar(
  userId: string,
  candidateUrls?: string[],
): Promise<number> {
  const allRefs = await db
    .select({ id: pinterestReferencesTable.id, imageUrl: pinterestReferencesTable.imageUrl })
    .from(pinterestReferencesTable)
    .where(eq(pinterestReferencesTable.userId, userId));

  if (allRefs.length < 2) return 0;

  // Determine which rows need hash computation
  const toHash = candidateUrls
    ? allRefs.filter((r) => candidateUrls.includes(r.imageUrl))
    : allRefs;

  const CONCURRENCY = 8;
  const hashMap = new Map<number, bigint>(); // id → dhash

  for (let i = 0; i < toHash.length; i += CONCURRENCY) {
    const batch = toHash.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(({ imageUrl }) => computeDhash(imageUrl)),
    );
    for (let j = 0; j < batch.length; j++) {
      const r = results[j];
      if (r.status === "fulfilled" && r.value !== null) {
        hashMap.set(batch[j].id, r.value);
      }
    }
  }

  // When scanning only candidates, also compute hashes for the rest so we can
  // compare candidates against existing saves
  if (candidateUrls && candidateUrls.length > 0) {
    const existing = allRefs.filter((r) => !candidateUrls.includes(r.imageUrl));
    for (let i = 0; i < existing.length; i += CONCURRENCY) {
      const batch = existing.slice(i, i + CONCURRENCY);
      const results = await Promise.allSettled(
        batch.map(({ imageUrl }) => computeDhash(imageUrl)),
      );
      for (let j = 0; j < batch.length; j++) {
        const r = results[j];
        if (r.status === "fulfilled" && r.value !== null) {
          hashMap.set(batch[j].id, r.value);
        }
      }
    }
  }

  const deleteIds: number[] = [];
  const deleted = new Set<number>();

  // For candidate-only mode, only examine pairs where at least one is a candidate
  const candidateIds = candidateUrls
    ? new Set(allRefs.filter((r) => candidateUrls.includes(r.imageUrl)).map((r) => r.id))
    : null;

  for (let i = 0; i < allRefs.length; i++) {
    const { id: idA } = allRefs[i];
    if (deleted.has(idA) || !hashMap.has(idA)) continue;
    for (let j = i + 1; j < allRefs.length; j++) {
      const { id: idB } = allRefs[j];
      if (deleted.has(idB) || !hashMap.has(idB)) continue;
      // In candidate mode, skip pairs where neither is a candidate
      if (candidateIds && !candidateIds.has(idA) && !candidateIds.has(idB)) continue;
      if (hammingDistance(hashMap.get(idA)!, hashMap.get(idB)!) <= VISUAL_DEDUP_THRESHOLD) {
        // Keep the earlier (lower) ID; delete the later one
        const drop = idA < idB ? idB : idA;
        deleteIds.push(drop);
        deleted.add(drop);
      }
    }
  }

  if (deleteIds.length > 0) {
    await db
      .delete(pinterestReferencesTable)
      .where(
        and(
          eq(pinterestReferencesTable.userId, userId),
          inArray(pinterestReferencesTable.id, deleteIds),
        ),
      );
  }
  return deleteIds.length;
}

// ── In-memory board import job store ─────────────────────────────────────────
interface BoardJob {
  userId: string;
  boardUrl: string;
  status: "processing" | "done" | "failed";
  total: number;
  processed: number;
  saved: number;
  firstImageUrl: string;
  currentBatch: number;
  totalBatches: number;
}
const boardJobs = new Map<string, BoardJob>();

function generateJobId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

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

async function analyzePinterestBoard(
  boardUrl: string,
  wardrobeItems: WardrobeRow[],
): Promise<{
  coverImageUrl: string | null;
  styleDescriptors: string[];
  boardSummary: {
    pinCount: number;
    analysedCount: number;
    recurringConcepts: string[];
    topMatchingItemIds: number[];
    explanation: string;
  };
}> {
  // Fetch pin image URLs from the board page
  const [pinImages, coverImage] = await Promise.all([
    fetchPinterestBoardImages(boardUrl, 10),
    fetchOgImage(boardUrl),
  ]);

  const imagesToAnalyse = pinImages.slice(0, 8).map((p) => p.imageUrl);
  const totalPinCount = pinImages.length;

  if (imagesToAnalyse.length === 0 && !coverImage) {
    return {
      coverImageUrl: null,
      styleDescriptors: [],
      boardSummary: {
        pinCount: 0,
        analysedCount: 0,
        recurringConcepts: [],
        topMatchingItemIds: [],
        explanation: "Could not extract images from this board.",
      },
    };
  }

  // Use cover image if no individual pins were found
  const imageSources: string[] = imagesToAnalyse.length > 0 ? imagesToAnalyse : (coverImage ? [coverImage] : []);

  // Download images in parallel
  const imageData = await Promise.all(imageSources.map((url) => buildImagePart(url)));

  const itemDescriptions = wardrobeItems.map(describeItem);
  const wardrobeContext =
    wardrobeItems.length > 0
      ? `\nUser wardrobe:\n${JSON.stringify(itemDescriptions)}`
      : "\nUser has no wardrobe items yet.";

  const aiResponse = await openai.chat.completions.create({
    model: "gpt-5",
    response_format: { type: "json_object" },
    max_completion_tokens: 1500,
    messages: [
      {
        role: "system",
        content:
          "You are an expert AI fashion stylist. Analyse a collection of Pinterest board images and identify the recurring style themes. Return only valid JSON.",
      },
      {
        role: "user",
        content: [
          ...imageData,
          {
            type: "text",
            text: `These ${imageData.length} images are from a Pinterest style board.${wardrobeContext}

Analyse all images together and return JSON:
{
  "recurringConcepts": ["4-8 style concepts that appear consistently across the board"],
  "styleDescriptors": ["3-5 short aesthetic tags summarising the board's overall vibe"],
  "topMatchingItemIds": [<up to 5 wardrobe item IDs that best fit this board's aesthetic>],
  "explanation": "2-3 sentences describing the board's overall aesthetic and how the user's wardrobe connects to it"
}
Rules:
- topMatchingItemIds must only use IDs from the provided wardrobe list
- recurringConcepts should capture the dominant visual style themes across all images`,
          },
        ],
      },
    ],
  });

  const raw = JSON.parse(aiResponse.choices[0]?.message?.content ?? "{}") as {
    recurringConcepts?: string[];
    styleDescriptors?: string[];
    topMatchingItemIds?: number[];
    explanation?: string;
  };

  const validIds = new Set(wardrobeItems.map((i) => i.id));
  return {
    coverImageUrl: imageSources[0] ?? null,
    styleDescriptors: Array.isArray(raw.styleDescriptors) ? raw.styleDescriptors : [],
    boardSummary: {
      pinCount: totalPinCount || imagesToAnalyse.length,
      analysedCount: imagesToAnalyse.length,
      recurringConcepts: Array.isArray(raw.recurringConcepts) ? raw.recurringConcepts : [],
      topMatchingItemIds: (raw.topMatchingItemIds ?? []).filter((id) => validIds.has(id)),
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
      // ── Board branch: queue async job, respond immediately ────────────────
      // Prefer Pinterest API v5 (OAuth) if the user has connected their account
      let pinData: PinterestPinData[];
      const [pinterestAccount] = await db
        .select({ accessToken: pinterestAccountsTable.accessToken })
        .from(pinterestAccountsTable)
        .where(eq(pinterestAccountsTable.userId, userId))
        .limit(1);

      if (pinterestAccount?.accessToken) {
        console.log(`[board-import] using Pinterest API v5 (OAuth) for ${url}`);
        pinData = await fetchPinterestBoardImagesWithToken(url, pinterestAccount.accessToken, 600);
        if (pinData.length === 0) {
          // Token may be expired or board not accessible — fall back to unauthenticated
          console.log("[board-import] OAuth fetch returned 0 pins, falling back to unauthenticated");
          pinData = await fetchPinterestBoardImages(url, 600);
        }
      } else {
        pinData = await fetchPinterestBoardImages(url, 600);
      }

      if (pinData.length === 0) {
        res.status(422).json({
          error:
            "Could not extract images from this Pinterest board. Make sure the board is public.",
        });
        return;
      }

      const toProcess: PinterestPinData[] = pinData.slice(0, 600);
      const jobId = generateJobId();

      const BATCH = 25;
      const job: BoardJob = {
        userId,
        boardUrl: url,
        status: "processing",
        total: toProcess.length,
        processed: 0,
        saved: 0,
        firstImageUrl: toProcess[0].imageUrl,
        currentBatch: 0,
        totalBatches: Math.ceil(toProcess.length / BATCH),
      };
      boardJobs.set(jobId, job);

      // Respond immediately — client polls board-status/:jobId for progress
      res.json({
        referenceId: 0,
        sourceType: "pinterest_board",
        sourceUrl: url,
        imageUrl: toProcess[0].imageUrl,
        styleDescriptors: [],
        jobId,
        boardSummary: {
          pinCount: pinData.length,
          analysedCount: 0,
          savedCount: 0,
          recurringConcepts: [],
          topMatchingItemIds: [],
          explanation: `Queued ${toProcess.length} pins for import…`,
        },
      });

      // ── Background processing ──────────────────────────────────────────────
      (async () => {
        const savedImageUrls: string[] = [];
        try {
          for (let i = 0; i < toProcess.length; i += BATCH) {
            job.currentBatch = Math.floor(i / BATCH) + 1;
            const batch = toProcess.slice(i, i + BATCH);
            await Promise.allSettled(
              batch.map(async ({ imageUrl, pinUrl }) => {
                try {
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
                      sourceUrl: pinUrl ?? url,
                      sourceType: "pinterest_pin",
                    })
                    .returning();
                  await upsertGraphNodes(userId, ref.id, analysis.styleDescriptors, analysis.contexts);
                  savedImageUrls.push(imageUrl);
                  job.saved++;
                  // Clear any existing failure record for this image now that it succeeded
                  await db
                    .delete(boardImportFailuresTable)
                    .where(
                      and(
                        eq(boardImportFailuresTable.userId, userId),
                        eq(boardImportFailuresTable.imageUrl, imageUrl),
                      ),
                    )
                    .catch(() => {/* non-critical */});
                } catch (err) {
                  // Persist the failure so the user can review and retry later
                  const reason =
                    err instanceof Error ? err.message.slice(0, 200) : "analysis_failed";
                  await db
                    .insert(boardImportFailuresTable)
                    .values({ userId, imageUrl, pinUrl: pinUrl ?? null, boardUrl: url, failureReason: reason })
                    .onConflictDoNothing()
                    .catch(() => {/* non-critical */});
                } finally {
                  job.processed++;
                }
              }),
            );
          }
          job.status = "done";
          // URL-dedup → visual dedup (newly saved batch against all) → image repair
          deduplicateInspirations(userId)
            .then(() => deduplicateVisuallySimilar(userId, savedImageUrls))
            .then(() => repairInspirationImages(userId))
            .catch((err) => console.error("post-board dedup/repair error:", err));
          // Prune failure records older than 30 days for this user
          const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
          db.delete(boardImportFailuresTable)
            .where(and(eq(boardImportFailuresTable.userId, userId), lt(boardImportFailuresTable.createdAt, cutoff)))
            .catch(() => {/* non-critical */});
        } catch {
          job.status = "failed";
        } finally {
          setTimeout(() => boardJobs.delete(jobId), 15 * 60 * 1000);
        }
      })();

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
          shoppingData: shoppingResult.shoppingData,
          sourceUrl: url,
          sourceType: "shopping",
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
    const populatedRecreated = outfitResult.recreatedItems.map((item) => {
      const w = wardrobeMap.get(item.wardrobeItemId);
      return { ...item, wardrobeItem: w ? toPublicItem(w) : undefined };
    });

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

// ── Image repair ─────────────────────────────────────────────────────────────

/**
 * Source types that store external URLs — the only rows eligible for image
 * repair.  Upload rows store local object-storage paths, which are not
 * external URLs and must never be health-checked or flagged.
 */
const EXTERNAL_SOURCE_TYPES = new Set([
  "pinterest_pin",
  "pinterest_board",
  "instagram",
  "tiktok",
  "shopping",
]);

/**
 * Scan a user's pinterest_references rows and repair bad image URLs.
 *
 * Only processes rows whose sourceType is an external URL type and whose
 * imageUrl starts with http(s) — skips all upload / object-storage rows so
 * valid user-uploaded inspirations are never accidentally flagged.
 *
 * For each eligible row:
 *  1. Run a quick health check on the stored imageUrl.
 *  2. If it passes, skip.
 *  3. If it fails and the row has a sourceUrl + sourceType, re-run
 *     resolvePrimaryImage to try to find a better image.
 *  4. If a better image is found, update imageUrl and clear imageBroken.
 *  5. Otherwise flag imageBroken = true so the UI can show a placeholder.
 *
 * Returns counts of { checked, repaired, flagged }.
 */
async function repairInspirationImages(
  userId: string,
): Promise<{ checked: number; cleared: number; repaired: number; flagged: number }> {
  const allRefs = await db
    .select({
      id: pinterestReferencesTable.id,
      imageUrl: pinterestReferencesTable.imageUrl,
      sourceUrl: pinterestReferencesTable.sourceUrl,
      sourceType: pinterestReferencesTable.sourceType,
      imageBroken: pinterestReferencesTable.imageBroken,
    })
    .from(pinterestReferencesTable)
    .where(eq(pinterestReferencesTable.userId, userId));

  // Only process external-URL rows — never touch upload/object-storage rows
  const refs = allRefs.filter(
    (r) =>
      EXTERNAL_SOURCE_TYPES.has(r.sourceType) &&
      (r.imageUrl.startsWith("http://") || r.imageUrl.startsWith("https://")),
  );

  let cleared = 0;
  let repaired = 0;
  let flagged = 0;

  await Promise.allSettled(
    refs.map(async (ref) => {
      const health = await checkImageHealth(ref.imageUrl);

      if (health.ok) {
        // Image URL is healthy. If it was previously flagged as broken, clear the flag.
        if (ref.imageBroken) {
          await db
            .update(pinterestReferencesTable)
            .set({ imageBroken: false })
            .where(
              and(
                eq(pinterestReferencesTable.id, ref.id),
                eq(pinterestReferencesTable.userId, userId),
              ),
            );
          cleared++;
        }
        return;
      }

      // Image URL is unhealthy — try to resolve a better one from the source URL
      let betterUrl: string | null = null;
      if (ref.sourceUrl) {
        try {
          const sourceType = ref.sourceType as Parameters<typeof resolvePrimaryImage>[1];
          betterUrl = await resolvePrimaryImage(ref.sourceUrl, sourceType);
          // Only accept the new URL if it also passes a health check
          if (betterUrl) {
            const newHealth = await checkImageHealth(betterUrl);
            if (!newHealth.ok) betterUrl = null;
          }
        } catch {
          betterUrl = null;
        }
      }

      if (betterUrl) {
        await db
          .update(pinterestReferencesTable)
          .set({ imageUrl: betterUrl, imageBroken: false })
          .where(
            and(
              eq(pinterestReferencesTable.id, ref.id),
              eq(pinterestReferencesTable.userId, userId),
            ),
          );
        repaired++;
      } else {
        await db
          .update(pinterestReferencesTable)
          .set({ imageBroken: true })
          .where(
            and(
              eq(pinterestReferencesTable.id, ref.id),
              eq(pinterestReferencesTable.userId, userId),
            ),
          );
        flagged++;
      }
    }),
  );

  return { checked: refs.length, cleared, repaired, flagged };
}

// ── POST /inspiration/repair-images ──────────────────────────────────────────
router.post("/inspiration/repair-images", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  try {
    const result = await repairInspirationImages(userId);
    res.json(result);
  } catch (err) {
    console.error("repair-images error:", err);
    res.status(500).json({ error: "Repair failed. Please try again." });
  }
});

// ── GET /inspiration/import-failures ─────────────────────────────────────────
router.get("/inspiration/import-failures", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const failures = await db
    .select()
    .from(boardImportFailuresTable)
    .where(eq(boardImportFailuresTable.userId, userId))
    .orderBy(desc(boardImportFailuresTable.createdAt));
  res.json(failures);
});

// ── POST /inspiration/import-failures/:id/retry ───────────────────────────────
router.post("/inspiration/import-failures/:id/retry", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const id = parseInt(req.params.id as string, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [failure] = await db
    .select()
    .from(boardImportFailuresTable)
    .where(and(eq(boardImportFailuresTable.id, id), eq(boardImportFailuresTable.userId, userId)));

  if (!failure) { res.status(404).json({ error: "Failure record not found" }); return; }

  try {
    const wardrobeItems = await db
      .select()
      .from(wardrobeItemsTable)
      .where(eq(wardrobeItemsTable.userId, userId));

    const analysis = await analyzeOutfitImage(failure.imageUrl, wardrobeItems);
    const [ref] = await db
      .insert(pinterestReferencesTable)
      .values({
        userId,
        imageUrl: failure.imageUrl,
        styleDescriptors: analysis.styleDescriptors,
        recreatedItems: analysis.recreatedItems,
        missingPieces: analysis.missingPieces,
        analysisExplanation: analysis.explanation,
        sourceUrl: failure.pinUrl ?? failure.boardUrl,
        sourceType: "pinterest_pin",
      })
      .returning();
    await upsertGraphNodes(userId, ref.id, analysis.styleDescriptors, analysis.contexts);

    // Remove the failure record on success
    await db
      .delete(boardImportFailuresTable)
      .where(and(eq(boardImportFailuresTable.id, id), eq(boardImportFailuresTable.userId, userId)));

    res.json({ success: true, referenceId: ref.id });
  } catch (err) {
    // Update the failure reason with the latest error
    const reason = err instanceof Error ? err.message.slice(0, 200) : "analysis_failed";
    await db
      .update(boardImportFailuresTable)
      .set({ failureReason: reason })
      .where(and(eq(boardImportFailuresTable.id, id), eq(boardImportFailuresTable.userId, userId)));
    res.status(500).json({ error: "Retry failed. Please try again." });
  }
});

// ── POST /inspiration/import-failures/retry-all ───────────────────────────────
router.post("/inspiration/import-failures/retry-all", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const failures = await db
    .select()
    .from(boardImportFailuresTable)
    .where(eq(boardImportFailuresTable.userId, userId));

  if (failures.length === 0) { res.json({ attempted: 0, succeeded: 0, stillFailed: 0 }); return; }

  const wardrobeItems = await db
    .select()
    .from(wardrobeItemsTable)
    .where(eq(wardrobeItemsTable.userId, userId));

  let succeeded = 0;
  let stillFailed = 0;

  await Promise.allSettled(
    failures.map(async (failure) => {
      try {
        const analysis = await analyzeOutfitImage(failure.imageUrl, wardrobeItems);
        const [ref] = await db
          .insert(pinterestReferencesTable)
          .values({
            userId,
            imageUrl: failure.imageUrl,
            styleDescriptors: analysis.styleDescriptors,
            recreatedItems: analysis.recreatedItems,
            missingPieces: analysis.missingPieces,
            analysisExplanation: analysis.explanation,
            sourceUrl: failure.pinUrl ?? failure.boardUrl,
            sourceType: "pinterest_pin",
          })
          .returning();
        await upsertGraphNodes(userId, ref.id, analysis.styleDescriptors, analysis.contexts);
        await db
          .delete(boardImportFailuresTable)
          .where(and(eq(boardImportFailuresTable.id, failure.id), eq(boardImportFailuresTable.userId, userId)));
        succeeded++;
      } catch (err) {
        const reason = err instanceof Error ? err.message.slice(0, 200) : "analysis_failed";
        await db
          .update(boardImportFailuresTable)
          .set({ failureReason: reason })
          .where(and(eq(boardImportFailuresTable.id, failure.id), eq(boardImportFailuresTable.userId, userId)));
        stillFailed++;
      }
    }),
  );

  res.json({ attempted: failures.length, succeeded, stillFailed });
});

// ── DELETE /inspiration/import-failures/:id ───────────────────────────────────
router.delete("/inspiration/import-failures/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const id = parseInt(req.params.id as string, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  await db
    .delete(boardImportFailuresTable)
    .where(and(eq(boardImportFailuresTable.id, id), eq(boardImportFailuresTable.userId, userId)));
  res.sendStatus(204);
});

// ── POST /inspiration/deduplicate ────────────────────────────────────────────
router.post("/inspiration/deduplicate", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const removed = await deduplicateInspirations(userId);
  res.json({ removed });
});

/** POST /inspiration/deduplicate-visual — full perceptual-hash scan of all saves */
router.post("/inspiration/deduplicate-visual", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  // Respond immediately; scan runs in the background
  res.json({ status: "scanning" });
  deduplicateVisuallySimilar(userId)
    .then((removed) => console.log(`[visual-dedup] ${userId}: removed ${removed}`))
    .catch((err) => console.error("[visual-dedup] error:", err));
});

// ── GET /inspiration/board-status/:jobId ─────────────────────────────────────
router.get("/inspiration/board-status/:jobId", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const jobId = req.params.jobId as string;
  const job = boardJobs.get(jobId);

  if (!job || job.userId !== userId) {
    res.status(404).json({ error: "Job not found" });
    return;
  }

  res.json({
    status: job.status,
    total: job.total,
    processed: job.processed,
    saved: job.saved,
    skipped: job.processed - job.saved,
    done: job.status === "done" || job.status === "failed",
    firstImageUrl: job.firstImageUrl,
    boardUrl: job.boardUrl,
    currentBatch: job.currentBatch,
    totalBatches: job.totalBatches,
  });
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
    recreatedItems: (ref.recreatedItems ?? []).map((item) => {
      const w = wardrobeMap.get(item.wardrobeItemId);
      return { ...item, wardrobeItem: w ? toPublicItem(w) : undefined };
    }),
  }));

  res.json(populated);
});

// ── GET /inspiration/piece-category-overrides ────────────────────────────────
router.get("/inspiration/piece-category-overrides", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const overrides = await db
    .select({
      id: pieceCategoryOverridesTable.id,
      pieceLabel: pieceCategoryOverridesTable.pieceLabel,
      category: pieceCategoryOverridesTable.category,
    })
    .from(pieceCategoryOverridesTable)
    .where(eq(pieceCategoryOverridesTable.userId, userId));
  res.json(overrides);
});

// ── PATCH /inspiration/piece-category ────────────────────────────────────────
router.patch("/inspiration/piece-category", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const { label, category } = req.body as { label?: string; category?: string };
  if (!label || !category) {
    res.status(400).json({ error: "label and category are required" });
    return;
  }
  const normalised = label.toLowerCase().trim();
  const [result] = await db
    .insert(pieceCategoryOverridesTable)
    .values({ userId, pieceLabel: normalised, category })
    .onConflictDoUpdate({
      target: [pieceCategoryOverridesTable.userId, pieceCategoryOverridesTable.pieceLabel],
      set: { category },
    })
    .returning({
      id: pieceCategoryOverridesTable.id,
      pieceLabel: pieceCategoryOverridesTable.pieceLabel,
      category: pieceCategoryOverridesTable.category,
    });
  res.json(result);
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

// ── POST /inspiration/generate-piece-concept ─────────────────────────────────
// Generate a product-shot image from the piece label alone (no source photo).
// Stores the result under the same crop cache key so it replaces any bad extraction.
router.post("/inspiration/generate-piece-concept", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const { imageUrl, pieceLabel } = req.body as { imageUrl?: string; pieceLabel?: string };

  if (!imageUrl || !pieceLabel) {
    res.status(400).json({ error: "imageUrl and pieceLabel are required" });
    return;
  }

  const rawKey = crypto
    .createHash("sha256")
    .update(`${imageUrl}||${pieceLabel.toLowerCase().trim()}`)
    .digest("hex");
  const cacheKey = `v4|${rawKey}`;

  // Delete any existing (bad) entry then insert the concept image
  let finalBuffer: Buffer;
  try {
    finalBuffer = await generatePieceConcept(pieceLabel);
  } catch (err) {
    console.error("Piece concept generation error:", err);
    res.status(422).json({ error: "AI failed to generate concept image" });
    return;
  }

  const dataUrl = `data:image/jpeg;base64,${finalBuffer.toString("base64")}`;

  await db
    .delete(pieceCropCacheTable)
    .where(and(eq(pieceCropCacheTable.userId, userId), eq(pieceCropCacheTable.cacheKey, cacheKey)));
  await db.insert(pieceCropCacheTable).values({ userId, cacheKey, imageData: dataUrl });

  res.json({ dataUrl });
});

// ── POST /inspiration/reset-crop-piece ───────────────────────────────────────
// Delete the cached crop result for a specific (imageUrl, pieceLabel) pair so
// the next cropPiece call re-runs the AI extraction fresh.
router.post("/inspiration/reset-crop-piece", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const { imageUrl, pieceLabel } = req.body as { imageUrl?: string; pieceLabel?: string };

  if (!imageUrl || !pieceLabel) {
    res.status(400).json({ error: "imageUrl and pieceLabel are required" });
    return;
  }

  const rawKey = crypto
    .createHash("sha256")
    .update(`${imageUrl}||${pieceLabel.toLowerCase().trim()}`)
    .digest("hex");
  const cacheKey = `v4|${rawKey}`;

  await db
    .delete(pieceCropCacheTable)
    .where(and(eq(pieceCropCacheTable.userId, userId), eq(pieceCropCacheTable.cacheKey, cacheKey)));

  res.sendStatus(204);
});

// ── POST /inspiration/crop-piece ──────────────────────────────────────────────
// Use OpenAI gpt-image-1 editing to extract a single piece from an outfit photo
// and place it on a clean white background (editorial / e-commerce product shot).
// Results are cached per (userId, imageUrl, pieceLabel) so each pair is processed once.
// Cache key uses a "v4|" prefix — earlier entries used wrong source images (shopping product shots
// were incorrectly reused for unrelated missing pieces). v4 retires those stale crops.
router.post("/inspiration/crop-piece", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const { imageUrl, pieceLabel } = req.body as { imageUrl?: string; pieceLabel?: string };

  if (!imageUrl || !pieceLabel) {
    res.status(400).json({ error: "imageUrl and pieceLabel are required" });
    return;
  }

  // ── Cache check (v3 prefix retires old bounding-box crops) ──────────────────
  const rawKey = crypto
    .createHash("sha256")
    .update(`${imageUrl}||${pieceLabel.toLowerCase().trim()}`)
    .digest("hex");
  const cacheKey = `v4|${rawKey}`;

  const [cached] = await db
    .select()
    .from(pieceCropCacheTable)
    .where(and(eq(pieceCropCacheTable.userId, userId), eq(pieceCropCacheTable.cacheKey, cacheKey)))
    .limit(1);

  if (cached?.imageData) {
    res.json({ dataUrl: cached.imageData });
    return;
  }

  // ── Download source image ────────────────────────────────────────────────────
  const downloaded = await fetchImageAsBase64(imageUrl);
  if (!downloaded) {
    res.status(422).json({ error: "Could not download image" });
    return;
  }

  // ── Extract piece with gpt-image-1 and composite onto white ─────────────────
  const sourceBuffer = Buffer.from(downloaded.base64, "base64");
  let finalBuffer: Buffer;
  try {
    finalBuffer = await extractPieceFromOutfit(
      sourceBuffer,
      downloaded.contentType ?? "image/jpeg",
      pieceLabel,
    );
  } catch (err) {
    console.error("Piece extraction AI error:", err);
    res.status(422).json({ error: "AI failed to extract piece" });
    return;
  }

  const dataUrl = `data:image/jpeg;base64,${finalBuffer.toString("base64")}`;

  await db.insert(pieceCropCacheTable).values({ userId, cacheKey, imageData: dataUrl });

  res.json({ dataUrl });
});

export default router;
