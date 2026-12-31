/**
 * Split and push-pull training (owner 2026-12-31): the day type is learned, a once-a-week muscle gets its whole week in one
 * session, a weekly exercise is a regular one, and a plateau is judged over weeks. Expected values worked out by hand.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/domain/analysis';
import { addDays } from '../src/domain/dates';
import { suggestNext } from '../src/domain/optimality';
import { fitsToday, generateWorkout } from '../src/domain/planner';
import { classifyTrend, type SessionPerf } from '../src/domain/progression';
import { isRegular, readinessReport } from '../src/domain/readiness';
import { sessionCapFor } from '../src/domain/splitDay';
import type { MuscleId, Workout } from '../src/domain/types';
import { data, ex, set, workout } from './fixtures';

const MON = '2026-06-01';
type Day = [string, number][];
const PUSH: Day = [['incline_dumbbell_press', 4], ['pec_deck', 3], ['lateral_raise', 4], ['triceps_pushdown_rope', 4]];
const PULL: Day = [['lat_pulldown', 4], ['seated_cable_row', 4], ['reverse_pec_deck', 3], ['machine_biceps_curl', 4]];
const LEGS: Day = [['back_squat', 4], ['romanian_deadlift', 3], ['leg_extension', 3], ['seated_leg_curl', 3], ['standing_calf_raise', 4]];
const CHEST: Day = [['incline_dumbbell_press', 4], ['machine_chest_press', 3], ['pec_deck', 3]];
const BACK: Day = [['lat_pulldown', 4], ['seated_cable_row', 4], ['dumbbell_row', 3]];
const SHOULDERS: Day = [['machine_shoulder_press', 4], ['lateral_raise', 4], ['reverse_pec_deck', 4]];
const ARMS: Day = [['machine_biceps_curl', 4], ['triceps_pushdown_rope', 4], ['hammer_curl', 3]];
const FULL: Day = [['incline_dumbbell_press', 3], ['lat_pulldown', 3], ['back_squat', 3], ['seated_leg_curl', 3], ['lateral_raise', 3], ['machine_biceps_curl', 2], ['triceps_pushdown_rope', 2]];

const make = (date: string, t: Day, extra: Partial<Workout> = {}) => workout(date, t.map(([id, n]) => ex(id, Array.from({ length: n }, () => set(40, 10, 2)))), { startTime: '17:00', endTime: '18:15', ...extra });
/** `days` days of a routine from Monday 2026-06-01; the day `days` itself is "today". */
const routine = (f: (d: number) => Day | null, days: number) => Array.from({ length: days }, (_, i) => i).flatMap((i) => { const t = f(i); return t ? [make(addDays(MON, i), t)] : []; });
const weekly = (m: Record<number, Day>) => (d: number) => m[d % 7] ?? null;
const at = (day: number, h = 17) => new Date(`${addDays(MON, day)}T${h}:00:00Z`);
const PPL = weekly({ 0: PUSH, 2: PULL, 4: LEGS });
const BRO = weekly({ 0: CHEST, 1: BACK, 2: LEGS, 3: SHOULDERS, 4: ARMS });
const m = (a: ReturnType<typeof analyze>, id: MuscleId) => a.muscles.find((x) => x.muscle === id)!;

