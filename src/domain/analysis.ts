import { setLevel, setLevelNote, type SetLevel } from './setLevels';
import { withoutAutoWarmups } from './perception';
import type { AppData } from './appdata';
import { addDays, localNowParts, weekOf, type WeekRange } from './dates';
import { mean, weeklyHistory, type WeekBucket } from './history';
import { TRACKED_MUSCLES, muscleName } from './muscles';
import { balanceOn, daysUntilDue, dueToday, PACE_LOOKBACK_DAYS, paceBalance, paceWindow, targetOnDay, type Pace } from './pace';
import { usualTrainingDays } from './weekPlan';
import { sessionCapFor, trainingSplit, type TrainingSplit } from './splitDay';
import { L, getLang, num, ruPlural } from '../i18n/core';
import { failureProfile, type FailureProfile } from './failure';
import { bodyKgForIndex } from './bodyweight';
import { buildProgression, type ProgressionSeries } from './progression';
import { round2, roundHalf, stripPlanned } from './quality';
import { estimateRecovery, type RecoveryEstimate } from './recovery';
import { buildRegistry, type Registry } from './registry';
import { computeTargets, learningState, muscleTrendSummary, type LearningState, type MuscleTarget } from './targets';
import type { MuscleId } from './types';
import { computeVolume, type MuscleVolume, type VolumeResult } from './volume';

export type WeekStatus = 'done' | 'over' | 'on_track' | 'behind' | 'no_data';

export interface MuscleWeek {
  muscle: MuscleId;
  target: MuscleTarget;
  volume: MuscleVolume;
  /** Effective sets of the last 7 days, today included (the sliding week). */
  completed: number;
  remainingToMin: number;
  /** Left to the target in the last 7 days — or today's open sets when the pace asks for more than that. */
  remainingToPreferred: number;
  pctOfPreferred: number;
  status: WeekStatus;
  /** Where the week's sets stand (below minimum … too much), and one short sentence when that is worth a word. */
  level: SetLevel;
  levelNote: string | null;
  recovery: RecoveryEstimate;
  trend: ReturnType<typeof muscleTrendSummary>;
  moreVolumeJustified: 'yes' | 'no' | 'wait' | 'caution';
  justification: string;
  /**
   * Sets due today, fixed for the whole day (`pace.dueToday`): what the daily pace owes when the day starts, at most
   * one session. 0 while on pace or still recovering from an earlier session.
   */
  todayShare: number;
  /** Effective sets already logged for this muscle today. */
  doneToday: number;
  /** What is still open of today's share (todayShare − doneToday, never below 0). */
  /** Open sets left in today's share, RAW — every decision uses this (`isOpen`, thresholds). */
  todayOpen: number;
  /** The same, as DISPLAYED (`displaySets(todayOpen).value`, halves) — screens only. */
  todayLeft: number;
  /** Still recovering from a PREVIOUS session (today's own sets never block today's plan). */
  todayBlocked: boolean;
  /** Most effective sets suggested for this muscle in one session. */
  sessionCap: number;
  /** The daily pace when today started (sets owed, sets earned per day, the session cap). */
  pace: Pace;
  /** The next sets to leave the last 7 days: how many, and on which day (null when none are in it). */
  nextToLeave: { sets: number; date: string } | null;
  /**
   * The one value `'Target met'` stays ENGLISH in every language: it is a code other modules compare
   * (`prescription.ts`) and it is never shown by itself. Language-proof twin: `targetMet`.
   */
  todayNote: string;
  /** The last 7 days held the target when the day started and nothing was due (as `todayNote === 'Target met'`). */
  targetMet: boolean;
  explanation: string;
}

