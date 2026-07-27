import fs from "node:fs";
import { Readable } from "node:stream";
import OpenAI, { toFile } from "openai";
import { Buffer } from "node:buffer";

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
 * Remove the background from a clothing image using OpenAI gpt-image-1.
 * Returns a PNG buffer with transparent background.
 */
export async function removeImageBackground(
  imageBuffer: Buffer,
  contentType: string = "image/jpeg",
): Promise<Buffer> {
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
      "Remove the background from this clothing image. " +
      "Keep only the garment perfectly isolated on a transparent background. " +
      "Do not alter the clothing item itself.",
  });

  const base64 = response.data?.[0]?.b64_json ?? "";
  if (!base64) throw new Error("No image data returned from background removal");
  return Buffer.from(base64, "base64");
}
