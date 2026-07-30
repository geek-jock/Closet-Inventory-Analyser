/**
 * Pinterest OAuth 2.0 routes.
 *
 * GET  /pinterest-auth/connect      — redirect to Pinterest authorization page
 * GET  /pinterest-auth/callback     — handle OAuth callback, exchange code, save token
 * GET  /pinterest-auth/status       — return connection status for current user
 * DELETE /pinterest-auth/disconnect — remove stored token
 */
import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import crypto from "node:crypto";
import { db, pinterestAccountsTable } from "@workspace/db";
import { requireAuth, getUserId } from "../lib/auth";

const router: IRouter = Router();

// ── In-memory OAuth state store (TTL: 10 minutes) ─────────────────────────────
interface PendingState {
  userId: string;
  expiresAt: number;
  /** Validated internal path, e.g. "/inspiration" */
  returnPath: string;
  /** Hash fragment from the original return URL, e.g. "#add" */
  returnHash: string;
}
const pendingStates = new Map<string, PendingState>();

/**
 * Validate that `path` is a safe internal relative path.
 * Allows any path that starts with "/" and does not contain a scheme or
 * authority component (i.e. no "//" after the leading slash, no protocol colon).
 * Returns the sanitized path, or the default "/" when invalid.
 */
function sanitizeReturnPath(raw: string | undefined): { path: string; hash: string } {
  const fallback = { path: "/inspiration", hash: "#add" };
  if (!raw) return fallback;
  try {
    // Must start with "/" to be a relative path
    if (!raw.startsWith("/")) return fallback;
    // Must not contain a scheme (e.g. http://) or double slash after the leading /
    if (/^\/\/|:\/\//.test(raw)) return fallback;
    // Split on first "#" to separate hash
    const hashIdx = raw.indexOf("#");
    const path = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
    const hash = hashIdx >= 0 ? raw.slice(hashIdx) : "";
    // Only allow path characters (letters, digits, /, -, _, .)
    if (!/^[/\w\-.]*$/.test(path)) return fallback;
    return { path: path || "/", hash };
  } catch {
    return fallback;
  }
}

function cleanExpiredStates() {
  const now = Date.now();
  for (const [k, v] of pendingStates) {
    if (v.expiresAt < now) pendingStates.delete(k);
  }
}

/** Derive the base URL used for the OAuth redirect_uri from the incoming request. */
function getBaseUrl(req: import("express").Request): string {
  const forwarded = req.get("x-forwarded-host");
  const host = forwarded || req.get("host") || "";
  const proto = req.get("x-forwarded-proto") || req.protocol || "https";
  return `${proto}://${host}`;
}

// ── GET /pinterest-auth/status ────────────────────────────────────────────────
router.get("/pinterest-auth/status", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  const [account] = await db
    .select({
      username: pinterestAccountsTable.username,
      pinterestUserId: pinterestAccountsTable.pinterestUserId,
      createdAt: pinterestAccountsTable.createdAt,
    })
    .from(pinterestAccountsTable)
    .where(eq(pinterestAccountsTable.userId, userId))
    .limit(1);

  if (!account) {
    res.json({ connected: false });
    return;
  }
  res.json({ connected: true, username: account.username, createdAt: account.createdAt });
});

// ── GET /pinterest-auth/connect ───────────────────────────────────────────────
router.get("/pinterest-auth/connect", requireAuth, async (req, res): Promise<void> => {
  const clientId = process.env.PINTEREST_CLIENT_ID;
  if (!clientId) {
    res.status(503).json({ error: "Pinterest OAuth is not configured on this server." });
    return;
  }

  const userId = getUserId(req);
  cleanExpiredStates();

  const { path: returnPath, hash: returnHash } = sanitizeReturnPath(
    req.query.returnPath as string | undefined,
  );

  const state = crypto.randomBytes(20).toString("hex");
  pendingStates.set(state, {
    userId,
    expiresAt: Date.now() + 10 * 60 * 1000,
    returnPath,
    returnHash,
  });

  const redirectUri = `${getBaseUrl(req)}/api/pinterest-auth/callback`;
  const authUrl = new URL("https://www.pinterest.com/oauth/");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "boards:read,pins:read,user_accounts:read");
  authUrl.searchParams.set("state", state);

  res.redirect(302, authUrl.toString());
});

