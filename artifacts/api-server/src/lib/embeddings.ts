/**
 * Wardrobe item embedding utilities.
 *
 * Uses OpenAI text-embedding-3-small (1536 dimensions) to embed a compact
 * text summary of each wardrobe item. The summary text is stored alongside
 * the vector so we can detect staleness without re-embedding.
 */

import { openai } from "@workspace/integrations-openai-ai-server";
import type { WardrobeItem } from "@workspace/db";

const EMBEDDING_MODEL = "text-embedding-3-small";

/** Canonical text representation of an item used for embedding. */
export function buildItemEmbeddingText(item: Pick<
  WardrobeItem,
  | "category"
  | "colors"
  | "material"
  | "silhouette"
  | "sleeveLength"
  | "neckline"
  | "seasons"
  | "warmthLevel"
  | "styleDescriptors"
  | "wornCount"
>): string {
  const parts: string[] = [item.category];
  if (item.colors?.length) parts.push(`colors: ${item.colors.join(", ")}`);
  if (item.material) parts.push(`material: ${item.material}`);
  if (item.silhouette) parts.push(`silhouette: ${item.silhouette}`);
  if (item.sleeveLength) parts.push(`sleeve length: ${item.sleeveLength}`);
  if (item.neckline) parts.push(`neckline: ${item.neckline}`);
  if (item.seasons?.length) parts.push(`seasons: ${item.seasons.join(", ")}`);
  if (item.warmthLevel) parts.push(`warmth level: ${item.warmthLevel}/5`);
  if (item.styleDescriptors?.length) parts.push(`style: ${item.styleDescriptors.join(", ")}`);
  if (item.wornCount === 0) parts.push("never worn");
  return parts.join("; ");
}

/** Embed a single text string, returning the vector as number[]. */
export async function embedText(text: string): Promise<number[]> {
  const response = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: text,
  });
  return response.data[0].embedding;
}

/** Cosine similarity between two equal-length vectors (−1..1, higher = more similar). */
export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}
