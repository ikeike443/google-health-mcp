import { addDays, daysInclusive, fromCivilDate, toCivilDate } from "./date";
import { GoogleHealthApiError } from "./errors";
import { googleHealthRequest } from "./request";
import { DailyStepsResponseSchema } from "./types";

/** Google's own limit on both the range and the page size of a steps rollup. */
export const MAX_STEPS_RANGE_DAYS = 90;

/** A 90-day range fits in one page; the cap only guards against a token loop. */
const MAX_PAGES = 5;

export interface DailySteps {
  date: string;
  /** null when Google returned the day without a total. */
  steps: number | null;
}

/**
 * Daily step totals, oldest first, for an inclusive local-date range. Uses
 * `dailyRollUp`, where Google has already merged phone and wearable data;
 * summing raw step records here would double-count.
 */
export async function getDailySteps(fromDate: string, toDate: string): Promise<DailySteps[]> {
  const days = daysInclusive(fromDate, toDate);
  if (days < 1) throw new GoogleHealthApiError("fromDate must not be after toDate.");
  if (days > MAX_STEPS_RANGE_DAYS) {
    throw new GoogleHealthApiError(
      `The range is ${days} days; the maximum is ${MAX_STEPS_RANGE_DAYS}. Split it into several calls.`
    );
  }

  const range = {
    start: { date: toCivilDate(fromDate) },
    end: { date: toCivilDate(addDays(toDate, 1)) }, // exclusive
  };
  const result: DailySteps[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await googleHealthRequest(
      {
        path: "users/me/dataTypes/steps/dataPoints:dailyRollUp",
        body: { range, windowSizeDays: 1, pageSize: MAX_STEPS_RANGE_DAYS, pageToken },
      },
      DailyStepsResponseSchema
    );
    for (const point of res.rollupDataPoints) {
      result.push({
        date: fromCivilDate(point.civilStartTime.date),
        steps: point.steps?.countSum ?? null,
      });
    }
    pageToken = res.nextPageToken || undefined;
    if (!pageToken) return result.sort((a, b) => a.date.localeCompare(b.date));
  }
  throw new GoogleHealthApiError(`Steps response did not finish within ${MAX_PAGES} pages.`);
}
