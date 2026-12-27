import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stepsDay, stubCredentials, stubGoogle } from "../../test/fixtures/googleHealth";
import { _resetGoogleAuthForTests } from "./auth";
import { getDailySteps } from "./steps";

beforeEach(() => {
  _resetGoogleAuthForTests();
  stubCredentials();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("getDailySteps", () => {
  it("requests a closed-open civil range and returns days oldest first", async () => {
    const calls = stubGoogle({ body: { rollupDataPoints: [stepsDay(2, "8000"), stepsDay(1, "0")] } });
    expect(await getDailySteps("2026-01-01", "2026-01-31")).toEqual([
      { date: "2026-01-01", steps: 0 },
      { date: "2026-01-02", steps: 8000 },
    ]);
    expect(calls[0].url.pathname).toBe("/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp");
    expect(calls[0]).toMatchObject({
      method: "POST",
      body: {
        range: {
          start: { date: { year: 2026, month: 1, day: 1 } },
          end: { date: { year: 2026, month: 2, day: 1 } },
        },
        windowSizeDays: 1,
      },
    });
  });

  it("reports a missing total as null, not zero", async () => {
    const { civilStartTime } = stepsDay(2);
    stubGoogle({ body: { rollupDataPoints: [stepsDay(1), { civilStartTime }] } });
    expect(await getDailySteps("2026-01-01", "2026-01-02")).toEqual([
      { date: "2026-01-01", steps: null },
      { date: "2026-01-02", steps: null },
    ]);
  });

  it("follows page tokens, keeping the rest of the request the same", async () => {
    const calls = stubGoogle(
      { body: { rollupDataPoints: [stepsDay(1, "1")], nextPageToken: "p2" } },
      { body: { rollupDataPoints: [stepsDay(2, "2")] } }
    );
    expect(await getDailySteps("2026-01-01", "2026-01-02")).toHaveLength(2);
    expect(calls[1].body).toEqual({ ...(calls[0].body as object), pageToken: "p2" });
  });

  it("stops if paging never ends", async () => {
    const calls = stubGoogle(...Array(10).fill({ body: { nextPageToken: "again" } }));
    await expect(getDailySteps("2026-01-01", "2026-01-02")).rejects.toThrow("did not finish");
    expect(calls).toHaveLength(5);
  });

  it("rejects bad ranges before calling Google", async () => {
    const calls = stubGoogle();
    await expect(getDailySteps("2026-01-02", "2026-01-01")).rejects.toThrow("must not be after");
    await expect(getDailySteps("2026-01-01", "2026-04-01")).rejects.toThrow("91 days");
    expect(calls).toHaveLength(0);
  });
});
