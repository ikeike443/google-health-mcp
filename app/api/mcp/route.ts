import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { z } from "zod";
import { verifyBearerToken } from "@/lib/auth";
import { isCalendarDate } from "@/lib/googlehealth/date";
import { toSleepDetail, toSleepSummary } from "@/lib/googlehealth/present";
import {
  getLatestSleep,
  getSleepById,
  listSleep,
  MAX_SLEEP_PAGE_SIZE,
} from "@/lib/googlehealth/sleep";
import { getDailySteps, MAX_STEPS_RANGE_DAYS } from "@/lib/googlehealth/steps";

export const maxDuration = 30;

const DATE_SCHEMA = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
  .refine(isCalendarDate, "not a real calendar date");

const READ_ONLY = { readOnlyHint: true };

const SLEEP_NOTES =
  " A session's date is the day the user woke up, and times are in the user's local time at that moment. null means Google's response left the field out. That can mean no data, but Google also leaves out false and may leave out 0, so report it as unknown, not as zero or \"no\". Two gaps are already filled in: if only one of isMainSleep and isNap was sent and it is true, the other is false; and in minutesByStage of processed STAGES sleep with at least one stage listed, a stage Google left out is 0 (none recorded). An empty minutesByStage means the stages are unknown. Treat a session as the main sleep only if isMainSleep is true. Sleep stages are final only if processed is true; if it is false or null, Google may still be computing them. The stages depend on type: STAGES sleep has DEEP/LIGHT/REM/AWAKE; CLASSIC sleep (often naps) has ASLEEP/RESTLESS/AWAKE, so its lack of DEEP/REM is not missing data, and its minutesAwake excludes RESTLESS time. Don't compare stage minutes between the two types.";

function jsonResult(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

/**
 * Runs a tool body, turning a failure into an MCP-level tool error
 * (isError: true) rather than letting it throw into mcp-handler.
 */
async function toolResult(fn: () => Promise<unknown>) {
  try {
    return jsonResult(await fn());
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { content: [{ type: "text" as const, text: message }], isError: true };
  }
}

const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      "list_sleep_sessions",
      {
        title: "List sleep sessions",
        description:
          "List the user's sleep sessions from Google Health (Fitbit), newest first: start/end, minutes asleep/awake, minutes per stage, sleep type, and whether it was the main sleep or a nap. Naps are separate sessions, so a day can have several; for nightly comparisons, use only sessions where isMainSleep is true. For the stage timeline of one session, use get_sleep_session. Read-only." +
          SLEEP_NOTES,
        annotations: READ_ONLY,
        inputSchema: z.object({
          fromDate: DATE_SCHEMA.optional().describe("Earliest wake-up date, inclusive, YYYY-MM-DD"),
          toDate: DATE_SCHEMA.optional().describe("Latest wake-up date, inclusive, YYYY-MM-DD"),
          limit: z
            .number()
            .int()
            .min(1)
            .max(MAX_SLEEP_PAGE_SIZE)
            .optional()
            .describe(`Max sessions to return (default and max ${MAX_SLEEP_PAGE_SIZE})`),
          cursor: z
            .string()
            .min(1)
            .optional()
            .describe(
              "nextCursor from the previous call, to get older sessions. Keep every other argument the same."
            ),
        }),
      },
      ({ fromDate, toDate, limit, cursor }) =>
        toolResult(async () => {
          if (fromDate && toDate && fromDate > toDate) {
            throw new Error("fromDate must not be after toDate.");
          }
          const { records, nextCursor } = await listSleep({ fromDate, toDate, limit, cursor });
          return { sessions: records.map(toSleepSummary), nextCursor };
        })
    );

    server.registerTool(
      "get_latest_sleep",
      {
        title: "Get the most recent sleep",
        description:
          "Get full detail for the user's most recent main sleep from Google Health (Fitbit), including the stage-by-stage timeline. Naps are skipped unless there is no main sleep. Check the returned date: if it isn't today, last night's sleep may not have synced yet. The recording device is not included; get it by passing the sessionId to get_sleep_session. Returns { found: false } if there is no sleep data. Read-only." +
          SLEEP_NOTES,
        annotations: READ_ONLY,
        inputSchema: z.object({}),
      },
      () =>
        toolResult(async () => {
          const record = await getLatestSleep();
          return record ? { found: true, ...toSleepDetail(record) } : { found: false };
        })
    );

    server.registerTool(
      "get_sleep_session",
      {
        title: "Get one sleep session",
        description:
          "Get full detail for one sleep session from Google Health (Fitbit), including the stage-by-stage timeline, short awakenings, and the recording device. Returns { found: false } if no session has that id. Read-only." +
          SLEEP_NOTES,
        annotations: READ_ONLY,
        inputSchema: z.object({
          sessionId: z
            .string()
            .regex(/^(?!\.+$)[^/\s]+$/, "expected a sessionId from list_sleep_sessions")
            .describe("sessionId from list_sleep_sessions or get_latest_sleep"),
        }),
      },
      ({ sessionId }) =>
        toolResult(async () => {
          const record = await getSleepById(sessionId);
          return record
            ? { found: true, ...toSleepDetail(record), source: record.dataSource ?? null }
            : { found: false };
        })
    );

    server.registerTool(
      "get_daily_steps",
      {
        title: "Get daily step counts",
        description: `Get the user's total steps per day from Google Health (Fitbit), oldest first, with phone and wearable data already merged by Google. At most ${MAX_STEPS_RANGE_DAYS} days per call. A day that is missing or has steps: null had no total in Google's response. That can mean no data, but Google may also leave out a total of 0, so report it as unknown, not as zero. Today's count is partial until the day ends and the device syncs. Read-only.`,
        annotations: READ_ONLY,
        inputSchema: z.object({
          fromDate: DATE_SCHEMA.describe("First day, inclusive, YYYY-MM-DD, in the user's local time"),
          toDate: DATE_SCHEMA.describe("Last day, inclusive, YYYY-MM-DD, in the user's local time"),
        }),
      },
      ({ fromDate, toDate }) =>
        toolResult(async () => ({ days: await getDailySteps(fromDate, toDate) }))
    );
  },
  {
    serverInfo: { name: "google-health-mcp", version: "0.1.0" },
    capabilities: { tools: {} },
  }
);

const authedHandler = withMcpAuth(handler, verifyBearerToken, {
  required: true,
});

export { authedHandler as GET, authedHandler as POST };