export interface Analysis {
  today: string;
  nowVirtualMs: number;
  /** The calendar week (reports, snapshots). */
  week: WeekRange;
  /** The sliding week: the last 7 days, today included — every "done" and "left" number uses it. */
  window: WeekRange;
  registry: Registry;
  weeks: WeekBucket[];
  /** Volume of the last 7 days. */
  current: VolumeResult;
  learning: LearningState;
  targets: Record<MuscleId, MuscleTarget>;
  recovery: Record<MuscleId, RecoveryEstimate>;
  /** Recovery entering today's session (ignores sessions dated today). Used for planning. */
  planRecovery: Record<MuscleId, RecoveryEstimate>;
  progression: ProgressionSeries[];
  muscles: MuscleWeek[];
  sessionsInWindow: number;
  trainedToday: boolean;
  avgSessionsPerWeek: number;
  /** Failure-status profile of the last 7 days (descriptive only; one line for the UI in `failure.line`). */
  failure: FailureProfile;
  /** Weekdays the owner usually trains (0 = Sunday), learned from ≥ 3 recent complete weeks; null = not known yet. */
  usualDays: number[] | null;
  /** Split training: the kinds of day the owner trains and today's (null = whole-body training or not known yet). */
  split: TrainingSplit | null;
}

/** A muscle still recovering but within this many hours of the window's end is not held back today. */
export const RECOVERY_TOLERANCE_H = 6;

/** Share of the weekly preferred target suggested at most in one session (spreads it over ≥2 sessions). */
export const MAX_SESSION_SHARE = 0.6;

/** Why nothing (more) is due for a muscle today although its 7 days still have room: share done, or on pace. */
export function shareDoneText(m: Pick<MuscleWeek, 'muscle' | 'todayShare' | 'todayNote'>): string {
  return m.todayShare > 0
    ? L(`Today's share for ${muscleName(m.muscle, 'en').toLowerCase()} is already done — more is optional.`, `${muscleName(m.muscle, 'ru')}: доля на сегодня уже выполнена — дальше по желанию.`)
    : L(`${muscleName(m.muscle, 'en')}: ${m.todayNote} — more is optional.`, `${muscleName(m.muscle, 'ru')}: ${m.todayNote} — дальше по желанию.`);
}

/**
 * Will a muscle need real work `gapDays` from now — at least HALF a session due — if `spent` more sets are done `spentDay` days from now (0 = today)?
 * (One or two leftover sets are no reason to keep a muscle that is behind out of today's workout.)
 */
export const needsWorkOn = (m: Pick<MuscleWeek, 'pace' | 'doneToday'>, spent: number, gapDays: number, spentDay = 0): boolean =>
  balanceOn(m.pace, (i) => (i === 0 ? m.doneToday : 0) + (i === spentDay ? spent : 0), gapDays) >= m.pace.cap / 2;

/**
 * What is still open of today's share: less than half a set counts as nothing, else rounded to half sets.
 * The one formula for "left today" (Week screen, choice card).
 */
/**
 * Under half a set left is nothing to do — a DECISION threshold on the raw value (the planner never plans < 0.5 sets
 * either), not a rounding (owner 2026-11-24: raw values in every calculation, one display rounding).
 */
export const ACTIONABLE_SETS = 0.5;
/** Open sets left in today's share — RAW (no rounding), never below 0. */
export const openOfShare = (share: number, done: number): number => Math.max(0, share - done);
/** Is there something left to do today (raw ≥ half a set)? */
export const isOpen = (raw: number): boolean => raw >= ACTIONABLE_SETS - 1e-9;

/**
 * ONE display rounding for "sets left" (Week, the training mode, the picker, the planner's texts): to halves, half-up;
 * nothing under half a set; "≈" when the shown number differs from the raw one.
 */
export function displaySets(raw: number): { value: number; approx: boolean; text: string } {
  const r = Math.max(0, raw);
  const value = isOpen(r) ? roundHalf(r) : 0;
  const approx = Math.abs(value - r) > 1e-6;
  return { value, approx, text: value === 0 ? '0' : `${approx ? '≈' : ''}${num(value)}` };
}

/** The displayed sets left of a share (kept for older callers): `displaySets(openOfShare(…)).value`. */
export function leftOfShare(share: number, done: number): number {
  return displaySets(openOfShare(share, done)).value;
}

