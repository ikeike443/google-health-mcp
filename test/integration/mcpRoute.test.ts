import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../../app/api/mcp/route";
import { _resetGoogleAuthForTests } from "../../lib/googlehealth/auth";
import {
  MAIN_SLEEP,
  NAP,
  sleepName,
  stepsDay,
  stubCredentials,
  stubGoogle,
} from "../fixtures/googleHealth";

/** The real route handler and client code, with only fetch mocked. */

/** The numeric id sleepName() embeds, which must never reach tool output. */
const HEALTH_USER_ID = "1234567890";

const AUTH_HEADER = { authorization: "Bearer test-bearer-token" };

async function callMcp(body: unknown, headers: Record<string, string> = AUTH_HEADER) {
  const res = await POST(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers,
      },
      body: JSON.stringify(body),
    })
  );
  const dataLine = (await res.text()).split("\n").find((l) => l.startsWith("data: "));
  return { status: res.status, json: dataLine ? JSON.parse(dataLine.slice(6)) : null };
}

const listTools = (headers?: Record<string, string>) =>
  callMcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, headers);

async function callTool(name: string, args: Record<string, unknown> = {}) {
  const { json } = await callMcp({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  });
  const text: string = json.result?.content[0].text ?? json.error.message;
  const isError = Boolean(json.error ?? json.result.isError);
  return { isError, text, data: isError ? undefined : JSON.parse(text) };
}

