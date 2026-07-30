/**
 * Shared helpers for stripping internal embedding columns from wardrobe item
 * responses. embeddingVector is 1536 floats — never send it to clients.
 */
import { getTableColumns } from "drizzle-orm";
import { wardrobeItemsTable } from "@workspace/db";

/** Drizzle column set that excludes the two embedding cache columns. */
const { embeddingVector: _ev, embeddingText: _et, ...wardrobePublicColumns } =
  getTableColumns(wardrobeItemsTable);

export { wardrobePublicColumns };

/** Strip embedding internals from a full wardrobe row before sending to client. */
export function toPublicItem<T extends { embeddingVector?: unknown; embeddingText?: unknown }>(
  item: T,
): Omit<T, "embeddingVector" | "embeddingText"> {
  const { embeddingVector: _v, embeddingText: _t, ...rest } = item;
  return rest;
}
