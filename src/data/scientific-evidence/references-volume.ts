// Weekly set levels pass (2026-12-30): every PMID resolved in PubMed AND its DOI matched in Crossref that day.
// Findings are our own summaries of the abstracts. See docs and rule `weekly_set_levels`.
import type { Reference } from './references';
import { L, byLang } from '../../i18n/core';

export const VOLUME_REFERENCES: Reference[] = byLang(() => [
  {
    id: 'remmert2026_session_volume',
    title: 'Is There Too Much of a Good Thing? Meta-regressions of the Effect of Per-Session Volume on Hypertrophy and Strength: A Systematic Review.',
    authors: 'Remmert JF et al.', year: 2026, journal: 'Sports Med', doi: '10.1007/s40279-026-02590-6', pmid: '43155272', url: 'https://pubmed.ncbi.nlm.nih.gov/43155272/',
    design: 'meta_analysis', outcome: 'mixed', population: 'Trials of resistance training in trained and untrained people, adjusted for training status and duration',
    finding: L('More sets per session gave more growth with diminishing returns; beyond about 11 sets for a muscle in one session (indirect sets counted as half) extra sets were no longer measurably better. The authors ask to read this point cautiously: it is not a proven limit.', 'Больше подходов за тренировку давало больше роста с убывающей отдачей; сверх примерно 11 подходов на мышцу за одну тренировку (косвенные считались за половину) дополнительные подходы уже не были измеримо лучше. Авторы просят трактовать эту точку осторожно: это не доказанный предел.'),
    muscles: [], limitations: 'Little data with very high per-session volumes; the half-set value for indirect sets is not empirically derived; read from the abstract (the full text was not opened).',
    confidence: 'moderate', verifiedOn: '2026-12-30',
  },
  {
    id: 'heaselgrave2019_biceps_volume',
    title: 'Dose-Response Relationship of Weekly Resistance-Training Volume and Frequency on Muscular Adaptations in Trained Men.',
    authors: 'Heaselgrave SR et al.', year: 2019, journal: 'Int J Sports Physiol Perform', doi: '10.1123/ijspp.2018-0427', pmid: '30160627', url: 'https://pubmed.ncbi.nlm.nih.gov/30160627/',
    design: 'rct', outcome: 'mixed', population: '49 resistance-trained young men, 6 weeks',
    finding: L('9, 18 or 27 weekly biceps sets all increased biceps thickness, with no significant difference between the groups; 9 sets in one weekly session were enough to grow the muscle.', '9, 18 и 27 подходов на бицепс в неделю увеличили толщину бицепса без значимой разницы между группами; 9 подходов за одну тренировку в неделю хватило для роста мышцы.'),
    muscles: ['biceps'], limitations: 'Six weeks, 15–17 men per group: too small to rule out a difference; the 18-set group had the largest average gain.',
    confidence: 'moderate', verifiedOn: '2026-12-30',
  },
  {
    id: 'brigatto2022_volume',
    title: 'High Resistance-Training Volume Enhances Muscle Thickness in Resistance-Trained Men.',
    authors: 'Brigatto FA et al.', year: 2022, journal: 'J Strength Cond Res', doi: '10.1519/JSC.0000000000003413', pmid: '31868813', url: 'https://pubmed.ncbi.nlm.nih.gov/31868813/',
    design: 'rct', outcome: 'mixed', population: '27 resistance-trained men, 8 weeks',
    finding: L('16, 24 and 32 weekly sets per muscle all increased biceps, triceps and thigh thickness; 32 sets grew the triceps and the thigh more than 16. Evidence against calling high volume useless.', '16, 24 и 32 подхода на мышцу в неделю увеличили толщину бицепса, трицепса и бедра; 32 подхода увеличили трицепс и бедро сильнее, чем 16. Это довод против того, чтобы считать большой объём бесполезным.'),
    muscles: ['biceps', 'triceps', 'quads'], limitations: 'Nine men per group, eight weeks.', confidence: 'moderate', verifiedOn: '2026-12-30',
  },
]);
