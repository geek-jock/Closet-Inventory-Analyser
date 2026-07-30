/**
 * Utilities for detecting URL source types and extracting primary images.
 */

import dns from "node:dns/promises";
import type { InspirationSourceType } from "@workspace/db";

const SHOPPING_DOMAINS = [
  "asos.com",
  "zara.com",
  "net-a-porter.com",
  "mango.com",
  "hm.com",
  "nordstrom.com",
  "farfetch.com",
  "matchesfashion.com",
  "mytheresa.com",
  "revolve.com",
  "ssense.com",
  "shopbop.com",
  "reiss.com",
  "cos.com",
  "arket.com",
  "stories.com",
  "uniqlo.com",
  "urbanoutfitters.com",
  "freepeople.com",
  "anthropologie.com",
  "topshop.com",
  "prettylittlething.com",
  "boohoo.com",
  "shein.com",
  "depop.com",
  "vestiairecollective.com",
  "therealreal.com",
];

/**
 * Returns true when the hostname matches a domain exactly or as a subdomain.
 * Strict suffix check — prevents "evil-asos.com" from matching "asos.com".
 */
function hostMatchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith("." + domain);
}

// ── SSRF protection ───────────────────────────────────────────────────────────
//
// Blocks outbound fetches to loopback, RFC-1918, link-local, ULA, and
// metadata-service addresses expressed as any IP literal form, including:
//   • Full IPv4: 127.0.0.1, 10.0.0.1, 192.168.1.1
//   • Short IPv4: 127.1 (== 127.0.0.1), 2130706433 (== 127.0.0.1)
//   • Hex IPv4:  0x7f000001
//   • IPv6 with WHATWG brackets: [::1], [::ffff:127.0.0.1], [fe80::1]
//   • IPv6-mapped IPv4 in both dotted and hex-pair forms
//   • ULA (fc00::/7) and link-local (fe80::/10)

/** Check a full dotted-quad IPv4 address (all 4 octets, decimal). */
function isBlockedIPv4(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((x) => x < 0 || x > 255 || !Number.isInteger(x))) return true;
  if (a === 127) return true;                        // loopback 127.0.0.0/8
  if (a === 10) return true;                         // RFC-1918 10.0.0.0/8
  if (a === 192 && b === 168) return true;           // RFC-1918 192.168.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true;  // RFC-1918 172.16.0.0/12
  if (a === 169 && b === 254) return true;           // link-local / metadata
  if (a === 0) return true;                          // unspecified 0.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // RFC-6598 shared
  return false;
}

/** Expand any decimal IPv4 form (1–4 parts) and check if it's blocked. */
function isBlockedDecimalIPv4Parts(parts: string[]): boolean {
  const nums = parts.map((p) => parseInt(p, 10));
  if (nums.some((n) => isNaN(n) || n < 0)) return true;
  let a: number, b: number, c: number, d: number;
  if (nums.length === 4) {
    [a, b, c, d] = nums;
  } else if (nums.length === 3) {
    // a.b.X — X is 16-bit, fills c+d
    [a, b] = nums;
    c = (nums[2] >> 8) & 0xff;
    d = nums[2] & 0xff;
  } else if (nums.length === 2) {
    // a.X — X is 24-bit, fills b+c+d
    a = nums[0];
    b = (nums[1] >> 16) & 0xff;
    c = (nums[1] >> 8) & 0xff;
    d = nums[1] & 0xff;
  } else {
    // Single 32-bit number
    const n = nums[0] >>> 0;
    a = (n >> 24) & 0xff;
    b = (n >> 16) & 0xff;
    c = (n >> 8) & 0xff;
    d = n & 0xff;
  }
  return isBlockedIPv4(a, b, c, d);
}