// ── GET /pinterest-auth/callback ──────────────────────────────────────────────
router.get("/pinterest-auth/callback", async (req, res): Promise<void> => {
  const clientId = process.env.PINTEREST_CLIENT_ID;
  const clientSecret = process.env.PINTEREST_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    res.status(503).send("Pinterest OAuth is not configured.");
    return;
  }

  const { code, state, error: oauthError } = req.query as Record<string, string>;

  if (oauthError) {
    console.warn("[pinterest-auth] OAuth error:", oauthError);
    // Use a safe default when there is no pending state to recover returnPath/hash from
    res.redirect(302, "/inspiration?pinterest_error=access_denied#add");
    return;
  }

  if (!code || !state) {
    res.status(400).send("Missing code or state parameter.");
    return;
  }

  cleanExpiredStates();
  const pending = pendingStates.get(state);
  if (!pending || pending.expiresAt < Date.now()) {
    res.status(400).send("Invalid or expired OAuth state. Please try connecting again.");
    return;
  }
  pendingStates.delete(state);

  const { userId, returnPath, returnHash } = pending;

  /** Build a redirect URL that puts params in the query string before the hash.
   *  e.g. path="/inspiration" hash="#add" param="pinterest_connected=1"
   *  → "/inspiration?pinterest_connected=1#add"
   *  This ensures window.location.search captures the param and
   *  the hash tab resolves correctly.
   */
  const redirectTo = (param: string) => `${returnPath}?${param}${returnHash}`;

  // Exchange authorization code for tokens
  const redirectUri = `${getBaseUrl(req)}/api/pinterest-auth/callback`;
  let tokenData: {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    token_type?: string;
  };

  try {
    const tokenRes = await fetch("https://api.pinterest.com/v5/oauth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
      }).toString(),
      signal: AbortSignal.timeout(15_000),
    });

    if (!tokenRes.ok) {
      const body = await tokenRes.text().catch(() => "");
      console.error("[pinterest-auth] token exchange failed:", tokenRes.status, body);
      res.redirect(302, redirectTo("pinterest_error=token_exchange"));
      return;
    }

    tokenData = (await tokenRes.json()) as typeof tokenData;
  } catch (err) {
    console.error("[pinterest-auth] token exchange error:", err);
    res.redirect(302, redirectTo("pinterest_error=network"));
    return;
  }

  if (!tokenData.access_token) {
    res.redirect(302, redirectTo("pinterest_error=no_token"));
    return;
  }

  // Fetch Pinterest user info
  let pinterestUserId: string | undefined;
  let username: string | undefined;
  try {
    const userRes = await fetch("https://api.pinterest.com/v5/user_account", {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (userRes.ok) {
      const userData = (await userRes.json()) as { id?: string; username?: string };
      pinterestUserId = userData.id;
      username = userData.username;
    }
  } catch {
    // Non-critical — continue without user info
  }

  const expiresAt = tokenData.expires_in
    ? new Date(Date.now() + tokenData.expires_in * 1000)
    : null;

  // Upsert the account record
  await db
    .insert(pinterestAccountsTable)
    .values({
      userId,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token ?? null,
      expiresAt: expiresAt ?? undefined,
      pinterestUserId: pinterestUserId ?? null,
      username: username ?? null,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: pinterestAccountsTable.userId,
      set: {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token ?? null,
        expiresAt: expiresAt ?? undefined,
        pinterestUserId: pinterestUserId ?? null,
        username: username ?? null,
        updatedAt: new Date(),
      },
    });

  console.log(
    `[pinterest-auth] connected: userId=${userId} pinterestUser=${username ?? pinterestUserId}`,
  );
  res.redirect(302, redirectTo("pinterest_connected=1"));
});

// ── DELETE /pinterest-auth/disconnect ─────────────────────────────────────────
router.delete("/pinterest-auth/disconnect", requireAuth, async (req, res): Promise<void> => {
  const userId = getUserId(req);
  await db
    .delete(pinterestAccountsTable)
    .where(eq(pinterestAccountsTable.userId, userId));
  res.sendStatus(204);
});

export default router;