describe('the day type is learned from the owner’s own workouts', () => {
  it('fixed weekdays: Monday push, Wednesday pull, Friday legs', () => {
    const d = data(routine(PPL, 42));
    for (const [day, muscle, not] of [[42, 'chest', 'quads'], [44, 'lats', 'chest'], [46, 'quads', 'lats']] as const) {
      const a = analyze(data(routine(PPL, day)), at(day));
      expect(a.split?.types).toHaveLength(3);
      expect(a.split?.today?.muscles).toContain(muscle);
      expect(a.split?.today?.muscles).not.toContain(not);
    }
    expect(d.workouts).toHaveLength(18);
  });
  it('a rotation without fixed weekdays: 3 days on, 1 off', () => {
    const f = (d: number) => (d % 4 === 3 ? null : [PUSH, PULL, LEGS][(d - Math.floor(d / 4)) % 3]);
    // Day 40: 40 − 10 = 30 → push; day 41 → pull; day 42 → legs.
    for (const [day, muscle] of [[40, 'chest'], [41, 'lats'], [42, 'quads']] as const) {
      const a = analyze(data(routine(f, day)), at(day));
      expect(a.split?.today?.muscles).toContain(muscle);
      expect(a.split?.basis).toBe('rotation');
    }
  });
  it('push / pull / legs / upper: four kinds, although an upper day holds a whole push day', () => {
    const UPPER: Day = [['machine_chest_press', 3], ['seated_cable_row', 3], ['lateral_raise', 3], ['machine_biceps_curl', 3], ['triceps_pushdown_rope', 3], ['lat_pulldown', 3]];
    const f = weekly({ 0: PUSH, 1: PULL, 2: LEGS, 4: UPPER });
    const kind = (day: number) => analyze(data(routine(f, day)), at(day)).split!;
    expect(kind(42).types).toHaveLength(4);
    expect(kind(42).today?.exercises).toContain('pec_deck');
    expect(kind(46).today?.muscles).toEqual(expect.arrayContaining(['chest', 'lats']));
  });
  it('days without any pattern are not a split', () => {
    const mix = [PUSH, LEGS, LEGS, PULL, PUSH, PULL, PULL, LEGS, PUSH, PUSH, LEGS, PULL, PULL, PUSH, LEGS, LEGS, PUSH, PULL];
    const gaps = [0, 1, 4, 5, 8, 10, 11, 15, 16, 19, 20, 24, 26, 27, 30, 32, 35, 36];
    expect(analyze(data(mix.map((t, i) => make(addDays(MON, gaps[i]), t))), at(38)).split).toBeNull();
  });
  it('whole-body training, varied or not, has no day type: nothing changes for it', () => {
    expect(analyze(data(routine(weekly({ 0: FULL, 3: FULL }), 56)), at(56)).split).toBeNull();
    expect(analyze(data(routine(PPL, 7)), at(7)).split).toBeNull(); // 3 workouts are not a pattern
  });
  it('what was already trained today, and above all the owner’s own choice, decide', () => {
    const ws = routine(PPL, 42);
    const started = analyze(data([...ws, make(addDays(MON, 42), [['back_squat', 2]])]), at(42));
    expect(started.split?.basis).toBe('started');
    expect(started.split?.today?.muscles).toContain('quads');
    const legs = started.split!.types.find((t) => t.muscles.includes('quads'))!;
    const d = data(ws);
    const choose = (day: string, date = addDays(MON, 42)) => analyze({ ...d, settings: { ...d.settings, dayChoice: { date, day } } }, at(42)).split!;
    expect(choose(legs.key).today?.key).toBe(legs.key);
    expect(choose(legs.key).basis).toBe('chosen');
    expect(choose('all').today).toBeNull();
    expect(choose(legs.key, addDays(MON, 41)).today?.muscles).toContain('chest'); // yesterday's choice is over
  });
});

describe('a muscle trained once a week may get its whole week in one session', () => {
  it('limit = target ÷ days a week, never below the usual limit, never above the target', () => {
    expect(sessionCapFor(5, 9, 1)).toBe(9);
    expect(sessionCapFor(5, 9, 1.5)).toBe(6);
    expect(sessionCapFor(5, 9, 1.75)).toBe(6); // 5.14 → 6
    expect(sessionCapFor(5, 9, 2)).toBe(5); // 4.5 → 5
    expect(sessionCapFor(5, 9, 3)).toBe(5);
    expect(sessionCapFor(5, 9, 0.5)).toBe(9);
    expect(sessionCapFor(5, 9, 0)).toBe(5); // never trained directly: unknown
  });
  it('push day of a 3-day split: 9 chest sets due, not 5; twice a week stays at 5; whole body stays at 5', () => {
    expect(m(analyze(data(routine(PPL, 42)), at(42)), 'chest')).toMatchObject({ sessionCap: 9, todayShare: 9 });
    const six = weekly({ 0: PUSH, 1: PULL, 2: LEGS, 3: PUSH, 4: PULL, 5: LEGS });
    expect(m(analyze(data(routine(six, 42)), at(42)), 'chest').sessionCap).toBe(5);
    expect(m(analyze(data(routine(weekly({ 0: FULL, 3: FULL }), 42)), at(42)), 'chest').sessionCap).toBe(5);
  });
  it('the owner’s own limit in Settings still wins', () => {
    const d = data(routine(PPL, 42));
    expect(m(analyze({ ...d, settings: { ...d.settings, perSessionSetCap: 6 } }, at(42)), 'chest').sessionCap).toBe(6);
  });
});