/** Check a bare IPv6 address (no brackets). */
function isBlockedIPv6(bare: string): boolean {
  const lc = bare.toLowerCase();

  // Loopback ::1
  if (lc === "::1") return true;
  // Unspecified ::
  if (lc === "::" || lc === "0:0:0:0:0:0:0:0") return true;

  // IPv6-mapped IPv4: ::ffff:a.b.c.d  or  ::a.b.c.d  (older mapped form)
  const mappedDotted = lc.match(/^::(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mappedDotted) {
    return isBlockedDecimalIPv4Parts(mappedDotted[1].split("."));
  }

  // IPv6-mapped IPv4 hex-pair form: ::ffff:HHHH:HHHH  (e.g. ::ffff:7f00:0001)
  const mappedHex = lc.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isBlockedIPv4((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
  }

  // IPv4-compatible (legacy, no ffff prefix): ::HHHH:HHHH
  // WHATWG normalises ::127.0.0.1 → ::7f00:1, so we must check this form too.
  const compatHex = lc.match(/^::([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (compatHex) {
    const hi = parseInt(compatHex[1], 16);
    const lo = parseInt(compatHex[2], 16);
    return isBlockedIPv4((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
  }

  // Link-local: fe80::/10  (fe80–febf)
  if (/^fe[89ab]/i.test(lc)) return true;
  // ULA: fc00::/7  (fc00–fdff)
  if (/^f[cd]/i.test(lc)) return true;
  // Loopback full form
  if (/^0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0*1$/.test(lc)) return true;

  return false;
}

/**
 * Resolve `hostname` via DNS and verify the resulting address is not in a
 * blocked range. Throws if resolution fails or if the address is blocked.
 * This closes the DNS-rebinding / domain-to-private-IP SSRF bypass that
 * string-only hostname checks cannot prevent.
 */
async function assertResolvedAddressSafe(hostname: string): Promise<void> {
  let address: string;
  let family: number;
  try {
    ({ address, family } = await dns.lookup(hostname, { verbatim: false }));
  } catch {
    throw new Error(`SSRF guard: DNS resolution failed for "${hostname}"`);
  }

  const blocked =
    family === 6
      ? isBlockedIPv6(address)
      : isBlockedDecimalIPv4Parts(address.split("."));

  if (blocked) {
    throw new Error(
      `SSRF guard: "${hostname}" resolved to blocked address "${address}"`,
    );
  }
}

/**
 * Returns true when `raw` is safe to fetch externally.
 * Blocks all private/loopback/link-local/ULA IP literals; requires http(s).
 */
function isSafeExternalUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }

  if (u.protocol !== "http:" && u.protocol !== "https:") return false;

  const host = u.hostname.toLowerCase();

  // localhost
  if (host === "localhost") return false;

  // IPv6 literal — WHATWG URL wraps them in brackets
  if (host.startsWith("[") && host.endsWith("]")) {
    return !isBlockedIPv6(host.slice(1, -1));
  }

  // Hex IPv4: 0x7f000001
  if (/^0x[0-9a-f]+$/i.test(host)) {
    const n = parseInt(host, 16);
    if (isNaN(n)) return false;
    return !isBlockedIPv4((n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
  }

  // Octal IPv4 segment: starts with leading zero digit
  if (/^0\d/.test(host)) return false;

  // Decimal IPv4 (1–4 dot-separated parts, all digits)
  if (/^[\d.]+$/.test(host)) {
    return !isBlockedDecimalIPv4Parts(host.split("."));
  }

  // Raw IPv6 without brackets (non-WHATWG parsers or direct calls)
  if (host.includes(":")) return !isBlockedIPv6(host);

  return true;
}

const FETCH_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

// ── Safe fetch (redirect-aware SSRF protection) ───────────────────────────────

const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Drop-in replacement for `fetch` that validates every redirect hop with
 * `isSafeExternalUrl` before following it, preventing open-redirect SSRF.
 * Uses `redirect:"manual"` so each Location header is inspected explicitly.
 */
async function safeFetch(url: string, options: RequestInit = {}): Promise<Response> {
  let currentUrl = url;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    // 1. Synchronous check: rejects IP literals, localhost, bad schemes
    if (!isSafeExternalUrl(currentUrl)) {
      throw new Error(`SSRF guard: blocked destination "${currentUrl}"`);
    }

    // 2. Async DNS check: resolves the hostname and rejects private/internal IPs
    //    This prevents attacker-controlled domains from resolving to 127.x / RFC-1918.
    const hostname = new URL(currentUrl).hostname;
    if (!/^[\d.[\]:]+$/.test(hostname)) {
      // Only needed for real hostnames (not IP literals already checked above)
      await assertResolvedAddressSafe(hostname);
    }

    const resp = await fetch(currentUrl, { ...options, redirect: "manual" });

    if (!REDIRECT_STATUSES.has(resp.status)) {
      // Not a redirect — return the response as-is
      return resp;
    }

    const location = resp.headers.get("location");
    if (!location) return resp; // No Location header; return the 3xx response

    // Resolve relative Location values against the current URL
    currentUrl = new URL(location, currentUrl).toString();
  }

  throw new Error(`SSRF guard: too many redirects (>${MAX_REDIRECTS})`);
}

/**
 * Follow redirects for a URL and return the final destination URL.
 * Used to resolve short-links (pin.it, bit.ly, etc.) before type detection.
 * Falls back to the original URL on any error.
 */
export async function resolveUrl(url: string): Promise<string> {
  if (!isSafeExternalUrl(url)) return url;
  let currentUrl = url;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isSafeExternalUrl(currentUrl)) break;
      const resp = await fetch(currentUrl, {
        method: "HEAD",
        headers: FETCH_HEADERS,
        redirect: "manual",
        signal: AbortSignal.timeout(8_000),
      });
      if (!REDIRECT_STATUSES.has(resp.status)) break;
      const location = resp.headers.get("location");
      if (!location) break;
      const next = new URL(location, currentUrl).toString();
      if (!isSafeExternalUrl(next)) break;
      currentUrl = next;
    }
  } catch {
    // Network error — return whatever we resolved to so far
  }
  return currentUrl;
}

export function detectUrlType(url: string): InspirationSourceType | "unknown" {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");

    if (host === "pinterest.com" || host.endsWith(".pinterest.com")) {
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts[0] === "pin") return "pinterest_pin";
      // board: /username/boardname/ — at least 2 non-empty path segments
      if (parts.length >= 2) return "pinterest_board";
    }

    if (host === "instagram.com" || host === "instagr.am") {
      return "instagram";
    }

    if (host === "tiktok.com" || host === "vm.tiktok.com" || host === "vt.tiktok.com") {
      return "tiktok";
    }

    if (SHOPPING_DOMAINS.some((d) => hostMatchesDomain(host, d))) {
      return "shopping";
    }

    return "unknown";
  } catch {
    return "unknown";
  }
}

/** Extract og:image from any web page */
export async function fetchOgImage(url: string): Promise<string | null> {
  if (!isSafeExternalUrl(url)) return null;
  try {
    const res = await safeFetch(url, {
      headers: FETCH_HEADERS,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const html = await res.text();

    // og:image (preferred)
    const ogMatch =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ??
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    if (ogMatch?.[1]) return ogMatch[1];

    // twitter:image fallback
    const twitterMatch =
      html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i) ??
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i);
    if (twitterMatch?.[1]) return twitterMatch[1];

    return null;
  } catch {
    return null;
  }
}

/** TikTok oEmbed → thumbnail_url */
export async function fetchTikTokThumbnail(url: string): Promise<string | null> {
  if (!isSafeExternalUrl(url)) return null;
  try {
    const apiUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`;
    const res = await safeFetch(apiUrl, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return null;
    const json = (await res.json()) as { thumbnail_url?: string };
    return json.thumbnail_url ?? null;
  } catch {
    return null;
  }
}

/** Instagram oEmbed → thumbnail_url (works for public posts) */
export async function fetchInstagramThumbnail(url: string): Promise<string | null> {
  if (!isSafeExternalUrl(url)) return null;
  try {
    const apiUrl = `https://api.instagram.com/oembed/?url=${encodeURIComponent(url)}`;
    const res = await safeFetch(apiUrl, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return null;
    const json = (await res.json()) as { thumbnail_url?: string };
    return json.thumbnail_url ?? null;
  } catch {
    return null;
  }
}

export interface PinterestPinData {
  imageUrl: string;
  /** Individual pin URL (e.g. pinterest.com/pin/12345/). Null when only HTML scraping is available. */
  pinUrl: string | null;
}

// ── Pinterest internal API (full board pagination) ────────────────────────────

/**
 * Fetch a Pinterest board page and extract the numeric board_id + pin_count.
 *
 * Pinterest embeds Redux state in `<script id="__PWS_INITIAL_PROPS__">`.
 * The boards dictionary lives at `initialReduxState.boards` and is keyed by
 * board_id, so the board ID is the dict key rather than a field inside the
 * board object:
 *   { "initialReduxState": { "boards": { "<boardId>": { "pin_count": 133, … } } } }
 *
 * Returns null when the board is private or the page structure is unrecognised.
 */
async function extractPinterestBoardMeta(
  boardUrl: string,
): Promise<{ boardId: string; pinCount: number } | null> {
  if (!isSafeExternalUrl(boardUrl)) return null;
  try {
    const res = await safeFetch(boardUrl, {
      headers: { ...FETCH_HEADERS, Accept: "text/html,application/xhtml+xml,*/*" },
      signal: AbortSignal.timeout(14_000),
    });
    if (!res.ok) return null;
    const html = await res.text();

    // Primary path: parse __PWS_INITIAL_PROPS__ and read initialReduxState.boards
    const propsMatch = html.match(
      /<script[^>]+id="__PWS_INITIAL_PROPS__"[^>]*>([\s\S]*?)<\/script>/,
    );
    if (propsMatch?.[1]) {
      try {
        const props = JSON.parse(propsMatch[1]) as Record<string, unknown>;
        const boards = (
          (props.initialReduxState as Record<string, unknown> | undefined)?.boards
        ) as Record<string, Record<string, unknown>> | undefined;
        if (boards && typeof boards === "object") {
          for (const [boardId, board] of Object.entries(boards)) {
            if (
              /^\d{10,}$/.test(boardId) &&
              typeof board?.pin_count === "number" &&
              board.pin_count > 0
            ) {
              const pinCount = board.pin_count as number;
              console.log(`[pinterest] meta extracted: boardId=${boardId} pinCount=${pinCount}`);
              return { boardId, pinCount };
            }
          }
        }
      } catch {
        // JSON parse failed — fall through to regex
      }
    }

    // Regex fallback: match the boards map key pattern
    // {"<boardId>":{"node_id":...,"pin_count":N,...}}
    const regexMatch = html.match(/"(\d{10,})"\s*:\s*\{[^}]{0,400}"pin_count"\s*:\s*(\d+)/);
    if (regexMatch) {
      const boardId = regexMatch[1];
      const pinCount = parseInt(regexMatch[2], 10);
      if (pinCount > 0) {
        console.log(`[pinterest] meta via regex fallback: boardId=${boardId} pinCount=${pinCount}`);
        return { boardId, pinCount };
      }
    }

    console.log("[pinterest] meta extraction failed — no board object found in page");
    return null;
  } catch {
    return null;
  }
}

/** Headers required by Pinterest's internal XHR endpoints. */
const PINTEREST_XHR_HEADERS = {
  "User-Agent": FETCH_HEADERS["User-Agent"],
  Accept: "application/json, text/javascript, */*, q=0.01",
  "Accept-Language": "en-US,en;q=0.9",
  "X-Pinterest-AppState": "active",
  "X-Requested-With": "XMLHttpRequest",
};

/**
 * Paginate Pinterest's internal BoardFeedResource API to collect up to `limit` pins.
 * Stops when the bookmark cursor returns "-end-" or `limit` has been reached.
 */
async function fetchPinterestBoardPaginated(
  boardUrl: string,
  boardId: string,
  limit: number,
): Promise<PinterestPinData[]> {
  const results: PinterestPinData[] = [];
  let bookmark: string | undefined;
  const sourcePath = (() => {
    try {
      return new URL(boardUrl).pathname.replace(/\/?$/, "/");
    } catch {
      return "/";
    }
  })();

  while (results.length < limit) {
    const options: Record<string, unknown> = {
      board_id: boardId,
      add_vase: false,
      field_set_key: "react_grid_pin",
      is_own_profile_pins: false,
      redux_normalize_feed: true,
    };
    if (bookmark) options.bookmarks = [bookmark];

    const apiUrl = new URL("https://www.pinterest.com/resource/BoardFeedResource/get/");
    apiUrl.searchParams.set("source_url", sourcePath);
    apiUrl.searchParams.set("data", JSON.stringify({ options, context: {} }));
    apiUrl.searchParams.set("_", Date.now().toString());

    let resp: Record<string, unknown> | undefined;
    try {
      const res = await safeFetch(apiUrl.toString(), {
        headers: { ...PINTEREST_XHR_HEADERS, Referer: boardUrl },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) break;
      const json = (await res.json()) as Record<string, unknown>;
      resp = (json.resource_response ?? json) as Record<string, unknown>;
    } catch {
      break;
    }

    const pins = Array.isArray(resp.data) ? (resp.data as unknown[]) : [];
    for (const pin of pins) {
      if (results.length >= limit) break;
      const p = pin as Record<string, unknown>;
      const images = p.images as Record<string, { url?: string }> | undefined;
      const imageUrl =
        images?.["736x"]?.url ??
        images?.originals?.url ??
        images?.["474x"]?.url ??
        images?.["236x"]?.url ??
        null;
      if (!imageUrl || !imageUrl.startsWith("https://")) continue;
      const pinId = typeof p.id === "string" ? p.id : null;
      const pinUrl = pinId ? `https://www.pinterest.com/pin/${pinId}/` : null;
      results.push({ imageUrl, pinUrl });
    }

    const nextBookmark = resp.bookmark;
    const pageNum = bookmark === undefined ? 1 : (results.length / 25 + 1) | 0;
    console.log(
      `[pinterest] page ${pageNum}: ${pins.length} pins collected, bookmark=${String(nextBookmark).slice(0, 40)}`,
    );

    if (!nextBookmark || nextBookmark === "-end-" || pins.length === 0) break;
    bookmark = nextBookmark as string;
  }

  return results;
}

/**
 * Pinterest's public widgets API (pidgets) — used by embedded board widgets.
 * No authentication required. Returns up to 50 pins (hard cap, no pagination).
 */
async function fetchPinterestBoardViaPidgets(boardUrl: string): Promise<PinterestPinData[]> {
  let username: string, boardSlug: string;
  try {
    const parts = new URL(boardUrl).pathname.split("/").filter(Boolean);
    if (parts.length < 2) return [];
    [username, boardSlug] = parts;
  } catch {
    return [];
  }

  const apiUrl = `https://widgets.pinterest.com/v3/pidgets/boards/${encodeURIComponent(username)}/${encodeURIComponent(boardSlug)}/pins/`;
  if (!isSafeExternalUrl(apiUrl)) return [];

  try {
    const res = await safeFetch(apiUrl, {
      headers: { "User-Agent": FETCH_HEADERS["User-Agent"], Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: { pins?: Array<{ id?: string; images?: Record<string, { url?: string }> }> };
    };
    const pins = json?.data?.pins ?? [];

    const results: PinterestPinData[] = [];
    for (const pin of pins) {
      const raw =
        pin.images?.["564x"]?.url ?? pin.images?.["236x"]?.url ?? pin.images?.["237x"]?.url;
      if (!raw || !raw.startsWith("https://")) continue;
      // Upgrade to 736x for better quality
      const imageUrl = raw.replace(/\/\d+x\//, "/736x/");
      const pinUrl = pin.id ? `https://www.pinterest.com/pin/${pin.id}/` : null;
      results.push({ imageUrl, pinUrl });
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Try the Pinterest board RSS feed — more reliable and returns individual pin URLs.
 * Pinterest RSS typically exposes the 50 most recent pins.
 */
async function fetchPinterestBoardViaRss(boardUrl: string): Promise<PinterestPinData[]> {
  let rssUrl: string;
  try {
    const u = new URL(boardUrl);
    const path = u.pathname.replace(/\/$/, "");
    rssUrl = `https://www.pinterest.com${path}.rss`;
  } catch {
    return [];
  }
  if (!isSafeExternalUrl(rssUrl)) return [];

  try {
    const res = await safeFetch(rssUrl, {
      headers: { ...FETCH_HEADERS, Accept: "application/rss+xml,application/xml,text/xml,*/*" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    if (!xml.includes("<item")) return [];

    const results: PinterestPinData[] = [];
    const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];

    for (const [, item] of itemMatches) {
      // Pin URL from <link>…</link> (text node, not atom:link attribute)
      const linkMatch = item.match(/<link[^>]*>\s*(https:\/\/[^\s<]+)\s*<\/link>/i);
      const pinUrl = linkMatch?.[1]?.trim() ?? null;

      // Image: media:thumbnail attribute first, then img src in description.
      // The description is HTML-encoded (&lt;img src=&quot;...&quot;&gt;), so
      // decode entities before running the src regex.
      const thumbMatch = item.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i);
      const descDecoded = item
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
      const descImgMatch = descDecoded.match(/src=["'](https:\/\/i\.pinimg\.com\/[^"']+)["']/i);

      const rawImage = thumbMatch?.[1] ?? descImgMatch?.[1];
      if (!rawImage) continue;

      // Upgrade thumbnail to 736x for better quality
      const imageUrl = rawImage.replace(/\/\d+x\//, "/736x/");
      results.push({ imageUrl, pinUrl });
    }

    return results;
  } catch {
    return [];
  }
}

/**
 * Fetch images from a Pinterest board.
 *
 * Strategy (each step falls through to the next on failure):
 *   1. Internal BoardFeedResource API — paginated, returns the full board up to `limit`
 *   2. RSS feed — reliable pin URLs but capped at ~25 most-recent pins
 *   3. HTML regex scraping — last resort, no pin URLs
 */
export async function fetchPinterestBoardImages(
  url: string,
  limit = 50,
): Promise<PinterestPinData[]> {
  if (!isSafeExternalUrl(url)) return [];

  // Strip invite-code / sender params added by pin.it share links so they
  // don't interfere with the board page fetch or the BoardFeedResource API.
  const cleanUrl = (() => {
    try {
      const u = new URL(url);
      u.searchParams.delete("invite_code");
      u.searchParams.delete("sender");
      return u.toString();
    } catch {
      return url;
    }
  })();

  // 1. Full paginated fetch via Pinterest's internal XHR API.
  //    Note: as of mid-2026 this endpoint returns 403 for unauthenticated
  //    requests; kept as the first attempt in case access is restored.
  const meta = await extractPinterestBoardMeta(cleanUrl);
  if (meta) {
    const paginated = await fetchPinterestBoardPaginated(cleanUrl, meta.boardId, limit);
    if (paginated.length > 0) {
      console.log(`[pinterest] paginated API: ${paginated.length} pins (board ${meta.boardId}, reported pin_count=${meta.pinCount})`);
      return paginated;
    }
  }

  // 2. Public widgets API (up to 50 pins) + RSS (25 most-recent), fetched in
  //    parallel and merged. Together these give the best unauthenticated
  //    coverage — Pinterest blocks everything beyond this without a login.
  const [pidgetsResults, rssResults] = await Promise.all([
    fetchPinterestBoardViaPidgets(cleanUrl),
    fetchPinterestBoardViaRss(cleanUrl),
  ]);
  if (pidgetsResults.length > 0 || rssResults.length > 0) {
    const seen = new Set<string>();
    const merged: PinterestPinData[] = [];
    for (const pin of [...pidgetsResults, ...rssResults]) {
      // Dedup by pin URL when available, else by image filename
      const key = pin.pinUrl ?? pin.imageUrl.split("/").pop() ?? pin.imageUrl;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(pin);
    }
    console.log(
      `[pinterest] widgets+RSS merge: ${merged.length} unique pins (pidgets=${pidgetsResults.length}, rss=${rssResults.length})`,
    );
    return merged.slice(0, limit);
  }

  // 3. HTML regex scraping — no pin URLs, very few pins
  try {
    const res = await safeFetch(cleanUrl, {
      headers: FETCH_HEADERS,
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return [];
    const html = await res.text();

    const matches = [
      ...html.matchAll(/https:\/\/i\.pinimg\.com\/[^"'\s\\]+\.(?:jpg|jpeg|png|webp)/gi),
    ];
    const unique = [...new Set(matches.map((m) => m[0]))];
    const preferLarger = unique.filter(
      (u) => u.includes("/736x/") || u.includes("/originals/") || u.includes("/474x/"),
    );
    const chosen = (preferLarger.length >= 4 ? preferLarger : unique).slice(0, limit);
    console.log(`[pinterest] HTML scrape fallback: ${chosen.length} pins`);
    return chosen.map((imageUrl) => ({ imageUrl, pinUrl: null }));
  } catch {
    return [];
  }
}

// ── Pinterest API v5 (OAuth) ───────────────────────────────────────────────────

/**
 * Fetch all pins from a Pinterest board using the official Pinterest API v5.
 * Requires a valid OAuth access token with `boards:read` and `pins:read` scopes.
 *
 * Uses the numeric board ID extracted from the board page, then paginates
 * `GET /v5/boards/{boardId}/pins` until all pins are fetched or `limit` is reached.
 *
 * Returns an empty array if the board ID cannot be extracted or if the API returns
 * an error (caller should fall back to unauthenticated methods).
 */
export async function fetchPinterestBoardImagesWithToken(
  url: string,
  accessToken: string,
  limit = 600,
): Promise<PinterestPinData[]> {
  if (!isSafeExternalUrl(url)) return [];

  const cleanUrl = (() => {
    try {
      const u = new URL(url);
      u.searchParams.delete("invite_code");
      u.searchParams.delete("sender");
      return u.toString();
    } catch {
      return url;
    }
  })();

  // Extract the numeric board ID from the board page HTML
  const meta = await extractPinterestBoardMeta(cleanUrl);
  if (!meta) {
    console.log("[pinterest-v5] could not extract board meta from page, skipping");
    return [];
  }

  const { boardId, pinCount } = meta;
  console.log(
    `[pinterest-v5] starting OAuth import: boardId=${boardId} pinCount=${pinCount} limit=${limit}`,
  );

  const results: PinterestPinData[] = [];
  let bookmark: string | undefined;

  while (results.length < limit) {
    const apiUrl = new URL(`https://api.pinterest.com/v5/boards/${boardId}/pins`);
    apiUrl.searchParams.set("page_size", "100");
    if (bookmark) apiUrl.searchParams.set("bookmark", bookmark);

    let page: { items?: unknown[]; bookmark?: string | null } | undefined;
    try {
      const res = await fetch(apiUrl.toString(), {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(15_000),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        console.warn(
          `[pinterest-v5] API returned ${res.status}: ${body.slice(0, 200)}`,
        );
        break;
      }

      page = (await res.json()) as typeof page;
    } catch (err) {
      console.warn("[pinterest-v5] fetch error:", err);
      break;
    }

    const items = Array.isArray(page?.items) ? page.items : [];
    for (const item of items) {
      if (results.length >= limit) break;
      const pin = item as Record<string, unknown>;
      const pinId = typeof pin.id === "string" ? pin.id : null;
      const media = pin.media as Record<string, unknown> | undefined;
      // Pinterest API v5 media.images: { "1200x": {width,height,url}, "600x": {...}, ... }
      const images = media?.images as Record<string, { url?: string }> | undefined;
      const imageUrl =
        images?.["1200x"]?.url ??
        images?.["736x"]?.url ??
        images?.["600x"]?.url ??
        images?.["400x300"]?.url ??
        null;
      if (!imageUrl || !imageUrl.startsWith("https://")) continue;
      const pinUrl = pinId ? `https://www.pinterest.com/pin/${pinId}/` : null;
      results.push({ imageUrl, pinUrl });
    }

    console.log(
      `[pinterest-v5] page: ${items.length} pins (total collected ${results.length})`,
    );

    const nextBookmark = page?.bookmark;
    if (!nextBookmark || items.length === 0) break;
    bookmark = nextBookmark;
  }

  console.log(
    `[pinterest-v5] done: ${results.length} pins fetched (board reported ${pinCount})`,
  );
  return results;
}

// ── Image health checking ──────────────────────────────────────────────────────

/**
 * Patterns that indicate a placeholder / logo / generic image rather than
 * user content.  Any URL matching one of these is considered "known-bad".
 *
 * Matches (case-insensitive):
 *   • Instagram / Facebook CDN logo / gradient assets
 *   • Generic "profile picture" / avatar static assets
 *   • Very short path segments that are typically icon sprites
 */
const KNOWN_BAD_PATTERNS: RegExp[] = [
  // Instagram / cdninstagram static assets (logos, gradients, default avatars)
  /cdninstagram\.com\/.*\/(static|logo|gradient|default|profile_pic)/i,
  /instagram\.com\/static\//i,
  /scontent.*\.fbcdn\.net\/.*\/[st]\d+x\d+\/.*\.(jpg|png)/i, // small FB thumbnails
  // Generic placeholder images served by various platforms
  /\/placeholder[_-]?(image|img|photo|thumb)?\./i,
  /\/no[_-]?(image|img|photo|thumb)[_-]?available/i,
  /\/default[_-]?(image|img|photo|avatar|thumb)\./i,
  /\/missing[_-]?(image|img|photo)\./i,
];

/**
 * Returns true when the URL matches a known pattern for placeholder or
 * generic images that are not user-specific content.
 */
export function isKnownBadImageUrl(url: string): boolean {
  return KNOWN_BAD_PATTERNS.some((re) => re.test(url));
}

/** Minimum byte size we accept as a real image (anything smaller is likely a placeholder). */
const MIN_IMAGE_BYTES = 5 * 1024; // 5 KB

/**
 * Checks whether an image URL points to a real, content-bearing image.
 * Returns `{ ok: true }` when valid, or `{ ok: false, reason }` when bad.
 *
 * Checks performed:
 *  1. Known-bad URL pattern match
 *  2. HEAD request: content-type must start with "image/"
 *  3. HEAD request: content-length (when present) must be >= MIN_IMAGE_BYTES
 *  4. If content-length is absent, fetches first ~8 KB to measure actual size
 */
export async function checkImageHealth(
  url: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!isSafeExternalUrl(url)) {
    return { ok: false, reason: "unsafe url" };
  }
  if (isKnownBadImageUrl(url)) {
    return { ok: false, reason: "known-bad pattern" };
  }

  try {
    // ── Step 1: HEAD request ──────────────────────────────────────────────────
    // Many CDNs (Pinterest, Instagram, etc.) serve HEAD fine.
    // If HEAD returns 405 (Method Not Allowed) or 403, fall through to GET —
    // those statuses do NOT mean the image is broken, just that HEAD is blocked.
    let skipToGet = false;

    const headRes = await safeFetch(url, {
      method: "HEAD",
      headers: { ...FETCH_HEADERS, Accept: "image/*" },
      signal: AbortSignal.timeout(8_000),
    });

    if (headRes.ok) {
      const ct = headRes.headers.get("content-type") ?? "";
      // A non-image content-type from a successful HEAD is a definitive signal
      if (!ct.startsWith("image/") && !ct.includes("octet-stream") && ct !== "") {
        return { ok: false, reason: `non-image content-type: ${ct}` };
      }

      const cl = headRes.headers.get("content-length");
      if (cl !== null) {
        const bytes = parseInt(cl, 10);
        if (!isNaN(bytes) && bytes < MIN_IMAGE_BYTES) {
          return { ok: false, reason: `too small: ${bytes} bytes` };
        }
        // content-length looks good — trust it without a GET
        return { ok: true };
      }
      // HEAD OK but no content-length — fall through to GET for size check
    } else if (headRes.status === 405 || headRes.status === 403 || headRes.status === 401) {
      // HEAD not allowed or access gated; fall through to GET before giving up
      skipToGet = true;
    } else {
      // 4xx/5xx that isn't a HEAD-blocking response → treat as broken
      return { ok: false, reason: `HTTP ${headRes.status}` };
    }

    // ── Step 2: GET range request (body check) ────────────────────────────────
    // Used when: HEAD had no content-length, or HEAD was blocked (405/403/401).
    void skipToGet; // variable used implicitly via fall-through logic above
    const getRes = await safeFetch(url, {
      headers: { ...FETCH_HEADERS, Accept: "image/*", Range: "bytes=0-8191" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!getRes.ok && getRes.status !== 206) {
      return { ok: false, reason: `GET failed: HTTP ${getRes.status}` };
    }

    // Verify content-type from GET if HEAD was blocked
    const getCt = getRes.headers.get("content-type") ?? "";
    if (getCt && !getCt.startsWith("image/") && !getCt.includes("octet-stream")) {
      return { ok: false, reason: `non-image content-type (GET): ${getCt}` };
    }

    const buf = await getRes.arrayBuffer();
    if (buf.byteLength < MIN_IMAGE_BYTES) {
      return { ok: false, reason: `too small: ${buf.byteLength} bytes` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: `fetch error: ${(err as Error).message}` };
  }
}

/** Download an image URL and return base64 + content type */
export async function fetchImageAsBase64(
  imageUrl: string,
): Promise<{ base64: string; contentType: string } | null> {
  if (!isSafeExternalUrl(imageUrl)) return null;
  try {
    const res = await safeFetch(imageUrl, {
      headers: { ...FETCH_HEADERS, Accept: "image/*" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") ?? "image/jpeg";
    const arrayBuffer = await res.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    return { base64, contentType };
  } catch {
    return null;
  }
}

/** Resolve the primary image for a URL based on its detected type */
export async function resolvePrimaryImage(
  url: string,
  type: InspirationSourceType,
): Promise<string | null> {
  switch (type) {
    case "tiktok": {
      const thumb = await fetchTikTokThumbnail(url);
      return thumb ?? fetchOgImage(url);
    }
    case "instagram": {
      const thumb = await fetchInstagramThumbnail(url);
      return thumb ?? fetchOgImage(url);
    }
    case "pinterest_pin":
    case "shopping":
    default:
      return fetchOgImage(url);
  }
}
