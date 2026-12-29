import {memo, useEffect, useRef} from 'react';
import {useReducedEffects} from '../../../src/components/ui/useReducedEffects';
import {viewportObserver} from '../../../src/components/ui/viewport';

const observe = viewportObserver('0px');
const circle = 2 * Math.PI;
const frameTime = 1000 / 24;

// Stagger adjacent latitudes on a folded sphere. Only the viewing angle
// changes per frame, so typing and note edits never rebuild the point cloud.
function particleSurface() {
  const points = [];
  for (let row = 0; row < 23; row++) {
    const latitude = (row / 11 - 1) * 1.22;
    const width = Math.cos(latitude);
    for (let col = 0; col < 76; col++) {
      const angle = circle * (col + (row % 2) / 2) / 76;
      const radius = width * (.96 + .09 * Math.cos(3 * angle + 2 * latitude));
      points.push({
        x: radius * Math.cos(angle),
        y: .91 * Math.sin(latitude) + .33 * width * Math.cos(2 * angle + 2.7 * latitude),
        z: radius * Math.sin(angle),
      });
    }
  }
  return points;
}

export const NoteParticleOrb = memo(function NoteParticleOrb() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedEffects();
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    const points = particleSurface();
    ctx.setTransform(2, 0, 0, 2, 160, 160);
    ctx.rotate(-.35);
    const style = getComputedStyle(element);
    const ink = ctx.createLinearGradient(-50, -50, 48, 48);
    ink.addColorStop(0, style.getPropertyValue('--qr-sienna').trim() || style.color);
    ink.addColorStop(.55, style.color);
    ink.addColorStop(1, style.getPropertyValue('--qr-copper').trim() || style.color);
    ctx.fillStyle = ink;
    const draw = (angle: number) => {
      const c = Math.cos(angle), s = Math.sin(angle);
      ctx.clearRect(-115, -115, 230, 230);
      for (const {x, y, z} of points) {
        const depth = z * c - x * s;
        const scale = 61 * (1 + .13 * depth);
        ctx.globalAlpha = Math.min(1, Math.max(.1, .53 + .48 * depth));
        ctx.beginPath();
        ctx.arc((x * c + z * s) * scale, y * scale, .86 + .37 * depth, 0, circle);
        ctx.fill();
      }
    };
    if (reduced) { draw(0); return; }
    let visible = false, frame = 0, last = 0, elapsed = 0;
    const tick = (now: number) => {
      if (now - last >= frameTime) {
        const next = now - (now - last) % frameTime;
        elapsed += next - last;
        last = next;
        draw(elapsed * circle / 24000);
      }
      frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      if (visible && !document.hidden) {
        last = performance.now();
        draw(elapsed * circle / 24000);
        frame = requestAnimationFrame(tick);
      }
    };
    const detach = observe(element, inView => { visible = inView; sync(); });
    document.addEventListener('visibilitychange', sync);
    return () => {
      detach?.();
      document.removeEventListener('visibilitychange', sync);
      cancelAnimationFrame(frame);
    };
  }, [reduced]);

  return <canvas className="noteParticleOrb" ref={canvas} width={320} height={320} aria-hidden="true"/>;
});
