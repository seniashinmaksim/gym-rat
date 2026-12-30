/**
 * Weekly set levels per muscle (owner 2026-12-30): where a muscle stands between "too little to measure" and "more than
 * studies have tested". The numbers come from the muscle's target (min / preferred / max); see rule `weekly_set_levels`.
 *
 *   below       under the minimum (4): below the first amount with a measurable average gain — not "useless"
 *   growing     from the minimum to the target (9): every set gives the most here
 *   recommended from the target to 18
 *   lot         over 18: little and inconsistent extra growth, more fatigue
 *   too_much    over 30 (hardly studied), or over 18 while the owner's own signs say so (falling performance on most of
 *               the muscle's exercises, poor recovery). Never "harmful": no valid study shows that.
 *
 * "Below / growing / recommended" are read from the counted (effort-weighted) sets, like the target. "A lot / too much"
 * are read from the sets really done (Σ share, no effort credit), so sets without an effort answer (counted 0.75)
 * cannot hide a high volume — but only once the target itself is reached.
 */
import { L } from '../i18n/core';
import { roundHalf } from './quality';

export type SetLevel = 'below' | 'growing' | 'recommended' | 'lot' | 'too_much';

/** Above this many weekly sets almost no study data exist (Pelland's and Remmert's data thin out). */
export const HARDLY_STUDIED_SETS = 30;

export function setLevel(x: { effective: number; performed: number; target: { min: number; preferred: number; max: number }; warningSigns: boolean }): SetLevel {
  const { effective, performed, target } = x;
  if (roundHalf(Math.max(0, target.preferred - effective)) > 0) return effective < target.min ? 'below' : 'growing';
  const done = Math.max(effective, performed);
  if (done > HARDLY_STUDIED_SETS) return 'too_much';
  if (done > target.max) return x.warningSigns ? 'too_much' : 'lot';
  return 'recommended';
}

export function setLevelLabel(l: SetLevel): string {
  return {
    below: L('Below minimum', 'Ниже минимума'), growing: L('Growing', 'Растёт'), recommended: L('Recommended', 'Рекомендуемо'),
    lot: L('A lot', 'Много'), too_much: L('Too much', 'Слишком много'),
  }[l];
}

/** One short sentence for a level that is worth a word (a lot / too much); null for the others. Information only. */
export function setLevelNote(l: SetLevel, performed: number, signs: string[]): string | null {
  if (l === 'lot') return L('More sets add little growth and more fatigue.', 'Новые подходы почти не добавят роста, а усталости прибавят.');
  if (l !== 'too_much') return null;
  if (signs.length) return L(`Many sets and ${signs.join(', ')}: fewer sets would likely help.`, `Подходов много, и ${signs.join(', ')}: вероятно, поможет меньше подходов.`);
  return performed > HARDLY_STUDIED_SETS
    ? L(`Over ${HARDLY_STUDIED_SETS} sets is hardly studied: expect fatigue, little extra growth.`, `Больше ${HARDLY_STUDIED_SETS} подходов почти не изучено: усталость есть, прибавка роста мала.`)
    : null;
}
