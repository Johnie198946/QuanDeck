import { useMemo } from 'react';
import type { Snapshot } from '../../data/types';
import { useScheduleClock } from '../schedule/useScheduleClock';

export function useHomeClock(projects: Snapshot[]) {
  const now = useScheduleClock(projects);
  return useMemo(() => new Date(now), [now]);
}
