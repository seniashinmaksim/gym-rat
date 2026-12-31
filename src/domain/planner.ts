/**
 * Adaptive Full Body planner ("plan-1", Part 5 E.3 + E.9). Built ON the existing engine — no second model:
 *   analyze()        weekly targets, today's capped catch-up-free share, recovery entering today, trends
 *   prescribe()      loads (double progression on real increments), reps, RIR, rest, warm-ups per key
 *   exerciseChoice   availability at this gym, safety, alternatives
 *   readiness        operating mode and calibration per exercise × machine × configuration
 *
 * Steps: personal library → patterns → session muscle budget (today's share minus recovery holds) →
 * selection with fractional contributions (indirect work counts, no overshoot, familiar + available
 * first) → order (fatigue cost, priorities, usual position) → prescriptions with SESSION-level set
 * allocation → calibration labels. During the workout `replanPending` re-prescribes everything not yet
 * started from what was ACTUALLY done (any order). Nothing here writes data; the UI stores the snapshot
 * (`Workout.generated`) separately from what is performed.
 */
import { activeMoves, forwardChecks } from './sequence';
import { REACH_ENOUGH, REACH_GAIN, SIZE_OFFER_MAX, SIZE_STEP, WORKOUTS_OFFER_MAX, targetReach } from './reach';
import type { AppData } from './appdata';
import { diffDays, localNowParts } from './dates';
import { L, num, ruPlural } from '../i18n/core';
import { availableEquipment, exerciseSessionCounts, priorWorkouts, safetyLine, usualExerciseCount } from './exerciseChoice';
import { FATIGUE_LABEL, FATIGUE_RANK, fatigueCostOf, significantMuscles } from './fatigue';
import { MUSCLE_BY_ID, TRACKED_MUSCLES, muscleName } from './muscles';
import { prescribe, PRESCRIPTION_ENGINE, type Prescription } from './prescription';
import { progressionKey } from './progression';
import { countedSetCount, isCounted } from './quality';
import { MAJOR_MUSCLES, isRegular, readinessReport, type OperatingMode, type ReadinessLevel, type ReadinessReport } from './readiness';
import { resolveCoefficients, MACHINE_KINDS } from './registry';
import { onDay } from './splitDay';
import { sessionMuscleEffective, computeVolume } from './volume';
import type { analyze } from './analysis';
import type { ExerciseDef, GeneratedPlanSnapshot, MuscleId, PlanDecision, Variation, Workout, WorkoutExercise, WorkoutSet, ExerciseTarget } from './types';
import { PREFERRED_EXERCISE_IDS } from '../data/exercises';

type Analysis = ReturnType<typeof analyze>;

export const PLANNER_ENGINE = 'plan-1';
const MAX_SETS = { isolation: 4, compound: 5 } as const;
/** A muscle needs this many open effective sets to get an exercise of its own today. */
export const MIN_OPEN = 1.5;
/** Points for an exercise the owner usually does on today's kind of day (split training). */
export const DAY_EXERCISE = 6;
/** Fewest working sets for a planned exercise (one set alone is rarely worth the setup). */
export const MIN_ITEM_SETS = 2;
/** A muscle "falls behind" another when it got at least this much less of its own target in the last 2 full weeks. */
export const LAG = 0.2;

/**
 * ONE set-allocation routine for the plan and the live re-plan (Part 7 G.1 #10, audit C-4). The target muscle is the
 * directly trained one (coefficient ≥ 0.75, else ≥ 0.5) with the largest open need ÷ coefficient; sets = need ÷
 * coefficient (0 when that is under half a set), at most `maxSets`, then fewer while any directly trained muscle (or the
 * target) would go more than half a set over its open share. The caller subtracts sets × coefficient from `open`.
 */
export function allocateSets(contributions: Partial<Record<MuscleId, number>>, open: Partial<Record<MuscleId, number>>, maxSets: number): { sets: number; target: MuscleId | null } {
  const all = (Object.entries(contributions) as [MuscleId, number][]).filter(([, c]) => (c ?? 0) > 0);
  const direct = all.filter(([, c]) => c >= 0.75);
  const pool = direct.length ? direct : all.filter(([, c]) => c >= 0.5);
  if (!pool.length) return { sets: 0, target: null };
  let [target, coef] = pool[0];
  for (const [m, c] of pool) if ((open[m] ?? 0) / c > (open[target] ?? 0) / coef + 1e-9) { target = m; coef = c; }
  const need = open[target] ?? 0;
  let n = need / coef < 0.5 ? 0 : Math.max(1, Math.min(maxSets, Math.round(need / coef)));
  const over = (k: number) => all.some(([m, c]) => (c >= 0.75 || m === target) && k * c > (open[m] ?? 0) + 0.5);
  while (n > 1 && over(n)) n--;
  return { sets: n, target };
}

// ---------------------------------------------------------------- personal library + patterns

export type LibraryStatus = 'frequent' | 'occasional' | 'tried' | 'old';

export interface LibraryEntry {
  key: string;
  exerciseId: string;
  equipmentId: string | null;
  variation?: Variation;
  sessions: number;
  sessions8w: number;
  /** Share of the last-8-week workouts containing it. */
  share: number;
  lastUsed: string | null;
  gyms: string[];
  status: LibraryStatus;
  preferred: boolean;
  /** Median position in the session, 0 = first … 1 = last. */
  medianPosition: number | null;
  /** Sessions among the owner's last 6 workouts (recency: a recent switch outweighs an old habit). */
  recent6: number;
  calibration: ReadinessLevel;
}

export interface Patterns {
  usualCount: number;
  /** Median working sets per session in 8 weeks (null = no history). */
  usualSets: number | null;
  medianDurationMin: number | null;
  sessionsPerWeek: number;
}

const med = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const performed = (e: WorkoutExercise) => e.sets.some((s) => isCounted(s) && s.type === 'working');

export function buildLibrary(data: AppData, analysis: Analysis, readiness: ReadinessReport, current: Workout | null = null): LibraryEntry[] {
  const today = analysis.today;
  const hist = priorWorkouts(data, current).filter((w) => w.date <= today);
  const recent8 = hist.filter((w) => diffDays(today, w.date) <= 56);
  const byKey = new Map<string, { ex: WorkoutExercise; dates: string[]; ids: Set<string>; recent: Set<string>; gyms: Set<string>; pos: number[] }>();
  for (const w of [...hist].sort((a, b) => a.date.localeCompare(b.date))) {
    const done = w.exercises.filter(performed);
    done.forEach((e, i) => {
      const key = progressionKey(e, w, analysis.registry.get(e.exerciseId));
      const g = byKey.get(key) ?? { ex: e, dates: [], ids: new Set<string>(), recent: new Set<string>(), gyms: new Set<string>(), pos: [] };
      g.ex = e;
      g.dates.push(w.date);
      g.ids.add(w.id);
      if (diffDays(today, w.date) <= 56) g.recent.add(w.id);
      if (w.locationId) g.gyms.add(w.locationId);
      g.pos.push(done.length > 1 ? i / (done.length - 1) : 0);
      byKey.set(key, g);
    });
  }
  const levels = new Map(readiness.keys.map((k) => [k.key, k.level]));
  const last6 = new Set([...hist].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6).map((w) => w.id));
  const favs = new Set(data.equipment.filter((e) => e.favorite).map((e) => e.id));
  const out: LibraryEntry[] = [];
  for (const [key, g] of byKey) {
    const share = recent8.length ? g.recent.size / recent8.length : 0;
    const sessions = g.ids.size;
    const status: LibraryStatus = isRegular([...g.dates].filter((d) => diffDays(today, d) <= 56), recent8.length, today) ? 'frequent' : g.recent.size >= 1 && sessions >= 3 ? 'occasional' : sessions <= 2 ? 'tried' : 'old';
    out.push({
      key, exerciseId: g.ex.exerciseId, equipmentId: g.ex.equipmentId, variation: g.ex.variation, sessions, sessions8w: g.recent.size, share,
      lastUsed: g.dates[g.dates.length - 1] ?? null, gyms: [...g.gyms], status,
      preferred: PREFERRED_EXERCISE_IDS.includes(g.ex.exerciseId) || (!!g.ex.equipmentId && favs.has(g.ex.equipmentId)),
      medianPosition: med(g.pos), calibration: levels.get(key) ?? 'INSUFFICIENT_DATA', recent6: [...g.ids].filter((x) => last6.has(x)).length,
    });
  }
  return out;
}

