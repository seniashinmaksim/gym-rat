/**
 * Weekly set levels, workout size and the muscle order of the plan (owner 2026-12-30). Expected values by hand.
 */
import { describe, expect, it } from 'vitest';
import { analyze, weekGroups, type MuscleWeek } from '../src/domain/analysis';
import { migrateSettings, defaultSettings } from '../src/domain/defaults';
import { TRACKED_MUSCLES } from '../src/domain/muscles';
import { fitsToday, generateWorkout, setsDoneToday, workoutSize } from '../src/domain/planner';
import { setLevel } from '../src/domain/setLevels';
import type { AppData } from '../src/domain/appdata';
import type { MuscleId, Workout } from '../src/domain/types';
import { data, ex, set, workout } from './fixtures';

const at = (d: string, t = '10:00') => new Date(`${d}T${t}:00Z`);
const n = (k: number, kg = 50, rir: number | null = 2) => Array.from({ length: k }, () => set(kg, 10, rir));
const fresh = (ws: Workout[], patch: Partial<AppData['settings']> = {}): AppData => {
  const d = data(ws);
  d.settings = { ...d.settings, weeklySetLevels: 'evidence', ...patch };
  return d;
};

describe('targets of the new levels', () => {
  it('4 / 9 / 18 for the main muscles, 4 / 6 / 18 for the helpers, no minimum for forearms and lower back', () => {
    const a = analyze(fresh([]), at('2026-12-30'));
    const t = (m: MuscleId) => [a.targets[m].min, a.targets[m].preferred, a.targets[m].max];
    for (const m of ['chest', 'lats', 'quads', 'upper_back', 'side_delts', 'biceps', 'triceps', 'hamstrings', 'glutes', 'calves'] as MuscleId[]) expect(t(m), m).toEqual([4, 9, 18]);
    for (const m of ['rear_delts', 'traps', 'front_delts', 'abs', 'adductors'] as MuscleId[]) expect(t(m), m).toEqual([4, 6, 18]);
    for (const m of ['forearms', 'spinal_erectors'] as MuscleId[]) expect(t(m), m).toEqual([0, 4, 18]);
  });
  it('are the default, also for settings stored before; "earlier" brings the old numbers back; a manual target wins', () => {
    expect(defaultSettings().weeklySetLevels).toBe('evidence');
    const { weeklySetLevels: _, ...old } = defaultSettings();
    expect(migrateSettings(old).weeklySetLevels).toBe('evidence');
    expect(migrateSettings({ ...old, weeklySetLevels: 'earlier' }).weeklySetLevels).toBe('earlier');
    const b = analyze(fresh([], { weeklySetLevels: 'earlier' }), at('2026-12-30'));
    expect([b.targets.chest.min, b.targets.chest.preferred, b.targets.chest.max]).toEqual([6, 12, 18]);
    expect(b.targets.calves.preferred).toBe(10);
    const c = analyze(fresh([], { targetOverrides: { chest: { min: 5, preferred: 14, max: 20 } } }), at('2026-12-30'));
    expect(c.targets.chest.preferred).toBe(14);
  });
  it('experience does not shift them (no evidence that beginners need fewer); a priority still does', () => {
    const p = (patch: Partial<AppData['settings']>) => analyze(fresh([], patch), at('2026-12-30')).targets.chest.preferred;
    expect(p({ experience: 'novice' })).toBe(9);
    expect(p({ experience: 'advanced' })).toBe(9);
    expect(p({ priorities: { chest: 'high' } })).toBe(11);
    expect(p({ priorities: { chest: 'maintain' } })).toBe(3); // max(2, round(4 × 0.75))
    expect(p({ experience: 'novice', weeklySetLevels: 'earlier' })).toBe(10);
  });
});

