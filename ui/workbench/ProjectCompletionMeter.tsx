import { useId, useLayoutEffect, useRef, useState } from 'react';
import './project-completion-meter.css';

const duration = 500;
const glassTop = 18;
const glassBottom = 114;
const chamber = 'M 25 18 Q 60 15 95 18 C 95 36 89 46 72 57 C 63 63 63 69 72 75 C 88 86 95 95 95 114 Q 60 118 25 114 C 25 95 32 85 48 75 C 57 69 57 63 48 57 C 32 46 25 36 25 18 Z';

function useLiquidLevel(target: number) {
  const [frame, setFrame] = useState({ level: target, wave: 0, phase: 0 });
  const level = useRef(target);

  useLayoutEffect(() => {
    const from = level.current;
    if (from === target) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reducesMotion = () => media.matches || document.documentElement.dataset.motion === 'reduced';
    let request = 0;
    const settle = () => {
      cancelAnimationFrame(request);
      level.current = target;
      setFrame({ level: target, wave: 0, phase: 0 });
    };
    if (reducesMotion() || document.hidden) {
      settle();
      return;
    }

    const start = performance.now();
    const waveHeight = Math.min(2, Math.abs(target - from) * 15);
    function tick(now: number) {
      const t = Math.min(1, (now - start) / duration);
      if (t >= 1 || reducesMotion()) {
        settle();
        return;
      }
      const eased = t * t * (3 - 2 * t);
      level.current = from + (target - from) * eased;
      setFrame({ level: level.current, wave: waveHeight * Math.sin(Math.PI * t), phase: 2 * Math.PI * t });
      request = requestAnimationFrame(tick);
    }
    function visibilityChanged() {
      if (document.hidden) settle();
    }
    request = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      cancelAnimationFrame(request);
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [target]);

  return frame;
}

// Two cubic crests form a single waterline. Its amplitude decays to zero as the level settles.
function surfacePath(y: number, wave: number, phase: number) {
  const a = wave * Math.cos(phase);
  const b = wave * Math.sin(phase);
  return `M 18 ${y + b} C 32 ${y + b + a}, 46 ${y - b + a}, 60 ${y - b} S 88 ${y + b - a}, 102 ${y + b}`;
}

export function ProjectCompletionMeter({ completed, total }: { completed: number; total: number }) {
  const id = useId();
  const ref = (part: string) => `url(#${id}-${part})`;
  const target = total > 0 ? completed / total : 0;
  const { level, wave, phase } = useLiquidLevel(target);
  const y = glassBottom - (glassBottom - glassTop) * level;
  const surface = surfacePath(y, wave, phase);
  const note = `已完成 ${completed} / ${total} 项主任务`;
  const percent = Math.round(target * 100);

  return <div className="qat-project-meter" role="progressbar" aria-label="任务完成率"
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${percent}%，${note}`}>
    <div className="qbr-meter-label"><span>任务完成率</span><strong>{Math.round(level * 100)}<small>%</small></strong></div>
    <svg className="qbr-hourglass" viewBox="0 0 120 132" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id + '-glass'} x1="0" y1=".2" x2="1" y2=".7" gradientUnits="objectBoundingBox">
          <stop stopColor="var(--qd-blue-light)" stopOpacity=".52"/><stop offset=".17" stopColor="var(--qd-blue-wash)" stopOpacity=".74"/>
          <stop offset=".42" stopColor="var(--qd-blue-line)" stopOpacity=".3"/><stop offset=".71" stopColor="var(--qd-blue-soft)" stopOpacity=".62"/>
          <stop offset="1" stopColor="var(--qd-blue-light)" stopOpacity=".57"/>
        </linearGradient>
        <linearGradient id={id + '-edge'}>
          <stop stopColor="var(--qd-blue-light)"/><stop offset=".27" stopColor="var(--qd-blue-line)"/>
          <stop offset=".52" stopColor="var(--qd-blue-wash)"/><stop offset=".8" stopColor="var(--qd-blue-mist)"/><stop offset="1" stopColor="var(--qd-blue)"/>
        </linearGradient>
        <linearGradient id={id + '-cap'} x2="0" y2="1">
          <stop stopColor="#f4fcff"/><stop offset=".36" stopColor="var(--qd-blue-line)"/>
          <stop offset=".64" stopColor="var(--qd-blue-mist)"/><stop offset="1" stopColor="var(--qd-blue-light)"/>
        </linearGradient>
        <linearGradient id={id + '-water'} x1="26" y1="23" x2="85" y2="118" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--qd-blue-mist)"/><stop offset=".48" stopColor="var(--qd-blue-light)"/>
          <stop offset="1" stopColor="var(--qd-violet)"/>
        </linearGradient>
        <radialGradient id={id + '-shadow'}>
          <stop stopColor="var(--qd-blue-light)" stopOpacity=".25"/><stop offset="1" stopColor="var(--qd-blue-light)" stopOpacity="0"/>
        </radialGradient>
        <clipPath id={id + '-chamber'}><path d={chamber}/></clipPath>
        <clipPath id={id + '-liquid'}>
          <path data-liquid-surface="" data-liquid-y={y} d={surface + ' L 102 121 H 18 Z'}/>
        </clipPath>
      </defs>
      <ellipse cx="60" cy="124" rx="44" ry="5" fill={ref('shadow')}/>
      <path d={chamber} fill={ref('glass')} stroke={ref('edge')} strokeWidth="1.5"/>
      <g clipPath={ref('chamber')}>
        {level > 0 && <g opacity=".94">
          <g clipPath={ref('liquid')}><rect x="18" y="14" width="84" height="108" fill={ref('water')}/></g>
          {level < 1 && <path d={surface} fill="none" stroke="var(--qd-blue-soft)" strokeWidth="1.35"/>}
        </g>}
        <path d="M30 25 C31 39 37 46 49 54 M33 106 C35 95 40 89 46 84" fill="none"
          stroke="white" strokeOpacity=".85" strokeWidth="2.4" strokeLinecap="round"/>
        <path d="M90 30 Q88 44 76 53 M77 84 Q88 94 90 107" fill="none"
          stroke="var(--qd-blue)" strokeOpacity=".4" strokeWidth="1.2" strokeLinecap="round"/>
        <path d="M28 111 Q59 116 92 111" fill="none" stroke="var(--qd-blue-wash)" strokeOpacity=".72" strokeWidth="1.3"/>
      </g>
      <path d="M21 13 Q60 9 99 13 V17 Q60 22 21 17 Z M21 115 Q60 119 99 115 V119 Q60 124 21 119 Z"
        fill={ref('cap')} stroke="var(--qd-blue-light)" strokeWidth=".9" strokeLinejoin="round"/>
      <path d="M22 13 Q60 9.5 98 13 M23 115 Q60 118.5 97 115" fill="none" stroke="#f7fdff" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
    <span className="qbr-meter-count">已完成 <b>{completed} / {total}</b> 项主任务</span>
  </div>;
}