export function sessionPatterns(data: AppData, analysis: Analysis, current: Workout | null = null): Patterns {
  const hist = priorWorkouts(data, current);
  const recent = hist.filter((w) => diffDays(analysis.today, w.date) >= 0 && diffDays(analysis.today, w.date) <= 56);
  return {
    usualCount: usualExerciseCount(hist, analysis.today),
    usualSets: med(recent.map((w) => w.exercises.reduce((n, e) => n + countedSetCount(e.sets, ['working']), 0)).filter((n) => n > 0)),
    medianDurationMin: med(recent.map((w) => w.durationMin ?? 0).filter((d) => d > 0)),
    sessionsPerWeek: analysis.avgSessionsPerWeek,
  };
}

// ---------------------------------------------------------------- learning from decisions

export interface PlanPreferences {
  /** gym → exercise ids to avoid there (≥ 3 non-equipment replacements / skips). */
  avoid: Map<string, Set<string>>;
  /** gym → exercise ids preferred there (chosen ≥ 3 times as a replacement for something else). */
  prefer: Map<string, Set<string>>;
  /** Exercises with a pain-related skip/replace in the last 7 days (safety, not preference). */
  painHold: Set<string>;
}

/**
 * Only repeated (≥ 3) decisions at the same gym shift preferences. Decisions with reason "busy" (equipment
 * occupied) and "pain" are never preferences; later / reorder / busy are logistics and never count.
 */
export function planPreferences(data: AppData, today: string): PlanPreferences {
  const avoidN = new Map<string, number>();
  const preferN = new Map<string, number>();
  const painHold = new Set<string>();
  for (const w of data.workouts) {
    const gym = w.locationId ?? '';
    for (const d of w.planDecisions ?? []) {
      if (d.reason === 'pain') {
        if (diffDays(today, w.date) <= 7) painHold.add(d.exerciseId);
        continue;
      }
      if (d.reason === 'busy' || (d.action !== 'replaced' && d.action !== 'skipped')) continue;
      avoidN.set(`${gym}|${d.exerciseId}`, (avoidN.get(`${gym}|${d.exerciseId}`) ?? 0) + 1);
      if (d.action === 'replaced' && d.replacement) preferN.set(`${gym}|${d.replacement.exerciseId}`, (preferN.get(`${gym}|${d.replacement.exerciseId}`) ?? 0) + 1);
    }
  }
  const toMap = (m: Map<string, number>) => {
    const out = new Map<string, Set<string>>();
    for (const [k, n] of m) if (n >= 3) {
      const [gym, id] = k.split('|');
      out.set(gym, (out.get(gym) ?? new Set()).add(id));
    }
    return out;
  };
  return { avoid: toMap(avoidN), prefer: toMap(preferN), painHold };
}

// ---------------------------------------------------------------- output types

export type Calibration = 'calibrated' | 'provisional' | 'needs_data';

export interface PlanItem {
  key: string;
  exerciseId: string;
  equipmentId: string | null;
  variation?: Variation;
  order: number;
  calibration: Calibration;
  fatigueCost: 'high' | 'moderate' | 'low';
  primary: MuscleId | null;
  /** Effective sets this item is planned to give each muscle (sets × coefficient). */
  contributes: Partial<Record<MuscleId, number>>;
  setCount: number;
  /** Fewer sets on purpose: more would still be recovering at the next usual session. */
  spared?: boolean;
  prescription: Prescription;
  /** Familiar? (history on this key) */
  familiar: boolean;
  safety: string | null;
  why: string[];
}

export interface GeneratedWorkout {
  engine: typeof PLANNER_ENGINE;
  createdAt: string;
  mode: OperatingMode;
  /** suggestions (learning) → prescriptions (provisional) → complete (full adaptive). */
  stage: 'suggestions' | 'prescriptions' | 'complete';
  locationId: string | null;
  items: PlanItem[];
  skippedMuscles: { muscle: MuscleId; reason: string }[];
  /** Open effective sets per muscle at the start (today's share − done today; 0 when recovering). */
  budget: Partial<Record<MuscleId, number>>;
  /** Effective sets the plan gives each muscle. */
  planned: Partial<Record<MuscleId, number>>;
  returning: { daysOff: number; stepDown: boolean } | null;
  notes: string[];
  readiness: ReadinessReport;
  /** The workout size stopped the plan while muscles still had sets open today: the rest is for next time. */
  full: boolean;
}

export interface GenerateInput {
  data: AppData;
  analysis: Analysis;
  now: Date;
  locationId?: string | null;
  readiness?: ReadinessReport;
  /** Exercise ids not to plan (replaced / unwanted). */
  exclude?: string[];
  /** Exercises that must be in the plan (a chosen replacement). */
  force?: { exerciseId: string; equipmentId: string | null; variation?: Variation }[];
  /** Equipment marked busy. */
  busy?: string[];
  maxItems?: number;
}

// ---------------------------------------------------------------- workout size

/** Smallest / largest own workout size (working sets). */
export const WORKOUT_SETS_RANGE = [6, 40] as const;

/**
 * Working sets of one planned workout: the owner's number (Settings; filled once with their usual size). Until it is
 * known: usual + 15 %, at least 8; no history → 24. A size that follows the last workouts exactly (× 1.0) would shrink
 * a little with every plan that does not fill it — hence a fixed number (owner 2026-12-30).
 */
export function workoutSize(s: { workoutSets?: number | null }, usualSets: number | null): number {
  if (s.workoutSets != null) return s.workoutSets;
  return usualSets != null ? Math.max(8, Math.round(usualSets * 1.15)) : 24;
}

/** The usual size to store as the owner's number the first time it can be known (≥ 3 workouts in 8 weeks); else null. */
export function usualWorkoutSets(data: AppData, analysis: Analysis): number | null {
  const n = data.workouts.filter((w) => diffDays(analysis.today, w.date) >= 0 && diffDays(analysis.today, w.date) <= 56 && w.exercises.some(performed)).length;
  const u = n >= 3 ? sessionPatterns(data, analysis).usualSets : null;
  return u == null ? null : Math.max(WORKOUT_SETS_RANGE[0], Math.min(WORKOUT_SETS_RANGE[1], Math.round(u)));
}

export interface SizeReach { sets: number; workoutsPerWeek: number; share: number; larger: { sets: number; share: number } | null; extraWorkout: { workoutsPerWeek: number; share: number } | null }

/**
 * The share of the weekly targets the owner's workout size covers, from the exercises of the last 8 weeks and the usual
 * number of workouts a week (≥ 2 full weeks of history needed). `larger` = the next size, `extraWorkout` = one more
 * workout a week — each only when it covers clearly more. Information; nothing is changed by it.
 */
export function sizeReach(data: AppData, analysis: Analysis): SizeReach | null {
  const sets = data.settings.workoutSets;
  if (sets == null || analysis.weeks.filter((w) => w.complete && !w.partial && w.workouts.length).length < 2) return null;
  const recent = data.workouts.filter((w) => diffDays(analysis.today, w.date) >= 0 && diffDays(analysis.today, w.date) <= 56);
  const seen = new Map<string, Partial<Record<MuscleId, number>>>();
  for (const w of recent) for (const e of w.exercises) {
    const def = analysis.registry.get(e.exerciseId);
    if (def && !e.skipped && performed(e)) seen.set(e.exerciseId, resolveCoefficients(def, e.variation).contributions);
  }
  const workoutsPerWeek = analysis.avgSessionsPerWeek;
  const share = (n: number, f = workoutsPerWeek) => targetReach({ setsPerWorkout: n, workoutsPerWeek: f, exercises: [...seen.values()], targets: analysis.muscles.map((m) => ({ muscle: m.muscle, target: m.target.preferred, cap: m.sessionCap })) });
  const now = share(sets);
  if (now == null) return null;
  const better = (x: number | null) => (x != null && now < REACH_ENOUGH && x - now >= REACH_GAIN ? x : null);
  const next = sets + SIZE_STEP;
  const more = next <= SIZE_OFFER_MAX ? better(share(next)) : null;
  const extra = workoutsPerWeek <= WORKOUTS_OFFER_MAX ? better(share(sets, workoutsPerWeek + 1)) : null;
  return {
    sets, workoutsPerWeek, share: now,
    larger: more == null ? null : { sets: next, share: more },
    extraWorkout: extra == null ? null : { workoutsPerWeek: workoutsPerWeek + 1, share: extra },
  };
}

