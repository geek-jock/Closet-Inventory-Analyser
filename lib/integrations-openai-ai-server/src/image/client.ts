import fs from "node:fs";
import { Readable } from "node:stream";
import OpenAI, { toFile } from "openai";
import { Buffer } from "node:buffer";
import sharp from "sharp";

if (!process.env.AI_INTEGRATIONS_OPENAI_BASE_URL) {
  throw new Error(
    "AI_INTEGRATIONS_OPENAI_BASE_URL must be set. Did you forget to provision the OpenAI AI integration?",
  );
}

if (!process.env.AI_INTEGRATIONS_OPENAI_API_KEY) {
  throw new Error(
    "AI_INTEGRATIONS_OPENAI_API_KEY must be set. Did you forget to provision the OpenAI AI integration?",
  );
}

export const openai = new OpenAI({
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
});

export async function generateImageBuffer(
  prompt: string,
  size: "1024x1024" | "512x512" | "256x256" = "1024x1024"
): Promise<Buffer> {
  const response = await openai.images.generate({
    model: "gpt-image-1",
    prompt,
    size,
  });
  const base64 = response.data?.[0]?.b64_json ?? "";
  return Buffer.from(base64, "base64");
}

export async function editImages(
  imageFiles: string[],
  prompt: string,
  outputPath?: string
): Promise<Buffer> {
  const images = await Promise.all(
    imageFiles.map((file) =>
      toFile(fs.createReadStream(file), file, {
        type: "image/png",
      })
    )
  );

  const response = await openai.images.edit({
    model: "gpt-image-1",
    image: images,
    prompt,
  });

  const imageBase64 = response.data?.[0]?.b64_json ?? "";
  const imageBytes = Buffer.from(imageBase64, "base64");

  if (outputPath) {
    fs.writeFileSync(outputPath, imageBytes);
  }

  return imageBytes;
}

/**
 * Normalize garment colors on an RGBA PNG buffer.
 *
 * Applies three passes while preserving the alpha channel:
 *  (a) Per-channel level stretch — maps each channel's 5th–95th percentile
 *      to 0–255, correcting uneven luminance caused by harsh shadows / highlights.
 *  (b) Mild gamma correction (γ = 1.15) to recover mid-tone detail flattened
 *      by overexposed highlights.
 *  (c) Modest saturation boost (+15 %) to counteract the colour-temperature
 *      desaturation introduced by warm (tungsten) or cool (fluorescent) lighting.
 */
export async function normalizeGarmentColors(pngBuffer: Buffer): Promise<Buffer> {
  const image = sharp(pngBuffer, { failOn: "none" });
  const { width = 0, height = 0 } = await image.metadata();

  // Extract raw RGBA pixels
  const { data: raw, info } = await image
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = raw;
  const totalPixels = info.width * info.height;
  const channels = 4; // RGBA

  // Separate opaque-pixel channel values for percentile calculation
  const rVals: number[] = [];
  const gVals: number[] = [];
  const bVals: number[] = [];

  for (let i = 0; i < totalPixels; i++) {
    const offset = i * channels;
    const alpha = pixels[offset + 3];
    if (alpha > 16) {
      // Only consider mostly-opaque pixels
      rVals.push(pixels[offset]);
      gVals.push(pixels[offset + 1]);
      bVals.push(pixels[offset + 2]);
    }
  }

  // Fall back gracefully if the garment is mostly transparent
  if (rVals.length === 0) return pngBuffer;

  rVals.sort((a, b) => a - b);
  gVals.sort((a, b) => a - b);
  bVals.sort((a, b) => a - b);

  const pct = (arr: number[], p: number) => arr[Math.floor((arr.length - 1) * p)];

  const rLow = pct(rVals, 0.05), rHigh = pct(rVals, 0.95);
  const gLow = pct(gVals, 0.05), gHigh = pct(gVals, 0.95);
  const bLow = pct(bVals, 0.05), bHigh = pct(bVals, 0.95);

  // Gamma correction lookup table (γ = 1.15)
  const GAMMA = 1.15;
  const gammaLUT = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    gammaLUT[v] = Math.round(Math.pow(v / 255, 1 / GAMMA) * 255);
  }

  // Apply level stretch + gamma in-place
  const stretch = (v: number, lo: number, hi: number): number => {
    if (hi <= lo) return v;
    const s = Math.round(((v - lo) / (hi - lo)) * 255);
    return Math.max(0, Math.min(255, s));
  };

  for (let i = 0; i < totalPixels; i++) {
    const offset = i * channels;
    const a = pixels[offset + 3];
    if (a === 0) continue; // skip fully transparent
    pixels[offset]     = gammaLUT[stretch(pixels[offset],     rLow, rHigh)];
    pixels[offset + 1] = gammaLUT[stretch(pixels[offset + 1], gLow, gHigh)];
    pixels[offset + 2] = gammaLUT[stretch(pixels[offset + 2], bLow, bHigh)];
  }

  // Re-encode and apply saturation boost via sharp modulate
  return sharp(pixels, {
    raw: { width: info.width, height: info.height, channels },
  })
    .modulate({ saturation: 1.15 })
    .png()
    .toBuffer();
}

