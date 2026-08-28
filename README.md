# Closet IQ

An AI stylist for your actual closet — catalog what you own, then get outfit recommendations built from it instead of generic style advice.

## What it does

- Add wardrobe items by photo; AI extracts attributes (category, color, etc.) straight from the image
- Generate and refine full outfits from your cataloged pieces, or swap in one piece to see what else pairs with it
- Import a Pinterest board for style inspiration, then match pieces from those images against your own wardrobe — with manual category correction and image-crop tools for messy imports
- Rate outfit suggestions; feedback feeds back into future recommendations
- Running style profile built from usage, plus saved outfits and wardrobe search

## Stack

- pnpm monorepo, TypeScript, Node 24
- API: Express 5, PostgreSQL + Drizzle ORM, Zod validation
- Contract-first API: OpenAPI spec → Orval-generated client hooks
- AI: OpenAI-backed image attribute extraction, outfit generation, and inspiration-image analysis
- Object storage for wardrobe/inspiration photos · Web: React + Vite

## Status

Personal project, built and iterated on Replit. A working prototype exploring AI-assisted wardrobe cataloging and recommendation — not in production.