describe('a regular exercise: ≥ 30 % of the workouts, or about every week', () => {
  it('counted in the last four 7-day blocks', () => {
    const today = addDays(MON, 28);
    const on = (...days: number[]) => days.map((x) => addDays(MON, x));
    expect(isRegular(on(0, 7, 14, 21), 20, today)).toBe(true); // 4 of 20 workouts = 20 %, but every week
    expect(isRegular(on(7, 14, 21), 20, today)).toBe(true); // 3 of 4 weeks
    expect(isRegular(on(14, 21), 20, today)).toBe(false);
    expect(isRegular(on(0, 21), 6, today)).toBe(true); // 33 % of the workouts
    expect(isRegular(on(21), 2, today)).toBe(false); // once is never regular
  });
  it('one muscle a day leaves the learning phase', () => {
    const d = data(routine(BRO, 49));
    expect(readinessReport(d, analyze(d, at(49))).mode).toBe('full');
  });
});

describe('plan and suggestions follow the day', () => {
  it('push day: only push-day muscles; legs waiting for their day are “next time”', () => {
    const d0 = data(routine(PPL, 42));
    const d = { ...d0, settings: { ...d0.settings, workoutSets: 18 } };
    const a = analyze(d, at(42));
    const g = generateWorkout({ data: d, analysis: a, now: at(42), locationId: 'gym_a' });
    const ids = g.items.map((x) => x.exerciseId);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((x) => PUSH.some(([p]) => p === x))).toBe(true);
    expect(g.items.reduce((s, x) => s + (x.contributes.chest ?? 0), 0)).toBeGreaterThanOrEqual(7);
    const fits = fitsToday(d, a, at(42), null, g)!;
    expect(fits.quads).toBe(0);
    expect(fits.chest).toBeGreaterThan(0);
    const s = suggestNext({ data: d, analysis: a, workout: null });
    expect(a.split!.today!.muscles).toContain(s.groups[0].muscle);
  });
  it('“whole body” chosen: the plan is no longer limited to the day', () => {
    const d0 = data(routine(PPL, 42));
    const d = { ...d0, settings: { ...d0.settings, workoutSets: 30, dayChoice: { date: addDays(MON, 42), day: 'all' } } };
    const g = generateWorkout({ data: d, analysis: analyze(d, at(42)), now: at(42), locationId: 'gym_a' });
    expect(g.items.some((x) => !PUSH.some(([p]) => p === x.exerciseId))).toBe(true);
  });
  it('a skipped day moves a rotation on: the day that was missed comes next', () => {
    const f = (d: number) => (d % 4 === 3 ? null : [PUSH, PULL, LEGS][(d - Math.floor(d / 4)) % 3]);
    const ws = routine(f, 41); // day 40 = push; day 41 (pull) was missed
    expect(analyze(data(ws), at(42)).split?.today?.muscles).toContain('lats');
  });
  it('a muscle no day trains directly may be planned on any day', () => {
    // Abs were trained in two workouts only (long enough ago), so they belong to no day type.
    const ws = routine(PPL, 42);
    ws[3].exercises.push(ex('cable_crunch', [set(40, 12, 2), set(40, 12, 2)]));
    ws[7].exercises.push(ex('cable_crunch', [set(40, 12, 2), set(40, 12, 2)]));
    const d0 = data(ws);
    const d = { ...d0, settings: { ...d0.settings, workoutSets: 30 } };
    const g = generateWorkout({ data: d, analysis: analyze(d, at(42)), now: at(42), locationId: 'gym_a' });
    expect(g.items.map((x) => x.exerciseId)).toContain('cable_crunch');
  });
  it('following the app’s own plan for ten weeks never mixes the days (6-day and rotating push / pull / legs)', () => {
    for (const f of [weekly({ 0: PUSH, 1: PULL, 2: LEGS, 3: PUSH, 4: PULL, 5: LEGS }), (d: number) => (d % 4 === 3 ? null : [PUSH, PULL, LEGS][(d - Math.floor(d / 4)) % 3])]) {
      const ws = routine(f, 28);
      for (let i = 28; i < 98; i++) {
        const own = f(i);
        if (!own) continue;
        const d0 = data(ws);
        const d = { ...d0, settings: { ...d0.settings, workoutSets: 15 } };
        const g = generateWorkout({ data: d, analysis: analyze(d, at(i)), now: at(i), locationId: 'gym_a' });
        const strange = g.items.filter((x) => !own.some(([id]) => id === x.exerciseId)).map((x) => x.exerciseId);
        expect({ day: i, strange }).toEqual({ day: i, strange: [] });
        // Nothing due (rare): the owner does the usual day anyway — a skipped day would rightly move the rotation on.
        ws.push(make(addDays(MON, i), g.items.length ? g.items.map((x) => [x.exerciseId, x.setCount]) : own));
      }
    }
  }, 60_000);
});