beforeEach(() => {
  _resetGoogleAuthForTests();
  stubCredentials();
  vi.stubEnv("MCP_BEARER_TOKEN", "test-bearer-token");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("auth", () => {
  it("rejects a missing or wrong bearer token and accepts the right one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await listTools({})).status).toBe(401);
    expect((await listTools({ authorization: "Bearer wrong" })).status).toBe(401);
    expect((await listTools()).status).toBe(200);
  });
});

describe("tools/list", () => {
  it("lists exactly the four tools, all marked read-only", async () => {
    const { tools } = (await listTools()).json.result;
    expect(tools.map((t: { name: string }) => t.name).sort()).toEqual([
      "get_daily_steps",
      "get_latest_sleep",
      "get_sleep_session",
      "list_sleep_sessions",
    ]);
    for (const tool of tools) expect(tool.annotations.readOnlyHint, tool.name).toBe(true);
  });
});

describe("list_sleep_sessions", () => {
  it("returns summaries, using null for what Google left out", async () => {
    stubGoogle({
      body: {
        dataPoints: [
          { dataPointName: sleepName("nap-1"), sleep: NAP },
          { dataPointName: sleepName("main-1"), sleep: MAIN_SLEEP },
        ],
        nextPageToken: "next",
      },
    });
    const { data, text } = await callTool("list_sleep_sessions", { fromDate: "2026-01-01" });
    expect(data).toEqual({
      sessions: [
        {
          sessionId: "nap-1",
          type: null,
          date: "2026-01-02",
          startTime: "2026-01-02T14:00:00+09:00",
          endTime: "2026-01-02T14:40:00+09:00",
          isMainSleep: false,
          isNap: true,
          minutesAsleep: null,
          minutesAwake: null,
          minutesInSleepPeriod: null,
          minutesByStage: {},
          processed: null,
        },
        {
          sessionId: "main-1",
          type: "STAGES",
          date: "2026-01-02",
          startTime: "2026-01-01T23:30:00+09:00",
          endTime: "2026-01-02T06:30:00+09:00",
          isMainSleep: true,
          isNap: false,
          minutesAsleep: 390,
          minutesAwake: 30,
          minutesInSleepPeriod: 420,
          minutesByStage: { LIGHT: 240, DEEP: 90, REM: 60, AWAKE: 30 },
          processed: true,
        },
      ],
      nextCursor: "next",
    });
    expect(text).not.toContain(HEALTH_USER_ID);
  });

  it.each([
    [{ fromDate: "2026/01/01" }, /YYYY-MM-DD/],
    [{ toDate: "2026-02-30" }, /not a real calendar date/],
    [{ limit: 26 }, /25/],
    [{ fromDate: "2026-01-02", toDate: "2026-01-01" }, /must not be after/],
  ])("rejects %j without calling Google", async (args, message) => {
    const calls = stubGoogle();
    const { isError, text } = await callTool("list_sleep_sessions", args);
    expect(isError).toBe(true);
    expect(text).toMatch(message);
    expect(calls).toHaveLength(0);
  });

  it("returns a Google failure as a tool error", async () => {
    stubGoogle({
      status: 400,
      body: { error: { status: "INVALID_ARGUMENT", message: "bad page token" } },
    });
    const { isError, text } = await callTool("list_sleep_sessions", { cursor: "stale" });
    expect(isError).toBe(true);
    expect(text).toContain("bad page token");
  });
});

describe("get_latest_sleep", () => {
  it("returns the main sleep with its stage timeline", async () => {
    stubGoogle({ body: { dataPoints: [{ dataPointName: sleepName("main-1"), sleep: MAIN_SLEEP }] } });
    const { data, text } = await callTool("get_latest_sleep");
    expect(text).not.toContain(HEALTH_USER_ID);
    // Reconciled records carry no device; a null here would read as "Google doesn't know".
    expect(data).not.toHaveProperty("source");
    expect(data).toMatchObject({
      found: true,
      sessionId: "main-1",
      type: "STAGES",
      minutesToFallAsleep: 0,
      stagesStatus: "SUCCEEDED",
      outOfBedSegments: [
        { startTime: "2026-01-02T06:00:00+09:00", endTime: "2026-01-02T06:05:00+09:00" },
      ],
    });
    expect(data.stages).toHaveLength(4);
    expect(data.stages[1]).toEqual({
      type: "DEEP",
      startTime: "2026-01-02T03:30:00+09:00",
      endTime: "2026-01-02T05:00:00+09:00",
    });
  });

  it("returns found: false with no data", async () => {
    stubGoogle({ body: {} });
    expect((await callTool("get_latest_sleep")).data).toEqual({ found: false });
  });
});

describe("get_sleep_session", () => {
  it("returns the session with its source device", async () => {
    const dataSource = { platform: "FITBIT", device: { displayName: "Test Tracker" } };
    stubGoogle({ body: { name: sleepName("main-1"), dataSource, sleep: MAIN_SLEEP } });
    const { data, text } = await callTool("get_sleep_session", { sessionId: "main-1" });
    expect(data).toMatchObject({ found: true, sessionId: "main-1", source: dataSource });
    expect(text).not.toContain(HEALTH_USER_ID);
  });

  it("returns null, never 0 or false, for what Google left out", async () => {
    const stagesSummary = [{ type: "ASLEEP" }, { minutes: "5" }];
    const sleep = { interval: NAP.interval, type: "CLASSIC", summary: { stagesSummary } };
    stubGoogle({ body: { name: sleepName("sparse-1"), sleep } });
    const { data } = await callTool("get_sleep_session", { sessionId: "sparse-1" });
    expect(data).toEqual({
      found: true,
      sessionId: "sparse-1",
      type: "CLASSIC",
      date: "2026-01-02",
      startTime: "2026-01-02T14:00:00+09:00",
      endTime: "2026-01-02T14:40:00+09:00",
      isMainSleep: null,
      isNap: null,
      minutesAsleep: null,
      minutesAwake: null,
      minutesInSleepPeriod: null,
      minutesByStage: { ASLEEP: null, UNKNOWN: 5 },
      processed: null,
      minutesToFallAsleep: null,
      minutesAfterWakeUp: null,
      stagesSummary: [{ type: "ASLEEP" }, { minutes: 5 }],
      stages: [],
      shortAwakenings: [],
      outOfBedSegments: [],
      manuallyEdited: null,
      stagesStatus: null,
      source: null,
    });
  });

  it("returns found: false for an unknown id", async () => {
    stubGoogle({ status: 404, body: { error: { status: "NOT_FOUND" } } });
    expect((await callTool("get_sleep_session", { sessionId: "gone" })).data).toEqual({
      found: false,
    });
  });

  it.each(["..", "a/b", "../../steps", ""])("rejects the id %j", async (sessionId) => {
    const calls = stubGoogle();
    expect((await callTool("get_sleep_session", { sessionId })).isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe("get_daily_steps", () => {
  it("returns daily totals", async () => {
    stubGoogle({ body: { rollupDataPoints: [stepsDay(1, "8123")] } });
    const { data } = await callTool("get_daily_steps", {
      fromDate: "2026-01-01",
      toDate: "2026-01-01",
    });
    expect(data).toEqual({ days: [{ date: "2026-01-01", steps: 8123 }] });
  });

  it("requires both dates and at most 90 days", async () => {
    const calls = stubGoogle();
    expect((await callTool("get_daily_steps", { fromDate: "2026-01-01" })).isError).toBe(true);
    const tooLong = await callTool("get_daily_steps", {
      fromDate: "2026-01-01",
      toDate: "2026-12-31",
    });
    expect(tooLong.text).toContain("maximum is 90");
    expect(calls).toHaveLength(0);
  });
});
