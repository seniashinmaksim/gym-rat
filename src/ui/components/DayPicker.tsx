import { useState } from 'react';
import type { DayType, SplitBasis } from '../../domain/splitDay';
import { store, useData } from '../../lib/store';
import { byLang, L } from '../../i18n';
import { useAnalysis, useNames } from '../hooks';
import { cx } from './ui';

const WHY: Record<SplitBasis, string> = byLang(() => ({
  chosen: L('your choice for today', 'ваш выбор на сегодня'), started: L('from what you trained today', 'по тому, что вы сегодня уже сделали'),
  weekday: L('your usual day', 'ваш обычный день'), rotation: L('next in your rotation', 'следующий по вашей очереди'),
}));

/**
 * Split training: which kind of day the plan is made for — learned from the owner's own workouts, one tap to change
 * (for today only). Not shown for whole-body training.
 */
export function DayPicker() {
  const data = useData();
  const { split, today } = useAnalysis();
  const names = useNames();
  const [open, setOpen] = useState(false);
  if (!split) return null;
  const label = (t: DayType) => t.muscles.slice(0, 3).map((m, i) => { const n = names.muscle(m); return i ? n.toLowerCase() : n; }).join(' · ');
  const whole = !split.today;
  const choose = (day: string) => { setOpen(false); void store.saveSettings({ dayChoice: { date: today, day } }); };
  const chip = (key: string, text: string, on: boolean) => (
    <button key={key} type="button" aria-pressed={on} onClick={() => choose(key)}
      className={cx('min-h-[44px] rounded-2xl px-3.5 py-1.5 text-left text-xs font-medium leading-snug', on ? 'bg-accent-500 text-ink-950' : 'bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-200')}>{text}</button>
  );
  return (
    <div data-testid="day-picker">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-[44px] w-full items-center justify-between gap-3 text-left">
        <span className="min-w-0 text-sm text-ink-900 dark:text-white">
          <b className="font-semibold">{split.today ? label(split.today) : L('Whole body', 'Всё тело')}</b>
          {split.basis && <span className="block text-xs text-ink-500">{WHY[split.basis]}</span>}
        </span>
        <span className="shrink-0 text-xs font-medium text-ink-600 underline underline-offset-2 dark:text-ink-300">{L('Another day', 'Другой день')}</span>
      </button>
      {open && (
        <div className="flex flex-wrap gap-1.5 pb-1 pt-1" role="group" aria-label={L('What do you train today?', 'Что тренируете сегодня?')}>
          {split.types.map((t) => chip(t.key, label(t), split.today?.key === t.key))}
          {chip('all', L('Whole body', 'Всё тело'), whole)}
        </div>
      )}
      {data.settings.dayChoice?.date === today && split.basis === 'chosen' && !open && (
        <button type="button" onClick={() => void store.saveSettings({ dayChoice: null })} className="min-h-[44px] text-xs font-medium text-ink-500 underline decoration-dotted underline-offset-2">{L('Back to the usual day', 'Вернуть обычный день')}</button>
      )}
    </div>
  );
}
