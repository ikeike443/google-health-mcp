import { describe, expect, it } from "vitest";
import {
  addDays,
  daysInclusive,
  fromCivilDate,
  isCalendarDate,
  toCivilDate,
  toLocalIso,
} from "./date";

describe("isCalendarDate", () => {
  it("accepts real dates only", () => {
    expect(isCalendarDate("2028-02-29")).toBe(true);
    for (const bad of ["2026-02-29", "2026-13-01", "2026-1-1", "20260101", ""]) {
      expect(isCalendarDate(bad), bad).toBe(false);
    }
  });
});

describe("date arithmetic", () => {
  it("crosses month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  });

  it("counts both ends", () => {
    expect(daysInclusive("2026-01-01", "2026-01-01")).toBe(1);
    expect(daysInclusive("2026-01-01", "2026-03-31")).toBe(90);
    expect(daysInclusive("2026-01-02", "2026-01-01")).toBe(0);
  });

  it("round-trips civil dates with zero padding", () => {
    expect(toCivilDate("2026-01-02")).toEqual({ year: 2026, month: 1, day: 2 });
    expect(fromCivilDate({ year: 2026, month: 1, day: 2 })).toBe("2026-01-02");
  });
});

describe("toLocalIso", () => {
  it("renders the wearer's local time", () => {
    expect(toLocalIso("2026-01-01T14:30:00Z", "32400s")).toBe("2026-01-01T23:30:00+09:00");
    expect(toLocalIso("2026-01-01T02:00:00Z", "-28800s")).toBe("2025-12-31T18:00:00-08:00");
    expect(toLocalIso("2026-01-01T00:00:00Z", "-12600s")).toBe("2025-12-31T20:30:00-03:30");
    expect(toLocalIso("2026-01-01T00:00:00Z", "0s")).toBe("2026-01-01T00:00:00+00:00");
  });

  it("falls back to the raw timestamp for an unparseable offset or time", () => {
    expect(toLocalIso("2026-01-01T00:00:00Z", "")).toBe("2026-01-01T00:00:00Z");
    expect(toLocalIso("nope", "0s")).toBe("nope");
  });
});