describe('setLevel', () => {
  const target = { min: 4, preferred: 9, max: 18 };
  const lv = (effective: number, performed = effective, signs = false) => setLevel({ effective, performed, target, warningSigns: signs });
  it('the borders', () => {
    expect([0, 3.9, 4, 8.5, 9, 18, 18.5, 30, 30.5].map((x) => lv(x))).toEqual(['below', 'below', 'growing', 'growing', 'recommended', 'recommended', 'lot', 'lot', 'too_much']);
  });
  it('as the screen shows it: nothing left after rounding to halves = the target is reached (8.9 → recommended)', () => {
    expect(lv(8.9)).toBe('recommended');
  });
  it('over 18 AND own warning signs = too much; the same signs at 12 sets are not', () => {
    expect(lv(20, 20, true)).toBe('too_much');
    expect(lv(12, 12, true)).toBe('recommended');
  });
  it('"a lot" is judged on the sets really done: 26 unanswered sets count 19.5, 24 count 18 — both are a lot; low-credit sets under the target never are', () => {
    expect(lv(19.5, 26)).toBe('lot');
    expect(lv(18, 24)).toBe('lot');
    expect(lv(24, 32)).toBe('too_much');
    expect(lv(8, 20)).toBe('growing'); // many easy sets: still short of the target
  });
  it('no minimum → never "below"', () => {
    expect(setLevel({ effective: 0, performed: 0, target: { min: 0, preferred: 4, max: 18 }, warningSigns: false })).toBe('growing');
  });
  it('comes with the week analysis: 5 bench sets on Monday = chest growing, 20 = a lot (status "over")', () => {
    const chest = (k: number) => analyze(fresh([workout('2026-12-28', [ex('barbell_bench_press', n(k))])]), at('2026-12-30')).muscles.find((m) => m.muscle === 'chest')!;
    expect(chest(5)).toMatchObject({ completed: 5, level: 'growing', remainingToPreferred: 4 });
    expect(chest(20)).toMatchObject({ completed: 20, level: 'lot', status: 'over' });
    expect(chest(31).level).toBe('too_much');
  });
});

describe('workout size', () => {
  it('own number → exactly it; else the usual size + 15 %, at least 8; no history → 24', () => {
    expect(workoutSize({ workoutSets: 18 }, 12)).toBe(18);
    expect(workoutSize({ workoutSets: 6 }, 12)).toBe(6);
    expect(workoutSize({}, 16)).toBe(18); // 18.4
    expect(workoutSize({ workoutSets: null }, 4)).toBe(8);
    expect(workoutSize({}, null)).toBe(24);
  });
});

/** Four weeks of Mon + Thu: chest, back, legs, arms — and abs, calves only in the first week. */
function history(): Workout[] {
  const out: Workout[] = [];
  const day = (iso: string, k: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10);
  for (let w = 0; w < 4; w++) {
    const extra = w === 0 ? [ex('cable_crunch', n(2)), ex('standing_calf_raise', n(2))] : [];
    out.push(workout(day('2026-11-30', 7 * w), [ex('barbell_bench_press', n(4)), ex('lat_pulldown', n(4)), ex('leg_extension', n(4)), ex('barbell_curl', n(2)), ...extra], { startTime: '18:00', endTime: '19:00' }));
    out.push(workout(day('2026-12-03', 7 * w), [ex('pec_deck', n(4)), ex('seated_cable_row', n(4)), ex('seated_leg_curl', n(4)), ex('lateral_raise', n(2)), ...extra], { startTime: '18:00', endTime: '19:00' }));
  }
  return out;
}
const planOf = (d: AppData, now: Date) => generateWorkout({ data: d, analysis: analyze(d, now), now });
const total = (g: ReturnType<typeof planOf>) => g.items.reduce((s, i) => s + i.setCount, 0);

