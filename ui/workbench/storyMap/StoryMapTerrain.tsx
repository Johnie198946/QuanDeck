import { memo, useId } from 'react';
import type { StoryTheme } from '../../../src/data/storyMap';

export function variation(seed: number, salt: number) {
  let value = Math.imul(seed ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

type Point = { x: number; y: number };
type TerrainProps = { x: number; y: number; rx: number; ry: number; seed: number; theme: StoryTheme };
const tau = Math.PI * 2;
const n = (value: number) => Number(value.toFixed(2));

/** A few broad headlands and narrow inlets give each shore a cartographic silhouette. */
function shoreline(rx: number, ry: number, seed: number) {
  const phase = [0, 1, 2, 3].map(i => tau * variation(seed, 35 + i));
  return Array.from({length: 60}, (_, i) => {
    const a = (i / 60) * tau;
    const inlet = Math.max(0, Math.cos(a - phase[3])) ** 25;
    const radius = .96 + .11 * Math.sin(2 * a + phase[0]) + .13 * Math.cos(3 * a + phase[1])
      + .064 * Math.cos(5 * a + phase[2]) + .027 * Math.sin(11 * a + phase[0]) - .25 * inlet;
    return { x: rx * Math.cos(a) * radius, y: ry * Math.sin(a) * radius };
  });
}

function loop(points: Point[]) {
  const last = points[points.length - 1];
  let d = `M${n((last.x + points[0].x) / 2)} ${n((last.y + points[0].y) / 2)}`;
  for (let i = 0; i < points.length; i++) {
    const {x, y} = points[i], next = points[(i + 1) % points.length];
    d += `Q${n(x)} ${n(y)} ${n((x + next.x) / 2)} ${n((y + next.y) / 2)}`;
  }
  return d + 'Z';
}

// Parks and wooded slopes use the same subdued survey palette across worlds.
const landStyles: Record<StoryTheme, {land: string; wood: string}> = {
  city: {land: '#f2f1eb', wood: '#dce5d5'},
  travel: {land: '#f2f1e9', wood: '#d9e4d7'},
  science: {land: '#f0f1ec', wood: '#dce5dc'},
  construction: {land: '#f3f0e8', wood: '#e0e5d7'},
  growth: {land: '#ecf0e5', wood: '#d6e2d3'},
  frontier: {land: '#f2efe6', wood: '#dfe4d3'},
  atlas: {land: '#f2f1e9', wood: '#dde6d8'},
};

export function AtlasWater({height, seed}: {height: number; seed: number}) {
  const ripples = useId();
  return <g aria-hidden="true" pointerEvents="none">
    <defs><pattern id={ripples} patternUnits="userSpaceOnUse" width="217" height="173"
      patternTransform={`translate(${seed % 118} ${seed % 97})`}>
      <g fill="none" stroke="#bacfd4" strokeWidth=".85" strokeLinecap="round" opacity=".63">
        <path d="M16 41q4-2.2 8-.4t7-.1m-11 3q3 1.1 6 .1M153 132q3-1.8 6-.5t6-.6"/>
      </g>
    </pattern></defs>
    <rect width="560" height={height} fill="#e0ecee"/>
    <rect width="560" height={height} fill={`url(#${ripples})`}/>
  </g>;
}

function Copse({x, y, flip, scale}: {x: number; y: number; flip: number; scale: number}) {
  return <g transform={`translate(${x} ${y}) scale(${flip * scale} ${scale})`}
    stroke="#a3b3a3" strokeWidth=".85" strokeLinejoin="round" fill="#d2decd">
    <path d="m-11 3 4-8 4 8h-3v2h-2V3Z"/>
    <path d="m-2-1 5-11 5 11H4v3H2v-3Z"/>
    <path d="m7 5 3.5-7L14 5h-2.5v2H10V5Z"/>
  </g>;
}

function Parcels({x, y, angle}: {x: number; y: number; angle: number}) {
  return <g transform={`translate(${x} ${y}) rotate(${angle})`} fill="#e4e2d9" stroke="#d1d1c5" strokeWidth=".7">
    <path d="M-28-7h12v8h-12zM-13-7h8v5h-8zM1-10h18v6H8v4H1zM21-4h8v7h-8z"/>
    <path d="M-20 8h8v7h-8zM-7 6H3v7H-7zM8 8h15v6H8z"/>
    <path d="M-31 2q15-2 24 1t38 2" fill="none" stroke="#fffefa" strokeWidth="2"/>
  </g>;
}

/** Trace minor streets on a softly curved coordinate grid, including small cul-de-sacs. */
function Streets({rx, ry, seed, facing, urban}: {rx: number; ry: number; seed: number; facing: number; urban: boolean}) {
  const shift = (variation(seed, 47) - .5) * .27;
  const tilt = (variation(seed, 57) - .5) * .39;
  function site(u: number, v: number) {
    return {x: rx * facing * (u + .085 * Math.sin(v * 3.1 + u)),
      y: ry * (v + shift + tilt * u + .17 * Math.sin(2.9 * u + v))};
  }
  function lane(u1: number, v1: number, u2: number, v2: number) {
    return Array.from({length: 14}, (_, i) => {
      const t = i / 13;
      const p = site(u1 + (u2 - u1) * t, v1 + (v2 - v1) * t);
      return (i ? 'L' : 'M') + n(p.x) + ' ' + n(p.y);
    }).join(' ');
  }
  const left = -.55 + variation(seed, 61) * .28, right = .32 + variation(seed, 44) * .33;
  const main = lane(-1.2, .26, 1.2, .26);
  const first = site(left + .12, .36), second = site(right + .08, -.16);
  return <g fill="none" strokeLinejoin="round" strokeLinecap="round">
    <path d={main} stroke="#dfdfd5" strokeWidth="3.8"/>
    <path d={main} stroke="#fffefa" strokeWidth="2.8"/>
    <g stroke="#fffefa" strokeWidth="1.9">
      <path d={lane(right, -.97, right, .26)}/>
      <path d={lane(left, .26, left - .13, .94)}/>
      {urban && <>
        <path d={lane(left + .28, .26, left + .24, .61)}/>
        <path d={lane(left - .08, .57, .72, .57)}/>
        <path d={lane(right, -.27, 1.04, -.27)}/>
        <path d={lane(right + .27, -.27, right + .27, .57)}/>
      </>}
    </g>
    {urban && <>
      <Parcels x={first.x} y={first.y} angle={tilt * 50 + facing * 4}/>
      <g transform={`translate(${second.x} ${second.y}) scale(.74)`}><Parcels x={0} y={0} angle={-facing * 16}/></g>
    </>}
  </g>;
}

export const Terrain = memo(function Terrain({x, y, rx, ry, seed, theme}: TerrainProps) {
  const clip = useId(), colors = landStyles[theme];
  const coast = shoreline(rx, ry, seed), d = loop(coast);
  const facing = variation(seed, 9) > .5 ? 1 : -1;
  const large = rx > 110;
  // The wooded high ground sits off-center, leaving room for the actual narrative stops.
  const hillX = -facing * rx * (.31 + variation(seed, 32) * .20);
  const hillY = -ry * (.17 + variation(seed, 19) * .19);
  const hill = loop(shoreline(rx * .61, ry * .64, seed ^ 67));
  const surveyMarks = coast.slice(6, 24).filter((_, i) => i % 3 === 0);
  return <g data-terrain="" aria-hidden="true" pointerEvents="none" transform={`translate(${x} ${y})`}>
    <defs><clipPath id={clip}><path d={d}/></clipPath></defs>
    <path d={d} fill="none" stroke="#d3e2e4" strokeWidth={large ? 8 : 5}/>
    <path d={d} fill={colors.land} stroke="#becdc6" strokeWidth="1.1"/>
    <g clipPath={`url(#${clip})`}>
      <g transform={`translate(${hillX} ${hillY})`}>
        <path d={hill} fill={colors.wood}/>
        {large && <g fill="none" stroke="#becbb9" strokeWidth=".85" opacity=".82">
          <path d={hill} transform="translate(-2 -3) scale(.83 .79)"/>
          <path d={hill} transform="translate(-3 -6) scale(.65 .59)"/>
          <path d={hill} transform="translate(-6 -8) scale(.45 .41)"/>
        </g>}
      </g>
      {large && <>
        <Streets rx={rx} ry={ry} seed={seed} facing={facing}
          urban={theme === 'city' || theme === 'construction' || theme === 'science'}/>
        <Copse x={hillX} y={hillY} flip={facing} scale={.88}/>
        <Copse x={hillX + facing * rx * .22} y={hillY + ry * .15} flip={-facing} scale={.66}/>
        {theme !== 'city' && theme !== 'construction' && theme !== 'science' &&
          <path d={`M${rx * .2} ${-ry * .64}q${rx * .24} ${ry * .27} ${rx * .1} ${ry * .52}t${rx * .35} ${ry * .55}t${rx * .2} ${ry * .64}`}
              fill="none" stroke="#c3dadd" strokeWidth="2.5"/>}
      </>}
      {large && <g fill="none" stroke="#c6cbc1" strokeWidth=".85" strokeLinecap="round">
        {surveyMarks.map((p, i) => <path key={i} d={`M${n(p.x * .96)} ${n(p.y * .96)}l${n(-p.x / rx * 3)} ${n(-p.y / ry * 3)}`}/>)}
      </g>}
    </g>
  </g>;
});

export function Boat({x, y, size = 1}: {x: number; y: number; size?: number}) {
  return <g transform={`translate(${x} ${y}) scale(${size})`} aria-hidden="true" pointerEvents="none"
    strokeLinecap="round" strokeLinejoin="round">
    <path d="M-17 5q8 1.6 14 .3m7 .6q5 0 10-1.4" fill="none" stroke="#adc3c7" strokeWidth="1"/>
    <path d="m-13-1 26-.5-4.5 4h-17Z" fill="#bec7bf" stroke="#8e9e98" strokeWidth="1.2"/>
    <path d="m-2-19-9 15 9-1Zm3 3 9 12H1Z" fill="#fafaf4" stroke="#a1ada6" strokeWidth=".95"/>
    <path d="M0-20v19" fill="none" stroke="#8d9e96" strokeWidth="1.25"/>
  </g>;
}

export function Trailhead() {
  return <g transform="translate(-44 13)" aria-hidden="true" pointerEvents="none" strokeLinejoin="round" strokeLinecap="round">
    <ellipse cx="1" cy="2" rx="32" ry="6" fill="#cbd3c4" opacity=".64"/>
    <path d="m-26 0 13-28 24-5L28-1 1 6Z" fill="#dcd9c8" stroke="#9b9f8f" strokeWidth="1.2"/>
    <path d="m-13-28 14 34-27-6Z" fill="#efeadd" stroke="#9b9f8f" strokeWidth="1.2"/>
    <path d="m-12-19-6 18 14 3Z" fill="#929a8a"/>
    <path d="m-13-29-2-4m3 4 2-5m20 1 3-4m1 6 18 31M-25 0l-4 2" stroke="#91998c" strokeWidth="1" fill="none"/>
    <path d="M34 0v-20m-5 3 10-2 4 2-3 3-11 1Z" stroke="#9da597" fill="#d2d8cb" strokeWidth="1"/>
  </g>;
}

export function StationRing({active}: {active: boolean}) {
  return <g aria-hidden="true" pointerEvents="none">
    <ellipse cy="1" rx={active ? 9 : 4} ry={active ? 3.7 : 2} fill="#70796d" opacity=".16"/>
    <ellipse rx={active ? 7.7 : 3.3} ry={active ? 3.2 : 2} fill="#fcfcf8" stroke={active ? '#646f63' : '#8c9588'} strokeWidth="1.1"/>
  </g>;
}

/** Keep the bridge tied to the same curve as the road and the traveler. */
export function Footbridge({d}: {d: string}) {
  const span = '0 39 20 41';
  return <g strokeLinecap="butt" aria-hidden="true">
    <path d={d} pathLength={100} strokeDasharray={span} stroke="#8e9893" strokeWidth="9.4"/>
    <path d={d} pathLength={100} strokeDasharray={span} stroke="#fcfcf8" strokeWidth="6.4"/>
    <path d={d} pathLength={100} strokeDasharray="0 40 0.4 3.3 0.4 3.3 0.4 3.3 0.4 3.3 0.4 3.3 0.4 41.5" stroke="#c8cec6" strokeWidth="6"/>
  </g>;
}
