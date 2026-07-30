import { db } from "@workspace/db";
import {
  usersTable,
  wardrobeItemsTable,
  savedOutfitsTable,
  userPreferencesTable,
  recommendationHistoryTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";

const SEED_USER_ID = process.env.SEED_USER_ID ?? "user_dev_seed_001";

async function main() {
  console.warn(
    "⚠️  WARNING: This seed script writes test data to the database pointed to by DATABASE_URL.",
  );
  console.log(`\nSeeding with user ID: ${SEED_USER_ID}\n`);

  // ── 1. Wipe existing seed data (reverse dependency order) ──────────────────
  await db
    .delete(recommendationHistoryTable)
    .where(eq(recommendationHistoryTable.userId, SEED_USER_ID));
  await db
    .delete(savedOutfitsTable)
    .where(eq(savedOutfitsTable.userId, SEED_USER_ID));
  await db
    .delete(userPreferencesTable)
    .where(eq(userPreferencesTable.userId, SEED_USER_ID));
  await db
    .delete(wardrobeItemsTable)
    .where(eq(wardrobeItemsTable.userId, SEED_USER_ID));
  await db.delete(usersTable).where(eq(usersTable.id, SEED_USER_ID));
  console.log("✓ Wiped existing seed rows");

  // ── 2. Insert user ──────────────────────────────────────────────────────────
  await db.insert(usersTable).values({
    id: SEED_USER_ID,
    email: "seed-dev@closetiq.test",
    firstName: "Dev",
    lastName: "Seed",
  });
  console.log("✓ Inserted user");

  // ── 3. Insert ~15 wardrobe items ────────────────────────────────────────────
  const wardrobePayload = [
    // Tops
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=White+T-Shirt",
      category: "top",
      colors: ["white"],
      silhouette: "relaxed",
      sleeveLength: "short",
      neckline: "crew",
      material: "cotton",
      seasons: ["spring", "summer"],
      warmthLevel: 1,
      styleDescriptors: ["casual", "basic", "versatile"],
    },
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Blue+Button-Down",
      category: "top",
      colors: ["blue"],
      silhouette: "slim",
      sleeveLength: "long",
      neckline: "collared",
      material: "cotton",
      seasons: ["spring", "fall"],
      warmthLevel: 2,
      styleDescriptors: ["smart-casual", "classic", "preppy"],
    },
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Navy+Blazer",
      category: "top",
      colors: ["navy"],
      silhouette: "tailored",
      sleeveLength: "long",
      neckline: "collared",
      material: "wool-blend",
      seasons: ["fall", "winter", "spring"],
      warmthLevel: 3,
      styleDescriptors: ["formal", "classic", "polished"],
    },
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Grey+Sweater",
      category: "top",
      colors: ["grey"],
      silhouette: "relaxed",
      sleeveLength: "long",
      neckline: "crew",
      material: "merino-wool",
      seasons: ["fall", "winter"],
      warmthLevel: 4,
      styleDescriptors: ["casual", "cozy", "minimalist"],
    },
    // Bottoms
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Dark+Jeans",
      category: "bottom",
      colors: ["dark-blue"],
      silhouette: "slim",
      material: "denim",
      seasons: ["spring", "fall", "winter"],
      warmthLevel: 2,
      styleDescriptors: ["casual", "versatile", "classic"],
    },
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Khaki+Chinos",
      category: "bottom",
      colors: ["khaki"],
      silhouette: "slim",
      material: "cotton-twill",
      seasons: ["spring", "summer", "fall"],
      warmthLevel: 2,
      styleDescriptors: ["smart-casual", "preppy", "versatile"],
    },
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Olive+Shorts",
      category: "bottom",
      colors: ["olive"],
      silhouette: "relaxed",
      material: "cotton",
      seasons: ["summer"],
      warmthLevel: 1,
      styleDescriptors: ["casual", "sporty", "relaxed"],
    },
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Black+Midi+Skirt",
      category: "bottom",
      colors: ["black"],
      silhouette: "flared",
      material: "satin",
      seasons: ["spring", "summer", "fall"],
      warmthLevel: 1,
      styleDescriptors: ["elegant", "feminine", "classic"],
    },
    // Shoes
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=White+Sneakers",
      category: "shoes",
      colors: ["white"],
      material: "leather",
      seasons: ["spring", "summer", "fall"],
      warmthLevel: 1,
      styleDescriptors: ["casual", "minimalist", "clean"],
    },
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Brown+Chelsea+Boots",
      category: "shoes",
      colors: ["brown"],
      material: "leather",
      seasons: ["fall", "winter"],
      warmthLevel: 3,
      styleDescriptors: ["classic", "smart-casual", "versatile"],
    },
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Tan+Loafers",
      category: "shoes",
      colors: ["tan"],
      material: "suede",
      seasons: ["spring", "summer", "fall"],
      warmthLevel: 1,
      styleDescriptors: ["preppy", "smart-casual", "polished"],
    },
    // Outerwear
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Beige+Trench+Coat",
      category: "outerwear",
      colors: ["beige"],
      silhouette: "belted",
      sleeveLength: "long",
      material: "cotton-gabardine",
      seasons: ["spring", "fall"],
      warmthLevel: 3,
      styleDescriptors: ["classic", "elegant", "timeless"],
    },
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Black+Puffer",
      category: "outerwear",
      colors: ["black"],
      silhouette: "oversized",
      sleeveLength: "long",
      material: "nylon",
      seasons: ["winter"],
      warmthLevel: 5,
      styleDescriptors: ["casual", "sporty", "warm"],
    },
    // Accessories
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Camel+Scarf",
      category: "accessory",
      colors: ["camel"],
      material: "cashmere",
      seasons: ["fall", "winter"],
      warmthLevel: 3,
      styleDescriptors: ["classic", "cozy", "luxe"],
    },
    {
      userId: SEED_USER_ID,
      imageUrl: "https://placehold.co/400x500?text=Black+Belt",
      category: "accessory",
      colors: ["black"],
      material: "leather",
      seasons: ["spring", "summer", "fall", "winter"],
      warmthLevel: 1,
      styleDescriptors: ["classic", "versatile", "minimal"],
    },
  ];

  const insertedItems = await db
    .insert(wardrobeItemsTable)
    .values(wardrobePayload)
    .returning({ id: wardrobeItemsTable.id, category: wardrobeItemsTable.category });
  console.log(`✓ Inserted ${insertedItems.length} wardrobe items`);

  // Helper: find IDs by category
  const byCategory = (cat: string) =>
    insertedItems.filter((i) => i.category === cat).map((i) => i.id);

  const topIds = byCategory("top");
  const bottomIds = byCategory("bottom");
  const shoeIds = byCategory("shoes");
  const outerwearIds = byCategory("outerwear");
  const accessoryIds = byCategory("accessory");

  // ── 4. Insert user preferences ─────────────────────────────────────────────
  await db
    .insert(userPreferencesTable)
    .values({
      userId: SEED_USER_ID,
      stylePersonality: ["classic", "smart-casual"],
      occasions: ["office", "weekend", "dinner"],
      preferredColors: ["navy", "white", "grey", "camel"],
      avoidColors: ["neon", "orange"],
      fitNotes: "Prefer slim-fit trousers and relaxed tops.",
    })
    .onConflictDoUpdate({
      target: userPreferencesTable.userId,
      set: {
        stylePersonality: ["classic", "smart-casual"],
        occasions: ["office", "weekend", "dinner"],
        preferredColors: ["navy", "white", "grey", "camel"],
        avoidColors: ["neon", "orange"],
        fitNotes: "Prefer slim-fit trousers and relaxed tops.",
      },
    });
  console.log("✓ Upserted user preferences");

  // ── 5. Insert 3 saved outfits ───────────────────────────────────────────────
  const outfitsPayload = [
    {
      userId: SEED_USER_ID,
      name: "Smart Casual Friday",
      occasion: "office-casual",
      items: [
        { wardrobeItemId: topIds[1]!, role: "top" }, // blue button-down
        { wardrobeItemId: bottomIds[1]!, role: "bottom" }, // khaki chinos
        { wardrobeItemId: shoeIds[2]!, role: "shoes" }, // tan loafers
      ],
    },
    {
      userId: SEED_USER_ID,
      name: "Weekend Stroll",
      occasion: "casual",
      items: [
        { wardrobeItemId: topIds[0]!, role: "top" }, // white tee
        { wardrobeItemId: bottomIds[0]!, role: "bottom" }, // dark jeans
        { wardrobeItemId: shoeIds[0]!, role: "shoes" }, // white sneakers
        { wardrobeItemId: accessoryIds[1]!, role: "accessory" }, // black belt
      ],
    },
    {
      userId: SEED_USER_ID,
      name: "Winter Work Look",
      occasion: "office",
      items: [
        { wardrobeItemId: topIds[2]!, role: "top" }, // navy blazer
        { wardrobeItemId: bottomIds[0]!, role: "bottom" }, // dark jeans
        { wardrobeItemId: shoeIds[1]!, role: "shoes" }, // brown chelsea boots
        { wardrobeItemId: outerwearIds[0]!, role: "outerwear" }, // trench coat
        { wardrobeItemId: accessoryIds[0]!, role: "accessory" }, // camel scarf
      ],
    },
  ];

  const insertedOutfits = await db
    .insert(savedOutfitsTable)
    .values(outfitsPayload)
    .returning({ id: savedOutfitsTable.id });
  console.log(`✓ Inserted ${insertedOutfits.length} saved outfits`);

  // ── 6. Insert 2 recommendation history rows ─────────────────────────────────
  await db.insert(recommendationHistoryTable).values([
    {
      userId: SEED_USER_ID,
      context: "Casual Friday at the office",
      extractedContext: {
        occasion: "office-casual",
        activity: "working",
        dresscode: "smart-casual",
        vibe: "relaxed but put-together",
      },
      suggestions: [
        { wardrobeItemIds: [topIds[1], bottomIds[1], shoeIds[2]] },
        { wardrobeItemIds: [topIds[0], bottomIds[0], shoeIds[0]] },
      ],
    },
    {
      userId: SEED_USER_ID,
      context: "Dinner with friends on a cold autumn evening",
      extractedContext: {
        occasion: "dinner",
        weather: "cold",
        activity: "socializing",
        vibe: "stylish and warm",
        comfort: "medium",
      },
      suggestions: [
        {
          wardrobeItemIds: [
            topIds[2],
            bottomIds[0],
            shoeIds[1],
            outerwearIds[0],
          ],
        },
      ],
    },
  ]);
  console.log("✓ Inserted 2 recommendation history entries");

  // ── Summary ─────────────────────────────────────────────────────────────────
  console.log(`
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Seed complete for user: ${SEED_USER_ID}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  users                   : 1
  wardrobe_items          : ${insertedItems.length}
  user_preferences        : 1
  saved_outfits           : ${insertedOutfits.length}
  recommendation_history  : 2
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`);

  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
