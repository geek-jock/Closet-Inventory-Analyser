/**
 * Repair-images safety tests.
 *
 * Verifies that:
 *  1. "upload" source type rows are excluded from the repair scan
 *  2. Local object-storage paths (no http scheme) are excluded from the repair scan
 *  3. isKnownBadImageUrl correctly identifies known-bad patterns
 *
 * All logic here mirrors the constants/filters in:
 *   artifacts/api-server/src/routes/inspiration.ts  (EXTERNAL_SOURCE_TYPES filter)
 *   artifacts/api-server/src/lib/urlExtraction.ts   (isKnownBadImageUrl patterns)
 *
 * Run:  node artifacts/api-server/src/lib/__tests__/repairImages.test.mjs
 */

let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ ${label}`);
    failed++;
  }
}

// ── Mirror of EXTERNAL_SOURCE_TYPES from inspiration.ts ───────────────────────
const EXTERNAL_SOURCE_TYPES = new Set([
  "pinterest_pin",
  "pinterest_board",
  "instagram",
  "tiktok",
  "shopping",
]);

/**
 * The same eligibility check used in repairInspirationImages().
 * A row is eligible for repair iff its sourceType is an external type AND
 * its imageUrl starts with http(s).
 */
function isEligibleForRepair(row) {
  return (
    EXTERNAL_SOURCE_TYPES.has(row.sourceType) &&
    (row.imageUrl.startsWith("http://") || row.imageUrl.startsWith("https://"))
  );
}

// ── Mirror of KNOWN_BAD_PATTERNS from urlExtraction.ts ────────────────────────
const KNOWN_BAD_PATTERNS = [
  /cdninstagram\.com\/.*\/(static|logo|gradient|default|profile_pic)/i,
  /instagram\.com\/static\//i,
  /scontent.*\.fbcdn\.net\/.*\/[st]\d+x\d+\/.*\.(jpg|png)/i,
  /\/placeholder[_-]?(image|img|photo|thumb)?\./i,
  /\/no[_-]?(image|img|photo|thumb)[_-]?available/i,
  /\/default[_-]?(image|img|photo|avatar|thumb)\./i,
  /\/missing[_-]?(image|img|photo)\./i,
];

function isKnownBadImageUrl(url) {
  return KNOWN_BAD_PATTERNS.some((re) => re.test(url));
}

// ── Section 1: upload rows must never be eligible for repair ──────────────────
console.log("\nSection 1: Upload / local rows are excluded from repair scan");

const uploadRows = [
  {
    sourceType: "upload",
    imageUrl: "abc123/image.jpg",           // plain object-storage key
    label: "upload row with bare storage key",
  },
  {
    sourceType: "upload",
    imageUrl: "users/xyz/wardrobe/abc.jpg",  // path-style storage key
    label: "upload row with path-style storage key",
  },
  {
    sourceType: "upload",
    imageUrl: "https://example.com/img.jpg", // hypothetical: http url but still upload type
    label: "upload row with https imageUrl (still excluded by sourceType)",
  },
];

for (const row of uploadRows) {
  assert(!isEligibleForRepair(row), `Not eligible: ${row.label}`);
}

// ── Section 2: non-http imageUrls are excluded regardless of sourceType ────────
console.log("\nSection 2: Non-http image URLs are excluded from repair scan");

const localUrlRows = [
  {
    sourceType: "pinterest_pin",
    imageUrl: "abc123defgh/image.jpg",
    label: "pinterest_pin with bare storage key",
  },
  {
    sourceType: "instagram",
    imageUrl: "user/folder/image.png",
    label: "instagram with path-only storage key",
  },
  {
    sourceType: "shopping",
    imageUrl: "",
    label: "empty imageUrl",
  },
];

for (const row of localUrlRows) {
  assert(!isEligibleForRepair(row), `Not eligible: ${row.label}`);
}

// ── Section 3: external URL rows ARE eligible for repair ──────────────────────
console.log("\nSection 3: External URL rows are eligible for repair scan");

const externalRows = [
  {
    sourceType: "pinterest_pin",
    imageUrl: "https://i.pinimg.com/736x/ab/cd/ef/abcdef.jpg",
    label: "pinterest_pin with pinimg URL",
  },
  {
    sourceType: "pinterest_board",
    imageUrl: "https://i.pinimg.com/originals/11/22/33/112233.jpg",
    label: "pinterest_board with pinimg URL",
  },
  {
    sourceType: "instagram",
    imageUrl: "https://cdninstagram.com/v/photo.jpg",
    label: "instagram with cdninstagram URL",
  },
  {
    sourceType: "tiktok",
    imageUrl: "https://p16-sign.tiktokcdn.com/img/thumb.jpg",
    label: "tiktok with cdn URL",
  },
  {
    sourceType: "shopping",
    imageUrl: "https://images.asos.com/product/img.jpg",
    label: "shopping with product image URL",
  },
];

for (const row of externalRows) {
  assert(isEligibleForRepair(row), `Eligible: ${row.label}`);
}

// ── Section 4: isKnownBadImageUrl patterns ────────────────────────────────────
console.log("\nSection 4: isKnownBadImageUrl detects known-bad URLs");

const knownBad = [
  "https://cdninstagram.com/v/static/logo.png",
  "https://cdninstagram.com/v/gradient/bg.jpg",
  "https://cdninstagram.com/v/default/profile_pic.jpg",
  "https://instagram.com/static/images/something.jpg",
  "https://example.com/images/placeholder.jpg",
  "https://example.com/assets/no-image-available.png",
  "https://example.com/img/default-avatar.jpg",
  "https://example.com/img/missing-photo.jpg",
];

for (const url of knownBad) {
  assert(isKnownBadImageUrl(url), `Known-bad: ${url}`);
}

console.log("\nSection 5: isKnownBadImageUrl passes valid image URLs");

const validUrls = [
  "https://i.pinimg.com/736x/ab/cd/ef/abcdef.jpg",
  "https://images.asos.com/product/1234/photo_1.jpg",
  "https://cdn.tiktok.com/cover/thumb.webp",
  "https://scontent-lax3-1.cdninstagram.com/v/t51.2885-19/456789.jpg",  // user photo (not small thumbnail)
];

for (const url of validUrls) {
  // These should NOT be flagged as known-bad
  assert(!isKnownBadImageUrl(url), `Not known-bad: ${url}`);
}

// ── Section 6: repair outcome logic — previously-broken rows with healthy URLs ─
console.log("\nSection 6: Previously-flagged rows with healthy URLs are cleared, not re-flagged");

/**
 * Simulate the core repair decision logic from repairInspirationImages()
 * without hitting the database.
 */
function simulateRepairOutcome(row, healthOk) {
  if (healthOk) {
    return row.imageBroken ? "clear" : "skip";
  }
  return "flag_or_repair";
}

assert(
  simulateRepairOutcome({ imageBroken: true }, true) === "clear",
  "Previously-broken row + healthy URL → flag should be cleared",
);
assert(
  simulateRepairOutcome({ imageBroken: false }, true) === "skip",
  "Healthy row + healthy URL → no DB write needed",
);
assert(
  simulateRepairOutcome({ imageBroken: false }, false) === "flag_or_repair",
  "Healthy URL turns bad → attempt repair then flag",
);
assert(
  simulateRepairOutcome({ imageBroken: true }, false) === "flag_or_repair",
  "Already-broken + still-bad URL → attempt repair then flag",
);

// ── Summary ───────────────────────────────────────────────────────────────────
console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
