import { fromCivilDate, toLocalIso } from "./date";
import type { SleepRecord, SleepSegment } from "./types";

/** Shapes Google Health records into what the MCP tools return. */

function toSegment(segment: SleepSegment) {
  return {
    startTime: toLocalIso(segment.startTime, segment.startUtcOffset),
    endTime: toLocalIso(segment.endTime, segment.endUtcOffset),
  };
}

const toTypedSegment = (s: SleepSegment & { type: string }) => ({ type: s.type, ...toSegment(s) });

/**
 * Google leaves out false, so when one of the two flags is true, a missing
 * other one is false. A value Google did send is never changed: by its own
 * definitions a session can be both. With neither true, missing stays unknown.
 */
function toSleepFlags(metadata: SleepRecord["sleep"]["metadata"]) {
  const { mainSleep, nap } = metadata ?? {};
  return {
    isMainSleep: mainSleep ?? (nap ? false : null),
    isNap: nap ?? (mainSleep ? false : null),
  };
}

const STAGES_TYPES = ["DEEP", "LIGHT", "REM", "AWAKE"];

/**
 * Google leaves out a stage the user never entered. That is a real 0 only once
 * processing has finished and there is a stage breakdown to be missing from.
 */
function toMinutesByStage({ type, summary, metadata }: SleepRecord["sleep"]) {
  const reported = summary?.stagesSummary ?? [];
  const isComplete = type === "STAGES" && metadata?.processed === true && reported.length > 0;
  return Object.fromEntries<number | null>([
    ...(isComplete ? STAGES_TYPES.map((stage) => [stage, 0] as const) : []),
    ...reported.map((s) => [s.type ?? "UNKNOWN", s.minutes ?? null] as const),
  ]);
}

/** Compact per-session view for lists. */
export function toSleepSummary({ name, sleep }: SleepRecord) {
  const { interval, summary, metadata } = sleep;
  const { startTime, endTime } = toSegment(interval);
  return {
    // Only the last segment: the full name embeds the numeric Health user id.
    sessionId: name?.split("/").at(-1) || null,
    type: sleep.type ?? null,
    date: interval.civilEndTime ? fromCivilDate(interval.civilEndTime.date) : endTime.slice(0, 10),
    startTime,
    endTime,
    ...toSleepFlags(metadata),
    minutesAsleep: summary?.minutesAsleep ?? null,
    minutesAwake: summary?.minutesAwake ?? null,
    minutesInSleepPeriod: summary?.minutesInSleepPeriod ?? null,
    minutesByStage: toMinutesByStage(sleep),
    processed: metadata?.processed ?? null,
  };
}

/**
 * Everything about one session, including the stage timeline, except the
 * recording device: `reconcile` never returns it, so only get_sleep_session adds it.
 */
export function toSleepDetail(record: SleepRecord) {
  const { sleep } = record;
  return {
    ...toSleepSummary(record),
    minutesToFallAsleep: sleep.summary?.minutesToFallAsleep ?? null,
    minutesAfterWakeUp: sleep.summary?.minutesAfterWakeUp ?? null,
    stagesSummary: sleep.summary?.stagesSummary ?? [],
    stages: (sleep.stages ?? []).map(toTypedSegment),
    shortAwakenings: (sleep.shortAwakenings ?? []).map(toTypedSegment),
    outOfBedSegments: (sleep.outOfBedSegments ?? []).map(toSegment),
    manuallyEdited: sleep.metadata?.manuallyEdited ?? null,
    stagesStatus: sleep.metadata?.stagesStatus ?? null,
  };
}
