import {motionColors} from '../../../src/components/ui/motionColors';

const {sin,cos,PI} = Math;
const tau = 2*PI;
const strands = Array.from({length:88}, (_,i) => {
  const phase = tau*i/88;
  const angle = phase + .56*sin(2*phase);
  return {phase, x:cos(angle), y:sin(angle), u:cos(2*angle), v:sin(2*angle)};
});

// Sweep a twisting bundle of filaments around a breathing 3D loop.
// All strands share a centreline, so compute each cross section once per
// frame. The light moves along one strand in the same projection.
export function chatHalo(ctx: CanvasRenderingContext2D) {
  ctx.setTransform(2,0,0,2,180,180);
  const [blue, sky, violet, iris] = motionColors(ctx.canvas);
  const spectrum = ctx.createLinearGradient(-62,-57,57,61);
  spectrum.addColorStop(0,sky);
  spectrum.addColorStop(.32,blue);
  spectrum.addColorStop(.73,violet);
  spectrum.addColorStop(1,iris);
  const haze = ctx.createRadialGradient(0,0,24,0,0,83);
  haze.addColorStop(0,'#b6c7e400');
  haze.addColorStop(.52,'#b6c7e433');
  haze.addColorStop(1,'#c8bcde00');
  const flare = ctx.createRadialGradient(0,0,.3,0,0,7.4);
  flare.addColorStop(0,'#ffffff');
  flare.addColorStop(.12,'#f8f9ff');
  flare.addColorStop(.28,sky);
  flare.addColorStop(.52,'#728dbd70');
  flare.addColorStop(1,'#728dbd00');

  return (time: number, dx: number, dy: number) => {
    ctx.clearRect(-90,-90,180,180);
    ctx.fillStyle = haze;
    ctx.fillRect(-90,-90,180,180);
    const pitch = .21*sin(.85*time)+.31*dy, yaw = .32*cos(.56*time)+.29*dx;
    const tilt = cos(pitch), lift = sin(pitch), turn = cos(yaw), twist = sin(yaw);
    const base = 52+1.7*sin(time*1.53);
    function section(a: number) {
      const lobe = 3*a-time*.93;
      const phase = 2*a+.64*time+.44*sin(a+time);
      const width = 13+2*cos(lobe+.67*time);
      return {
        x:cos(a), y:sin(a), z:11*sin(lobe+.87)+3*sin(2*a-time), radius:base+2.8*sin(lobe),
        w:width*cos(phase), h:width*sin(phase), f:1.64*sin(a-.82*time), g:1.64*cos(a-.82*time),
      };
    }
    function project(s:ReturnType<typeof section>, strand:typeof strands[number]) {
      const r = s.radius+s.w*strand.x-s.h*strand.y+s.f*strand.u+s.g*strand.v;
      const x = r*s.x, y = r*s.y, z = s.z+s.h*strand.x+s.w*strand.y;
      const depth = z*tilt-y*lift;
      const scale = 1/(1-(x*twist+depth*turn)/350);
      return {x:(x*turn-depth*twist)*scale,y:(y*tilt+z*lift)*scale};
    }
    const loop = Array.from({length:144},(_,i)=>section(tau*i/144));
    ctx.strokeStyle = spectrum;
    ctx.lineWidth = .68;
    for (const strand of strands) {
      ctx.globalAlpha = .33+.145*sin(strand.phase*3+time*.44);
      ctx.beginPath();
      for (const s of loop) {
        const p = project(s,strand);
        ctx.lineTo(p.x,p.y);
      }
      ctx.closePath();
      ctx.stroke();
    }
    const light = project(section(-.87*time-.6),strands[0]);
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(light.x,light.y);
    ctx.fillStyle = flare;
    ctx.fillRect(-8,-8,16,16);
    ctx.restore();
  };
}
