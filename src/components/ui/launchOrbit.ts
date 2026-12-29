// Distances use the halo diameter as one unit. The camera stays still.
// Inner stars travel through a larger angle than the outer arms in the same time.
const {sin, cos, min, max} = Math;
const roll = -.23, pitch = .393;
const tiltX = cos(roll), tiltY = sin(roll), up = sin(pitch), deep = cos(pitch);

export const orbitRate = (radius: number) => .48 / (radius + .24);

export function projectOrbit(radius: number, angle: number, altitude: number, core: number) {
  const x = radius * cos(angle), side = radius * sin(angle);
  const y = side * up + altitude * deep, z = side * deep - altitude * up;
  const scale = 1 / (1 - z * .142);
  // The far half disappears behind the halo. The near half can pass in
  // front of it, but fades before reaching the white mark.
  const d = (x*x + y*y) * scale*scale;
  const visible = min(1, max(0, z < 0 ? d * 17 - 1.9 : d * 42 - .63));
  return {x: (x*tiltX - y*tiltY) * core * scale, y: (x*tiltY + y*tiltX) * core * scale, scale, visible};
}

export type Orbit = {radius: number; phase: number; altitude: number; speed: number};

export function orbitAt({radius, phase, altitude, speed}: Orbit, time: number, core: number) {
  const height = altitude + .035 * sin(phase * 2 + radius * 7 + time * .84);
  return projectOrbit(radius, phase - time * speed, height, core);
}
