// Orbital motion inspired by React Bits' Lattice Loader. Both views of a turn
// share the original clock, including after opening another tab and returning.
const orbit = [0, 1, 2, 7, null, 3, 6, 5, 4];
const step = 108;
export const period = 8 * step;

// Negative stagger delays consume up to two cycles. Both views of a turn
// settle together, and restoring a long-running turn never replays the intro.
export function latticeCycles(start: number, now: number) {
  return Number.isFinite(start) ? Math.max(0, 6 - Math.floor(Math.max(0, now - start) / period)) : 0;
}

export function latticeDelays(start: number, now: number) {
  const phase=Number.isFinite(start) ? Math.max(0, now - start) % period : 0;
  return orbit.map(slot => slot===null ? null : slot*step-period-phase);
}

export function formatElapsed(start: number, now: number) {
  if (!Number.isFinite(start) || !Number.isFinite(now)) return '';
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
