/**
 * What the workout size reaches (owner 2026-12-30): with this many working sets per workout and the owner's usual number
 * of workouts a week, which share of the weekly targets can their own exercises cover? An ESTIMATE for the plan card, so
 * that a workout that is too small for the targets is visible. It never changes the size, a target or a plan.
 *
 * Hands out the week's sets one by one: each goes to the muscle furthest behind its own target (as the planner does), with
 * the familiar exercise that gives the open muscles most. A muscle gets at most one session's cap per workout.
 */
import type { MuscleId } from './types';

type Coef = Partial<Record<MuscleId, number>>;

export interface ReachInput {
  setsPerWorkout: number;
  workoutsPerWeek: number;
  /** Coefficients of the exercises the owner does. */
  exercises: Coef[];
  targets: { muscle: MuscleId; target: number; cap: number }[];
}

/**
 * Real plans cover a little less than this ideal hand-out: whole exercises of ≥ 2 sets, recovery, leftovers under 1.5 sets.
 * Measured on 12 simulated rhythms (2–4 workouts × 15–30 sets, 6 weeks each): plan ÷ ideal 0.90–0.97.
 */
export const PLAN_EFFICIENCY = 0.92;

/** Average share (0–1) of the targets covered, over the muscles some exercise trains directly (≥ 0.75); null = unknown. */
export function targetReach({ setsPerWorkout, workoutsPerWeek, exercises, targets }: ReachInput): number | null {
  const rows = targets.filter((t) => t.target > 0 && exercises.some((e) => (e[t.muscle] ?? 0) >= 0.75));
  if (!rows.length || workoutsPerWeek <= 0 || setsPerWorkout <= 0) return null;
  const goal = new Map(rows.map((t) => [t.muscle, Math.min(t.target, t.cap * workoutsPerWeek)]));
  const target = new Map(rows.map((t) => [t.muscle, t.target]));
  const done = new Map<MuscleId, number>(rows.map((t) => [t.muscle, 0]));
  const open = (m: MuscleId) => Math.max(0, (goal.get(m) ?? 0) - (done.get(m) ?? 0));
  for (let n = Math.round(setsPerWorkout * workoutsPerWeek); n > 0; n--) {
    const next = rows.map((t) => t.muscle).filter((m) => open(m) >= 0.5)
      .sort((a, b) => done.get(a)! / target.get(a)! - done.get(b)! / target.get(b)!)[0];
    if (!next) break;
    const gain = (e: Coef) => (Object.entries(e) as [MuscleId, number][]).reduce((s, [m, c]) => s + (goal.has(m) ? Math.min(open(m), c) / target.get(m)! : 0), 0);
    const best = exercises.filter((e) => (e[next] ?? 0) >= 0.75).sort((a, b) => gain(b) - gain(a))[0];
    for (const [m, c] of Object.entries(best) as [MuscleId, number][]) if (done.has(m)) done.set(m, done.get(m)! + c);
  }
  return (PLAN_EFFICIENCY * rows.reduce((s, t) => s + Math.min(1, done.get(t.muscle)! / t.target), 0)) / rows.length;
}

/** From this share on nothing is suggested. */
export const REACH_ENOUGH = 0.85;
/** A larger size or one more workout is named only when it covers at least this much more. */
export const REACH_GAIN = 0.05;
/** The next size that is offered: this many more sets per workout. */
export const SIZE_STEP = 5;
/** Never offered above this size: a workout does not have to get longer and longer (the owner may still choose more). */
export const SIZE_OFFER_MAX = 30;
/** One more workout a week is named only up to this many usual workouts. */
export const WORKOUTS_OFFER_MAX = 4;
