/**
 * Split training (owner 2026-12-31): push / pull / legs, upper / lower, one muscle a day … — which KIND of day is today?
 *
 * Days are grouped by the muscles they train directly (coefficient ≥ 0.75). The kinds are learned from the owner's own last
 * 8 weeks, never from a template. Today's kind: the owner's choice → what was already trained today → the usual kind for
 * this weekday or the next one in the rotation, whichever predicted the owner's last workouts better (else unknown).
 * Whole-body training has no kinds: `trainingSplit` returns null and nothing in the app changes.
 * All numbers are the app's choice, not research. Pure: no clock, no storage.
 */
import { diffDays } from './dates';
import { isCounted } from './quality';
import { resolveCoefficients, type Registry } from './registry';
import type { MuscleId, Workout } from './types';
import { weekdayOf } from './weekPlan';

export const SPLIT_RULES = {
  /** Days looked at. */
  windowDays: 56,
  /** Training days needed before a split is recognised. */
  minDays: 6,
  /** A day belongs to a kind when at least this part of its muscles does. */
  same: 0.6,
  /** At most this many days, as a part of the other kind's, make a kind a mere fragment of it. */
  rare: 1 / 3,
  /** Trained today already: the kind that holds at least this part of it. */
  started: 0.5,
  /** Two kinds that share more than this are one (an upper day and a push day share half: two kinds). */
  different: 0.6,
  /** An average day trains at most this part of all muscles trained (above: whole body). */
  dayCoverage: 0.6,
  /** Of the last 8 days, this part must belong to a known kind; of the last predictions, this part must have been right. */
  hit: 0.7,
  minChecks: 3,
  recentDays: 8,
} as const;

export interface DayType {
  /** Stable name: its muscles. */
  key: string;
  /** Muscles it trains directly in at least half of its last 6 days, the most sets first. */
  muscles: MuscleId[];
  /** … and every muscle that belongs to this kind: trained in ≥ a quarter of its last 8 days, or nearly only on this kind. */
  also: MuscleId[];
  /** Exercises done in at least half of its last 4 days. */
  exercises: string[];
  lastDate: string;
}
export type SplitBasis = 'chosen' | 'started' | 'weekday' | 'rotation';
export interface TrainingSplit {
  types: DayType[];
  /** Today's kind; null = unknown, or the owner chose the whole body. */
  today: DayType | null;
  basis: SplitBasis | null;
  /** Days a week each muscle was trained directly (last 4 weeks, weeks without training left out). */
  directDaysPerWeek: Partial<Record<MuscleId, number>>;
}

interface Day { date: string; sets: Map<MuscleId, number>; exercises: Set<string> }

function dayOf(date: string, ws: Workout[], registry: Registry): Day {
  const day: Day = { date, sets: new Map(), exercises: new Set() };
  for (const w of ws) for (const e of w.exercises) {
    const n = e.skipped ? 0 : e.sets.filter((s) => isCounted(s) && s.type === 'working').length;
    const def = registry.get(e.exerciseId);
    if (!n || !def) continue;
    day.exercises.add(e.exerciseId);
    for (const [m, c] of Object.entries(resolveCoefficients(def, e.variation).contributions) as [MuscleId, number][]) if (c >= 0.75) day.sets.set(m, (day.sets.get(m) ?? 0) + n * c);
  }
  return day;
}

const overlap = (a: Iterable<MuscleId>, b: Iterable<MuscleId>): number => {
  const A = new Set(a); const B = new Set(b);
  const both = [...A].filter((x) => B.has(x)).length;
  return both / Math.max(1, A.size + B.size - both);
};
/** The most common value; ties → the later one. */
const usual = (xs: number[]): number | null => {
  let best: number | null = null; let n = 0;
  for (const x of [...xs].reverse()) { const k = xs.filter((y) => y === x).length; if (k > n) { best = x; n = k; } }
  return best;
};

