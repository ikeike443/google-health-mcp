import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAIN_SLEEP,
  NAP,
  sleepName,
  stubCredentials,
  stubGoogle,
} from "../../test/fixtures/googleHealth";
import { _resetGoogleAuthForTests } from "./auth";
import { getLatestSleep, getSleepById, listSleep } from "./sleep";

const NAP_POINT = { dataPointName: sleepName("nap-1"), sleep: NAP };
const MAIN_POINT = { dataPointName: sleepName("main-1"), sleep: MAIN_SLEEP };

beforeEach(() => {
  _resetGoogleAuthForTests();
  stubCredentials();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("listSleep", () => {
  it("filters on wake-up date, with toDate inclusive", async () => {
    const calls = stubGoogle({ body: { dataPoints: [MAIN_POINT], nextPageToken: "next" } });
    const result = await listSleep({
      fromDate: "2026-01-01",
      toDate: "2026-01-31",
      limit: 10,
      cursor: "cur",
    });

    expect(calls[0].url.pathname).toBe("/v4/users/me/dataTypes/sleep/dataPoints:reconcile");
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({
      filter:
        'sleep.interval.civil_end_time >= "2026-01-01" AND sleep.interval.civil_end_time < "2026-02-01"',
      pageSize: "10",
      pageToken: "cur",
    });
    expect(result.nextCursor).toBe("next");
    expect(result.records[0].name).toBe(sleepName("main-1"));
  });

  it("supports one-sided ranges", async () => {
    const calls = stubGoogle({ body: {} }, { body: {} });
    await listSleep({ fromDate: "2026-01-01" });
    await listSleep({ toDate: "2026-01-01" });
    expect(calls.map((c) => c.url.searchParams.get("filter"))).toEqual([
      'sleep.interval.civil_end_time >= "2026-01-01"',
      'sleep.interval.civil_end_time < "2026-01-02"',
    ]);
  });

  it("sends no filter by default and treats an empty response as no sessions", async () => {
    const calls = stubGoogle({ body: { nextPageToken: "" } });
    expect(await listSleep()).toEqual({ records: [], nextCursor: null });
    expect(calls[0].url.searchParams.has("filter")).toBe(false);
  });
});

describe("getLatestSleep", () => {
  it("prefers the main sleep over a more recent nap", async () => {
    const calls = stubGoogle({ body: { dataPoints: [NAP_POINT, MAIN_POINT] } });
    expect((await getLatestSleep())?.name).toBe(sleepName("main-1"));
    // A full page: with a smaller one, the nap could be all Google returns.
    expect(calls[0].url.searchParams.get("pageSize")).toBe("25");
  });

  it("picks the newest main sleep whatever order the page is in", async () => {
    const older = {
      dataPointName: sleepName("older"),
      sleep: {
        ...MAIN_SLEEP,
        interval: {
          ...MAIN_SLEEP.interval,
          startTime: "2025-12-31T14:30:00Z",
          endTime: "2025-12-31T21:30:00Z",
        },
      },
    };
    stubGoogle({ body: { dataPoints: [older, MAIN_POINT] } });
    expect((await getLatestSleep())?.name).toBe(sleepName("main-1"));
  });

  it("falls back to a nap, then to null", async () => {
    stubGoogle({ body: { dataPoints: [NAP_POINT] } }, { body: {} });
    expect((await getLatestSleep())?.name).toBe(sleepName("nap-1"));
    expect(await getLatestSleep()).toBeNull();
  });
});

describe("getSleepById", () => {
  it("fetches one escaped id", async () => {
    const calls = stubGoogle({ body: { name: sleepName("a?b"), sleep: MAIN_SLEEP } });
    expect((await getSleepById("a?b"))?.sleep.type).toBe("STAGES");
    expect(calls[0].url.pathname).toBe("/v4/users/me/dataTypes/sleep/dataPoints/a%3Fb");
  });

  it("returns null on 404 but still throws other errors", async () => {
    stubGoogle({ status: 404, body: {} }, { status: 400, body: {} });
    expect(await getSleepById("gone")).toBeNull();
    await expect(getSleepById("bad")).rejects.toThrow("HTTP 400");
  });
});
