import {useEffect, useRef, type ReactNode} from 'react';
import { QuanDeckMark } from '../brand/QuanDeckLogo';
import { Icon } from './Icon';
import { LoadingDots } from './LoadingDots';
import { startPageField } from './launchField';
import { viewportObserver } from './viewport';
import './loading-state.css';

const observe = viewportObserver('0px');

// The core is present immediately. Only a visible, sustained page read needs
// a particle field. Panels and image tiles never start a worker.
function PageOrbit() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let timer: number | undefined;
    let stop: (() => void) | undefined;
    function clear() {
      window.clearTimeout(timer);
      stop?.();
      stop = undefined;
    }
    const detach = observe(node, visible => {
      clear();
      if (visible) timer = window.setTimeout(() => { stop = startPageField(node); }, 150);
    });
    return () => { detach?.(); clear(); };
  }, []);
  return <span ref={ref} className="qd-load-orbit" aria-hidden="true"><QuanDeckMark/></span>;
}

function Orbit({mark = true}: {mark?: boolean}) {
  return <span className="qd-load-orbit" aria-hidden="true">
    <span className="qd-load-path"><i/><i/></span>
    {mark && <QuanDeckMark size={18}/>}
  </span>;
}

/** A pin above the shared halo. The adjacent label announces the actual read. */
export function PlaceOrbit() {
  return <span className="qd-place-orbit" aria-hidden="true">
    <Orbit mark={false}/>
    <Icon name="map-pin" size={18}/>
  </span>;
}

/** Decorative, in-place wait for an actual image read. The card keeps its
 * own name, actions and live status instead of announcing every thumbnail. */
export function ImageLoading({corner, children}: {corner?: boolean; children?: ReactNode}) {
  return <i aria-hidden="true" className="qd-image-loading" data-corner={corner||undefined}>
    {children || <Orbit mark={false}/>}
  </i>;
}

type LoadingProps = {
  children: string;
  size?: 'page' | 'panel' | 'inline';
};

/** Keep existing content readable during refresh. Task progress and Agent
 * stages are reported by their own sources. */
export function LoadingState({children, size = 'panel'}: LoadingProps) {
  return <span className="qd-load-state" data-size={size} role="status">
    {size === 'inline' ? <LoadingDots/> : size === 'page' ? <PageOrbit/> : <Orbit/>}
    <span className="qd-load-label">{children}</span>
  </span>;
}
