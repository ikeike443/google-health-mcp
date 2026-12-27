import { z } from "zod";

/**
 * Response schemas for the parts of the Google Health API this server reads.
 * Source of truth: ./discovery-snapshot.json (Google's own discovery
 * document). Fields it doesn't mark "Required" are optional here, enums stay
 * plain strings so a value Google adds later doesn't break reads, and unknown
 * fields are ignored.
 */

/** int64 values arrive as JSON strings. */
const Int64 = z.union([z.string().regex(/^-?\d+$/), z.number().int()]).transform(Number);

const CivilDate = z.object({ year: z.number(), month: z.number(), day: z.number() });
const CivilDateTime = z.object({ date: CivilDate });

/** A physical time span plus the wearer's UTC offset (e.g. "32400s") at each end. */
const segmentFields = {
  startTime: z.string(),
  startUtcOffset: z.string(),
  endTime: z.string(),
  endUtcOffset: z.string(),
};

const SleepStage = z.object({ ...segmentFields, type: z.string() });

const Sleep = z.object({
  interval: z.object({ ...segmentFields, civilEndTime: CivilDateTime.optional() }),
  type: z.string().optional(),
  stages: z.array(SleepStage).optional(),
  shortAwakenings: z.array(SleepStage).optional(),
  outOfBedSegments: z.array(z.object(segmentFields)).optional(),
  summary: z
    .object({
      minutesAsleep: Int64.optional(),
      minutesAwake: Int64.optional(),
      minutesInSleepPeriod: Int64.optional(),
      minutesToFallAsleep: Int64.optional(),
      minutesAfterWakeUp: Int64.optional(),
      stagesSummary: z
        .array(
          z.object({
            type: z.string().optional(),
            minutes: Int64.optional(),
            count: Int64.optional(),
          })
        )
        .optional(),
    })
    .optional(),
  metadata: z
    .object({
      mainSleep: z.boolean().optional(),
      nap: z.boolean().optional(),
      processed: z.boolean().optional(),
      manuallyEdited: z.boolean().optional(),
      stagesStatus: z.string().optional(),
    })
    .optional(),
});

/** users.dataTypes.dataPoints.get */
export const SleepDataPointSchema = z.object({
  name: z.string().optional(),
  dataSource: z
    .object({
      platform: z.string().optional(),
      recordingMethod: z.string().optional(),
      device: z
        .object({ displayName: z.string().optional(), formFactor: z.string().optional() })
        .optional(),
    })
    .optional(),
  sleep: Sleep,
});

/** users.dataTypes.dataPoints.reconcile (names the id field differently from get) */
export const ReconcileSleepResponseSchema = z.object({
  dataPoints: z
    .array(z.object({ dataPointName: z.string().optional(), sleep: Sleep }))
    .default([]),
  nextPageToken: z.string().optional(),
});

/** users.dataTypes.dataPoints.dailyRollUp for steps */
export const DailyStepsResponseSchema = z.object({
  rollupDataPoints: z
    .array(
      z.object({
        civilStartTime: CivilDateTime,
        steps: z.object({ countSum: Int64.optional() }).optional(),
      })
    )
    .default([]),
  nextPageToken: z.string().optional(),
});

export type CivilDate = z.output<typeof CivilDate>;
export type SleepSegment = Pick<z.output<typeof SleepStage>, keyof typeof segmentFields>;
export type Sleep = z.output<typeof Sleep>;
export type SleepDataSource = z.output<typeof SleepDataPointSchema>["dataSource"];

export interface SleepRecord {
  /** Full resource name, "users/{user}/dataTypes/sleep/dataPoints/{id}". */
  name?: string;
  dataSource?: SleepDataSource;
  sleep: Sleep;
}
