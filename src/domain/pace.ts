/**
 * The sliding week (owner 2026-12-30): no Monday reset.
 *
 *  - DONE = effective sets of the last 7 days, today included (`paceWindow`).
 *  - TODAY'S SETS = a daily pace: every day a muscle earns target / 7, every effective set spends 1. It never owes more
 *    than one session (nothing to catch up after a break) and is never more than PACE_AHEAD sets ahead (one big day is
 *    not held against the muscle for a week). Past days use the target of that time (weekly snapshots).
 *  - Today's share also never takes the last 7 days more than PACE_AHEAD above the target.
 *
 * Why not simply "target − last 7 days": it averages 7–8 instead of 9 sets a week when training every 2nd or 3rd day,
 * because the whole gap is filled in one session and nothing is asked in the next. The pace averages about 9 for every
 * rhythm of ≥ 2 sessions a week that leaves room for it (at most one session is owed: Mon + Wed gives 8).
 * The numbers (2.5 sets, 28 days, one session) are the app's choice. Pure: no clock, no storage.
 */
import type { MuscleId, WeeklySnapshot } from './types';
import { addDays, weekStart, type WeekRange } from './dates';

/** Most sets a muscle can be ahead of its pace; also how far above the target today's sets may take the last 7 days. */
export const PACE_AHEAD = 2.5;
/** Days of history the pace is rebuilt from. Before them one session is owed. */
export const PACE_LOOKBACK_DAYS = 28;

export interface PaceDay { target: number; done: number }

/** The last 7 days, today included. */
export const paceWindow = (today: string): WeekRange => ({ start: addDays(today, -6), end: today });

const step = (balance: number, done: number, rate: number, cap: number) => Math.max(-PACE_AHEAD, Math.min(cap, balance - done + rate));

/** Sets owed at the START of the day after the last given day (oldest day first); negative = ahead. */
export function paceBalance(days: PaceDay[], cap: number): number {
  return days.reduce((b, d) => step(b, d.done, d.target / 7, cap), cap);
}

export interface Pace { balance: number; dailyRate: number; cap: number }

/** Sets owed when a day `gapDays` from now starts, if `spent` sets are done today (or `spent(i)` on day i, 0 = today). */
export function balanceOn(p: Pace, spent: number | ((day: number) => number), gapDays: number): number {
  const on = typeof spent === 'number' ? (i: number) => (i === 0 ? spent : 0) : spent;
  let b = p.balance;
  for (let i = 0; i < gapDays; i++) b = step(b, on(i), p.dailyRate, p.cap);
  return b;
}

/** Whole sets due today: the pace, at most one session, and never more than PACE_AHEAD above the target in 7 days. */
export function dueToday(p: Pace, target: number, last6Days: number): number {
  return Math.max(0, Math.min(p.cap, Math.round(p.balance), Math.round(target + PACE_AHEAD - last6Days)));
}

/** Days until at least one set is due again with nothing done from now on (null when not within two weeks). */
export function daysUntilDue(p: Pace, target: number, spentToday: number, doneByDay: (daysAgo: number) => number): number | null {
  for (let g = 1; g <= 14; g++) {
    // The six days before that day: today (0 days ago) and earlier ones still in the window.
    let last6 = 0;
    for (let ago = 0; ago <= 6 - g; ago++) last6 += doneByDay(ago);
    if (dueToday({ ...p, balance: balanceOn(p, spentToday, g) }, target, last6) >= 1) return g;
  }
  return null;
}

/** The weekly target of a past day: the frozen target of its calendar week, else today's. */
export function targetOnDay(snapshots: WeeklySnapshot[], weekStartsOn: number, day: string, muscle: MuscleId, current: number): number {
  const s = snapshots.find((x) => x.weekStart === weekStart(day, weekStartsOn));
  return s?.targets[muscle]?.preferred ?? current;
}
