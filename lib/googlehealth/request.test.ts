import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { stubCredentials, stubGoogle } from "../../test/fixtures/googleHealth";
import { _resetGoogleAuthForTests } from "./auth";
import { googleHealthRequest } from "./request";

const Schema = z.object({ value: z.number() });
const OK = { body: { value: 1 } };
const failure = (status: number, code = "SOME_STATUS", message = "Google says no") => ({
  status,
  body: { error: { code: status, status: code, message } },
});
const call = () => googleHealthRequest({ path: "users/me/x" }, Schema);

beforeEach(() => {
  _resetGoogleAuthForTests();
  stubCredentials();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("googleHealthRequest", () => {
  it("sends a GET with the token, omitting undefined query values", async () => {
    const calls = stubGoogle(OK);
    await googleHealthRequest({ path: "users/me/x:verb", query: { a: "1 2", b: undefined } }, Schema);
    expect(calls[0]).toMatchObject({
      method: "GET",
      token: "Bearer token-1",
      cache: "no-store",
      body: undefined,
    });
    expect(calls[0].url.href).toBe("https://health.googleapis.com/v4/users/me/x:verb?a=1+2");
  });

  it("sends a POST when there is a body", async () => {
    const calls = stubGoogle(OK);
    await googleHealthRequest({ path: "users/me/x", body: { q: 1 } }, Schema);
    expect(calls[0]).toMatchObject({ method: "POST", cache: "no-store", body: { q: 1 } });
  });

  it("refreshes the token and retries once on 401", async () => {
    const calls = stubGoogle(failure(401), OK);
    expect(await call()).toEqual({ value: 1 });
    expect(calls.map((c) => c.token)).toEqual(["Bearer token-1", "Bearer token-2"]);
  });

  it.each([429, 503])("retries once on %i, keeping the token", async (status) => {
    const calls = stubGoogle(failure(status), OK);
    expect(await call()).toEqual({ value: 1 });
    expect(calls.map((c) => c.token)).toEqual(["Bearer token-1", "Bearer token-1"]);
  });

  it.each([401, 429])("gives up after one retry on %i", async (status) => {
    const calls = stubGoogle(failure(status), failure(status));
    await expect(call()).rejects.toMatchObject({ httpStatus: status });
    expect(calls).toHaveLength(2);
  });

  it("surfaces Google's message without retrying other errors", async () => {
    const calls = stubGoogle(failure(400, "INVALID_ARGUMENT", "bad filter"));
    await expect(call()).rejects.toThrow("HTTP 400 INVALID_ARGUMENT: bad filter");
    expect(calls).toHaveLength(1);
  });

  it("redacts the numeric Health user id from Google's message", async () => {
    const message = "No access to users/1234567890/dataTypes/sleep or users/1234567890/profile";
    stubGoogle(failure(403, "PERMISSION_DENIED", message));
    await expect(call()).rejects.toThrow(
      "PERMISSION_DENIED: No access to users/me/dataTypes/sleep or users/me/profile"
    );
  });

  it("adds a setup hint on 403", async () => {
    stubGoogle(failure(403, "PERMISSION_DENIED"));
    await expect(call()).rejects.toThrow(/both scopes were granted/);
  });

  it("reports an unexpected response shape", async () => {
    stubGoogle({ body: { value: "nope" } });
    await expect(call()).rejects.toThrow("Unexpected Google Health API response shape");
  });
});
