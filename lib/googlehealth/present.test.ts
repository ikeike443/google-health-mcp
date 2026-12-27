import { describe, expect, it } from "vitest";
import { MAIN_SLEEP } from "@/test/fixtures/googleHealth";
import { toSleepSummary } from "./present";
import type { SleepRecord } from "./types";

type Sleep = SleepRecord["sleep"];

const summarize = (sleep: Partial<Sleep>) =>
  toSleepSummary({ sleep: { interval: MAIN_SLEEP.interval, ...sleep } } as SleepRecord);

describe("isMainSleep and isNap", () => {
  it.each([
    ["fills a missing nap flag on a main sleep", { mainSleep: true }, true, false],
    ["fills a missing main flag on a nap", { nap: true }, false, true],
    ["keeps both when Google says both", { mainSleep: true, nap: true }, true, true],
    ["does not infer true from false", { mainSleep: false }, false, null],
    ["does not infer true from false (nap)", { nap: false }, null, false],
    ["leaves both unknown when neither is sent", { processed: true }, null, null],
    ["leaves both unknown without metadata", undefined, null, null],
  ])("%s", (_name, metadata, isMainSleep, isNap) => {
    expect(summarize({ metadata })).toMatchObject({ isMainSleep, isNap });
  });
});

describe("minutesByStage", () => {
  const stagesSummary = [
    { type: "LIGHT", minutes: 200 },
    { type: "REM", minutes: 50 },
  ];
  const partial = { LIGHT: 200, REM: 50 };
  const processed = { processed: true };

  it("fills left-out stages with 0 once a STAGES sleep is processed", () => {
    expect(
      summarize({ type: "STAGES", metadata: processed, summary: { stagesSummary } }).minutesByStage
    ).toEqual({ DEEP: 0, LIGHT: 200, REM: 50, AWAKE: 0 });
  });

  it("keeps a stage that was sent without minutes unknown", () => {
    expect(
      summarize({
        type: "STAGES",
        metadata: processed,
        summary: { stagesSummary: [...stagesSummary, { type: "DEEP" }] },
      }).minutesByStage
    ).toEqual({ DEEP: null, LIGHT: 200, REM: 50, AWAKE: 0 });
  });

  it.each([
    ["still processing", { type: "STAGES", metadata: { processed: false } }],
    ["not known to be processed", { type: "STAGES", metadata: {} }],
    ["CLASSIC", { type: "CLASSIC", metadata: processed }],
    ["of unknown type", { metadata: processed }],
  ])("fills nothing for sleep that is %s", (_name, sleep) => {
    expect(summarize({ ...sleep, summary: { stagesSummary } }).minutesByStage).toEqual(partial);
  });

  it("fills nothing when there is no stage breakdown at all", () => {
    expect(summarize({ type: "STAGES", metadata: processed }).minutesByStage).toEqual({});
    expect(
      summarize({ type: "STAGES", metadata: processed, summary: { stagesSummary: [] } })
        .minutesByStage
    ).toEqual({});
  });
});
