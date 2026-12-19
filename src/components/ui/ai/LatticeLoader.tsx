import {useEffect, useState, type CSSProperties} from 'react';
import {formatElapsed, latticeDelays, period} from './latticeTiming';
import './lattice-loader.css';

export function LatticeLoader({start}: {start: number}) {
  const [delays] = useState(() => latticeDelays(start, Date.now()));
  return <span className="qd-lattice" aria-hidden="true"
    style={{'--qd-orbit-period': period + 'ms'} as CSSProperties}>
    {delays.map((delay, index) => <i key={index} style={delay === null ? undefined : {
      animationDelay: delay + 'ms',
    }}/>)}
  </span>;
}

export function ElapsedTime({start}: {start: number}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!Number.isFinite(start)) return;
    let id: number;
    const update = () => {
      const time = Date.now();
      setNow(time);
      id = window.setTimeout(update, 1000 - Math.max(0, time - start) % 1000);
    };
    update();
    return () => window.clearTimeout(id);
  }, [start]);
  if (!Number.isFinite(start)) return null;
  return <time className="qd-lattice-clock" aria-hidden="true">{formatElapsed(start, now)}</time>;
}
