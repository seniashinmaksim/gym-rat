import { useMemo } from 'react';
import type { Analysis, TodayFits } from '../domain/analysis';
import { fitsToday } from '../domain/planner';
import { useData } from '../lib/store';
import { activeWorkout } from './Layout';

/** Sets per muscle that fit in today's workout (the one in progress, else the plan); null = everything open fits. */
export function useTodayFits(a: Analysis): TodayFits {
  const data = useData();
  return useMemo(() => (data.workouts.length ? fitsToday(data, a, new Date(), activeWorkout(data.workouts)) : null), [data, a]);
}
