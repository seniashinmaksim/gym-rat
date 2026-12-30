/**
 * What the workout size covers, the direct exercise for a lagging muscle, and plans without their own "move it" limits
 * (owner 2026-12-30). Hand-computed; all data is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/domain/analysis';
import { generateWorkout, planSnapshot, replanPending, sizeReach, workoutFromPlan } from '../src/domain/planner';
import { PLAN_EFFICIENCY, targetReach } from '../src/domain/reach';
import { forwardChecks } from '../src/domain/sequence';
import type { MuscleId, Workout } from '../src/domain/types';
import { data, ex, set, workout } from './fixtures';

const sets = (n: number, kg = 40) => Array.from({ length: n }, () => set(kg, 10, 2));
const day = (d: string, list: [string, number][]) => workout(d, list.map(([id, n]) => ex(id, sets(n))), { startTime: '17:00', endTime: '18:00' });
const add = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10);
const evidence = (ws: Workout[], patch = {}) => { const d = data(ws); return { ...d, settings: { ...d.settings, weeklySetLevels: 'evidence' as const, ...patch } }; };

describe('targetReach', () => {
  const chest = [{ muscle: 'chest' as MuscleId, target: 9, cap: 5 }];
  it('one muscle: 2 × 3 sets of 9 → 6 / 9; 2 × 5 → capped by the target; 1 × 10 → one session cap 5 / 9', () => {
    const f = (setsPerWorkout: number, workoutsPerWeek: number) => targetReach({ setsPerWorkout, workoutsPerWeek, exercises: [{ chest: 1 }], targets: chest })!;
    expect(f(3, 2)).toBeCloseTo((6 / 9) * PLAN_EFFICIENCY, 6);
    expect(f(5, 2)).toBeCloseTo(PLAN_EFFICIENCY, 6);
    expect(f(10, 1)).toBeCloseTo((5 / 9) * PLAN_EFFICIENCY, 6);
  });
  it('a row (upper back 1, lats 0.75) covers two muscles at once: 4 sets → 4 / 9 and 3 / 9', () => {
    const r = targetReach({ setsPerWorkout: 2, workoutsPerWeek: 2, exercises: [{ upper_back: 1, lats: 0.75 }], targets: [{ muscle: 'upper_back', target: 9, cap: 5 }, { muscle: 'lats', target: 9, cap: 5 }] })!;
    expect(r).toBeCloseTo(((4 / 9 + 3 / 9) / 2) * PLAN_EFFICIENCY, 6);
  });
  it('a muscle no exercise trains directly is left out; nothing known → null', () => {
    expect(targetReach({ setsPerWorkout: 3, workoutsPerWeek: 2, exercises: [{ chest: 1, triceps: 0.5 }], targets: [...chest, { muscle: 'triceps', target: 9, cap: 5 }] })).toBeCloseTo((6 / 9) * PLAN_EFFICIENCY, 6);
    expect(targetReach({ setsPerWorkout: 3, workoutsPerWeek: 2, exercises: [], targets: chest })).toBeNull();
  });
});

const FULL = ['incline_dumbbell_press', 'pec_deck', 'lat_pulldown', 'seated_cable_row', 'machine_biceps_curl', 'triceps_pushdown_rope', 'lateral_raise', 'back_squat', 'leg_extension', 'seated_leg_curl', 'hip_thrust', 'standing_calf_raise', 'cable_crunch'];
/** Weeks from Monday 2026-08-31 on the given weekdays (0 = Monday), one set of everything. */
const weeks = (n: number, days: number[]) => Array.from({ length: n * 7 }, (_, i) => i).filter((i) => days.includes(i % 7)).map((i) => day(add('2026-08-31', i), FULL.map((id) => [id, 1])));