/** Working sets already done today, in any workout. */
export const setsDoneToday = (data: AppData, today: string): number =>
  data.workouts.filter((w) => w.date === today).reduce((n, w) => n + w.exercises.reduce((k, e) => k + countedSetCount(e.sets, ['working']), 0), 0);

/**
 * What fits in today's workout, per muscle (Week screen): from the workout in progress (sets still to do of its targets),
 * else from the plan. Never more than the muscle's open share. null = there is room left, so nothing has to wait.
 */
export function fitsToday(data: AppData, analysis: Analysis, now: Date, active: Workout | null = null, plan?: GeneratedWorkout): Partial<Record<MuscleId, number>> | null {
  const sum: Partial<Record<MuscleId, number>> = {};
  // Room left: everything open fits — on a split day only what belongs to that day (the rest waits for its own).
  const roomLeft = () => (analysis.split?.today ? Object.fromEntries(analysis.muscles.map((m) => [m.muscle, onDay(analysis.split, m.muscle) ? m.todayOpen : 0])) : null);
  const size = workoutSize(data.settings, sessionPatterns(data, analysis, active).usualSets);
  if (active?.exercises.some((e) => e.target)) {
    let left = 0;
    for (const e of active.exercises) {
      const k = Math.max(0, (e.target?.sets ?? 0) - countedSetCount(e.sets, ['working']));
      const def = analysis.registry.get(e.exerciseId);
      if (!def || k <= 0) continue;
      left += k;
      for (const [m, c] of Object.entries(resolveCoefficients(def, e.variation).contributions) as [MuscleId, number][]) if (c > 0) sum[m] = (sum[m] ?? 0) + k * c;
    }
    if (setsDoneToday(data, analysis.today) + left < size - 1) return roomLeft();
  } else {
    const g = plan ?? generateWorkout({ data, analysis, now });
    if (!g.full) return roomLeft();
    Object.assign(sum, g.planned);
  }
  return Object.fromEntries(analysis.muscles.map((m) => [m.muscle, Math.min(m.todayOpen, sum[m.muscle] ?? 0)]));
}

// ---------------------------------------------------------------- generate

