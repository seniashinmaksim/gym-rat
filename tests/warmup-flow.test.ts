/**
 * Owner 2026-12-30: warm-ups that can be stopped, are not asked for when they are not needed, and never disturb the
 * comparison with last time. Hand-computed; all numbers synthetic.
 */
import { describe, expect, it } from 'vitest';
import { SEED_BY_ID } from '../src/data/exercises';
import { DEFAULT_QUALITY } from '../src/domain/defaults';
import { countsAsWarmup, lastSameSlot, logSet, prefillNext, setDelta, setNumber } from '../src/domain/liveFlow';
import { warmupFor } from '../src/domain/progression';
import { warmupsDeclined } from '../src/domain/prescription';
import type { ExerciseTarget, WorkoutExercise } from '../src/domain/types';
import { ex, set } from './fixtures';

const m = DEFAULT_QUALITY;
const T0 = Date.parse('2026-12-29T18:00:00Z');
const wu = [{ weightKg: 35, reps: 8 }, { weightKg: 50, reps: 4 }, { weightKg: 60, reps: 2 }];
const target: ExerciseTarget = { sets: 3, weightKg: 70, reps: [{ min: 8, max: 12 }], engine: 'presc-1', warmups: wu };
const w3 = wu.map((x, i) => set(x.weightKg, x.reps, null, { id: `w${i}`, type: 'warmup', typeSource: 'owner' }));

describe('comparison with last time ignores warm-ups', () => {
  const last = ex('back_squat', [...w3.map((s) => ({ ...s, id: `l${s.id}` })), set(70, 10, null, { id: 'l1' }), set(70, 9, null, { id: 'l2' })]);
  it('three warm-ups today, none / three last time: 8 against 10 is -2, never +2', () => {
    const today = ex('back_squat', [...w3, set(70, 8, null, { id: 'a' }), set(70, 9, null, { id: 'b' })]);
    expect(setDelta(today, 'a', last)).toEqual({ kind: 'down', reps: -2, kg: null });
    expect(setDelta(today, 'b', last)).toEqual({ kind: 'same', reps: 0, kg: null });
    const lastNoWarm = ex('back_squat', [set(70, 10, null), set(70, 9, null), set(70, 8, null), set(70, 6, null)]);
    expect(setDelta(today, 'a', lastNoWarm)).toEqual({ kind: 'down', reps: -2, kg: null });
  });
  it('a warm-up itself is not compared, and numbers count working sets only', () => {
    const today = ex('back_squat', [...w3, set(70, 8, null, { id: 'a' }), set(70, 9, null, { id: 'b' })]);
    expect(setDelta(today, 'w0', last)).toBeNull();
    expect([setNumber(today, 'w0'), setNumber(today, 'a'), setNumber(today, 'b'), setNumber(today, null)]).toEqual([null, 1, 2, 3]);
  });
  it('"last time" for the next set is the same WORKING set: after 3 warm-ups the first (70 x 10), after one set the second', () => {
    expect(lastSameSlot(ex('back_squat', w3), last)).toMatchObject({ weightKg: 70, reps: 10 });
    expect(lastSameSlot(ex('back_squat', [...w3, set(70, 10, null)]), last)).toMatchObject({ weightKg: 70, reps: 9 });
  });
});

describe('stopping warm-ups midway', () => {
  it('is remembered on the exercise and keeps the warm-ups already done', () => {
    let e: WorkoutExercise = { ...ex('back_squat', []), target };
    e = logSet(e, { weightKg: 35, reps: 8, loadMode: 'total', warmup: true }, T0, 's1', m);
    expect(prefillNext(e, null).warmup).toEqual({ n: 2, of: 3 });
    const stopped = { ...e, warmupsEnded: true };
    expect(prefillNext(stopped, null)).toMatchObject({ weightKg: 70, reps: 8, from: 'plan' });
    expect(prefillNext(stopped, null).warmup).toBeUndefined();
    expect(stopped.sets[0].type).toBe('warmup');
  });
  it('a set heavier than the last planned warm-up is a working set; assistance the other way round', () => {
    // last planned warm-up 60: 60 and 35 are warm-ups, 62.5 and 70 are not
    expect([35, 60, 62.5, 70].map((kg) => countsAsWarmup(wu, kg, 'total'))).toEqual([true, true, false, false]);
    // assisted: planned warm-up 40 kg of help; 40 or 45 = easier = warm-up; 30 = harder = working
    expect([45, 40, 30].map((kg) => countsAsWarmup([{ weightKg: 40, reps: 5 }], kg, 'assisted'))).toEqual([true, true, false]);
    expect(countsAsWarmup([], 20, 'total')).toBe(false);
  });
});

describe('no warm-up where none is needed (warmupFor)', () => {
  const n = (id: string, kg: number | null, prior: number) => warmupFor(SEED_BY_ID[id], kg, 2.5, prior).sets.length;
  it('body weight without added load: none; with a belt: one body-weight set', () => {
    expect([n('pull_up', 0, 0), n('pull_up', null, 0), n('dips', 0, 0), n('push_up', null, 0)]).toEqual([0, 0, 0, 0]);
    expect(warmupFor(SEED_BY_ID.pull_up, 10, 2.5, 0).sets).toEqual([{ weight: 0, reps: 5 }]);
  });
  it('isolation: one when cold, none after one set for that muscle', () => {
    expect([n('cable_curl', 25, 0), n('cable_curl', 25, 1), n('cable_curl', 25, 3)]).toEqual([1, 0, 0]);
  });
  it('machine / cable compounds: two when cold, none after two sets', () => {
    expect([n('lat_pulldown', 60, 0), n('lat_pulldown', 60, 2), n('machine_chest_press', 60, 3)]).toEqual([2, 0, 0]);
  });
  it('heavy free weights, leg press and squat machines keep one light set', () => {
    expect([n('back_squat', 100, 3), n('incline_dumbbell_press', 30, 2), n('smith_squat', 80, 2), n('romanian_deadlift', 80, 2), n('leg_press', 160, 4), n('hack_squat', 100, 2)]).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe('warm-ups you never do are not offered again', () => {
  const offered = (sets: WorkoutExercise['sets']) => ({ ...ex('cable_curl', sets), target: { ...target, warmups: [{ weightKg: 15, reps: 8 }] } });
  const skip = offered([set(25, 10, null)]);
  const did = offered([set(15, 8, null, { type: 'warmup', typeSource: 'owner' }), set(25, 10, null)]);
  const notOffered = ex('cable_curl', [set(25, 10, null)]);
  it('three offers skipped in a row -> stop; one warm-up done since -> offered again', () => {
    expect(warmupsDeclined([skip, skip])).toBe(false);
    expect(warmupsDeclined([did, skip, skip, skip])).toBe(true);
    expect(warmupsDeclined([skip, skip, skip, notOffered, notOffered])).toBe(true); // stays off
    expect(warmupsDeclined([skip, skip, skip, did])).toBe(false);
    expect(warmupsDeclined([notOffered, notOffered, notOffered])).toBe(false);
  });
});