describe('plateau and progress are judged over weeks, whatever the rhythm', () => {
  const s = (days: number[], ys: number[]) => days.map((x, i) => ({ workoutId: `w${i}`, date: addDays(MON, x), index: ys[i], indexKind: 'load', topWeight: 40, fatigued: false, representative: true, sets: [] }) as unknown as SessionPerf);
  const last = (days: number[]) => addDays(MON, days[days.length - 1]);
  const thrice = [0, 2, 4, 7, 9, 11, 14, 16, 18, 21, 23, 25, 28, 30, 32, 35, 37, 39];
  const once = [0, 7, 14, 21, 28, 35, 42, 49];
  it('flat, three times a week for six weeks → plateau (six sessions alone span only 11 days)', () => {
    const ys = thrice.map((_, i) => (i === 4 ? 101 : i % 2 ? 100.5 : 100));
    expect(classifyTrend(s(thrice, ys), last(thrice)).cls).toBe('plateau');
  });
  it('+0.6 % a week is progress at both rhythms', () => {
    expect(classifyTrend(s(thrice, thrice.map((x) => 100 + 0.6 * x / 7)), last(thrice)).cls).toBe('progressing');
    expect(classifyTrend(s(once, once.map((x) => 100 + 0.6 * x / 7)), last(once)).cls).toBe('progressing');
  });
  it('four weeks of growth, then four flat weeks → not progress any more, a possible plateau', () => {
    const days = Array.from({ length: 24 }, (_, i) => Math.floor(i / 3) * 7 + (i % 3) * 2); // Mon, Wed, Fri × 8 weeks
    const ys = days.map((_, i) => (i < 12 ? 100 + i : 111)); // 100 … 111, then 111
    expect(classifyTrend(s(days, ys), last(days)).cls).toBe('plateau');
  });
  it('once a week, growing with a bad last two weeks (no new best) → not a plateau', () => {
    // Slope over 8 weeks stays clearly positive: 100 100.8 101.5 102.2 103 103.8 103.4 103.6.
    expect(classifyTrend(s(once, [100, 100.8, 101.5, 102.2, 103, 103.8, 103.4, 103.6]), last(once)).cls).not.toBe('plateau');
  });
  it('once a week and flat → still a possible plateau', () => {
    expect(classifyTrend(s(once, [100, 101, 100, 100.5, 100, 100.5, 100, 100.5]), last(once)).cls).toBe('plateau');
  });
  it('less than three weeks is never a plateau', () => {
    const days = thrice.slice(0, 8); // 16 days
    expect(classifyTrend(s(days, days.map(() => 100)), last(days)).cls).toBe('stable');
  });
});