export function generateWorkout(input: GenerateInput): GeneratedWorkout {
  const { data, analysis, now } = input;
  const today = analysis.today;
  const registry = analysis.registry;
  const readiness = input.readiness ?? readinessReport(data, analysis);
  const lastLoc = [...data.workouts].sort((a, b) => b.date.localeCompare(a.date)).find((w) => w.locationId)?.locationId ?? null;
  const locationId = input.locationId !== undefined ? input.locationId : lastLoc;
  const busy = new Set(input.busy ?? []);
  const exclude = new Set(input.exclude ?? []);
  const prefs = planPreferences(data, today);
  const avoidHere = prefs.avoid.get(locationId ?? '') ?? new Set<string>();
  const preferHere = prefs.prefer.get(locationId ?? '') ?? new Set<string>();
  const library = buildLibrary(data, analysis, readiness);
  const patterns = sessionPatterns(data, analysis);
  const history = data.workouts.filter((w) => w.date <= today);
  const counts = exerciseSessionCounts(history);
  const notes: string[] = [];

  // ---- budget: today's share minus what is already done today; 0 while recovering (never catch-up).
  const budget: Partial<Record<MuscleId, number>> = {};
  const skippedMuscles: GeneratedWorkout['skippedMuscles'] = [];
  for (const mw of analysis.muscles) {
    if (mw.todayBlocked) {
      if (mw.remainingToPreferred > 0 && MAJOR_MUSCLES.includes(mw.muscle)) skippedMuscles.push({ muscle: mw.muscle, reason: L(`recovering (~${analysis.planRecovery[mw.muscle].hoursLeft} h left)`, `восстановление, ещё ~${analysis.planRecovery[mw.muscle].hoursLeft} ч`) });
      budget[mw.muscle] = 0;
      continue;
    }
    const open = Math.max(0, mw.todayShare - mw.doneToday);
    budget[mw.muscle] = open;
    if (open <= 0 && (mw.status === 'done' || mw.status === 'over') && MAJOR_MUSCLES.includes(mw.muscle)) skippedMuscles.push({ muscle: mw.muscle, reason: L('target met in the last 7 days', 'цель за 7 дней выполнена') });
    // On pace: something is left in the 7 days, but no set is due yet.
    else if (mw.todayShare <= 0 && mw.remainingToPreferred > 0 && MAJOR_MUSCLES.includes(mw.muscle)) skippedMuscles.push({ muscle: mw.muscle, reason: mw.todayNote });
  }
  const remaining: Partial<Record<MuscleId, number>> = { ...budget };
  const blocked = (m: MuscleId) => analysis.muscles.find((x) => x.muscle === m)?.todayBlocked ?? false;

  const availableKey = (e: LibraryEntry, def: ExerciseDef): { ok: boolean; equipmentId: string | null } => {
    if (e.equipmentId) {
      const eq = data.equipment.find((x) => x.id === e.equipmentId);
      if (!eq || busy.has(eq.id)) return { ok: false, equipmentId: null };
      return { ok: !locationId || eq.locationId === locationId || eq.locationId == null, equipmentId: eq.id };
    }
    if (MACHINE_KINDS.has(def.equipmentKind)) return { ok: !locationId || e.gyms.includes(locationId) || e.gyms.length === 0, equipmentId: null };
    const gymKnown = !!locationId && history.filter((w) => w.locationId === locationId).length >= 3;
    return { ok: !locationId || e.gyms.includes(locationId) || !gymKnown || def.equipmentKind === 'dumbbell' || def.equipmentKind === 'bodyweight', equipmentId: null };
  };

  const items: Omit<PlanItem, 'order' | 'prescription' | 'calibration'>[] = [];
  const usedEx = new Set<string>();
  /** Effective sets the plan already gives each muscle. */
  const given: Partial<Record<MuscleId, number>> = {};
  const priorityMult = (m: MuscleId) => (data.settings.priorities[m] === 'high' ? 1.3 : data.settings.priorities[m] === 'maintain' ? 0.6 : 1);
  const sizeMult = (m: MuscleId) => (MUSCLE_BY_ID[m].size === 'large' ? 1.15 : MUSCLE_BY_ID[m].size === 'medium' ? 1.05 : 1);
  const lastWorkout = [...history].filter((w) => w.date < today).sort((a, b) => b.date.localeCompare(a.date))[0];
  // Session size: the owner's number of working sets, minus what is already done today; enough exercises to reach it.
  const size = workoutSize(data.settings, patterns.usualSets);
  const doneSets = data.settings.workoutSets != null ? setsDoneToday(data, today) : 0;
  const sizeLeft = Math.max(0, size - doneSets);
  const maxItems = input.maxItems ?? (data.settings.workoutSets != null ? Math.max(patterns.usualCount, Math.ceil(size / 3)) : patterns.usualCount);

  const addItem = (def: ExerciseDef, equipmentId: string | null, variation: Variation | undefined, entry: LibraryEntry | null, targetMuscle: MuscleId, why: string[], limit = Infinity) => {
    const { contributions } = resolveCoefficients(def, variation);
    const coefT = contributions[targetMuscle] ?? 0;
    const maxSets = def.category === 'compound' ? MAX_SETS.compound : MAX_SETS.isolation;
    const need = remaining[targetMuscle] ?? 0;
    let sets = Math.max(MIN_ITEM_SETS, Math.min(maxSets, Math.round(need / Math.max(coefT, 0.25))));
    while (sets > MIN_ITEM_SETS && sets * coefT > need + 0.5) sets--;
    // Never past the workout size.
    const room = sizeLeft - items.reduce((n, it) => n + it.setCount, 0);
    sets = Math.max(MIN_ITEM_SETS, Math.min(sets, room, limit));
    const contributes: Partial<Record<MuscleId, number>> = {};
    for (const [m, c] of Object.entries(contributions) as [MuscleId, number][]) {
      if (c <= 0) continue;
      contributes[m] = Math.round(sets * c * 100) / 100;
      given[m] = (given[m] ?? 0) + sets * c;
      remaining[m] = Math.max(0, (remaining[m] ?? 0) - sets * c);
    }
    usedEx.add(def.id);
    const key = entry?.key ?? progressionKey({ id: 'k', order: 0, exerciseId: def.id, exerciseConfidence: 'confirmed', equipmentId, equipmentConfidence: 'confirmed', variation, sets: [] }, { locationId } as Workout, def);
    items.push({
      key, exerciseId: def.id, equipmentId, variation, fatigueCost: fatigueCostOf(def, variation), primary: significantMuscles(def, variation, 0.5)[0]?.muscle ?? null,
      contributes, setCount: sets, ...(limit < Infinity ? { spared: true } : {}), familiar: !!entry, safety: safetyLine(data, def, today, registry, null), why,
    });
  };

  // Exercises the owner moved to today (or to an earlier day and not done yet, Part 8): planned with their own set
  // count; their POSITION follows the normal order rules below (scheduling day ≠ execution order).
  const moved = activeMoves(data).filter((m) => m.date <= today);
  const pinned = new Map<string, number>();
  for (const mv of moved) {
    const def = registry.get(mv.exerciseId);
    // Replace (exclude) and the pain hold apply to moved items too; the move itself stays open.
    if (!def || usedEx.has(def.id) || exclude.has(def.id) || prefs.painHold.has(def.id)) continue;
    const target = significantMuscles(def, mv.variation, 0.5)[0]?.muscle;
    if (!target) continue;
    const entry = library.find((e) => e.exerciseId === mv.exerciseId && e.equipmentId === mv.equipmentId) ?? null;
    addItem(def, mv.equipmentId, mv.variation ?? entry?.variation, entry, target, [L(`Moved here from ${mv.fromDate}: ${mv.reason}`, `Перенесено сюда с ${mv.fromDate}: ${mv.reason}`)]);
    pinned.set(def.id, mv.sets);
  }

  /** Sets the exercise would get now (same sizing as addItem, before the limit). */
  const wouldGet = (def: ExerciseDef, variation: Variation | undefined, m: MuscleId) => {
    const coef = resolveCoefficients(def, variation).contributions[m] ?? 0;
    const need = remaining[m] ?? 0;
    let n = Math.max(MIN_ITEM_SETS, Math.min(def.category === 'compound' ? MAX_SETS.compound : MAX_SETS.isolation, Math.round(need / Math.max(coef, 0.25))));
    while (n > MIN_ITEM_SETS && n * coef > need + 0.5) n--;
    return Math.max(MIN_ITEM_SETS, Math.min(n, sizeLeft - items.reduce((k, it) => k + it.setCount, 0)));
  };
  /**
   * The app's own "move it" check (sequence.ts) BEFORE planning: the most sets, up to `n`, that leave no limit for the next
   * usual sessions; 0 = even the minimum does. So the plan does not suggest what the card would then warn about.
   */
  const setsWithoutLimit = (def: ExerciseDef, variation: Variation | undefined, n: number): number => {
    for (let k = n; k >= MIN_ITEM_SETS; k--) if (!forwardChecks({ data, analysis, workout: null, exerciseId: def.id, sets: k, variation, extraDone: given }).some((f) => f.severity === 'limit')) return k;
    return 0;
  };
  /** Share of its own target a muscle got in the last 2 complete weeks (1 = all of it, or no such weeks yet). */
  const lately = (m: MuscleId): number => {
    const ws = analysis.weeks.filter((b) => b.complete && !b.partial).slice(-2);
    return ws.length < 2 ? 1 : ws.reduce((s, b) => s + b.volume.muscles[m].effective, 0) / 2 / Math.max(1, analysis.targets[m].preferred);
  };

  // Forced items first (chosen replacements).
  for (const f of input.force ?? []) {
    const def = registry.get(f.exerciseId);
    if (!def || usedEx.has(def.id)) continue;
    const target = significantMuscles(def, f.variation, 0.5)[0]?.muscle;
    if (!target) continue;
    const entry = library.find((e) => e.exerciseId === f.exerciseId && e.equipmentId === f.equipmentId) ?? null;
    addItem(def, f.equipmentId, f.variation ?? entry?.variation, entry, target, [L('Your choice (replacement).', 'Ваш выбор (замена).')]);
  }

  // Muscles that drive selection: the major ones, plus any the owner trains directly (a familiar exercise
  // with coefficient ≥ 0.75). Muscles that only ever get indirect work (erectors, adductors…) never pull in
  // an exercise of their own — they are credited by what is planned for the others.
  const directlyTrained = new Set<MuscleId>(MAJOR_MUSCLES);
  for (const e of library) {
    const def = registry.get(e.exerciseId);
    if (!def || e.sessions8w === 0) continue;
    for (const [m, c] of Object.entries(resolveCoefficients(def, e.variation).contributions) as [MuscleId, number][]) if (c >= 0.75) directlyTrained.add(m);
  }
  /** Below the lower end of the weekly range in each of the last 2 complete weeks → a persistent deficit. */
  const persistent = (m: MuscleId) => {
    const done = analysis.weeks.filter((b) => b.complete).slice(-2);
    return done.length === 2 && done.every((b) => b.volume.muscles[m].effective < analysis.targets[m].min);
  };

  const day = analysis.split?.today ?? null;
  const totalSets = () => items.reduce((n, it) => n + it.setCount, 0);
  const rejectedFor = new Map<MuscleId, Set<MuscleId>>();

  // Greedy selection (open need ≥ 1.5 effective sets; smaller leftovers carry over): the muscle furthest behind its OWN
  // weekly target first (owner 2026-12-30; by the absolute need small targets such as abs and calves never got a turn).
  // Equally behind (Monday: everything at 0) → the one that was furthest behind last week, then the largest need.
  const lastWeek = analysis.weeks.filter((b) => b.complete).slice(-1)[0];
  const behind = (m: MuscleId, done: number) => (Math.round((1 - Math.min(1, done / Math.max(1, analysis.targets[m].preferred))) * 100) / 100) * priorityMult(m);
  const weekOf = new Map(analysis.muscles.map((x) => [x.muscle, x.completed]));
  const rank = (m: MuscleId) => [behind(m, (weekOf.get(m) ?? 0) + (given[m] ?? 0)), lastWeek ? behind(m, lastWeek.volume.muscles[m].effective) : 0, (remaining[m] ?? 0) * priorityMult(m) * sizeMult(m)];
  for (let guard = 0; guard < 30 && items.length < maxItems && totalSets() <= sizeLeft - MIN_ITEM_SETS; guard++) {
    const need = (TRACKED_MUSCLES.filter((m) => directlyTrained.has(m) && (remaining[m] ?? 0) >= MIN_OPEN) as MuscleId[])
      .filter((x) => onDay(analysis.split, x)).map((x) => ({ x, r: rank(x) })).sort((a, b) => b.r[0] - a.r[0] || b.r[1] - a.r[1] || b.r[2] - a.r[2]).map((x) => x.x);
    const m = need[0];
    if (!m) break;
    const scored = library
      .map((e) => {
        const def = registry.get(e.exerciseId);
        if (!def || usedEx.has(def.id) || exclude.has(def.id) || prefs.painHold.has(def.id)) return null;
        const co = resolveCoefficients(def, e.variation).contributions;
        if ((co[m] ?? 0) < 0.75) return null;
        // Split training: nothing that directly trains a muscle of another day.
        if ((Object.entries(co) as [MuscleId, number][]).some(([n, c]) => c >= 0.75 && !onDay(analysis.split, n))) return null;
        const av = availableKey(e, def);
        if (!av.ok) return null;
        // Never plan something that loads a recovering muscle significantly.
        const held = (Object.entries(co) as [MuscleId, number][]).filter(([n, c]) => c >= 0.5 && n !== m && blocked(n)).map(([n]) => n);
        if (held.length) { held.forEach((n) => (rejectedFor.get(m) ?? rejectedFor.set(m, new Set()).get(m)!).add(n)); return null; }
        // No overshoot: another directly trained muscle (≥ 0.75) whose open share is already covered.
        if ((Object.entries(co) as [MuscleId, number][]).some(([n, c]) => c >= 0.75 && n !== m && (remaining[n] ?? 0) < 1)) return null;
        // Familiarity, weighted toward what the owner does NOW: a switch in recent sessions outweighs an old habit.
        let score = Math.min(e.sessions8w, 8) * 0.75 + e.recent6 * 2 + ({ INSUFFICIENT_DATA: 0, DEVELOPING: 1, SUFFICIENT: 3, WELL_CALIBRATED: 4 }[e.calibration]) * 2;
        if (e.recent6 === 0 && e.sessions8w > 0) score -= 4; // dropped from the recent routine
        if (e.preferred) score += 3;
        if (e.status === 'frequent') score += 2;
        if (e.status === 'old') score -= 3;
        // Split training: what the owner usually does on this kind of day.
        if (day) score += day.exercises.includes(def.id) ? DAY_EXERCISE : 0;
        if (preferHere.has(def.id)) score += 4;
        if (avoidHere.has(def.id)) score -= 10;
        if (locationId && !e.gyms.includes(locationId) && e.gyms.length) score -= 2;
        for (const [n, c] of Object.entries(co) as [MuscleId, number][]) if (n !== m && c >= 0.5 && (remaining[n] ?? 0) <= 0) score -= 1.5; // overshoot
        // Variety: the same key in the very last session while an equally familiar option exists.
        if (lastWorkout?.exercises.some((x) => progressionKey(x, lastWorkout, registry.get(x.exerciseId)) === e.key)) score -= 0.5;
        return { e, def, av, score };
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => b.score - a.score);
    // A muscle that keeps falling behind while the main muscle of the usual exercise does not (rows fill the upper back, the
    // lats stay short) gets the familiar exercise that trains it most directly (owner 2026-12-30).
    const co = (x: (typeof scored)[number]) => resolveCoefficients(x.def, x.e.variation).contributions;
    const lead = scored[0] && (Object.entries(co(scored[0])) as [MuscleId, number][]).filter(([n, c]) => n !== m && c > (co(scored[0])[m] ?? 0)).map(([n]) => n);
    let direct = false;
    if (lead?.some((n) => lately(m) < lately(n) - LAG)) {
      const i = scored.findIndex((x) => x.e.sessions8w > 0 && !avoidHere.has(x.def.id) && (co(x)[m] ?? 0) > (co(scored[0])[m] ?? 0));
      if (i > 0) { scored.unshift(...scored.splice(i, 1)); direct = true; }
    }
    // The first option that leaves no "move it" limit for the next usual sessions, with fewer sets if needed.
    const fits = scored.map((x) => { const n = wouldGet(x.def, x.e.variation, m); return { x, n, k: setsWithoutLimit(x.def, x.e.variation, n) }; });
    const pick = fits.find((f) => f.k > 0);
    if (scored.length && !pick) { skippedMuscles.push({ muscle: m, reason: L('better at your next workout (it would still be recovering then)', 'лучше на следующей тренировке (иначе мышца не успеет к ней восстановиться)') }); remaining[m] = 0; continue; }
    const best = pick?.x ?? scored[0];
    if (best) {
      const why = [L(`${muscleName(m)}: ${fmt(remaining[m] ?? 0)} effective set${(remaining[m] ?? 0) === 1 ? '' : 's'} open today.`, `${muscleName(m, 'ru')}: на сегодня открыто эффективных подходов — ${num(remaining[m] ?? 0, 1)}.`)];
      why.push(best.e.sessions8w
        ? L(`Familiar: ${best.e.sessions8w} session${best.e.sessions8w === 1 ? '' : 's'} in 8 weeks${best.e.preferred ? ' · one of your regular exercises' : ''}.`, `Знакомое упражнение: ${best.e.sessions8w} ${ruPlural(best.e.sessions8w, 'тренировка', 'тренировки', 'тренировок')} за 8 недель${best.e.preferred ? ' · одно из ваших регулярных' : ''}.`)
        : L(`Done before (${best.e.sessions} session${best.e.sessions === 1 ? '' : 's'}), not recently.`, `Вы делали его раньше (тренировок: ${best.e.sessions}), но давно.`));
      if (direct && best === scored[0]) why.push(L(`Trains ${muscleName(m).toLowerCase()} directly — it fell behind in the last 2 weeks.`, `Нагружает мышцу напрямую (${muscleName(m, 'ru').toLowerCase()}) — за последние 2 недели она отстала.`));
      if (pick && pick.k < pick.n) why.push(L(`${pick.k} sets, not ${pick.n}: more would still be recovering at your next workout.`, `Подходов ${pick.k}, а не ${pick.n}: после большего числа мышца не восстановится к следующей тренировке.`));
      if (preferHere.has(best.def.id)) why.push(L('You usually choose this one at this gym.', 'В этом зале вы обычно выбираете именно его.'));
      addItem(best.def, best.av.equipmentId ?? best.e.equipmentId, best.e.variation, best.e, m, why, pick && pick.k < pick.n ? pick.k : Infinity);
      continue;
    }
    // No familiar option: an unfamiliar exercise only for a major muscle with a persistent deficit (≥ 2 sets open)
    // against the owner's OWN target (individualized or set by hand) — never to chase a generic reference.
    const ownTarget = analysis.targets[m].source !== 'reference';
    if ((remaining[m] ?? 0) >= 2 && MAJOR_MUSCLES.includes(m) && ownTarget && persistent(m)) {
      const seed = [...registry.values()]
        // The pain hold (safety) and a learned "avoid" apply here exactly as on the familiar path.
        .filter((d) => !usedEx.has(d.id) && !exclude.has(d.id) && !prefs.painHold.has(d.id) && !avoidHere.has(d.id) && (d.contributions[m] ?? 0) >= 1)
        .filter((d) => !(Object.entries(d.contributions) as [MuscleId, number][]).some(([n, c]) => c >= 0.5 && n !== m && blocked(n)))
        .map((d) => ({ d, av: availableEquipment(data, d, locationId, busy, history) }))
        .filter((x) => x.av.ok && (x.av.known || !MACHINE_KINDS.has(x.d.equipmentKind)))
        .sort((a, b) => Number(b.av.known) - Number(a.av.known) || (counts.get(b.d.id) ?? 0) - (counts.get(a.d.id) ?? 0)
          || (MUSCLE_BY_ID[m].size === 'small' ? Number(a.d.category === 'compound') - Number(b.d.category === 'compound') : Number(b.d.category === 'compound') - Number(a.d.category === 'compound')))[0];
      if (seed) {
        // "New to you" only when it really is: an exercise with sessions on record is named as such.
        const before = counts.get(seed.d.id) ?? 0;
        const deficit = L(`${muscleName(m)}: below the lower end of its weekly range for 2 weeks and no familiar exercise available here`, `${muscleName(m, 'ru')}: две недели ниже нижней границы недельного диапазона, знакомого упражнения здесь нет`);
        addItem(seed.d, seed.av.equipmentId, seed.d.defaultVariation as Variation | undefined, null, m, [before > 0
          ? L(`${deficit} — done before (${before} session${before === 1 ? '' : 's'}), but not in this setup, so it starts calibrating.`, `${deficit} — вы уже делали это упражнение (тренировок: ${before}), но не в этом варианте, поэтому оно начинает калибровку.`)
          : L(`${deficit} — new to you, so it starts calibrating.`, `${deficit} — упражнение для вас новое, поэтому оно начинает калибровку.`)]);
        continue;
      }
    }
    const held = rejectedFor.get(m);
    if (MAJOR_MUSCLES.includes(m)) skippedMuscles.push({ muscle: m, reason: held?.size
      ? L(`familiar options also load ${[...held].map((n) => muscleName(n).toLowerCase()).join(', ')} (recovering)`, `знакомые варианты нагружают и то, что ещё восстанавливается: ${[...held].map((n) => muscleName(n, 'ru').toLowerCase()).join(', ')}`)
      : L('no familiar exercise available here', 'здесь нет знакомого упражнения') });
    remaining[m] = 0;
  }

  // Stopped by the size (not by the list of needs) → the rest is for next time.
  const full = items.length >= maxItems || totalSets() > sizeLeft - MIN_ITEM_SETS;

  // ---- order: priority muscle first (even isolation), then fatigue cost HIGH → LOW, usual position, larger muscle.
  const priority = (it: (typeof items)[number]) => !!it.primary && data.settings.priorities[it.primary] === 'high';
  const posOf = (it: (typeof items)[number]) => library.find((e) => e.key === it.key)?.medianPosition ?? 0.5;
  const sizeRank = (m: MuscleId | null) => (m ? { large: 0, medium: 1, small: 2 }[MUSCLE_BY_ID[m].size] : 3);
  const sortedItems = [...items].sort((a, b) => Number(priority(b)) - Number(priority(a)) || FATIGUE_RANK[a.fatigueCost] - FATIGUE_RANK[b.fatigueCost] || posOf(a) - posOf(b) || sizeRank(a.primary) - sizeRank(b.primary));
  // Part 7 G.1 #10: the set counts are re-allocated in the FINAL order with the same routine the live re-plan uses,
  // so a plan started with nothing done keeps its numbers. Never more than chosen above (session size); an item the
  // earlier ones already covered is dropped.
  const openFinal: Partial<Record<MuscleId, number>> = { ...budget };
  const forcedIds = new Set((input.force ?? []).map((f) => f.exerciseId));
  const ordered = sortedItems.flatMap((it) => {
    const def = registry.get(it.exerciseId);
    if (!def) return [it];
    const { contributions } = resolveCoefficients(def, it.variation);
    const maxSets = def.category === 'compound' ? MAX_SETS.compound : MAX_SETS.isolation;
    const alloc = Math.min(it.setCount, allocateSets(contributions, openFinal, maxSets).sets);
    // A moved exercise keeps its own set count and a replacement the owner picked keeps at least the minimum (both were
    // asked for); everything else follows the allocation.
    const sets = pinned.has(it.exerciseId) ? Math.max(1, pinned.get(it.exerciseId)!) : forcedIds.has(it.exerciseId) ? Math.max(alloc, Math.min(it.setCount, MIN_ITEM_SETS)) : alloc;
    if (sets <= 0) return [];
    const contributes: Partial<Record<MuscleId, number>> = {};
    for (const [m, c] of Object.entries(contributions) as [MuscleId, number][]) {
      if (c <= 0) continue;
      contributes[m] = Math.round(sets * c * 100) / 100;
      openFinal[m] = Math.max(0, (openFinal[m] ?? 0) - sets * c);
    }
    return [{ ...it, setCount: sets, contributes }];
  });

  // ---- prescriptions in that order, with session-level set counts; earlier items count as done for warm-ups.
  const draft: Workout = {
    id: '__plan_draft__', schemaVersion: 1, date: today, startTime: null, endTime: null, durationMin: null, locationId, locationConfidence: 'confirmed',
    exercises: [], source: 'live', createdAt: now.toISOString(), updatedAt: now.toISOString(),
  };
  const lastDate = lastWorkout?.date ?? null;
  const daysOff = lastDate ? diffDays(today, lastDate) : null;
  const returning = daysOff != null && daysOff >= 10 ? { daysOff, stepDown: daysOff > 14 } : null;
  if (returning) notes.push(returning.stepDown
    ? L(`Returning after ${daysOff} days: loads start one step below your last comparable session.`, `Возвращение после перерыва (${returning.daysOff} ${ruPlural(returning.daysOff, 'день', 'дня', 'дней')}): вес на один шаг ниже, чем в вашей последней сопоставимой тренировке.`)
    : L(`Returning after ${daysOff} days: loads as last time; judge the first set.`, `Возвращение после перерыва (${returning.daysOff} ${ruPlural(returning.daysOff, 'день', 'дня', 'дней')}): вес как в прошлый раз; оцените первый подход.`));

  const out: PlanItem[] = [];
  ordered.forEach((it, i) => {
    const we: WorkoutExercise = {
      id: `plan-${i}`, order: i, exerciseId: it.exerciseId, exerciseConfidence: 'confirmed', equipmentId: it.equipmentId,
      equipmentConfidence: it.equipmentId ? 'confirmed' : 'unknown', variation: it.variation, sets: [],
    };
    draft.exercises.push(we);
    const p = prescribe({
      data, analysis, now, workout: draft, exerciseIndex: i,
      setCount: { count: it.setCount, reason: L(`Planned for the whole session: ${Object.entries(it.contributes).filter(([, v]) => (v ?? 0) >= 0.5).map(([m, v]) => `${muscleName(m as MuscleId).toLowerCase()} ${fmt(v as number)}`).join(', ')} effective sets.`, `План на всю тренировку, эффективные подходы: ${Object.entries(it.contributes).filter(([, v]) => (v ?? 0) >= 0.5).map(([m, v]) => `${muscleName(m as MuscleId, 'ru').toLowerCase()} ${num(v as number, 1)}`).join(', ')}.`) },
    });
    // (The > 14-day step-down is applied inside prescribe(), so live re-assessment keeps it too.)
    // Calibration = well-logged comparable sessions on THIS exercise × machine × configuration (readiness),
    // not merely how many sessions exist.
    const keyLevel = readiness.keys.find((k) => k.key === p.key)?.level ?? 'INSUFFICIENT_DATA';
    const calibration: Calibration = p.workingWeightKg == null && p.loadMode !== 'bodyweight_plus' ? 'needs_data'
      : keyLevel === 'SUFFICIENT' || keyLevel === 'WELL_CALIBRATED' ? 'calibrated' : 'provisional';
    // Later items see this one as done (shorter warm-ups for the same muscles).
    we.sets = p.sets.map((s, k): WorkoutSet => ({
      id: `plan-${i}-${k}`, type: 'working', weightKg: s.weightKg, loadMode: p.loadMode, reps: s.repsMin, rir: s.rirMax, rirSource: 'reported',
      restSecBefore: null, completedAt: now.toISOString(),
    }));
    const why = [...it.why];
    if (calibration === 'needs_data') why.push(L(`Calibrate: pick a load for ${registry.get(it.exerciseId)?.repRange.join('–') ?? '10–12'} reps at RIR 2–3 (no kg is transferred from other machines).`, `Калибровка: подберите вес на ${registry.get(it.exerciseId)?.repRange.join('–') ?? '10–12'} повторений с RIR 2–3 (килограммы с других тренажёров не переносятся).`));
    else if (calibration === 'provisional') why.push(L(`Provisional: ${p.confidenceReason}`, `Предварительно: ${p.confidenceReason}`));
    else why.push(p.decisionWhy);
    out.push({ ...it, order: i, prescription: p, calibration, setCount: p.setCount, why });
  });

  const planned: Partial<Record<MuscleId, number>> = {};
  for (const it of out) for (const [m, v] of Object.entries(it.contributes) as [MuscleId, number][]) planned[m] = Math.round(((planned[m] ?? 0) + v) * 100) / 100;

  const mode = readiness.mode;
  const stage: GeneratedWorkout['stage'] = mode === 'full' ? 'complete' : mode === 'provisional' ? 'prescriptions' : 'suggestions';
  if (mode === 'learning') notes.push(L('Learning mode: suggestions only, labelled provisional — log well-documented workouts to unlock full plans.', 'Режим знакомства: только предложения с пометкой «предварительно» — записывайте тренировки подробно, чтобы открыть полные планы.'));
  if (out.some((x) => x.calibration === 'needs_data')) notes.push(L('Items marked "calibrate" have no history on that machine yet.', 'У упражнений с пометкой «калибровка» ещё нет истории на этом тренажёре.'));
  if (!out.length && doneSets > 0 && full) notes.push(L(`Today's workout has its full size (${doneSets} sets done, size ${size}). The rest is for next time.`, `Сегодняшняя тренировка набрала свой объём (сделано подходов: ${doneSets}, объём — ${size}). Остальное — в следующий раз.`));
  else if (!out.length && day) notes.push(L('Nothing is due for this day: its muscles already have the sets of their target. You can still do your usual sets, or choose another day.', 'Для этого дня сейчас ничего не нужно: его мышцы уже набрали подходы своей цели. Можно сделать обычные подходы или выбрать другой день.'));
  else if (!out.length && data.workouts.length) notes.push(L('Nothing is open today: every muscle is on its pace or still recovering. Rest or a light session is a good choice.', 'Сегодня ничего не открыто: каждая мышца идёт по темпу или ещё восстанавливается. Отдых или лёгкая тренировка — хороший выбор.'));
  return {
    engine: PLANNER_ENGINE, createdAt: now.toISOString(), mode, stage, locationId, items: out, skippedMuscles, budget, planned, returning, notes, readiness, full,
  };
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

// ---------------------------------------------------------------- start / snapshot

/** The plan snapshot stored on the workout (separate from what will be performed). */
export function planSnapshot(g: GeneratedWorkout): GeneratedPlanSnapshot {
  return {
    engine: g.engine, createdAt: g.createdAt, mode: g.mode,
    items: g.items.map((it) => ({
      exerciseId: it.exerciseId, equipmentId: it.equipmentId, ...(it.variation ? { variation: it.variation } : {}), order: it.order, calibration: it.calibration,
      sets: it.setCount, ...(it.spared ? { maxSets: it.setCount } : {}), weightKg: it.prescription.workingWeightKg, repsMin: it.prescription.sets[0]?.repsMin ?? 0, repsMax: it.prescription.sets[0]?.repsMax ?? 0,
    })),
  };
}

export interface ItemEdit { sets?: number; weightKg?: number | null }

/** Today's target for one exercise, from a prescription (Part 6: a line, never set rows). */
export function targetFromPrescription(p: Pick<Prescription, 'workingWeightKg' | 'sets' | 'setCount'> & Partial<Pick<Prescription, 'warmups'>>, sets: number = p.setCount, weightKg: number | null | undefined = undefined, edited = false): ExerciseTarget {
  const reps = p.sets.length ? p.sets.map((x) => ({ min: x.repsMin, max: x.repsMax })) : [{ min: 10, max: 12 }];
  const rir = p.sets.length ? p.sets.map((x) => ({ min: x.rirMin, max: x.rirMax })) : undefined;
  const w = weightKg !== undefined ? weightKg : p.workingWeightKg;
  // Warm-ups belong to the prescribed working weight: an edited weight drops them (they would not fit it).
  const warmups = w === p.workingWeightKg ? (p.warmups ?? []).filter((x): x is { weightKg: number; reps: number } => x.weightKg != null) : [];
  return { sets, weightKg: w, reps, ...(rir ? { rir } : {}), ...(warmups.length ? { warmups } : {}), engine: PRESCRIPTION_ENGINE, ...(edited ? { edited: true } : {}) };
}

/**
 * A live workout started from a plan: one exercise per item with a TARGET (sets × load × reps). No set rows are
 * created — a set exists only once it was performed and logged (Part 6). Edits before Start change the target
 * and mark it as the owner's; the prescription stays as it was.
 */
export function workoutFromPlan(g: GeneratedWorkout, base: { id: string; date: string; startTime: string; nowIso: string; uid: () => string }, edits: Record<number, ItemEdit> = {}, decisions: PlanDecision[] = []): Workout {
  const exercises: WorkoutExercise[] = g.items.map((it, i) => {
    const ed = edits[it.order] ?? {};
    const n = ed.sets != null ? Math.max(0, Math.min(8, ed.sets)) : it.setCount;
    return {
      id: base.uid(), order: i, exerciseId: it.exerciseId, exerciseConfidence: 'confirmed', equipmentId: it.equipmentId,
      equipmentConfidence: it.equipmentId ? 'confirmed' : 'unknown', ...(it.variation ? { variation: { ...it.variation } } : {}), sets: [], planItem: it.order,
      // An item the owner edited before starting is never re-planned automatically.
      target: targetFromPrescription(it.prescription, n, ed.weightKg, !!edits[it.order]),
    };
  });
  return {
    id: base.id, schemaVersion: 1, date: base.date, startTime: base.startTime, endTime: null, durationMin: null, locationId: g.locationId,
    locationConfidence: g.locationId ? 'confirmed' : 'unknown', exercises, source: 'live', generated: planSnapshot(g),
    ...(decisions.length ? { planDecisions: decisions } : {}), createdAt: base.nowIso, updatedAt: base.nowIso,
  };
}

// ---------------------------------------------------------------- live re-assessment (E.9)

export interface PendingUpdate {
  exerciseIndex: number;
  setCount: number;
  prescription: Prescription;
  reason: string;
}

/**
 * Re-prescribe every exercise of the live session that has NO performed working set yet, from what was
 * actually done (whatever the order): open share per muscle = today's share − effective sets already done
 * today (this session + other sessions today); pending exercises share it in their CURRENT order, each
 * contributing fractionally. Warm-ups and loads come from prescribe() with the real session as context.
 * Skipped exercises are ignored. Returns one entry per pending exercise.
 */
export function replanPending(data: AppData, analysis: Analysis, w: Workout, now: Date): PendingUpdate[] {
  const registry = analysis.registry;
  const today = localNowParts(data.settings.timezone, now).date;
  const q = data.settings.quality;
  const doneHere = sessionMuscleEffective(w, registry, q);
  const otherToday = computeVolume(data.workouts.filter((o) => o.date === today && o.id !== w.id), registry, q);
  const open: Partial<Record<MuscleId, number>> = {};
  for (const mw of analysis.muscles) {
    const done = (doneHere[mw.muscle] ?? 0) + otherToday.muscles[mw.muscle].effective;
    open[mw.muscle] = mw.todayBlocked ? 0 : Math.max(0, mw.todayShare - done);
  }
  const out: PendingUpdate[] = [];
  w.exercises.forEach((e, i) => {
    if (e.skipped || performed(e)) return;
    const def = registry.get(e.exerciseId);
    if (!def) return;
    const maxSets = def.category === 'compound' ? MAX_SETS.compound : MAX_SETS.isolation;
    const { contributions } = resolveCoefficients(def, e.variation);
    // Part 7 G.1 #10: the same routine as the plan; a count the plan kept low for the next session stays low.
    const kept = w.generated?.items.find((g) => g.exerciseId === e.exerciseId)?.maxSets ?? maxSets;
    const alloc = allocateSets(contributions, open, Math.min(maxSets, kept));
    if (!alloc.target) return;
    const primary = { muscle: alloc.target };
    const n = alloc.sets;
    for (const [m, c] of Object.entries(contributions) as [MuscleId, number][]) open[m] = Math.max(0, (open[m] ?? 0) - n * c);
    const doneTxt = Object.entries(doneHere).filter(([, v]) => (v ?? 0) >= 0.5).map(([m, v]) => L(`${muscleName(m as MuscleId).toLowerCase()} ${fmt(v as number)}`, `${muscleName(m as MuscleId, 'ru').toLowerCase()} ${num(v as number, 1)}`)).join(', ');
    const reason = n === 0
      ? L(`${muscleName(primary.muscle)}: today's share is already covered by what you did${doneTxt ? ` (${doneTxt})` : ''} — optional now.`, `${muscleName(primary.muscle, 'ru')}: доля на сегодня уже закрыта тем, что вы сделали${doneTxt ? ` (${doneTxt})` : ''} — теперь по желанию.`)
      : L(`Re-checked after what you actually did${doneTxt ? ` (${doneTxt})` : ''}: ${n} set${n === 1 ? '' : 's'} for ${muscleName(primary.muscle).toLowerCase()}.`, `Пересчитано по тому, что вы сделали на самом деле${doneTxt ? ` (${doneTxt})` : ''}: ${n} ${ruPlural(n, 'подход', 'подхода', 'подходов')} — ${muscleName(primary.muscle, 'ru').toLowerCase()}.`);
    const p = prescribe({ data, analysis, now, workout: w, exerciseIndex: i, setCount: { count: n, reason } });
    out.push({ exerciseIndex: i, setCount: p.setCount, prescription: p, reason });
  });
  return out;
}

/** A planned set that the owner has not touched (still equal to what was prescribed). */
export function untouchedPlanned(s: WorkoutSet): boolean {
  return !!s.planned && !!s.prescribed && s.prescribed.kind === 'working' && s.weightKg === s.prescribed.weightKg && s.reps === s.prescribed.repsMin && s.rir == null && !s.feel;
}

/**
 * Apply a re-assessment to one exercise that has NOT been started: its target is replaced by the new
 * prescription (count, load, reps). A target the owner edited is never overwritten; an exercise with a
 * performed set is never touched. A session started before Part 6 (untouched planned rows the app made) is
 * converted: the rows go, the target takes their place. Returns null when nothing changes.
 */
export function applyPendingUpdate(e: WorkoutExercise, u: PendingUpdate, _uid?: () => string): WorkoutExercise | null {
  void _uid;
  if (performed(e)) return null;
  const p = u.prescription;
  const next = targetFromPrescription(p);
  if (e.target) {
    if (e.target.edited) return null;
    const same = e.target.sets === next.sets && e.target.weightKg === next.weightKg && JSON.stringify(e.target.reps) === JSON.stringify(next.reps) && JSON.stringify(e.target.warmups ?? []) === JSON.stringify(next.warmups ?? []);
    return same ? null : { ...e, target: next };
  }
  // Legacy cards (planned rows): only when the app made them and the owner left them alone.
  const working = e.sets.filter((s) => s.type === 'working');
  if (e.plannedCount == null || working.length !== e.plannedCount) return null;
  if (working.some((s) => !untouchedPlanned(s)) || working.some((s) => s.side)) return null;
  const { plannedCount: _c, ...rest } = e;
  void _c;
  return { ...rest, sets: e.sets.filter((s) => s.type !== 'working'), target: next };
}

// ---------------------------------------------------------------- replacements + adherence

export interface ReplacementOption { exerciseId: string; equipmentId: string | null; variation?: Variation; sessions: number; why: string }

/**
 * Options to replace one exercise (busy machine, preference): same primary muscle (coef ≥ 0.75), available
 * at this gym with busy machines excluded, not already in the session, familiar first; ≤ 3.
 */
export function replacementOptions(data: AppData, analysis: Analysis, w: Workout | null, exerciseId: string, busy: string[] = [], locationId: string | null = w?.locationId ?? null): ReplacementOption[] {
  const registry = analysis.registry;
  const def = registry.get(exerciseId);
  if (!def) return [];
  const primary = significantMuscles(def, null, 0.5)[0]?.muscle;
  if (!primary) return [];
  const busySet = new Set([...busy, ...(w?.busyEquipment ?? []).map((b) => b.equipmentId)]);
  const history = priorWorkouts(data, w);
  const counts = exerciseSessionCounts(history);
  const inSession = new Set((w?.exercises ?? []).filter((e) => !e.skipped).map((e) => e.exerciseId));
  const lib = new Map<string, Variation | undefined>();
  for (const x of history) for (const e of x.exercises) if (e.variation) lib.set(e.exerciseId, e.variation);
  const out: ReplacementOption[] = [];
  // The same exercise on another machine at this gym that is free (its own history; "calibrate" if new).
  const current = w?.exercises.find((e) => e.exerciseId === exerciseId && !e.skipped)?.equipmentId ?? null;
  for (const eq of data.equipment) {
    if (eq.id === current || busySet.has(eq.id) || !eq.exerciseIds.includes(def.id) || (locationId && eq.locationId !== locationId)) continue;
    const used = history.filter((x) => x.exercises.some((e) => e.exerciseId === def.id && e.equipmentId === eq.id)).length;
    out.push({ exerciseId: def.id, equipmentId: eq.id, sessions: used, why: L(`Same exercise on ${eq.name} — its own history${used ? ` (${used} session${used === 1 ? '' : 's'})` : ' · new machine: calibrate'}`, `То же упражнение на «${eq.name}» — своя история${used ? ` (тренировок: ${used})` : ' · новый тренажёр: калибровка'}`) });
  }
  for (const d of registry.values()) {
    if (d.id === def.id || inSession.has(d.id) || (d.contributions[primary] ?? 0) < 0.75) continue;
    const av = availableEquipment(data, d, locationId, busySet, history);
    const sessions = counts.get(d.id) ?? 0;
    if (!av.ok || (!av.known && sessions === 0)) continue;
    const blockedSyn = significantMuscles(d, null, 0.5).some((x) => x.muscle !== primary && analysis.muscles.find((m) => m.muscle === x.muscle)?.todayBlocked);
    if (blockedSyn) continue;
    out.push({
      exerciseId: d.id, equipmentId: av.equipmentId, variation: lib.get(d.id), sessions,
      why: L(`${muscleName(primary)} ${(d.contributions[primary] ?? 0) >= 1 ? 'direct' : 'mostly'} · fatigue ${fatigueCostOf(d).toUpperCase()}${sessions ? ` · ${sessions} session${sessions === 1 ? '' : 's'} logged` : ' · new to you (calibrate)'}`, `${muscleName(primary, 'ru')}: ${(d.contributions[primary] ?? 0) >= 1 ? 'прямая нагрузка' : 'в основном'} · утомление ${FATIGUE_LABEL[fatigueCostOf(d)]}${sessions ? ` · записано тренировок: ${sessions}` : ' · новое для вас (калибровка)'}`),
    });
  }
  return out.sort((a, b) => Number(b.exerciseId === def.id) - Number(a.exerciseId === def.id) || Number(b.sessions >= 2) - Number(a.sessions >= 2) || b.sessions - a.sessions).slice(0, 3);
}

export type Adherence = 'followed' | 'weight_changed' | 'reps_changed' | 'more_sets' | 'fewer_sets' | 'skipped' | 'replaced' | 'not_done';

/** Per plan item: what happened (computed from the snapshot vs the performed exercises + decisions). */
export function planAdherence(w: Workout): { order: number; exerciseId: string; result: Adherence }[] {
  const g = w.generated;
  if (!g) return [];
  return g.items.map((it) => {
    const dec = (w.planDecisions ?? []).filter((d) => d.exerciseId === it.exerciseId);
    if (dec.some((d) => d.action === 'replaced')) return { order: it.order, exerciseId: it.exerciseId, result: 'replaced' };
    const ex = w.exercises.find((e) => e.planItem === it.order && e.exerciseId === it.exerciseId);
    if (!ex || ex.skipped || dec.some((d) => d.action === 'skipped')) return { order: it.order, exerciseId: it.exerciseId, result: ex && performed(ex) ? 'fewer_sets' : 'skipped' };
    // Compared with what was prescribed on the sets at the time (after any live re-assessment); L/R pairs count once.
    const done = ex.sets.filter((s) => isCounted(s) && s.type === 'working');
    const nDone = countedSetCount(done, ['working']);
    // Planned = the exercise's target (Part 6; after any live re-assessment), else the plan item. Sessions from
    // before Part 6 carry the prescription on each set instead.
    const t = ex.target;
    const nPlanned = t ? t.sets : it.sets;
    if (!done.length) return { order: it.order, exerciseId: it.exerciseId, result: 'not_done' };
    if (nDone > nPlanned) return { order: it.order, exerciseId: it.exerciseId, result: 'more_sets' };
    if (nDone < nPlanned) return { order: it.order, exerciseId: it.exerciseId, result: 'fewer_sets' };
    const planW = (sx: WorkoutSet) => sx.prescribed?.weightKg ?? t?.weightKg ?? null;
    const planR = (sx: WorkoutSet, k: number): [number, number] | null => (sx.prescribed ? [sx.prescribed.repsMin, sx.prescribed.repsMax] : t && t.reps.length ? [t.reps[Math.min(k, t.reps.length - 1)].min, t.reps[Math.min(k, t.reps.length - 1)].max] : null);
    if (done.some((sx) => planW(sx) != null && sx.weightKg !== planW(sx))) return { order: it.order, exerciseId: it.exerciseId, result: 'weight_changed' };
    const perSide = done.some((sx) => sx.side);
    if (done.some((sx, k) => { const r = planR(sx, perSide ? Math.floor(k / 2) : k); return !!r && sx.reps != null && (sx.reps < r[0] - 1 || sx.reps > r[1] + 1); })) return { order: it.order, exerciseId: it.exerciseId, result: 'reps_changed' };
    return { order: it.order, exerciseId: it.exerciseId, result: 'followed' };
  });
}

