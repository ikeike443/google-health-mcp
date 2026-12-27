import { addDays } from "./date";
import { GoogleHealthApiError } from "./errors";
import { googleHealthRequest } from "./request";
import { ReconcileSleepResponseSchema, SleepDataPointSchema, type SleepRecord } from "./types";

const SLEEP_PATH = "users/me/dataTypes/sleep/dataPoints";

/** Google's own maximum page size for sleep. */
export const MAX_SLEEP_PAGE_SIZE = 25;

export interface ListSleepOptions {
  /** Inclusive wake-up dates, YYYY-MM-DD, in the wearer's local time. */
  fromDate?: string;
  toDate?: string;
  limit?: number;
  cursor?: string;
}

/**
 * Sleep can only be filtered by its *end* time (every other session type uses
 * the start), which is why dates throughout this server mean the wake-up date.
 */
function buildFilter(fromDate?: string, toDate?: string): string | undefined {
  const parts: string[] = [];
  if (fromDate) parts.push(`sleep.interval.civil_end_time >= "${fromDate}"`);
  if (toDate) parts.push(`sleep.interval.civil_end_time < "${addDays(toDate, 1)}"`);
  return parts.length > 0 ? parts.join(" AND ") : undefined;
}

/**
 * One page of sleep sessions. Uses `reconcile` rather than `list`: `list`
 * returns every source's overlapping record of the same night, so totals
 * would double-count.
 */
export async function listSleep(
  opts: ListSleepOptions = {}
): Promise<{ records: SleepRecord[]; nextCursor: string | null }> {
  const page = await googleHealthRequest(
    {
      path: `${SLEEP_PATH}:reconcile`,
      query: {
        filter: buildFilter(opts.fromDate, opts.toDate),
        pageSize: String(opts.limit ?? MAX_SLEEP_PAGE_SIZE),
        pageToken: opts.cursor,
      },
    },
    ReconcileSleepResponseSchema
  );
  return {
    records: page.dataPoints.map(({ dataPointName, sleep }) => ({ name: dataPointName, sleep })),
    nextCursor: page.nextPageToken || null,
  };
}

/**
 * The most recent main sleep, so an afternoon nap doesn't hide last night.
 * Falls back to the most recent session of any kind.
 */
export async function getLatestSleep(): Promise<SleepRecord | null> {
  const { records } = await listSleep();
  const newestFirst = records.toSorted(
    (a, b) => Date.parse(b.sleep.interval.endTime) - Date.parse(a.sleep.interval.endTime)
  );
  return newestFirst.find((r) => r.sleep.metadata?.mainSleep) ?? newestFirst[0] ?? null;
}

/** One session by the id segment of its resource name; null if it doesn't exist. */
export async function getSleepById(sessionId: string): Promise<SleepRecord | null> {
  try {
    return await googleHealthRequest(
      { path: `${SLEEP_PATH}/${encodeURIComponent(sessionId)}` },
      SleepDataPointSchema
    );
  } catch (err) {
    if (err instanceof GoogleHealthApiError && err.httpStatus === 404) return null;
    throw err;
  }
}
