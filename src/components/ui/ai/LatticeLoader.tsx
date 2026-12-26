import {useEffect, useMemo, useRef, useState, type CSSProperties} from 'react';
import {useVisibleClock} from '../useVisibleClock';
import {viewportObserver} from '../viewport';
import {formatElapsed, latticeCycles, latticeDelays, period} from './latticeTiming';
import './lattice-loader.css';

export function LatticeLoader({start}: {start: number}) {
  const {delays,cycles} = useMemo(() => {
    const now = Date.now();
    return { delays:latticeDelays(start,now), cycles:latticeCycles(start,now) };
  },[start]);
  return <span className="qd-lattice" aria-hidden="true"
    style={{'--qd-orbit-period': period + 'ms','--qd-orbit-cycles':cycles} as CSSProperties}>
    {delays.map((delay, index) => <i key={index} style={delay === null ? undefined : {
      animationDelay: delay + 'ms',
    }}/>)}
  </span>;
}

const observeClock=viewportObserver('80px');
export function ElapsedTime({start}: {start: number}) {
  const [near,setNear]=useState(false);
  const ref=useRef<HTMLTimeElement>(null);
  useEffect(()=>{
    if(ref.current)return observeClock(ref.current,setNear);
  },[start]);
  const now=useVisibleClock(1000,near,start);
  if (!Number.isFinite(start)) return null;
  return <time ref={ref} className="qd-lattice-clock" aria-hidden="true">{formatElapsed(start, near?now:Date.now())}</time>;
}