export function trainingSplit(input: { workouts: Workout[]; registry: Registry; today: string; choice?: { date: string; day: string } | null }): TrainingSplit | null {
  const { registry, today, choice } = input;
  const R = SPLIT_RULES;
  const byDate = new Map<string, Workout[]>();
  for (const w of input.workouts) if (w.date <= today && diffDays(today, w.date) <= R.windowDays) byDate.set(w.date, [...(byDate.get(w.date) ?? []), w]);
  const all = [...byDate].map(([date, ws]) => dayOf(date, ws, registry)).filter((d) => d.sets.size).sort((a, b) => a.date.localeCompare(b.date));
  const days = all.filter((d) => d.date < today);
  if (days.length < R.minDays) return null;

  const describe = (k: Day[]): DayType => {
    const six = k.slice(-6); const four = k.slice(-4);
    const total = (m: MuscleId) => six.reduce((s, d) => s + (d.sets.get(m) ?? 0), 0);
    const muscles = [...new Set(six.flatMap((d) => [...d.sets.keys()]))].filter((m) => six.filter((d) => d.sets.has(m)).length * 2 >= six.length).sort((a, b) => total(b) - total(a) || a.localeCompare(b));
    const exercises = [...new Set(four.flatMap((d) => [...d.exercises]))].filter((x) => four.filter((d) => d.exercises.has(x)).length * 2 >= four.length);
    const eight = k.slice(-8);
    const also = [...new Set(eight.flatMap((d) => [...d.sets.keys()]))].filter((m) => eight.filter((d) => d.sets.has(m)).length * 4 >= eight.length);
    return { key: [...muscles].sort().join('+'), muscles, also, exercises, lastDate: k[k.length - 1].date };
  };
  // Group: a day belongs to the kind that holds (nearly) all of its muscles — a short push day is still a push day; when two
  // kinds hold it (push inside upper), the more similar one.
  const kinds: Day[][] = [];
  const label = days.map((d) => {
    const mine = [...d.sets.keys()];
    const best = kinds.map((k, i) => { const p = describe(k).also; return { i, inside: mine.filter((m) => p.includes(m)).length / mine.length, like: overlap(p, mine) }; })
      .filter((x) => x.inside >= R.same).sort((a, b) => b.inside - a.inside || b.like - a.like)[0];
    if (best) { kinds[best.i].push(d); return best.i; }
    kinds.push([d]);
    return kinds.length - 1;
  });
  // Two kinds that share most of their muscles are one; so is a rare one that is only a fragment of a common one (the first
  // days in view were short ones).
  kinds.forEach((k, i) => {
    const mine = describe(k).muscles;
    const home = kinds.map((h, j) => { const p = h.length ? describe(h).also : []; return { j, n: h.length, inside: mine.filter((m) => p.includes(m)).length / Math.max(1, mine.length), like: overlap(p, mine) }; })
      .filter((x) => x.j !== i && x.n > 0 && ((k.length <= R.rare * x.n && x.inside >= R.same) || (k.length <= x.n && x.like > R.different))).sort((x, y) => y.inside - x.inside || y.like - x.like)[0];
    if (!home) return;
    kinds[home.j] = [...kinds[home.j], ...k].sort((x, y) => x.date.localeCompare(y.date));
    kinds[i] = [];
    label.forEach((l, d) => { if (l === i) label[d] = home.j; });
  });
  const recent = label.slice(-R.recentDays);
  // A kind counts with ≥ 2 days, one of them recent (an old routine is forgotten).
  const known = new Map(kinds.map((k, i) => [i, k] as const).filter(([i, k]) => k.length >= 2 && recent.includes(i)).map(([i, k]) => [i, describe(k)] as const));
  // A muscle trained rarely, but (almost) always on one kind of day, belongs there too (≥ 2 days, ≥ 75 % of them).
  for (const m of new Set(days.flatMap((d) => [...d.sets.keys()]))) {
    const n = days.filter((d) => d.sets.has(m)).length;
    for (const [i, t] of known) if (n >= 2 && !t.also.includes(m) && kinds[i].filter((d) => d.sets.has(m)).length >= R.same * n) t.also.push(m);
  }
  const types = [...known.values()];
  if (types.length < 2 || recent.filter((i) => known.has(i)).length < R.hit * recent.length) return null;
  const trained = new Set(types.flatMap((t) => t.muscles)).size;
  if (types.reduce((s, t) => s + t.muscles.length, 0) / types.length > R.dayCoverage * trained) return null;

  // How often each muscle is trained directly.
  const blocks = [0, 1, 2, 3].map((b) => days.filter((d) => { const ago = diffDays(today, d.date); return ago > b * 7 && ago <= (b + 1) * 7; })).filter((b) => b.length);
  const directDaysPerWeek: TrainingSplit['directDaysPerWeek'] = {};
  for (const m of new Set(types.flatMap((t) => t.muscles))) directDaysPerWeek[m] = blocks.length ? blocks.reduce((s, b) => s + b.filter((d) => d.sets.has(m)).length, 0) / blocks.length : 0;
  const out = (type: DayType | null | undefined, basis: SplitBasis | null): TrainingSplit => ({ types, today: type ?? null, basis: type || basis === 'chosen' ? basis : null, directDaysPerWeek });

  // The kind of day `date` would be, from the days before it (`n` of them).
  const byWeekday = (date: string, n: number) => usual(label.slice(0, n).filter((_, i) => weekdayOf(days[i].date) === weekdayOf(date)).slice(-4));
  const byRotation = (_: string, n: number) => {
    const after = (len: number) => { const tail = label.slice(n - len, n); return label.slice(0, n).filter((_x, i) => i >= len && tail.every((t, j) => label[i - len + j] === t)).slice(-4); };
    return n < 2 ? null : usual(after(2)) ?? usual(after(1));
  };
  const check = (f: (date: string, n: number) => number | null) => {
    const seen = days.map((d, i) => ({ i, p: f(d.date, i) })).slice(-R.recentDays).filter((x) => x.p != null);
    return seen.length >= R.minChecks ? seen.filter((x) => x.p === label[x.i]).length / seen.length : 0;
  };
  const guesses = ([['weekday', byWeekday], ['rotation', byRotation]] as const)
    .map(([basis, f]) => ({ basis, kind: f(today, days.length), hits: check(f) })).filter((g) => g.hits >= R.hit);
  // Neither the weekday nor the rotation explains the last workouts: no split the app could rely on.
  if (!guesses.length) return null;
  if (choice?.date === today) {
    if (choice.day === 'all') return out(null, 'chosen');
    const t = types.find((x) => x.key === choice.day);
    if (t) return out(t, 'chosen');
  }
  const guess = guesses.filter((g) => g.kind != null && known.has(g.kind)).sort((a, b) => b.hits - a.hits)[0];
  const predicted = guess ? known.get(guess.kind!)! : null;

  // Already trained today: the kind that holds most of it.
  const now = all.find((d) => d.date === today);
  if (now) {
    const inKind = (t: DayType) => [...now.sets.keys()].filter((m) => t.muscles.includes(m)).length / now.sets.size;
    const t = [...types].sort((a, b) => inKind(b) - inKind(a) || Number(b === predicted) - Number(a === predicted))[0];
    if (inKind(t) >= R.started) return out(t, 'started');
  }
  return out(predicted, guess?.basis ?? null);
}

/** May this muscle be trained on today's kind of day? Yes without a kind, and for muscles that no kind trains directly. */
export const onDay = (split: TrainingSplit | null, m: MuscleId): boolean =>
  !split?.today || split.today.also.includes(m) || !split.types.some((t) => t.also.includes(m));

/**
 * Most sets of one session for a muscle trained directly on `daysPerWeek` days of a split: enough to reach the week's
 * target in those days (once a week = the whole target), never below the usual limit.
 */
export const sessionCapFor = (usualCap: number, target: number, daysPerWeek: number): number =>
  daysPerWeek > 0 ? Math.max(usualCap, Math.min(Math.round(target), Math.ceil(target / daysPerWeek - 1e-9))) : usualCap;
