import { GoogleHealthApiError } from "./errors";

/**
 * Google-facing OAuth: exchanges the long-lived refresh token (obtained once
 * via scripts/google-oauth-setup.ts) for short-lived access tokens. Unrelated
 * to lib/auth.ts / lib/oauth.ts, which authenticate Claude to this server.
 *
 * The access token is cached at module scope only (a warm Vercel instance),
 * never persisted; a cold start just refreshes again.
 */

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

/** The only scopes this server uses. Both are read-only; keep it that way. */
export const GOOGLE_HEALTH_SCOPES = [
  "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
  "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
] as const;

/** Refresh this long before Google's stated expiry, to avoid racing it. */
const EXPIRY_MARGIN_MS = 60_000;

interface CachedToken {
  accessToken: string;
  expiresAt: number;
}

let cachedToken: CachedToken | undefined;
let refreshPromise: Promise<CachedToken> | undefined;

function readCredentials() {
  const clientId = process.env.GOOGLE_HEALTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_HEALTH_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_HEALTH_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new GoogleHealthApiError(
      "GOOGLE_HEALTH_CLIENT_ID, GOOGLE_HEALTH_CLIENT_SECRET and GOOGLE_HEALTH_REFRESH_TOKEN must be set (see README's \"Setup\")."
    );
  }
  return { clientId, clientSecret, refreshToken };
}

function describeTokenFailure(status: number, body: Record<string, unknown>): string {
  if (body.error === "invalid_grant") {
    return (
      "Google rejected the refresh token (invalid_grant): it has expired or been revoked. " +
      "Re-run `npm run google:oauth-setup` and update GOOGLE_HEALTH_REFRESH_TOKEN. " +
      'If this happens every 7 days, the Google OAuth app is still in "Testing" — see the README.'
    );
  }
  const code = typeof body.error === "string" ? body.error : "unknown error";
  return `Google token refresh failed: ${code} (HTTP ${status})`;
}

async function refreshAccessToken(): Promise<CachedToken> {
  const { clientId, clientSecret, refreshToken } = readCredentials();
  let res: Response;
  try {
    res = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
      }).toString(),
      cache: "no-store",
    });
  } catch (err) {
    throw new GoogleHealthApiError(
      `Network error refreshing the Google access token: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const body = ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (!res.ok) {
    throw new GoogleHealthApiError(describeTokenFailure(res.status, body), {
      httpStatus: res.status,
    });
  }
  if (typeof body.access_token !== "string" || typeof body.expires_in !== "number") {
    throw new GoogleHealthApiError("Google's token response was missing access_token/expires_in.");
  }
  return {
    accessToken: body.access_token,
    expiresAt: Date.now() + body.expires_in * 1000 - EXPIRY_MARGIN_MS,
  };
}

/** Returns a valid access token. Concurrent callers share one refresh. */
export async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt) return cachedToken.accessToken;

  refreshPromise ??= refreshAccessToken().finally(() => {
    refreshPromise = undefined;
  });
  cachedToken = await refreshPromise;
  return cachedToken.accessToken;
}

/**
 * Forgets `rejected` after the API returned 401 for it. Compares first, so a
 * slow failing request can't throw away a newer token another one fetched.
 */
export function dropAccessToken(rejected: string): void {
  if (cachedToken?.accessToken === rejected) cachedToken = undefined;
}

/** Test-only: clears the module-level token cache. */
export function _resetGoogleAuthForTests(): void {
  cachedToken = undefined;
  refreshPromise = undefined;
}
