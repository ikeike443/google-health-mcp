import { afterEach, describe, expect, it, vi } from "vitest";
import { GOOGLE_HEALTH_SCOPES, GOOGLE_TOKEN_URL } from "../../lib/googlehealth/auth";
import { buildConsentUrl, exchangeCode, readCallback } from "./googleConsent";

// Verifier/challenge pair from RFC 7636, Appendix B.
const PARAMS = {
  clientId: "client",
  redirectUri: "http://localhost:8787/callback",
  state: "state-1",
  codeVerifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
};
const SECRET = { ...PARAMS, clientSecret: "secret" };
const ALL_SCOPES = GOOGLE_HEALTH_SCOPES.join(" ");

afterEach(() => vi.unstubAllGlobals());

const stubToken = (body: unknown, status = 200) => {
  const fetchMock = vi.fn<typeof fetch>(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("buildConsentUrl", () => {
  it("asks for offline access to the read-only scopes, with PKCE", () => {
    const params = Object.fromEntries(new URL(buildConsentUrl(PARAMS)).searchParams);
    expect(params).toMatchObject({
      scope: ALL_SCOPES,
      state: "state-1",
      access_type: "offline",
      prompt: "consent",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
    });
  });
});

describe("readCallback", () => {
  const read = (query: string) =>
    readCallback(new URL(`http://localhost:8787/callback?${query}`), "state-1");

  it("returns the code", () => expect(read("state=state-1&code=c")).toBe("c"));
  it("rejects a wrong state, an error, and a missing code", () => {
    expect(() => read("state=other&code=c")).toThrow("state did not match");
    expect(() => read("state=state-1&error=access_denied")).toThrow("access_denied");
    expect(() => read("state=state-1")).toThrow("no authorization code");
  });
});

describe("exchangeCode", () => {
  it("exchanges the code, with the PKCE verifier, for the refresh token", async () => {
    const fetchMock = stubToken({ refresh_token: "r", scope: ALL_SCOPES });
    expect(await exchangeCode("c", SECRET)).toBe("r");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(GOOGLE_TOKEN_URL);
    expect(init?.method).toBe("POST");
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      grant_type: "authorization_code",
      code: "c",
      client_id: "client",
      client_secret: "secret",
      redirect_uri: PARAMS.redirectUri,
      code_verifier: PARAMS.codeVerifier,
    });
  });

  it("names a scope the user unticked", async () => {
    stubToken({ refresh_token: "r", scope: GOOGLE_HEALTH_SCOPES[0] });
    await expect(exchangeCode("c", SECRET)).rejects.toThrow(GOOGLE_HEALTH_SCOPES[1]);
  });

  it("reports a failed exchange and a missing refresh token", async () => {
    stubToken({ error: "invalid_grant", error_description: "Bad code" }, 400);
    await expect(exchangeCode("c", SECRET)).rejects.toThrow("invalid_grant Bad code");
    stubToken({ scope: ALL_SCOPES });
    await expect(exchangeCode("c", SECRET)).rejects.toThrow("did not return a refresh token");
  });
});
