/**
 * SSRF guard smoke tests — exercises isSafeExternalUrl via a compiled copy
 * of the logic so we can run it with plain node (no TS compilation needed).
 *
 * Run:  node artifacts/api-server/src/lib/__tests__/urlSsrfGuard.test.mjs
 */

// ── Inline the guard logic (mirrors urlExtraction.ts exactly) ─────────────────

function isBlockedIPv4(a, b, c, d) {
  if ([a, b, c, d].some((x) => x < 0 || x > 255 || !Number.isInteger(x))) return true;
  if (a === 127) return true;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  if (a === 0) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isBlockedDecimalIPv4Parts(parts) {
  const nums = parts.map((p) => parseInt(p, 10));
  if (nums.some((n) => isNaN(n) || n < 0)) return true;
  let a, b, c, d;
  if (nums.length === 4) {
    [a, b, c, d] = nums;
  } else if (nums.length === 3) {
    [a, b] = nums;
    c = (nums[2] >> 8) & 0xff;
    d = nums[2] & 0xff;
  } else if (nums.length === 2) {
    a = nums[0];
    b = (nums[1] >> 16) & 0xff;
    c = (nums[1] >> 8) & 0xff;
    d = nums[1] & 0xff;
  } else {
    const n = nums[0] >>> 0;
    a = (n >> 24) & 0xff;
    b = (n >> 16) & 0xff;
    c = (n >> 8) & 0xff;
    d = n & 0xff;
  }
  return isBlockedIPv4(a, b, c, d);
}

function isBlockedIPv6(bare) {
  const lc = bare.toLowerCase();
  if (lc === "::1") return true;
  if (lc === "::" || lc === "0:0:0:0:0:0:0:0") return true;

  const mappedDotted = lc.match(/^::(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mappedDotted) return isBlockedDecimalIPv4Parts(mappedDotted[1].split("."));

  const mappedHex = lc.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isBlockedIPv4((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
  }

  // IPv4-compatible (no ffff prefix) — WHATWG normalises ::127.0.0.1 → ::7f00:1
  const compatHex = lc.match(/^::([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (compatHex) {
    const hi = parseInt(compatHex[1], 16);
    const lo = parseInt(compatHex[2], 16);
    return isBlockedIPv4((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
  }

  if (/^fe[89ab]/i.test(lc)) return true;
  if (/^f[cd]/i.test(lc)) return true;
  if (/^0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0{0,4}:0*1$/.test(lc)) return true;
  return false;
}

function isSafeExternalUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  if (host === "localhost") return false;
  if (host.startsWith("[") && host.endsWith("]")) return !isBlockedIPv6(host.slice(1, -1));
  if (/^0x[0-9a-f]+$/i.test(host)) {
    const n = parseInt(host, 16);
    if (isNaN(n)) return false;
    return !isBlockedIPv4((n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
  }
  if (/^0\d/.test(host)) return false;
  if (/^[\d.]+$/.test(host)) return !isBlockedDecimalIPv4Parts(host.split("."));
  if (host.includes(":")) return !isBlockedIPv6(host);
  return true;
}

// ── Test runner ───────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

function expect(label, url, expectedSafe) {
  const got = isSafeExternalUrl(url);
  if (got === expectedSafe) {
    console.log(`  ✓  ${label}`);
    passed++;
  } else {
    console.error(`  ✗  ${label}`);
    console.error(`     url=${url}  expected=${expectedSafe}  got=${got}`);
    failed++;
  }
}

console.log("\n── BLOCKED (should return false) ──────────────────────────────");

// Loopback
expect("localhost", "http://localhost/", false);
expect("127.0.0.1 loopback", "http://127.0.0.1/", false);
expect("127.0.0.2", "http://127.0.0.2/path", false);
expect("0.0.0.0", "http://0.0.0.0/", false);

// Short IPv4
expect("short IPv4: 127.1 (== 127.0.0.1)", "http://127.1/", false);
expect("short IPv4: 10.1 (== 10.0.0.1)", "http://10.1/", false);
expect("short IPv4: 192.168.1 (== 192.168.0.1)", "http://192.168.1/", false);

// Single decimal (32-bit)
expect("32-bit decimal 2130706433 (== 127.0.0.1)", "http://2130706433/", false);

// Hex IPv4
expect("hex 0x7f000001 (== 127.0.0.1)", "http://0x7f000001/", false);
expect("hex 0x0a000001 (== 10.0.0.1)", "http://0x0a000001/", false);
expect("hex 0xc0a80101 (== 192.168.1.1)", "http://0xc0a80101/", false);

// Octal prefix
expect("octal 0177.0.0.1", "http://0177.0.0.1/", false);

// IPv6 loopback
expect("IPv6 [::1]", "http://[::1]/", false);
expect("IPv6 [::] unspecified", "http://[::]/", false);

// IPv6-mapped IPv4 — the core bypass vector
expect("IPv6-mapped loopback [::ffff:127.0.0.1]", "http://[::ffff:127.0.0.1]/", false);
expect("IPv6-mapped 10.x [::ffff:10.0.0.1]", "http://[::ffff:10.0.0.1]/", false);
expect("IPv6-mapped 192.168.x [::ffff:192.168.1.1]", "http://[::ffff:192.168.1.1]/", false);
expect("IPv6-mapped hex-pair loopback [::ffff:7f00:1]", "http://[::ffff:7f00:1]/", false);
expect("IPv6-mapped hex-pair 10.x [::ffff:0a00:0001]", "http://[::ffff:0a00:0001]/", false);
expect("IPv6 compatible [::127.0.0.1]", "http://[::127.0.0.1]/", false);

// RFC-1918 / link-local
expect("10.0.0.1", "http://10.0.0.1/", false);
expect("172.16.0.1", "http://172.16.0.1/", false);
expect("172.31.255.255", "http://172.31.255.255/", false);
expect("192.168.0.1", "http://192.168.0.1/", false);
expect("169.254.169.254 metadata", "http://169.254.169.254/latest/meta-data/", false);

// IPv6 link-local / ULA
expect("IPv6 link-local [fe80::1]", "http://[fe80::1]/", false);
expect("IPv6 ULA [fc00::1]", "http://[fc00::1]/", false);
expect("IPv6 ULA [fd12::1]", "http://[fd12::1]/", false);

// Scheme guards
expect("ftp scheme", "ftp://example.com/", false);
expect("file scheme", "file:///etc/passwd", false);
expect("gopher scheme", "gopher://example.com/", false);
expect("invalid URL", "not-a-url", false);

console.log("\n── ALLOWED (should return true) ───────────────────────────────");

expect("public IPv4 8.8.8.8", "https://8.8.8.8/", true);
expect("public IPv4 1.1.1.1", "https://1.1.1.1/", true);
expect("93.184.216.34 (example.com)", "https://93.184.216.34/", true);
expect("example.com https", "https://example.com/path?q=1", true);
expect("i.pinimg.com", "https://i.pinimg.com/736x/foo.jpg", true);
expect("api.tiktok.com", "https://www.tiktok.com/oembed?url=x", true);
expect("172.15.255.255 (just outside RFC-1918)", "http://172.15.255.255/", true);
expect("172.32.0.1 (just outside RFC-1918)", "http://172.32.0.1/", true);
expect("public IPv6 [2001:4860:4860::8888]", "https://[2001:4860:4860::8888]/", true);
expect("shopping site https asos.com", "https://www.asos.com/product/1", true);

// ── Redirect SSRF mock tests ──────────────────────────────────────────────────
// Simulate the safeFetch redirect loop by mocking globalThis.fetch.

const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

async function safeFetch(url, options = {}) {
  let currentUrl = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isSafeExternalUrl(currentUrl)) {
      throw new Error(`SSRF guard: blocked destination "${currentUrl}"`);
    }
    const resp = await globalThis.fetch(currentUrl, { ...options, redirect: "manual" });
    if (!REDIRECT_STATUSES.has(resp.status)) return resp;
    const location = resp.headers.get("location");
    if (!location) return resp;
    currentUrl = new URL(location, currentUrl).toString();
  }
  throw new Error(`SSRF guard: too many redirects (>${MAX_REDIRECTS})`);
}

function makeMockFetch(hops) {
  // hops: [{status, location?}] — last hop should be non-redirect
  let call = 0;
  return async (_url, _opts) => {
    const hop = hops[Math.min(call++, hops.length - 1)];
    const headers = new Map();
    if (hop.location) headers.set("location", hop.location);
    return {
      status: hop.status,
      ok: hop.status >= 200 && hop.status < 300,
      headers: { get: (k) => headers.get(k.toLowerCase()) ?? null },
    };
  };
}

async function expectRedirect(label, hops, shouldThrow) {
  const original = globalThis.fetch;
  globalThis.fetch = makeMockFetch(hops);
  try {
    await safeFetch("https://example.com/");
    if (shouldThrow) {
      console.error(`  ✗  ${label} — expected throw but did not`);
      failed++;
    } else {
      console.log(`  ✓  ${label}`);
      passed++;
    }
  } catch (err) {
    if (shouldThrow) {
      console.log(`  ✓  ${label} (threw: ${err.message.split("\n")[0]})`);
      passed++;
    } else {
      console.error(`  ✗  ${label} — threw unexpectedly: ${err.message}`);
      failed++;
    }
  } finally {
    globalThis.fetch = original;
  }
}

console.log("\n── REDIRECT SSRF mock tests ────────────────────────────────");

await expectRedirect(
  "allowed → allowed (passes through)",
  [
    { status: 301, location: "https://cdn.example.com/img.jpg" },
    { status: 200 },
  ],
  false,
);

await expectRedirect(
  "allowed → 127.0.0.1 (loopback redirect blocked)",
  [
    { status: 301, location: "http://127.0.0.1/secret" },
    { status: 200 },
  ],
  true,
);

await expectRedirect(
  "allowed → 192.168.1.1 (RFC-1918 redirect blocked)",
  [
    { status: 302, location: "http://192.168.1.1/admin" },
    { status: 200 },
  ],
  true,
);

await expectRedirect(
  "allowed → 169.254.169.254 (metadata service redirect blocked)",
  [
    { status: 301, location: "http://169.254.169.254/latest/meta-data/" },
    { status: 200 },
  ],
  true,
);

await expectRedirect(
  "allowed → [::ffff:127.0.0.1] (IPv6-mapped loopback redirect blocked)",
  [
    { status: 301, location: "http://[::ffff:127.0.0.1]/secret" },
    { status: 200 },
  ],
  true,
);

await expectRedirect(
  "redirect chain exceeding limit (blocked)",
  Array(MAX_REDIRECTS + 2).fill({ status: 301, location: "https://example.com/" }),
  true,
);

await expectRedirect(
  "301 with no Location (returned as-is, not thrown)",
  [{ status: 301 }],
  false,
);

console.log(`\n${"─".repeat(55)}`);
if (failed === 0) {
  console.log(`✓ All ${passed} tests passed.\n`);
} else {
  console.error(`✗ ${failed} test(s) FAILED (${passed} passed).\n`);
  process.exit(1);
}
