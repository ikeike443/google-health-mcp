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
    isMainSleep: metadata?.mainSleep ?? null,
    isNap: metadata?.nap ?? null,
    minutesAsleep: summary?.minutesAsleep ?? null,
    minutesAwake: summary?.minutesAwake ?? null,
    minutesInSleepPeriod: summary?.minutesInSleepPeriod ?? null,
    minutesByStage: Object.fromEntries(
      (summary?.stagesSummary ?? []).map((s) => [s.type ?? "UNKNOWN", s.minutes ?? null])
    ),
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
