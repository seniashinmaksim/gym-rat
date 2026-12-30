/**
 * The owner's usual training days, learned from recent complete weeks, and the recovery window of a planned session.
 * (The recovery-aware "week fit" and the extra-session suggestion of Part 7 ended with the Monday reset on 2026-12-30:
 * `pace.ts` decides today's sets.) Pure: no clock, no storage.
 */
import { windowHours } from './recovery';

/** At least this many recent complete weeks with training are needed to speak of "usual" days. */
export const USUAL_MIN_WEEKS = 3;
/** A weekday is usual when trained in at least this share of those weeks. */
export const USUAL_DAY_SHARE = 0.5;
/** How many recent complete weeks are looked at (4: a new routine is picked up within about 3 weeks). */
export const USUAL_LOOKBACK_WEEKS = 4;

/** Weekday of a YYYY-MM-DD date, 0 = Sunday … 6 = Saturday. */
export const weekdayOf = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();

/** Weekdays trained in ≥ half of the recent complete weeks that had training (null below 3 such weeks). */
export function usualTrainingDays(weeks: { dates: string[] }[]): number[] | null {
  const recent = weeks.filter((w) => w.dates.length > 0).slice(-USUAL_LOOKBACK_WEEKS);
  if (recent.length < USUAL_MIN_WEEKS) return null;
  const count = new Map<number, number>();
  for (const w of recent) for (const d of new Set(w.dates.map(weekdayOf))) count.set(d, (count.get(d) ?? 0) + 1);
  const days = [...count].filter(([, n]) => n / recent.length >= USUAL_DAY_SHARE).map(([d]) => d).sort((a, b) => a - b);
  // More "usual" days than the owner trains in a week (+ 1) means the pattern alternates: no fixed schedule is invented.
  const perWeek = recent.map((w) => new Set(w.dates).size).sort((a, b) => a - b);
  const typical = perWeek.length % 2 ? perWeek[perWeek.length >> 1] : (perWeek[perWeek.length / 2 - 1] + perWeek[perWeek.length / 2]) / 2;
  if (days.length > Math.round(typical) + 1) return null;
  return days.length ? days : null;
}

/** Recovery window (hours) of a session with this many effective sets for one muscle. */
export function sessionWindowH(sets: number, large: boolean, extraH = 0): number {
  return sets <= 0 ? 0 : windowHours({ sets, large }) + extraH;
}
