/**
 * The sliding week (owner 2026-12-30): "done" = the last 7 days, today's sets = a daily pace instead of the Monday reset.
 * Every day a muscle earns target / 7; every set done spends 1. At most one session is ever owed, at most 2.5 sets can
 * be ahead. Expected values by hand; all data is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { analyze, needsWorkOn, weekGroups } from '../src/domain/analysis';
import { addDays } from '../src/domain/dates';
import { balanceOn, paceBalance, PACE_AHEAD } from '../src/domain/pace';
import type { AppData } from '../src/domain/appdata';
import type { WeeklySnapshot, Workout } from '../src/domain/types';
import { data, ex, set, workout } from './fixtures';

const n = (k: number) => Array.from({ length: k }, () => set(50, 10, 2));
const chest = (d: string, k: number, t = '10:00') => workout(d, [ex('pec_deck', n(k))], { startTime: t, endTime: '11:00' });
const D = (ws: Workout[], patch: Partial<AppData['settings']> = {}): AppData => { const d = data(ws); d.settings = { ...d.settings, weeklySetLevels: 'evidence', ...patch }; return d; };
const at = (d: string, t = '17:00') => new Date(`${d}T${t}:00Z`);
const mw = (d: AppData, day: string, m = 'chest', t = '17:00') => analyze(d, at(day, t)).muscles.find((x) => x.muscle === m)!;

describe('paceBalance (sets owed when the day starts)', () => {
  const days = (k: number, target: number, done: Record<number, number> = {}) => Array.from({ length: k }, (_, i) => ({ target, done: done[i] ?? 0 }));
  it('nothing logged: owes one session, never more', () => {
    expect(paceBalance(days(28, 9), 5)).toBe(5);
  });
  it('5 sets when 5 are owed, target 9: next day 9/7 = 1.29, after two days 2.57, after three 3.86, after four 5 (cap)', () => {
    const after = (gap: number) => paceBalance(days(10 + gap, 9, { 10: 5 }).slice(0, 10 + gap), 5);
    expect(after(1)).toBeCloseTo(9 / 7, 6);
    expect(after(2)).toBeCloseTo(18 / 7, 6);
    expect(after(3)).toBeCloseTo(27 / 7, 6);
    expect(after(4)).toBe(5);
  });
  it('a big session is not held against you for long: 20 sets = at most 2.5 ahead', () => {
    expect(PACE_AHEAD).toBe(2.5);
    // −2.5 + 9/7 is applied the same day the sets are spent: 5 − 20 + 1.29 → −2.5.
    expect(paceBalance(days(11, 9, { 10: 20 }), 5)).toBe(-2.5);
    expect(paceBalance(days(13, 9, { 10: 20 }), 5)).toBeCloseTo(-2.5 + 18 / 7, 6);
  });
  it('past days use the target of that time: 6 + 6 a week under a target of 12 leaves no debt and no credit pile when it becomes 9', () => {
    const old = Array.from({ length: 28 }, (_, i) => ({ target: 12, done: [0, 3].includes(i % 7) ? 6 : 0 }));
    // Last week from a full session owed (5): Mon 5 − 6 + 1.71 = 0.71, 2.43, 4.14; Thu 4.14 − 6 + 1.71 = −0.14, 1.57, 3.29, 5.
    expect(paceBalance(old, 5)).toBeCloseTo(5, 6);
  });
  it('balanceOn: what will be owed on a later day, with extra sets today', () => {
    expect(balanceOn({ balance: 5, dailyRate: 9 / 7, cap: 5 }, 5, 2)).toBeCloseTo(18 / 7, 6);
    expect(balanceOn({ balance: 5, dailyRate: 9 / 7, cap: 5 }, 0, 3)).toBe(5);
    expect(balanceOn({ balance: 0, dailyRate: 9 / 7, cap: 5 }, 9, 1)).toBe(-2.5);
  });
});

describe('the sliding week through the analysis', () => {
  // 2026-12-28 is a Monday.
  it('Monday no longer empties the bar: 4 sets on Thursday still count on Monday', () => {
    const d = D([chest('2026-12-21', 5), chest('2026-12-24', 4)]);
    // Mon 28 Dec: the last 7 days are Tue 22 … Mon 28 → only Thursday's 4. Left 9 − 4 = 5.
    const m = mw(d, '2026-12-28');
    expect([m.completed, m.remainingToPreferred, m.level]).toEqual([4, 5, 'growing']);
    const a = analyze(d, at('2026-12-28'));
    expect([a.window.start, a.window.end]).toEqual(['2026-12-22', '2026-12-28']);
  });
  it('Mon + Thu, target 9: 5 and 4 in turn, so any 7 days hold 9', () => {
    const ws: Workout[] = [];
    const asks: number[] = [];
    const done: number[] = [];
    for (let i = 0; i < 42; i++) {
      if (![0, 3].includes(i % 7)) continue;
      const day = addDays('2026-11-16', i);
      const m = mw(D(ws), day);
      asks.push(m.todayShare);
      ws.push(chest(day, m.todayShare));
      if (i >= 14) done.push(mw(D(ws), day).completed);
    }
    // Before the first workout the muscle owes a full session (5); Monday: +3 days·9/7 since Thursday … 5 (cap); Thursday: 3·9/7 = 3.86 → 4.
    expect(asks).toEqual([5, 4, 5, 4, 5, 4, 5, 4, 5, 4, 5, 4]);
    expect(done.every((x) => x === 9)).toBe(true);
  });
  it('today’s share stays fixed while logging, and today’s own sets are only taken off what is open', () => {
    const before = mw(D([]), '2026-12-30');
    expect([before.todayShare, before.todayOpen]).toEqual([5, 5]);
    const after = mw(D([chest('2026-12-30', 3)]), '2026-12-30', 'chest', '11:30'); // straight after (≥ 3 h later it would hold the muscle)
    expect([after.todayShare, after.doneToday, after.todayOpen, after.completed, after.remainingToPreferred]).toEqual([5, 3, 2, 3, 6]);
  });
  it('the day after a full session: nothing due (on pace), still 4 left in the window, and it is not called "met"', () => {
    // Sunday 5 sets at 10:00; Monday 17:00 = 30 h later, 36 h window − 6 h tolerance → no longer held. Owed 9/7 = 1.29 → 1.
    const m = mw(D([chest('2026-12-27', 5)]), '2026-12-28');
    expect([m.todayShare, m.remainingToPreferred, m.targetMet]).toEqual([1, 4, false]);
    // 8 sets: 5 − 8 + 9/7 = −1.71 → nothing today; 1 left.
    const e = mw(D([chest('2026-12-27', 8)]), '2026-12-29');
    expect([e.todayShare, e.remainingToPreferred, e.targetMet]).toEqual([0, 1, false]);
  });
  it('every other day: the window may already hold 9 while the pace asks for more — then the row is not "done" and shows those sets', () => {
    // 3 sets on 24, 26, 28 Dec, today 30 Dec: window 24 … 30 = 9, all in. Owed on the 24th 5 → 5−3+1.29 = 3.29, +1.29 = 4.57;
    // −3 + 1.29 → 2.86, +1.29 = 4.14; −3 + 1.29 → 2.43, +1.29 → 3.71 → 4;
    // but at most 2.5 above the target in 7 days: 9 + 2.5 − 9 = 2.5 → 3 today.
    const d = D([chest('2026-12-24', 3), chest('2026-12-26', 3), chest('2026-12-28', 3)]);
    const m = mw(d, '2026-12-30');
    expect([m.completed, m.todayShare, m.remainingToPreferred]).toEqual([9, 3, 3]);
    expect(m.targetMet).toBe(false);
    expect(weekGroups(analyze(d, at('2026-12-30')).muscles).find((g) => g.group === 'today')!.muscles.map((x) => x.muscle)).toContain('chest');
  });
  it('a week off: one normal session, no catching up', () => {
    const m = mw(D([chest('2026-12-14', 5), chest('2026-12-17', 4)]), '2026-12-30');
    expect([m.completed, m.todayShare, m.sessionCap]).toEqual([0, 5, 5]);
  });
  it('a finished week keeps its own target (snapshot): 6 + 6 under 12, now 9 → today is judged fairly', () => {
    const ws = [chest('2026-12-21', 6), chest('2026-12-24', 6)];
    const snap = { id: '2026-12-21', weekStart: '2026-12-21', weekEnd: '2026-12-27', createdAt: '', targets: { chest: { min: 6, preferred: 12, max: 18, confidence: 'low' } }, effective: {}, sessions: 2, coefficientNote: '' } as unknown as WeeklySnapshot;
    const without = D(ws);
    const withSnap = { ...D(ws), snapshots: [snap] };
    // Owed when Mon 21 starts: 5. With 12/7 = 1.714 a day: 5−6+1.71 = 0.71, 2.43, 4.14; Thu −6 +1.71 = −0.14, 1.57, 3.29, 5 → Mon 28: 5.
    expect(mw(withSnap, '2026-12-28').todayShare).toBe(5);
    // With 9/7 all along: 0.29, 1.57, 2.86; Thu −1.86, −0.57, 0.71, 2.0 → 2.
    expect(mw(without, '2026-12-28').todayShare).toBe(2);
  });
  it('levels are judged on the last 7 days: 10 + 10 across a Sunday are "a lot"', () => {
    const m = mw(D([chest('2026-12-26', 10), chest('2026-12-29', 10)]), '2026-12-30');
    expect([m.completed, m.level, m.status]).toEqual([20, 'lot', 'over']);
  });
  it('a recovering muscle gets nothing today, but what is left stays visible', () => {
    const m = mw(D([chest('2026-12-29', 6, '18:00')]), '2026-12-30', 'chest', '08:00');
    expect([m.todayBlocked, m.todayShare, m.remainingToPreferred]).toEqual([true, 0, 3]);
  });
  it('"needs work that day" = at least half a session due: 4 of 5 today leave 2.29 for tomorrow (no), 1 of 5 leaves 5 (yes)', () => {
    const m = mw(D([]), '2026-12-30');
    expect(needsWorkOn(m, 4, 1)).toBe(false); // 5 − 4 + 1.29 = 2.29 < 2.5
    expect(needsWorkOn(m, 4, 2)).toBe(true); // 3.57
    expect(needsWorkOn(m, 1, 1)).toBe(true); // 5 (one session at most)
    expect(needsWorkOn(m, 5, 3, 2)).toBe(false); // done on day 2: 5 − 5 + 1.29
  });
});
