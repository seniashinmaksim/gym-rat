/**
 * Part 7 G.1 #13 / #14 — the owner's usual training days (the week fit and the extra session ended on 2026-12-30: tests/pace.test.ts).
 * Every expectation is computed by hand in the comment above it. All data is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { usualTrainingDays, weekdayOf } from '../src/domain/weekPlan';

const MON = 1, WED = 3, FRI = 5;

describe('usual training days', () => {
  it('weekdays trained in at least half of the recent weeks (≥ 3 weeks needed)', () => {
    // 2026-11-02 is a Monday. Weeks: Mon/Wed/Fri, Mon/Wed/Fri, Mon/Thu, Mon/Wed/Fri → Mon 4/4, Wed 3/4, Fri 3/4, Thu 1/4.
    const w = (...d: string[]) => ({ dates: d });
    expect(weekdayOf('2026-11-02')).toBe(MON);
    const weeks = [w('2026-10-12', '2026-10-14', '2026-10-16'), w('2026-10-19', '2026-10-21', '2026-10-23'), w('2026-10-26', '2026-10-29'), w('2026-11-02', '2026-11-04', '2026-11-06')];
    expect(usualTrainingDays(weeks)).toEqual([MON, WED, FRI]);
    expect(usualTrainingDays(weeks.slice(0, 2))).toBeNull();
  });
});
