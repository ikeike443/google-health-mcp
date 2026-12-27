import { describe, expect, it } from "vitest";
import { GOOGLE_HEALTH_SCOPES } from "./auth";
import discovery from "./discovery-snapshot.json";

/**
 * Checks what this server assumes about the API against Google's own
 * discovery document, so refreshing the snapshot shows what changed.
 */
const methods = discovery.resources.users.resources.dataTypes.resources.dataPoints.methods;
const { schemas } = discovery;

describe("discovery snapshot", () => {
  it("has the three methods this server calls", () => {
    expect(methods.reconcile).toMatchObject({
      httpMethod: "GET",
      path: "v4/{+parent}/dataPoints:reconcile",
    });
    expect(methods.get).toMatchObject({ httpMethod: "GET", path: "v4/{+name}" });
    expect(methods.dailyRollUp).toMatchObject({
      httpMethod: "POST",
      path: "v4/{+parent}/dataPoints:dailyRollUp",
    });
  });

  it("accepts the scopes this server requests, and they are read-only", () => {
    const [sleep, activity] = GOOGLE_HEALTH_SCOPES;
    expect(methods.reconcile.scopes).toContain(sleep);
    expect(methods.get.scopes).toContain(sleep);
    expect(methods.dailyRollUp.scopes).toContain(activity);
    for (const scope of GOOGLE_HEALTH_SCOPES) expect(scope).toMatch(/\.readonly$/);
  });

  it("documents the sleep filter and the page and range limits", () => {
    expect(methods.list.parameters.filter.description).toContain("sleep.interval.civil_end_time");
    expect(methods.reconcile.parameters.pageSize.description).toContain(
      "maximum page size for `exercise` and `sleep` is 25"
    );
    const { range, pageSize } = schemas.DailyRollUpDataPointsRequest.properties;
    expect(range.description).toContain("all other data types is 90 days");
    expect(pageSize.description).toContain("maximum page size is `90`");
  });

  it("has every response field this server reads", () => {
    const has = (schema: { properties: object }, ...fields: string[]) =>
      expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(fields));
    has(schemas.ReconciledDataPoint, "dataPointName", "sleep");
    has(schemas.DataPoint, "name", "dataSource", "sleep");
    has(schemas.Sleep, "interval", "type", "stages", "shortAwakenings", "outOfBedSegments");
    has(schemas.Sleep, "summary", "metadata");
    has(schemas.SessionTimeInterval, "startTime", "startUtcOffset", "endTime", "endUtcOffset");
    has(schemas.SessionTimeInterval, "civilEndTime");
    has(schemas.SleepSummary, "minutesAsleep", "minutesAwake", "minutesInSleepPeriod");
    has(schemas.SleepSummary, "minutesToFallAsleep", "minutesAfterWakeUp", "stagesSummary");
    has(schemas.StageSummary, "type", "minutes", "count");
    has(schemas.SleepMetadata, "mainSleep", "nap", "processed", "manuallyEdited", "stagesStatus");
    has(schemas.DailyRollupDataPoint, "civilStartTime", "steps");
    has(schemas.StepsRollupValue, "countSum");
  });
});
