import {useEffect, useMemo, useRef, useState, type CSSProperties} from 'react';
import {useVisibleClock} from '../useVisibleClock';
import {viewportObserver} from '../viewport';
import {formatElapsed, latticeDelays, period} from './latticeTiming';
import './lattice-loader.css';

const observeGrid = viewportObserver('0px');

export function LatticeLoader({start}: {start: number}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    let inView = false;
    const sync = () => setVisible(inView && !document.hidden);
    const detach = observeGrid(ref.current, value => { inView = value; sync(); });
    document.addEventListener('visibilitychange', sync);
    return () => {
      detach?.();
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);
  // Rejoin the original turn's phase when it comes back into view. CSS runs
  // the orbit between visibility changes, without a timer or per-frame render.
  const running = visible && Number.isFinite(start);
  const delays = useMemo(() => latticeDelays(start, running ? Date.now() : start), [start, running]);
  return <span ref={ref} className="qd-lattice" aria-hidden="true" data-running={running || undefined}
    style={{'--qd-orbit-period': period + 'ms'} as CSSProperties}>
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
