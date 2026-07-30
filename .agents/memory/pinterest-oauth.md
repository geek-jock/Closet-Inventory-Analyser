---
name: Pinterest OAuth token flow
description: Notes on Pinterest API v5 OAuth integration for board imports
---

The Pinterest OAuth flow for board imports uses:
- Authorization URL: https://www.pinterest.com/oauth/ with scopes boards:read,pins:read,user_accounts:read
- Token endpoint: https://api.pinterest.com/v5/oauth/token (Basic auth with client_id:secret)
- Board pins: https://api.pinterest.com/v5/boards/{boardId}/pins?page_size=100 (paginated via bookmark)
- board_id is the numeric ID extracted from the page HTML via extractPinterestBoardMeta()

**Why:** Pinterest requires exact redirect URIs pre-registered in the app settings at developers.pinterest.com. The callback URL is constructed dynamically from request Host header so it works across dev/prod domains.

**How to apply:** When setting up a Pinterest app, register both the dev domain (e.g. https://abc123.replit.dev/api/pinterest-auth/callback) and the prod domain. The secrets PINTEREST_CLIENT_ID and PINTEREST_CLIENT_SECRET must be set as Replit Secrets.
