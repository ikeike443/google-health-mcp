import { vi } from "vitest";

/**
 * Synthetic Google Health API responses. Never paste real probe output here.
 * Like Google, they leave out a mainSleep or nap flag that is false.
 */

const JST = "32400s";
const span = (startTime: string, endTime: string) => ({
  startTime,
  startUtcOffset: JST,
  endTime,
  endUtcOffset: JST,
});

/** Main sleep, 2026-01-01 23:30 → 2026-01-02 06:30 JST. */
export const MAIN_SLEEP = {
  interval: {
    ...span("2026-01-01T14:30:00Z", "2026-01-01T21:30:00Z"),
    civilStartTime: { date: { year: 2026, month: 1, day: 1 }, time: { hours: 23, minutes: 30 } },
    civilEndTime: { date: { year: 2026, month: 1, day: 2 }, time: { hours: 6, minutes: 30 } },
  },
  type: "STAGES",
  stages: [
    { ...span("2026-01-01T14:30:00Z", "2026-01-01T18:30:00Z"), type: "LIGHT" },
    { ...span("2026-01-01T18:30:00Z", "2026-01-01T20:00:00Z"), type: "DEEP" },
    { ...span("2026-01-01T20:00:00Z", "2026-01-01T21:00:00Z"), type: "REM" },
    { ...span("2026-01-01T21:00:00Z", "2026-01-01T21:30:00Z"), type: "AWAKE" },
  ],
  shortAwakenings: [{ ...span("2026-01-01T16:00:00Z", "2026-01-01T16:01:00Z"), type: "AWAKE" }],
  outOfBedSegments: [span("2026-01-01T21:00:00Z", "2026-01-01T21:05:00Z")],
  summary: {
    minutesAsleep: "390",
    minutesAwake: "30",
    minutesInSleepPeriod: "420",
    minutesToFallAsleep: "0",
    minutesAfterWakeUp: "2",
    stagesSummary: [
      { type: "LIGHT", minutes: "240", count: "1" },
      { type: "DEEP", minutes: "90", count: "1" },
      { type: "REM", minutes: "60", count: "1" },
      { type: "AWAKE", minutes: "30", count: "1" },
    ],
  },
  metadata: {
    mainSleep: true,
    processed: true,
    manuallyEdited: false,
    stagesStatus: "SUCCEEDED",
  },
};

/** Nap later the same day, with only the fields Google marks as required plus metadata. */
export const NAP = {
  interval: span("2026-01-02T05:00:00Z", "2026-01-02T05:40:00Z"),
  metadata: { nap: true },
};

export const sleepName = (id: string) => `users/1234567890/dataTypes/sleep/dataPoints/${id}`;

export const stepsDay = (day: number, countSum?: string) => ({
  civilStartTime: { date: { year: 2026, month: 1, day } },
  civilEndTime: { date: { year: 2026, month: 1, day: day + 1 } },
  steps: { countSum },
});

export interface StubResponse {
  status?: number;
  body: unknown;
}

/**
 * Stubs global fetch: Google's token endpoint always succeeds (token-1,
 * token-2, …) and Health API calls consume `responses` in order. Returns the
 * recorded Health API requests.
 */
export function stubGoogle(...responses: StubResponse[]) {
  const calls: {
    url: URL;
    method: string;
    token: string | null;
    cache?: RequestCache;
    body: unknown;
  }[] = [];
  let tokens = 0;
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    if (url.host === "oauth2.googleapis.com") {
      return Response.json({ access_token: `token-${++tokens}`, expires_in: 3600 });
    }
    calls.push({
      url,
      method: init.method ?? "GET",
      token: new Headers(init.headers).get("authorization"),
      cache: init.cache,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    const next = responses.shift();
    if (!next) throw new Error(`Unexpected request: ${url}`);
    return Response.json(next.body, { status: next.status ?? 200 });
  });
  return calls;
}

export function stubCredentials() {
  vi.stubEnv("GOOGLE_HEALTH_CLIENT_ID", "test-client-id");
  vi.stubEnv("GOOGLE_HEALTH_CLIENT_SECRET", "test-client-secret");
  vi.stubEnv("GOOGLE_HEALTH_REFRESH_TOKEN", "test-refresh-token");
}
