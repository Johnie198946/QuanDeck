import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { TaskDrawerResize } from './TaskDrawerResize';

interface Props {
  layout: RefObject<HTMLDivElement | null>;
  drawer: RefObject<HTMLElement | null>;
  kind: 'context' | 'details';
}

export function ReadingDrawerResize({layout, drawer, kind}: Props) {
  const [available,setAvailable] = useState(0);
  const [preferred,setPreferred] = useState<number>();
  useEffect(() => {
    const element = layout.current;
    if (!element) return;
    const columns=kind==='context' ? element.querySelector('.qr-editor-columns') : null;
    const measure = () => {
      const gap=columns ? parseFloat(getComputedStyle(columns).columnGap) : 0;
      setAvailable(element.clientWidth-(gap || 0));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  },[layout,kind]);

  const context = kind==='context';
  const min = Math.min(context ? 235 : 300, Math.round(available * .43));
  const max = Math.max(min, Math.min(Math.round(available * .72), available - 260));
  const initial = context ? available * .5 : Math.min(660, available * .38);
  const width = Math.round(Math.max(min, Math.min(max, preferred ?? initial)));
  useLayoutEffect(() => {
    const element = layout.current;
    if (!element || !available) return;
    const property=context ? '--qr-context-width' : '--qr-drawer-width';
    element.style.setProperty(property, width + 'px');
    return () => { element.style.removeProperty(property); };
  },[layout,available,width,context]);
  return <TaskDrawerResize drawer={drawer} width={width} min={min} max={max}
    label={context ? '调整地图与批注栏宽度' : '调整笔记抽屉宽度'} setWidth={setPreferred}/>;
}
