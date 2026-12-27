import { createHash } from "node:crypto";
import { GOOGLE_HEALTH_SCOPES, GOOGLE_TOKEN_URL } from "../../lib/googlehealth/auth";

/** The parts of Google's authorization-code + PKCE flow used by google-oauth-setup.ts. */

export interface ConsentParams {
  clientId: string;
  redirectUri: string;
  state: string;
  codeVerifier: string;
}

export function buildConsentUrl(params: ConsentParams): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    scope: GOOGLE_HEALTH_SCOPES.join(" "),
    state: params.state,
    code_challenge: createHash("sha256").update(params.codeVerifier).digest("base64url"),
    code_challenge_method: "S256",
    // Both are needed for Google to reliably return a refresh token, including on a re-run.
    access_type: "offline",
    prompt: "consent",
  }).toString();
  return url.toString();
}

/** Extracts the code from Google's redirect, or throws saying why there isn't one. */
export function readCallback(url: URL, expectedState: string): string {
  if (url.searchParams.get("state") !== expectedState) {
    throw new Error("The redirect's state did not match — start again.");
  }
  const error = url.searchParams.get("error");
  if (error) throw new Error(`Google returned an error: ${error}`);
  const code = url.searchParams.get("code");
  if (!code) throw new Error("The redirect had no authorization code.");
  return code;
}

/** Exchanges the code for a refresh token, checking that every scope was granted. */
export async function exchangeCode(
  code: string,
  params: ConsentParams & { clientSecret: string }
): Promise<string> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
      code_verifier: params.codeVerifier,
    }).toString(),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, string | undefined>;
  if (!res.ok) {
    throw new Error(
      `Token exchange failed (HTTP ${res.status}): ${body.error ?? "unknown error"} ${body.error_description ?? ""}`.trim()
    );
  }

  // Google's consent screen lets each scope be unticked individually.
  const granted = (body.scope ?? "").split(" ");
  const missing = GOOGLE_HEALTH_SCOPES.filter((scope) => !granted.includes(scope));
  if (missing.length > 0) {
    throw new Error(`These permissions were not granted: ${missing.join(", ")}. Re-run and tick them all.`);
  }
  if (!body.refresh_token) throw new Error("Google did not return a refresh token.");
  return body.refresh_token;
}