describe('sizeReach on the plan card', () => {
  const now = new Date('2026-09-28T10:00:00Z');
  const at = (days: number[], size: number) => { const d = evidence(weeks(4, days), { workoutSets: size }); return sizeReach(d, analyze(d, now)); };
  it('2 × 20 sets: names a larger size and one more workout, both better', () => {
    const r = at([0, 3], 20)!;
    expect([r.sets, r.workoutsPerWeek, r.larger!.sets, r.extraWorkout!.workoutsPerWeek]).toEqual([20, 2, 25, 3]);
    // The simulated plans of this rhythm reached 59 % (20 sets) and 71 % (25 sets) of the directly trained targets.
    expect(Math.abs(r.share - 0.59)).toBeLessThan(0.06);
    expect(Math.abs(r.larger!.share - 0.71)).toBeLessThan(0.06);
    expect(r.extraWorkout!.share).toBeGreaterThan(r.larger!.share);
  });
  it('enough → nothing offered; never a size above 30', () => {
    expect(at([0, 2, 4], 30)).toMatchObject({ larger: null, extraWorkout: null });
    expect(at([0, 3], 30)!.larger).toBeNull();
  });
  it('unknown size or less than 2 full weeks → null', () => {
    const d = evidence(weeks(4, [0, 3]));
    expect(sizeReach({ ...d, settings: { ...d.settings, workoutSets: null } }, analyze(d, now))).toBeNull();
    const short = evidence(weeks(1, [0, 3]), { workoutSets: 20 });
    expect(sizeReach(short, analyze(short, new Date('2026-09-07T10:00:00Z')))).toBeNull();
  });
});

describe('a muscle that keeps falling behind gets its direct exercise', () => {
  // Mon + Thu, 5 rows each: upper back 10 of 9, lats 7.5 of 9 (0.83) → behind by 0.28 (≥ 0.2). One pulldown long ago
  // enough not to be the habit. Lats lead the list (furthest behind) → pulldown (lats 1.0), not the usual row (0.75).
  const hist = (rows: number) => [0, 3, 7, 10, 14, 17, 21, 24].map((k, i) => day(add('2026-08-31', k), i === 0 ? [['lat_pulldown', 3], ['seated_cable_row', rows]] : [['seated_cable_row', rows]]));
  const plan = (rows: number) => { const d = evidence(hist(rows), { workoutSets: 20 }); return generateWorkout({ data: d, analysis: analyze(d, new Date('2026-09-28T10:00:00Z')), now: new Date('2026-09-28T10:00:00Z'), locationId: 'gym_a' }); };
  it('lats 7.5 / 9 against upper back 10 / 9 → the pulldown comes in, with the reason', () => {
    const it0 = plan(5).items.find((x) => x.exerciseId === 'lat_pulldown');
    expect(it0).toBeDefined();
    expect(it0!.why.join(' ')).toContain('Trains lats directly');
  });
  it('both equally behind (1 row a session: 2 / 9 and 1.5 / 9, gap 0.06) → the usual row stays first', () => {
    const items = plan(1).items.map((x) => x.exerciseId);
    expect(items[0]).toBe('seated_cable_row');
  });
});

describe('the plan asks its own "move it" check first', () => {
  // Mon / Tue / Thu / Fri: every muscle trained today meets the next day's session 24 h later.
  const now = new Date('2026-09-28T10:00:00Z');
  const d = evidence(weeks(4, [0, 1, 3, 4]), { workoutSets: 20 });
  const a = analyze(d, now);
  const g = generateWorkout({ data: d, analysis: a, now, locationId: 'gym_a' });
  it('no planned exercise carries a limit, and the plan is not empty', () => {
    expect(g.items.length).toBeGreaterThan(2);
    const acc: Partial<Record<MuscleId, number>> = {};
    for (const x of g.items) {
      const f = forwardChecks({ data: d, analysis: a, workout: null, exerciseId: x.exerciseId, sets: x.setCount, variation: x.variation, extraDone: { ...acc } });
      expect(f.filter((y) => y.severity === 'limit'), x.exerciseId).toEqual([]);
      for (const [m, v] of Object.entries(x.contributes) as [MuscleId, number][]) acc[m] = (acc[m] ?? 0) + v;
    }
  });
  it('a count kept low on purpose stays low when the live workout is re-checked', () => {
    const low = g.items.filter((x) => x.spared);
    expect(low.length).toBeGreaterThan(0);
    let n = 0;
    const w = { ...workoutFromPlan(g, { id: 'live', date: '2026-09-28', startTime: '10:00', nowIso: now.toISOString(), uid: () => `u${n++}` }), generated: planSnapshot(g) };
    const live = { ...d, workouts: [...d.workouts, w] };
    const again = replanPending(live, analyze(live, now), w, now);
    for (const x of low) expect(again.find((u) => w.exercises[u.exerciseIndex].exerciseId === x.exerciseId)!.setCount, x.exerciseId).toBeLessThanOrEqual(x.setCount);
  });
});
