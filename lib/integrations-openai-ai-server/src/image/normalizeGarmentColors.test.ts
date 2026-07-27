/**
 * Tests for normalizeGarmentColors
 *
 * Verifies that the color-correction pipeline:
 *  - Preserves the alpha channel exactly
 *  - Returns a valid PNG of the same dimensions as the input
 *  - Handles edge cases (all-transparent, single-pixel) without throwing
 *  - Works correctly for solid colors, multi-color prints, and near-monochrome inputs
 */

import { beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";

// normalizeGarmentColors is exported from client.ts which throws at module
// load time when the OpenAI env vars are absent.  We set them to dummy values
// before the dynamic import so the module initialises safely; none of these
// tests call the OpenAI API.
beforeAll(() => {
  if (!process.env.AI_INTEGRATIONS_OPENAI_BASE_URL) {
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL = "https://stub.invalid";
  }
  if (!process.env.AI_INTEGRATIONS_OPENAI_API_KEY) {
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY = "stub-key";
  }
});

// Helper – lazy-import after env vars are set
async function getNormalizer() {
  const mod = await import("./client.js");
  return mod.normalizeGarmentColors;
}

// ─────────────────────────────────────────────────────────────────────────────
// Utility helpers for building synthetic RGBA PNGs
// ─────────────────────────────────────────────────────────────────────────────

/** Build a raw RGBA buffer of the given size, filled by the provided pixel factory. */
function buildRawRgba(
  width: number,
  height: number,
  pixelFn: (x: number, y: number) => [number, number, number, number],
): Buffer {
  const buf = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const [r, g, b, a] = pixelFn(x, y);
      buf[offset] = r;
      buf[offset + 1] = g;
      buf[offset + 2] = b;
      buf[offset + 3] = a;
    }
  }
  return buf;
}

