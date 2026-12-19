/** Resting centres are immutable for a gesture. Measuring transformed buttons on
 * every event would create feedback at the boundary between two icons. */
export function dockProximity(dx: number, dy: number) {
  const distance = Math.hypot(dy, dx * 0.82);
  return distance >= 94 ? 0 : (1 + Math.cos(Math.PI * distance / 94)) / 2;
}

export interface DockSpring { lift: number; velocity: number; target: number }

/** Integrate in short steps. Relax the damping on exit for a small, bounded rebound. */
export function stepDock(s: DockSpring, seconds: number) {
  const damping = s.target > 0 ? 39 : 24;
  const steps = Math.ceil(seconds * 120);
  for (let i = 0; i < steps; i++) {
    s.velocity += (540 * (s.target - s.lift) - damping * s.velocity) * seconds / steps;
    s.lift += s.velocity * seconds / steps;
  }
  if (Math.abs(s.lift - s.target) < .0008 && Math.abs(s.velocity) < .012) {
    s.lift = s.target;
    s.velocity = 0;
    return false;
  }
  return true;
}

export function dockTransform(lift: number, height: number) {
  const amount = Math.min(1, Math.max(-.09, lift));
  const scale = 1 + .46 * amount;
  return { scale, inverse: 1 / scale, shift: 11 * amount, space: height * (scale - 1) / 2 };
}
