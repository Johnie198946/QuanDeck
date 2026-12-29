// A thin tilted disk of orbiting dust. Project each point from the same camera
// so its apparent size, speed, occlusion and tail all agree as it crosses the lens.
const tau = Math.PI * 2;
const {sin, cos, min, max, random} = Math;
const speed = (radius: number) => .78 / (radius ** 1.5);
const dust = Array.from({length: 3600}, () => {
  const radius = .54 + random() ** 1.7 * 1.68;
  return {
    phase: random() * tau,
    radius, speed: speed(radius),
    offset: (random() - .5) * (random() ** 3 * .23 + .014),
    size: .38 + random() ** 5 * 1.25,
  };
});
const stars = Array.from({length: 580}, () => ({
  x: random() - .5, y: random() - .5, depth: random(), phase: random() * tau,
}));

function paint(ctx: OffscreenCanvasRenderingContext2D, width: number, height: number, core: number, time: number) {
  ctx.clearRect(-width/2, -height/2, width, height);
  // Fade up as the worker joins the already moving CSS waves.
  const light = min(1, .14 + time * 4);
  ctx.fillStyle = '#aedaff';
  for (const star of stars) {
    const near = (star.depth + time * .075) % 1;
    const scale = .55 + near * near;
    const size = .6 + near ** 3 * 1.35;
    ctx.globalAlpha = light * sin(near * Math.PI) * (.41 + .24 * sin(time * 2.5 + star.phase));
    ctx.fillRect(star.x * width * scale, star.y * height * scale, size, size);
  }

  const roll = -.23 + .17 * sin(time * .86);
  const pitch = .36 + .11 * cos(time * 1.1);
  const tiltX = cos(roll), tiltY = sin(roll), up = sin(pitch), deep = cos(pitch);
  function project(radius: number, angle: number, offset: number) {
    const x = radius * cos(angle), side = radius * sin(angle);
    const y = side * up + offset * deep, z = side * deep - offset * up;
    const scale = 1 / (1 - z * .14);
    const visible = z < 0 ? min(1, max(0, (x*x + y*y) * scale*scale * 18 - 2.15)) : 1;
    return {x: (x*tiltX - y*tiltY) * core * scale, y: (x*tiltY + y*tiltX) * core * scale, scale, visible};
  }

  ctx.fillStyle = '#89deff';
  for (const grain of dust) {
    const {radius, phase, offset, size} = grain;
    const angle = phase - time * grain.speed;
    const p = project(radius, angle, offset + .032 * sin(angle * 3 + radius * 6 + time));
    if (!p.visible || Math.abs(p.x) > width / 2) continue;
    const d = p.scale * size;
    ctx.globalAlpha = light * p.visible * min(.85, .52 * d / radius);
    ctx.fillRect(p.x, p.y, d, d);
  }

  // The fading trails follow the same orbit as their heads.
  for (const [radius, phase, color] of [[.61, .72, '#c3ffff'], [.88, 3.4, '#74caff'], [1.3, 6.1, '#9ab6ff']] as const) {
    const angle = phase - time * speed(radius);
    const head = project(radius, angle, 0);
    let prev = head;
    ctx.strokeStyle = color;
    for (let i = 1; i <= 130; i++) {
      const p = project(radius, angle + i * .035, 0);
      ctx.lineWidth = p.scale * (i < 4 ? 1.65 : .8);
      ctx.globalAlpha = light * p.visible * (.06 + .81 * (1 - i/130) ** 5);
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      prev = p;
    }
    const halo = 22 * head.scale;
    const glow = ctx.createRadialGradient(head.x,head.y,0,head.x,head.y,halo);
    glow.addColorStop(0, '#fff');
    glow.addColorStop(.1, color);
    glow.addColorStop(.28, '#48c6ff96');
    glow.addColorStop(1, '#006fff00');
    ctx.globalAlpha = light * head.visible;
    ctx.fillStyle = glow;
    ctx.fillRect(head.x-halo, head.y-halo, halo*2, halo*2);
  }
}

let ctx: OffscreenCanvasRenderingContext2D | null;
let width=0, height=0, core=0, elapsed=0, last=0, frame=0, paused=false;
function render(now:number) {
  if (!ctx || paused) return;
  if (!last || now - last >= 1000 / 60 - 1) {
    elapsed += last ? now - last : 0;
    last = now;
    paint(ctx, width, height, core, elapsed/1000);
  }
  if (elapsed < 18000) frame = requestAnimationFrame(render);
  else self.postMessage('settled');
}

self.onmessage = ({data}) => {
  if (data.surface) {
    ctx = (data.surface as OffscreenCanvas).getContext('2d');
    if (!ctx) self.postMessage('unavailable');
    return;
  }
  if (!ctx) return;
  cancelAnimationFrame(frame);
  if (data.width && data.height && data.core) {
    ({width,height,core}=data);
    // Cap the backing store even on large Retina windows.
    const scale = min(data.ratio, 2, Math.sqrt(2_400_000 / (width * height)));
    ctx.canvas.width = Math.round(width * scale);
    ctx.canvas.height = Math.round(height * scale);
    ctx.setTransform(ctx.canvas.width/width, 0, 0, ctx.canvas.height/height, ctx.canvas.width/2, ctx.canvas.height/2);
  }
  paused = data.paused ?? paused;
  last = 0;
  if (!paused && width) frame = requestAnimationFrame(render);
};

export {};
