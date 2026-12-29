import {orbitAt, orbitRate, projectOrbit, type Orbit} from './launchOrbit';

const {PI, sin, min, max, random, log} = Math;
const tau = PI * 2;
const spread = () => random() + random() + random() - 1.5;

// Radial light falloff of a single unresolved point, drawn once per colour.
// A patch of gas is many of these at different positions, sizes and depths.
function light(color: string) {
  const source = new OffscreenCanvas(96, 96);
  const g = source.getContext('2d');
  if (!g) throw Error('OffscreenCanvas 2D unavailable');
  const glow = g.createRadialGradient(48,48,0,48,48,48);
  glow.addColorStop(0, color);
  glow.addColorStop(.23, color+'9a');
  glow.addColorStop(.53, color+'35');
  glow.addColorStop(1, color+'00');
  g.fillStyle = glow;
  g.fillRect(0,0,96,96);
  return source;
}

// The night scene uses additive light. On paper the same orbits deposit
// translucent pigment from the desktop theme.
const colors = ['#4162a8', '#6197d2', '#715aa7', '#9881c6'];
let glows: OffscreenCanvas[];
const background = Array.from({length: 980}, () => ({
  x: random() - .5, y: random() - .5, depth: random(), phase: random() * tau,
}));

type Grain = Orbit & {size: number; energy: number; color: number};
const gas: Grain[] = [];
const stars: Grain[][] = colors.map(() => []);
// Logarithmic arms. Subdivide clusters in their local radial, tangential
// and vertical directions so the dust lanes shear as the galaxy turns.
const clusters = 216;
for (let i=0; i<clusters*4; ++i) {
  const r = .32 + 2.3 * ((Math.floor(i/4) + random()) / clusters) ** 1.1;
  const arm = i % 4;
  const arc = arm * PI/2 + .19 * sin(7*r + arm) + .32 * spread();
  const phase = random() < .16 ? random()*tau : arc;
  const z = (.028 + random() ** 4 * .14) * spread();
  const size = .029 + .156 * random() ** 2;
  const energy = (.35 + random()) * (arm%2 ? .48 : 1) * min(1, 1.32/r);
  const tint = random() < .055 ? 3 : r < .67 || arm === 2 ? 1 : arm === 0 ? 2 : 0;
  for (let j=0; j<20; ++j) {
    const radius = max(.29, r + size * spread());
    const cloud = j < 4;
    const grain = {
      radius, phase: phase + 2.43 * log(radius) + size * spread() * 1.1/r,
      speed: orbitRate(radius), altitude: z + size * spread() * .37,
      size: cloud ? (j === 0 ? size * 6.1 : size * (1.4 + random())) : .46 + random() ** 7 * 1.42,
      color: tint, energy: energy * (cloud ? (j === 0 ? .026 : .071) : .34 + random() * .56),
    };
    if (cloud) gas.push(grain);
    else stars[tint].push(grain);
  }
}

const layers = [gas, ...stars];
const night = ['#b7cff6', '#d2e2ff', '#c5bef6', '#e7defd'];
let day: string[];
const trails = [[.61, .72, '#e2ecff'], [.88, 3.4, '#96b9ed'], [1.3, 6.1, '#c4b4ec']] as const;
let paper = false;

function paint(ctx: OffscreenCanvasRenderingContext2D, width: number, height: number, core: number, time: number) {
  ctx.clearRect(-width/2, -height/2, width, height);
  const power = min(1, .12 + time * 3.5);
  // On white, alpha builds pigment rather than adding light.
  ctx.globalCompositeOperation = paper ? 'source-over' : 'lighter';
  ctx.fillStyle = paper ? day[1] : '#c6d6f8';
  for (const star of background) {
    const near = (star.depth + time * .025) % 1;
    const scale = .74 + near * near * .65;
    const size = .6 + near ** 3 * 1.35;
    ctx.globalAlpha = power * sin(near * PI) * (.44 + .23 * sin(time * 2.1 + star.phase));
    ctx.fillRect(star.x * width * scale, star.y * height * scale, size, size);
  }
  for (const layer of layers) {
    const soft = layer === gas;
    if (!layer.length) continue;
    if (!soft) ctx.fillStyle = (paper ? day : night)[layer[0].color];
    for (const grain of layer) {
      const {phase, size, energy, color} = grain;
      const p = orbitAt(grain, time, core);
      const d = p.scale * size * (soft ? core : paper ? .82 : 1);
      if (!p.visible || Math.abs(p.x) > (width+d)/2 || Math.abs(p.y) > (height+d)/2) continue;
      const brightness = power * p.visible * energy * p.scale;
      if (soft) {
        ctx.globalAlpha = min(.24, brightness * (paper ? .76 : 1));
        ctx.drawImage(glows[color],p.x-d/2,p.y-d/2,d,d);
      } else {
        const flare = size > 1.55;
        if (flare) {
          const halo = 5.5 * d;
          ctx.globalAlpha = min(.52, brightness * .46);
          ctx.drawImage(glows[color],p.x-halo,p.y-halo,halo*2,halo*2);
        }
        ctx.globalAlpha = min(1, brightness * d * (1 + .21 * sin(phase * 6 + grain.speed * time * 4)));
        ctx.fillRect(p.x-d/2,p.y-d/2,d,d);
      }
    }
  }
  // The fading trails follow the same orbit as their heads.
  for (const [index, [radius, phase, tint]] of trails.entries()) {
    const color = paper ? day[index] : tint;
    const angle = phase - time * orbitRate(radius) * 1.83;
    const head = projectOrbit(radius, angle, 0, core);
    let prev = head;
    ctx.strokeStyle = color;
    for (let i = 1; i <= 130; i++) {
      const p = projectOrbit(radius, angle + i * .035, 0, core);
      ctx.lineWidth = p.scale * (i < 4 ? 1.65 : .8);
      ctx.globalAlpha = power * p.visible * (.014 + .77 * (1 - i/130) ** 8);
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      prev = p;
    }
    const halo = (paper ? 11 : 17) * head.scale;
    const glow = ctx.createRadialGradient(head.x,head.y,0,head.x,head.y,halo);
    glow.addColorStop(0, paper ? day[0] : '#fff');
    glow.addColorStop(.1, color);
    glow.addColorStop(.28, '#92b5ec96');
    glow.addColorStop(1, '#728dbd00');
    ctx.globalAlpha = power * head.visible;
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
    paper = data.paper;
    day = data.palette ?? colors;
    glows = day.map(light);
    if (paper) {
      // The reading view occupies a small fraction of the launch screen.
      // Uniformly subsample each colour without dropping entire spiral arms.
      for (const layer of layers) {
        let count = 0;
        for (let i=0; i<layer.length; i+=2) layer[count++] = layer[i];
        layer.length = count;
      }
    }
    ctx = (data.surface as OffscreenCanvas).getContext('2d');
    if (!ctx) self.postMessage('unavailable');
    return;
  }
  if (!ctx) return;
  cancelAnimationFrame(frame);
  if (data.width && data.height && data.core) {
    ({width,height,core}=data);
    // Cap the backing store even on large Retina windows.
    const scale = min(data.ratio, 2, Math.sqrt((paper ? 1_200_000 : 2_400_000) / (width * height)));
    ctx.canvas.width = Math.round(width * scale);
    ctx.canvas.height = Math.round(height * scale);
    ctx.setTransform(ctx.canvas.width/width, 0, 0, ctx.canvas.height/height, ctx.canvas.width/2, ctx.canvas.height/2);
  }
  paused = data.paused ?? paused;
  last = 0;
  if (!paused && width) frame = requestAnimationFrame(render);
};