export function analyze(rawData: AppData, now: Date = new Date()): Analysis {
  // Planned (pre-filled, not yet performed) sets never count toward anything.
  // Numbers check off (Settings): the app's own warm-up tags are not applied anywhere (progression, volume, recovery).
  const off = rawData.settings.quality.useNumbersCheck === false;
  const stripped = stripPlanned(rawData.workouts);
  const data: AppData = { ...rawData, workouts: off ? stripped.map((w) => ({ ...w, exercises: w.exercises.map((e) => withoutAutoWarmups(e, rawData.settings.quality)) })) : stripped };
  const { timezone, weekStartsOn, quality, perSessionSetCap, defaultTargetRir } = data.settings;
  const local = localNowParts(timezone, now);
  const today = local.date;
  const registry = buildRegistry(data.customExercises, data.exerciseOverrides);
  const week = weekOf(today, weekStartsOn);
  const weeks = weeklyHistory(data, registry, today);
  const window = paceWindow(today);
  const inWindow = data.workouts.filter((w) => w.date >= window.start && w.date <= today);
  const current = computeVolume(inWindow, registry, quality);
  const learning = learningState(data, today, weeks);
  const progression = buildProgression(data.workouts, registry, data.equipment, data.exerciseOverrides, defaultTargetRir, today, quality.useFeelWhenNoRir !== false, data.locations, (w) => bodyKgForIndex(data.body, w));
  const recovery = estimateRecovery(data, registry, local.virtualMs, today);
  const planRecovery = estimateRecovery(data, registry, local.virtualMs, today, { before: today });
  const targets = computeTargets({ data, weeks, learning, progression, recovery, registry, today });

  const recentWeeks = weeks.filter((w) => w.complete && !w.partial && w.workouts.length).slice(-4);
  const avgSessionsPerWeek = recentWeeks.length ? mean(recentWeeks.map((w) => w.workouts.length)) : 3;
  // The owner's usual weekdays (from complete, full weeks): the next-session checks look at them.
  const usualDays = usualTrainingDays(weeks.filter((w) => w.complete && !w.partial).map((w) => ({ dates: w.workouts.map((x) => x.date) })));
  const split = trainingSplit({ workouts: data.workouts, registry, today, choice: data.settings.dayChoice });
  const todays = inWindow.filter((w) => w.date === today);
  // Opening the logger is not training: a workout counts once it has a performed set (planned sets are stripped above).
  const trainedToday = todays.some((w) => w.exercises.some((e) => e.sets.length > 0));
  const todayVol = computeVolume(todays, registry, quality);
  // The daily pace is rebuilt from the last 28 days (volume per training day; days without training are 0).
  const from = addDays(today, -PACE_LOOKBACK_DAYS);
  const byDay = new Map<string, VolumeResult>();
  for (const day of new Set(data.workouts.filter((w) => w.date >= from && w.date < today).map((w) => w.date))) {
    byDay.set(day, computeVolume(data.workouts.filter((w) => w.date === day), registry, quality));
  }
  byDay.set(today, todayVol);
  const firstDate = data.workouts.reduce((x, w) => (w.date < x ? w.date : x), today);
  const doneOn = (m: MuscleId, daysAgo: number) => byDay.get(addDays(today, -daysAgo))?.muscles[m].effective ?? 0;

  const muscles: MuscleWeek[] = TRACKED_MUSCLES.map((m) => {
    const target = targets[m];
    const volume = current.muscles[m];
    const completed = volume.effective;
    const remainingToMin = roundHalf(Math.max(0, target.min - completed));
    const pct = target.preferred > 0 ? Math.min(2, completed / target.preferred) : 1;
    const rec = recovery[m];
    const planRec = planRecovery[m];
    const trend = muscleTrendSummary(m, progression, registry);
    // A split that trains the muscle once a week needs the whole week's sets in that session (owner 2026-12-31).
    const usualCap = Math.max(3, Math.round(target.preferred * MAX_SESSION_SHARE));
    const sessionCap = Math.max(1, Math.min(perSessionSetCap, split ? sessionCapFor(usualCap, target.preferred, split.directDaysPerWeek[m] ?? 0) : usualCap));
    // Fixed for the whole day: based on what was done before today, so it does not shrink while you log.
    const doneToday = round2(todayVol.muscles[m].effective);
    const windowAtDayStart = Math.max(0, completed - doneToday);
    const owedMax = Math.min(sessionCap, target.preferred); // one session, and never more than the week's target
    const pace: Pace = {
      balance: paceBalance(Array.from({ length: PACE_LOOKBACK_DAYS }, (_, i) => PACE_LOOKBACK_DAYS - i)
        .map((ago) => ({ target: targetOnDay(data.snapshots, weekStartsOn, addDays(today, -ago), m, target.preferred), done: doneOn(m, ago) })), owedMax),
      dailyRate: target.preferred / 7, cap: owedMax,
    };
    const due = dueToday(pace, target.preferred, windowAtDayStart);
    // Only an EARLIER session holds a muscle back; today's own sets never do.
    const todayBlocked = planRec.status === 'recovering' && planRec.hoursLeftExact > RECOVERY_TOLERANCE_H;
    const todayShare = todayBlocked ? 0 : due;
    const todayOpen = openOfShare(todayShare, doneToday);
    const todayLeft = displaySets(todayOpen).value;
    // RAW until here (owner 2026-11-24); under half a set left is nothing to do (ACTIONABLE_SETS).
    const targetMet = !isOpen(target.preferred - windowAtDayStart) && due === 0;
    const remainingToPreferred = roundHalf(Math.max(0, target.preferred - completed, isOpen(todayOpen) ? todayOpen : 0));
    // Own warning signs (they matter only above the upper end): results falling on most of its exercises, poor recovery.
    const signs: string[] = [];
    if (trend.overall === 'declining') signs.push(L('your results are falling', 'результаты падают'));
    if (target.evidence?.recoveryPoor) signs.push(L('recovery is poor', 'восстановление плохое'));
    const level = setLevel({ effective: completed, performed: volume.fractional, target, warningSigns: signs.length > 0 });
    const levelNote = setLevelNote(level, volume.fractional, signs);
    let status: WeekStatus;
    if (!data.workouts.length) status = 'no_data';
    else if (level === 'lot' || level === 'too_much') status = 'over';
    // "Done" as soon as nothing is left after rounding to half sets (8.9 of 9 is the target, not 0 sets short).
    else if (remainingToPreferred === 0) status = 'done';
    // The app's first 7 days are not "behind": the window is not full yet.
    else if (completed >= target.min || firstDate > window.start) status = 'on_track';
    else status = 'behind';

    let moreVolumeJustified: MuscleWeek['moreVolumeJustified'];
    let justification: string;
    if (status === 'done' || status === 'over') {
      moreVolumeJustified = 'no';
      justification = status === 'over'
        ? levelNote ?? L(`Above the current upper bound (${target.max}). Extra sets are unlikely to add much (diminishing returns) and add fatigue.`,
          `Выше текущей верхней границы (${num(target.max)}). Дополнительные подходы вряд ли дадут заметную прибавку (убывающая отдача) и добавляют усталость.`)
        : L('Target reached — no additional sets are required just to satisfy a number.', 'Цель достигнута — дополнительные подходы ради цифры не нужны.');
    } else if (planRec.status === 'recovering' && planRec.hoursLeftExact > RECOVERY_TOLERANCE_H) {
      moreVolumeJustified = 'wait';
      justification = L(`Below target, but likely still recovering from the last session (~${planRec.hoursLeft} h more by the heuristic). Train it next session rather than today if possible — this is advice, not a rule.`,
        `Ниже цели, но мышца, вероятно, ещё восстанавливается после прошлой тренировки (по эвристике ещё ~${planRec.hoursLeft} ч). По возможности нагрузите её на следующей тренировке, а не сегодня — это совет, а не правило.`);
    } else if (trend.overall === 'declining') {
      moreVolumeJustified = 'caution';
      justification = L('Below target, but performance on its main exercises is declining — prioritize quality sets over adding volume.',
        'Ниже цели, но результаты в основных упражнениях снижаются — качество подходов важнее добавления объёма.');
    } else {
      moreVolumeJustified = 'yes';
      justification = target.provisional
        ? L('Below the provisional reference. Adding the remaining sets is reasonable if time and recovery allow.', 'Ниже предварительного ориентира. Оставшиеся подходы стоит добавить, если позволяют время и восстановление.')
        : L('Below your individualized target and recovery looks adequate.', 'Ниже вашей индивидуальной цели, восстановление выглядит достаточным.');
    }

    const name = muscleName(m, getLang());
    const tLabel = target.provisional ? 'provisional ' : '';
    const indirectShare = completed > 0 ? Math.round((volume.effectiveIndirect / completed) * 100) : 0;
    let explanation = L(`${name}: ${completed.toFixed(1)} of your ${tLabel}${target.preferred} weekly effective sets in the last 7 days (${volume.directSets} direct, ${volume.indirectSets} indirect raw sets).`,
      `${name}: за последние 7 дней — ${num(completed, 1)} из ${num(target.preferred)} эффективных подходов недельной цели${target.provisional ? ' (предварительной)' : ''} (подходов как записано: ${num(volume.directSets)} прямых, ${num(volume.indirectSets)} косвенных).`);
    if (remainingToPreferred > 0) {
      explanation += L(` About ${remainingToPreferred} effective sets remain`, ` Осталось около ${num(remainingToPreferred)} эффективных подходов`);
      explanation += remainingToMin > 0
        ? L(` (${remainingToMin} to reach the lower end of ${target.min}).`, ` (${num(remainingToMin)} до нижней границы ${num(target.min)}).`)
        : L(' to reach the preferred target; the lower end is already met.', ' до предпочтительной цели; нижняя граница уже достигнута.');
    } else explanation += L(' Nothing is needed now.', ' Сейчас подходы не нужны.');
    if (completed > 0 && indirectShare >= 60) explanation += L(` ${indirectShare}% of this came from indirect work.`, ` ${indirectShare}% из этого дала косвенная нагрузка.`);
    if (volume.uncertainEffective > 0) explanation += L(` ${volume.uncertainEffective.toFixed(1)} of the credited sets have unknown effort (no RIR).`, ` У ${num(volume.uncertainEffective, 1)} из засчитанных подходов усилие неизвестно (нет RIR).`);
    explanation += L(` Pace: ${num(Math.round(pace.dailyRate * 10) / 10)} sets a day; when today started about ${num(Math.round(Math.max(0, pace.balance) * 10) / 10)} were due (never more than one session, ${sessionCap}).`,
      ` Темп: ${num(Math.round(pace.dailyRate * 10) / 10)} подх. в день; к началу сегодняшнего дня накопилось около ${num(Math.round(Math.max(0, pace.balance) * 10) / 10)} (не больше одной тренировки — ${sessionCap}).`);
    const last = [6, 5, 4, 3, 2, 1, 0].find((ago) => doneOn(m, ago) > 0);
    const nextToLeave = last == null ? null : { sets: round2(doneOn(m, last)), date: addDays(today, 7 - last) };

    let todayNote: string;
    if (targetMet) todayNote = 'Target met';
    else if (todayBlocked) todayNote = L(`Still recovering (~${planRec.hoursLeft} h) — better next session`, `Ещё восстанавливается (~${planRec.hoursLeft} ч) — лучше на следующей тренировке`);
    else if (todayShare === 0) {
      const g = daysUntilDue(pace, target.preferred, doneToday, (ago) => doneOn(m, ago));
      todayNote = g == null ? L('on pace, nothing due', 'в темпе, сейчас не нужно')
        : L(`on pace, next sets in ${g} day${g === 1 ? '' : 's'}`, `в темпе, следующие подходы через ${g} ${ruPlural(g, 'день', 'дня', 'дней')}`);
    } else {
      todayNote = todayShare === sessionCap ? L('a full session is due', 'пора на полную тренировку') : L(`${todayShare} due at ${target.preferred} a week`, `${todayShare} — по темпу ${num(target.preferred)} в неделю`);
      if (mwTrendDeclining(trend.overall)) todayNote += L(' · keep sets high-quality', ' · следите за качеством подходов');
    }

    return {
      muscle: m, target, volume, completed, remainingToMin, remainingToPreferred, pctOfPreferred: pct, status, level, levelNote, recovery: rec, trend,
      moreVolumeJustified, justification, explanation, todayShare, doneToday, todayOpen, todayLeft, todayBlocked, sessionCap, pace, nextToLeave, todayNote, targetMet,
    };
  });

  const failure = failureProfile(data, window, registry);
  return {
    today, nowVirtualMs: local.virtualMs, week, window, registry, weeks, current, learning, targets, recovery, planRecovery, progression, muscles,
    sessionsInWindow: inWindow.length, trainedToday, avgSessionsPerWeek: Math.round(avgSessionsPerWeek * 10) / 10, failure,
    usualDays, split,
  };
}