/**
 * Remove the background from a clothing image using OpenAI gpt-image-1.
 * Returns both the raw isolated buffer (no color correction) and the
 * color-corrected buffer, so callers can store or present both.
 */
export async function removeImageBackgroundWithRaw(
  imageBuffer: Buffer,
  contentType: string = "image/jpeg",
): Promise<{ raw: Buffer; corrected: Buffer }> {
  const ext = contentType.split("/")[1] ?? "jpg";
  const imageFile = await toFile(
    Readable.from(imageBuffer),
    `image.${ext}`,
    { type: contentType },
  );

  const response = await openai.images.edit({
    model: "gpt-image-1",
    image: imageFile as Parameters<typeof openai.images.edit>[0]["image"],
    prompt:
      "Remove the background from this clothing item image. " +
      "Keep only the garment perfectly isolated on a transparent background. " +
      "Preserve the garment's true colors, texture, pattern, and shape faithfully — " +
      "correct any lighting-induced colour cast or luminance imbalance so the isolated " +
      "garment reflects its real-world appearance, but do not change the style, " +
      "silhouette, or design of the clothing item.",
  });

  const base64 = response.data?.[0]?.b64_json ?? "";
  if (!base64) throw new Error("No image data returned from background removal");
  const raw = Buffer.from(base64, "base64");

  // Post-process: even out lighting and neutralize colour casts
  const corrected = await normalizeGarmentColors(raw);
  return { raw, corrected };
}

/**
 * Remove the background from a clothing image using OpenAI gpt-image-1.
 * Returns a color-corrected PNG buffer with transparent background.
 */
export async function removeImageBackground(
  imageBuffer: Buffer,
  contentType: string = "image/jpeg",
): Promise<Buffer> {
  const { corrected } = await removeImageBackgroundWithRaw(imageBuffer, contentType);
  return corrected;
}

/**
 * Generate a product-photography concept image for a fashion piece using only
 * its text description — no source photo needed. Returns a white-background JPEG.
 */
export async function generatePieceConcept(pieceLabel: string): Promise<Buffer> {
  const prompt =
    `Professional e-commerce product photography of a single fashion item: "${pieceLabel}". ` +
    "Pure white (#FFFFFF) background, centered, front-facing, no model, no props, " +
    "soft diffused studio lighting, high detail, fashion retail style.";
  const pngBuffer = await generateImageBuffer(prompt, "1024x1024");
  return sharp(pngBuffer)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .resize({ width: 600, withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
}

/**
 * Extract a specific garment from an outfit photo and composite it onto
 * a pure-white background, producing an editorial / e-commerce product shot.
 * Uses gpt-image-1 with a piece-specific prompt, then resizes to 600 px wide.
 */
export async function extractPieceFromOutfit(
  imageBuffer: Buffer,
  contentType: string = "image/jpeg",
  pieceLabel: string,
): Promise<Buffer> {
  const ext = contentType.split("/")[1] ?? "jpg";
  const imageFile = await toFile(
    Readable.from(imageBuffer),
    `piece.${ext}`,
    { type: contentType },
  );

  const response = await openai.images.edit({
    model: "gpt-image-1",
    image: imageFile as Parameters<typeof openai.images.edit>[0]["image"],
    prompt:
      `Isolate the "${pieceLabel}" from this outfit photo on a pure white (#FFFFFF) background. ` +
      "Remove the person, all other clothing items, and all background scenery. " +
      "Keep the garment's exact color, fabric texture, pattern, and construction details faithfully. " +
      "Style: professional e-commerce product photography, front-facing, clean white background.",
  });

  const base64 = response.data?.[0]?.b64_json ?? "";
  if (!base64) throw new Error("No image data returned from piece extraction");
  const pngBuffer = Buffer.from(base64, "base64");

  // Composite onto white (the model returns RGBA PNG; flatten alpha onto white)
  return sharp(pngBuffer)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .resize({ width: 600, withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
}
