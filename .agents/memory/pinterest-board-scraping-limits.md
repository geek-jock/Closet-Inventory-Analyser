---
name: Pinterest board scraping limits
description: What works and what's blocked when importing Pinterest boards without authentication
---

# Pinterest board scraping limits (verified July 2026)

**The rule:** Unauthenticated Pinterest board access is capped at ~50-66 unique pins. Full-board import requires the official Pinterest API v5 with OAuth.

**Why (verified by live probing):**
- Internal `BoardFeedResource/get/` API returns **403 "Invalid Resource Request"** for server-side requests — even with browser headers, page cookies, and X-CSRFToken. Requires a real logged-in session.
- Public widgets API `widgets.pinterest.com/v3/pidgets/boards/<user>/<board>/pins/` works without auth but is **hard-capped at 50 pins**; ignores page_size/limit/page/offset params.
- Board RSS (`<board-url>.rss`) returns the **25 most recent** pins only.
- Board page HTML embeds board metadata (board_id, pin_count) in `<script id="__PWS_INITIAL_PROPS__">` under `initialReduxState.boards` — **the board_id is the dict KEY, not an `id` field inside the board object**. `__PWS_DATA__` does NOT contain board data.
- `pin.it` share links redirect through `api.pinterest.com/url_shortener/.../redirect/` and append `?invite_code=...&sender=...` — strip these params before fetching.

**How to apply:** Best unauthenticated strategy is pidgets (50) + RSS (25) merged and deduped by pin id (~66 unique on a 133-pin board). Show the real pin_count from page metadata for honest UI totals. Don't retry the internal XHR API expecting different results.
