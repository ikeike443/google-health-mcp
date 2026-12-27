import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubCredentials } from "../../test/fixtures/googleHealth";
import { _resetGoogleAuthForTests, dropAccessToken, getAccessToken, GOOGLE_TOKEN_URL } from "./auth";

const fetchMock = vi.fn();
const ok = (accessToken: string) => Response.json({ access_token: accessToken, expires_in: 3600 });

beforeEach(() => {
  _resetGoogleAuthForTests();
  stubCredentials();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("getAccessToken", () => {
  it("exchanges the refresh token", async () => {
    fetchMock.mockResolvedValueOnce(ok("a"));
    expect(await getAccessToken()).toBe("a");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(GOOGLE_TOKEN_URL);
    expect(init.cache).toBe("no-store");
    expect(Object.fromEntries(new URLSearchParams(init.body))).toEqual({
      grant_type: "refresh_token",
      client_id: "test-client-id",
      client_secret: "test-client-secret",
      refresh_token: "test-refresh-token",
    });
  });

  it("reuses the token until shortly before it expires", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(ok("a")).mockResolvedValueOnce(ok("b"));
    await getAccessToken();
    vi.advanceTimersByTime(3_500_000);
    expect(await getAccessToken()).toBe("a");
    vi.advanceTimersByTime(50_000); // inside the 60s margin
    expect(await getAccessToken()).toBe("b");
  });

  it("shares one refresh between concurrent callers", async () => {
    fetchMock.mockResolvedValueOnce(ok("a"));
    expect(await Promise.all([getAccessToken(), getAccessToken()])).toEqual(["a", "a"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("explains an expired refresh token, and recovers on the next call", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ error: "invalid_grant" }, { status: 400 }))
      .mockResolvedValueOnce(ok("a"));
    await expect(getAccessToken()).rejects.toThrow(/google:oauth-setup.*7 days/);
    expect(await getAccessToken()).toBe("a");
  });

  it("never puts a credential in an error message", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "invalid_client" }, { status: 401 }));
    const err = await getAccessToken().catch((e: Error) => e);
    expect(String(err)).toContain("invalid_client");
    expect(String(err)).not.toMatch(/test-client-secret|test-refresh-token/);
  });

  it("handles a non-JSON failure and a malformed success", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 502 }));
    await expect(getAccessToken()).rejects.toThrow("HTTP 502");
    fetchMock.mockResolvedValueOnce(Response.json({}));
    await expect(getAccessToken()).rejects.toThrow("missing access_token");
  });

  it("fails without calling Google when configuration is missing", async () => {
    vi.stubEnv("GOOGLE_HEALTH_REFRESH_TOKEN", "");
    await expect(getAccessToken()).rejects.toThrow("GOOGLE_HEALTH_REFRESH_TOKEN must be set");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("dropAccessToken", () => {
  it("only drops the token that was rejected", async () => {
    fetchMock.mockResolvedValueOnce(ok("a")).mockResolvedValueOnce(ok("b"));
    await getAccessToken();
    dropAccessToken("some-older-token");
    expect(await getAccessToken()).toBe("a");
    dropAccessToken("a");
    expect(await getAccessToken()).toBe("b");
  });
});
