import type { CivilDate } from "./types";

const DAY_MS = 86_400_000;

/** True for a real calendar date in YYYY-MM-DD form (rejects e.g. 2026-02-30). */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(value);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Number of days in an inclusive range; 0 or less when `to` precedes `from`. */
export function daysInclusive(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS + 1;
}

export function toCivilDate(date: string): CivilDate {
  const [year, month, day] = date.split("-").map(Number);
  return { year, month, day };
}

export function fromCivilDate({ year, month, day }: CivilDate): string {
  const pad = (n: number, width: number) => String(n).padStart(width, "0");
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/**
 * Renders a UTC timestamp in the wearer's own local time, e.g.
 * ("2026-01-01T14:30:00Z", "32400s") → "2026-01-01T23:30:00+09:00". Falls back
 * to the original timestamp if either part isn't in the documented format.
 */
export function toLocalIso(timestamp: string, utcOffset: string): string {
  const offset = /^(-?\d+)(?:\.\d+)?s$/.exec(utcOffset);
  const ms = Date.parse(timestamp);
  if (!offset || Number.isNaN(ms)) return timestamp;

  const seconds = Number(offset[1]);
  const local = new Date(ms + seconds * 1000).toISOString().slice(0, 19);
  const abs = Math.abs(seconds);
  const hh = String(Math.floor(abs / 3600)).padStart(2, "0");
  const mm = String(Math.floor((abs % 3600) / 60)).padStart(2, "0");
  return `${local}${seconds < 0 ? "-" : "+"}${hh}:${mm}`;
}
