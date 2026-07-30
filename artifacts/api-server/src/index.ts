import app from "./app";
import { logger } from "./lib/logger";
import { pool } from "@workspace/db";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Ensure pgvector extension and embedding columns exist before accepting traffic.
// All statements are idempotent — safe to run on every startup, including fresh
// environments that have never run drizzle-kit push for the embedding columns.
async function ensureSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    // 1. pgvector extension — required before any vector column can exist
    await client.query("CREATE EXTENSION IF NOT EXISTS vector");
    logger.info("pgvector extension ready");

    // 2. Embedding cache columns on wardrobe_items
    //    These were added to the Drizzle schema; ensure they exist in all envs.
    await client.query(`
      ALTER TABLE wardrobe_items
        ADD COLUMN IF NOT EXISTS embedding_vector vector(1536),
        ADD COLUMN IF NOT EXISTS embedding_text   text
    `);
    logger.info("wardrobe_items embedding columns ready");
  } catch (err) {
    logger.error({ err }, "Schema bootstrap failed");
    throw err;
  } finally {
    client.release();
  }
}

ensureSchema().then(() => {
  app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    logger.info({ port }, "Server listening");
  });
}).catch((err) => {
  logger.error({ err }, "Startup failed");
  process.exit(1);
});