/** Encode a raw RGBA buffer as a PNG buffer via sharp. */
async function toPng(
  raw: Buffer,
  width: number,
  height: number,
): Promise<Buffer> {
  return sharp(raw, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

/** Decode a PNG buffer back to raw RGBA bytes + metadata. */
async function fromPng(pngBuf: Buffer) {
  const { data, info } = await sharp(pngBuf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, info };
}

/** Return the image format reported by sharp's metadata (e.g. "png"). */
async function imageFormat(buf: Buffer): Promise<string | undefined> {
  const meta = await sharp(buf).metadata();
  return meta.format;
}

/** Extract just the alpha channel values from a raw RGBA buffer. */
function extractAlpha(raw: Buffer, totalPixels: number): number[] {
  const alphas: number[] = [];
  for (let i = 0; i < totalPixels; i++) {
    alphas.push(raw[i * 4 + 3]);
  }
  return alphas;
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────────

describe("normalizeGarmentColors", () => {
  // ── Solid color ────────────────────────────────────────────────────────────
  describe("solid-color garment", () => {
    it("returns a valid PNG with unchanged dimensions", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const W = 8,
        H = 8;
      const raw = buildRawRgba(W, H, () => [180, 80, 40, 255]); // solid reddish
      const input = await toPng(raw, W, H);

      const output = await normalizeGarmentColors(input);

      expect(output).toBeInstanceOf(Buffer);
      const { info } = await fromPng(output);
      expect(info.width).toBe(W);
      expect(info.height).toBe(H);
      expect(await imageFormat(output)).toBe("png");
    });

    it("does not alter the alpha channel of fully-opaque pixels", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const W = 6,
        H = 6;
      const raw = buildRawRgba(W, H, () => [100, 150, 200, 255]);
      const input = await toPng(raw, W, H);

      const output = await normalizeGarmentColors(input);

      const { data, info } = await fromPng(output);
      const alphas = extractAlpha(data, info.width * info.height);
      expect(alphas.every((a) => a === 255)).toBe(true);
    });
  });

  // ── Multi-color / patterned print ──────────────────────────────────────────
  describe("multi-color patterned print", () => {
    /**
     * Build a shared four-quadrant test image (red / green / blue / yellow)
     * and return both the raw RGBA layout and the encoded PNG.
     */
    async function buildQuadrantImage() {
      const W = 32, H = 32;
      // Each quadrant uses a strongly distinct hue to simulate a print.
      const W2 = W / 2, H2 = H / 2;
      const raw = buildRawRgba(W, H, (x, y) => {
        if (x < W2 && y < H2) return [210, 40,  40,  255]; // top-left:  red
        if (x >= W2 && y < H2) return [40,  200, 60,  255]; // top-right: green
        if (x < W2 && y >= H2) return [50,  70,  215, 255]; // bot-left:  blue
        return                         [225, 205, 25,  255]; // bot-right: yellow
      });
      const png = await toPng(raw, W, H);
      return { W, H, W2, H2, png };
    }

    /**
     * Compute the mean [R, G, B] for a rectangular region within a raw RGBA buffer.
     */
    function regionMean(
      data: Buffer,
      imgW: number,
      x0: number, y0: number, x1: number, y1: number
    ): [number, number, number] {
      let rSum = 0, gSum = 0, bSum = 0, count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const off = (y * imgW + x) * 4;
          rSum += data[off]!;
          gSum += data[off + 1]!;
          bSum += data[off + 2]!;
          count++;
        }
      }
      return [rSum / count, gSum / count, bSum / count];
    }

    /** Euclidean distance between two RGB triples. */
    function rgbDist(a: [number, number, number], b: [number, number, number]): number {
      return Math.sqrt((a[0]-b[0])**2 + (a[1]-b[1])**2 + (a[2]-b[2])**2);
    }

    it("returns a valid PNG with unchanged dimensions", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const { W, H, png: input } = await buildQuadrantImage();

      const output = await normalizeGarmentColors(input);

      const { info } = await fromPng(output);
      expect(info.width).toBe(W);
      expect(info.height).toBe(H);
      expect(await imageFormat(output)).toBe("png");
    });

    it("preserves the dominant hue of each color region (no pattern flattening)", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const { W, W2, H2, png: input } = await buildQuadrantImage();
      const H = W; // square

      const output = await normalizeGarmentColors(input);
      const { data, info } = await fromPng(output);

      const red    = regionMean(data, info.width, 0,   0,   W2,  H2);
      const green  = regionMean(data, info.width, W2,  0,   W,   H2);
      const blue   = regionMean(data, info.width, 0,   H2,  W2,  H);
      const yellow = regionMean(data, info.width, W2,  H2,  W,   H);

      // Each quadrant should remain identifiable by its dominant channel(s).
      expect(red[0]).toBeGreaterThan(red[1]);     // R region: R > G
      expect(red[0]).toBeGreaterThan(red[2]);     // R region: R > B
      expect(green[1]).toBeGreaterThan(green[0]); // G region: G > R
      expect(green[1]).toBeGreaterThan(green[2]); // G region: G > B
      expect(blue[2]).toBeGreaterThan(blue[0]);   // B region: B > R
      expect(blue[2]).toBeGreaterThan(blue[1]);   // B region: B > G
      // Yellow: R and G both dominate over B
      expect(yellow[0]).toBeGreaterThan(yellow[2]);
      expect(yellow[1]).toBeGreaterThan(yellow[2]);
    });

    it("keeps adjacent color regions clearly distinguishable (no inter-region bleeding)", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const { W, W2, H2, png: input } = await buildQuadrantImage();
      const H = W;

      const output = await normalizeGarmentColors(input);
      const { data, info } = await fromPng(output);

      const red    = regionMean(data, info.width, 0,  0,  W2, H2);
      const green  = regionMean(data, info.width, W2, 0,  W,  H2);
      const blue   = regionMean(data, info.width, 0,  H2, W2, H);
      const yellow = regionMean(data, info.width, W2, H2, W,  H);

      // Every pair of quadrant means must remain well-separated in RGB space.
      // A minimum distance of 60 is conservative — input differences are ~170+.
      const MIN_SEPARATION = 60;
      const pairs: Array<[[number,number,number],[number,number,number], string]> = [
        [red, green,  "red vs green"],
        [red, blue,   "red vs blue"],
        [red, yellow, "red vs yellow"],
        [green, blue, "green vs blue"],
        [green, yellow, "green vs yellow"],
        [blue, yellow,  "blue vs yellow"],
      ];
      for (const [a, b, label] of pairs) {
        expect(rgbDist(a, b), `${label} must remain separable`).toBeGreaterThan(MIN_SEPARATION);
      }
    });

    it("bounds per-region color drift to ≤ 80 levels on any channel", async () => {
      // 80 is deliberately generous; extreme distortion (e.g. R → 0 on a red patch)
      // would exceed this bound and signal a real regression.
      const normalizeGarmentColors = await getNormalizer();
      const { W, W2, H2, png: input } = await buildQuadrantImage();
      const H = W;

      const { data: inData, info: inInfo } = await fromPng(input);
      const output = await normalizeGarmentColors(input);
      const { data: outData } = await fromPng(output);

      const regions: Array<[number, number, number, number]> = [
        [0, 0, W2, H2],
        [W2, 0, W, H2],
        [0, H2, W2, H],
        [W2, H2, W, H],
      ];
      for (const [x0, y0, x1, y1] of regions) {
        const inMean  = regionMean(inData,  inInfo.width, x0, y0, x1, y1);
        const outMean = regionMean(outData, inInfo.width, x0, y0, x1, y1);
        for (let ch = 0; ch < 3; ch++) {
          const drift = Math.abs(outMean[ch]! - inMean[ch]!);
          expect(drift).toBeLessThanOrEqual(80);
        }
      }
    });

    it("preserves alpha channel on all pixels in a patterned image", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const W = 12,
        H = 12;
      // Striped pattern: alternating fully opaque and semi-transparent rows
      const raw = buildRawRgba(W, H, (x, y) => {
        const r = (x * 20 + 30) % 256;
        const g = (y * 15 + 60) % 256;
        const b = ((x + y) * 10 + 100) % 256;
        const a = y % 2 === 0 ? 255 : 200;
        return [r, g, b, a];
      });
      const input = await toPng(raw, W, H);

      const output = await normalizeGarmentColors(input);

      const { data: inData, info } = await fromPng(input);
      const { data: outData } = await fromPng(output);
      const total = info.width * info.height;

      const inputAlphas = extractAlpha(inData, total);
      const outputAlphas = extractAlpha(outData, total);
      expect(outputAlphas).toEqual(inputAlphas);
    });
  });

  // ── Near-monochrome (white shirt with subtle shadow) ────────────────────────
  describe("near-monochrome garment", () => {
    it("returns a valid PNG with unchanged dimensions", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const W = 10,
        H = 10;
      // Simulates a white shirt: mostly white (240-255) with slight grey shadow
      const raw = buildRawRgba(W, H, (x, y) => {
        const v = x < W / 2 ? 250 : 220; // subtle luminance variation
        return [v, v, v, 255];
      });
      const input = await toPng(raw, W, H);

      const output = await normalizeGarmentColors(input);

      const { info } = await fromPng(output);
      expect(info.width).toBe(W);
      expect(info.height).toBe(H);
      expect(await imageFormat(output)).toBe("png");
    });

    it("does not alter alpha on near-monochrome input", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const W = 8,
        H = 8;
      const raw = buildRawRgba(W, H, (x) => {
        const v = 230 + (x % 3); // extremely small spread
        return [v, v, v, 255];
      });
      const input = await toPng(raw, W, H);

      const output = await normalizeGarmentColors(input);

      const { data, info } = await fromPng(output);
      const alphas = extractAlpha(data, info.width * info.height);
      expect(alphas.every((a) => a === 255)).toBe(true);
    });
  });

  // ── Fully-transparent input ────────────────────────────────────────────────
  describe("fully-transparent input (all pixels alpha = 0)", () => {
    it("returns the original buffer unchanged (graceful no-op)", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const W = 8,
        H = 8;
      // All pixels fully transparent
      const raw = buildRawRgba(W, H, () => [0, 0, 0, 0]);
      const input = await toPng(raw, W, H);

      const output = await normalizeGarmentColors(input);

      // The function should return the original buffer if there are no opaque pixels
      expect(Buffer.compare(output, input)).toBe(0);
    });

    it("does not throw for an all-transparent image", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const W = 4,
        H = 4;
      const raw = buildRawRgba(W, H, () => [128, 64, 32, 0]);
      const input = await toPng(raw, W, H);

      await expect(normalizeGarmentColors(input)).resolves.not.toThrow();
    });
  });

  // ── Single-pixel edge cases ────────────────────────────────────────────────
  describe("single-pixel images", () => {
    it("does not throw for a single opaque pixel", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const raw = buildRawRgba(1, 1, () => [200, 100, 50, 255]);
      const input = await toPng(raw, 1, 1);

      const output = await normalizeGarmentColors(input);

      const { info } = await fromPng(output);
      expect(info.width).toBe(1);
      expect(info.height).toBe(1);
    });

    it("does not throw for a single transparent pixel", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const raw = buildRawRgba(1, 1, () => [0, 0, 0, 0]);
      const input = await toPng(raw, 1, 1);

      await expect(normalizeGarmentColors(input)).resolves.not.toThrow();
    });

    it("preserves alpha on a single opaque pixel", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const raw = buildRawRgba(1, 1, () => [180, 90, 45, 255]);
      const input = await toPng(raw, 1, 1);

      const output = await normalizeGarmentColors(input);

      const { data } = await fromPng(output);
      expect(data[3]).toBe(255);
    });
  });

  // ── Partially-transparent (garment silhouette with transparency) ───────────
  describe("garment with transparent background (mixed alpha)", () => {
    it("preserves fully-transparent pixels exactly (alpha = 0 unchanged)", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const W = 10,
        H = 10;
      // Inner 6×6 block is the garment (opaque), outer ring is transparent
      const raw = buildRawRgba(W, H, (x, y) => {
        const isGarment = x >= 2 && x < 8 && y >= 2 && y < 8;
        return isGarment ? [120, 80, 200, 255] : [0, 0, 0, 0];
      });
      const input = await toPng(raw, W, H);

      const output = await normalizeGarmentColors(input);

      const { data: outData, info } = await fromPng(output);
      const { data: inData } = await fromPng(input);
      const total = info.width * info.height;

      for (let i = 0; i < total; i++) {
        const inAlpha = inData[i * 4 + 3];
        const outAlpha = outData[i * 4 + 3];
        if (inAlpha === 0) {
          expect(outAlpha).toBe(0);
        }
      }
    });

    it("returns a valid PNG with unchanged dimensions for a silhouette image", async () => {
      const normalizeGarmentColors = await getNormalizer();
      const W = 20,
        H = 20;
      const raw = buildRawRgba(W, H, (x, y) => {
        const dist = Math.hypot(x - W / 2, y - H / 2);
        const a = dist < 8 ? 255 : 0;
        return [160, 120, 80, a];
      });
      const input = await toPng(raw, W, H);

      const output = await normalizeGarmentColors(input);

      const { info } = await fromPng(output);
      expect(info.width).toBe(W);
      expect(info.height).toBe(H);
      expect(await imageFormat(output)).toBe("png");
    });
  });
});