function mwTrendDeclining(t: string) {
  return t === 'declining';
}

export function statusLabel(s: WeekStatus): string {
  return {
    done: L('Target met', 'Цель выполнена'), over: L('Above range', 'Выше диапазона'), on_track: L('On track', 'По плану'),
    behind: L('Behind', 'Отставание'), no_data: L('No data', 'Нет данных'),
  }[s];
}

/**
 * The Week screen's chip for a muscle (second analysis B-1): RECOVERING only when an EARLIER session holds it today
 * (`todayBlocked`: > 6 h of its window left) — today's own sets never do, and a window inside the tolerance does not;
 * else "today n" while today's share is open; else nothing.
 */
export type WeekGroup = 'today' | 'later' | 'done';

/**
 * The Week screen's rows, grouped and ordered by the number each row shows (owner 2026-11-27):
 * TODAY — sets open today that fit in the workout (the "today n" chip), most first; NEXT TIME — sets left but none
 * today (recovering, or today's share done), most left first; DONE — the target reached in the last 7 days, in the usual
 * muscle order. Ties keep the usual muscle order. Empty groups are left out.
 */
export function weekGroups(ms: MuscleWeek[], fits: TodayFits = null): { group: WeekGroup; muscles: MuscleWeek[] }[] {
  const order = new Map(ms.map((m, i) => [m.muscle, i]));
  const by = (f: (m: MuscleWeek) => number) => (x: MuscleWeek, y: MuscleWeek) => f(y) - f(x) || (order.get(x.muscle) ?? 0) - (order.get(y.muscle) ?? 0);
  const done = ms.filter((m) => m.remainingToPreferred <= 0);
  const today = ms.filter((m) => m.remainingToPreferred > 0 && weekChip(m, fits) === 'today')
    .sort((x, y) => todaySets(y, fits) - todaySets(x, fits) || by((m) => m.remainingToPreferred)(x, y));
  const later = ms.filter((m) => m.remainingToPreferred > 0 && weekChip(m, fits) !== 'today').sort(by((m) => m.remainingToPreferred));
  return ([['today', today], ['later', later], ['done', done]] as [WeekGroup, MuscleWeek[]][])
    .filter(([, list]) => list.length).map(([group, muscles]) => ({ group, muscles }));
}

/** Sets per muscle that fit in today's workout (`planner.fitsToday`); null = everything open today fits. */
export type TodayFits = Partial<Record<MuscleId, number>> | null;
/** Sets of a muscle still to do today: its open share, or what the workout has room for. Raw. */
export const todaySets = (m: Pick<MuscleWeek, 'muscle' | 'todayOpen'>, fits: TodayFits): number => (fits ? Math.min(m.todayOpen, fits[m.muscle] ?? 0) : m.todayOpen);

export function weekChip(m: Pick<MuscleWeek, 'muscle' | 'todayBlocked' | 'remainingToPreferred' | 'todayOpen'>, fits: TodayFits = null): 'recovering' | 'today' | null {
  if (m.todayBlocked) return 'recovering';
  if (m.remainingToPreferred <= 0) return null;
  return isOpen(todaySets(m, fits)) ? 'today' : null;
}

/** "≈2.5 sets left today" / "1 set left today" — one wording for the suggestion headers. */
export function setsLeftTodayText(raw: number): string {
  const d = displaySets(raw);
  return L(`${d.text} ${d.value === 1 && !d.approx ? 'set' : 'sets'} left today`, `на сегодня ещё ${d.text} подх.`);
}
