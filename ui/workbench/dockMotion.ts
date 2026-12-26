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

// Sample each spring once. The compositor interpolates between pointer targets
// without a JS loop or a new layout on every display frame.
function transition(leaving: boolean) {
  const spring = { lift: leaving ? 1 : 0, velocity: 0, target: leaving ? 0 : 1 };
  const steps = leaving ? 24 : 15;
  const points = [0];
  for (let i = 1; i < steps; i++) {
    stepDock(spring, 1 / 60);
    const progress = leaving ? Math.min(1.09, 1 - spring.lift) : spring.lift;
    points.push(Number(progress.toFixed(4)));
  }
  return `transform ${steps * 1000 / 60}ms linear(${points.join(',')},1)`;
}

export const dockEnter = transition(false);
export const dockExit = transition(true);

export type DockItem = { x: number; y: number; height: number; magnify: boolean; end: boolean };

/** Reserve the same painted space as symmetric margins, keeping the underlying
 * flex layout still. The top group grows down, the footer grows up. Separators
 * do not grow but move along with their neighbours. Items are in y order. */
export function dockLayout(items: DockItem[], x: number, y: number, room: number, headroom: number) {
  const poses = items.map(tile => dockTransform(
    tile.magnify ? room * dockProximity(x - tile.x, y - tile.y) : 0, tile.height,
  ));
  let growth = 0, bottom = 0;
  poses.forEach(({space}, i) => {
    if (items[i].end) bottom -= 2 * space;
    else growth += space;
  });
  let top = -Math.min(headroom, growth);
  return poses.map((pose, i) => {
    const offset = (items[i].end ? bottom : top) + pose.space;
    if (items[i].end) bottom += 2 * pose.space;
    else top += 2 * pose.space;
    return { ...pose, offset };
  });
}