describe('the plan', () => {
  const monday = at('2026-12-28', '17:00');
  it('abs and calves, not trained for weeks, are in a normal-size plan now', () => {
    const ids = planOf(fresh(history(), { workoutSets: 14 }), monday).items.map((i) => i.exerciseId);
    expect(ids).toContain('cable_crunch');
    expect(ids).toContain('standing_calf_raise');
  });
  it('never plans more sets than the size, and a bigger size plans more', () => {
    const t = [8, 12, 18, 24].map((s) => total(planOf(fresh(history(), { workoutSets: s }), monday)));
    [8, 12, 18, 24].forEach((s, i) => expect(t[i], `size ${s}`).toBeLessThanOrEqual(s));
    expect(t[0]).toBeLessThan(t[2]);
    expect(t[2]).toBeGreaterThanOrEqual(16);
  });
  it('sets already done today use up the size', () => {
    const d = fresh([...history(), workout('2026-12-28', [ex('barbell_bench_press', n(4)), ex('lat_pulldown', n(4))], { startTime: '08:00', endTime: '08:40' })], { workoutSets: 12 });
    expect(setsDoneToday(d, '2026-12-28')).toBe(8);
    const g = planOf(d, monday);
    expect(total(g)).toBeLessThanOrEqual(4);
    const full = planOf({ ...d, settings: { ...d.settings, workoutSets: 8 } }, monday);
    expect(full.items).toEqual([]);
    expect(full.notes.join(' ')).toMatch(/8 sets done, size 8/);
  });
  it('does not shrink itself: planning, doing the plan and planning again for eight weeks keeps the size', () => {
    let ws = history();
    const sizes: number[] = [];
    for (let k = 0; k < 16; k++) {
      const date = new Date(Date.parse('2026-12-28T00:00:00Z') + (Math.floor(k / 2) * 7 + (k % 2) * 3) * 86_400_000).toISOString().slice(0, 10);
      const g = planOf(fresh(ws, { workoutSets: 18 }), at(date, '17:00'));
      sizes.push(total(g));
      ws = [...ws, workout(date, g.items.map((i) => ex(i.exerciseId, n(i.setCount), i.equipmentId, { variation: i.variation })), { startTime: '17:00', endTime: '18:00' })];
    }
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(15);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(18);
    const last = analyze(fresh(ws, { workoutSets: 18 }), at('2027-02-21')); // the Sunday of the eighth week
    for (const m of ['chest', 'lats', 'quads', 'hamstrings', 'biceps', 'calves', 'abs'] as MuscleId[]) expect(last.muscles.find((x) => x.muscle === m)!.completed, m).toBeGreaterThanOrEqual(2);
  });
});

describe('Today shows only what fits', () => {
  const mw = (muscle: MuscleId, left: number, today: number) => ({ muscle, remainingToPreferred: left, todayOpen: today, todayBlocked: false }) as unknown as MuscleWeek;
  it('a muscle the plan has no room for goes to "next time"; the shown number is the planned one', () => {
    const ms = [mw('chest', 9, 5), mw('lats', 9, 5), mw('abs', 6, 3), mw('calves', 0, 0)];
    const g = weekGroups(ms, { chest: 3, abs: 4, lats: 0.25 });
    expect(g.map((x) => [x.group, x.muscles.map((m) => m.muscle)])).toEqual([['today', ['chest', 'abs']], ['later', ['lats']], ['done', ['calves']]]);
    expect(weekGroups(ms, null)[0].muscles.map((m) => m.muscle)).toEqual(['chest', 'lats', 'abs']);
  });
  it('fitsToday: a full plan gives its sets per muscle, never more than today’s share; a plan with room left hides nothing', () => {
    const now = at('2026-12-28', '17:00');
    const d = fresh(history(), { workoutSets: 8 });
    const a = analyze(d, now);
    const f = fitsToday(d, a, now)!;
    expect(f).not.toBeNull();
    for (const m of TRACKED_MUSCLES) expect(f[m] ?? 0, m).toBeLessThanOrEqual(a.muscles.find((x) => x.muscle === m)!.todayOpen + 1e-9);
    expect(Object.values(f).some((v) => (v ?? 0) >= 2)).toBe(true);
    const big = fresh(history(), { workoutSets: 40 });
    expect(fitsToday(big, analyze(big, now), now)).toBeNull();
  });
});
