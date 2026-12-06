import { useEffect, useRef, useState, type RefObject } from 'react';

const defaultWidth = 540;
const limits = () => {
  const available = document.documentElement.clientWidth;
  const min = available <= 540 ? available - 18 : defaultWidth;
  return { min, max: Math.max(min, Math.floor(available / 2)) };
};

export function useTaskDrawerWidth() {
  const [bounds, setBounds] = useState(limits);
  const [requested, setRequested] = useState(defaultWidth);
  useEffect(() => {
    const resize = () => setBounds(limits());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const width = Math.min(bounds.max, Math.max(bounds.min, requested));
  return { ...bounds, width, setWidth: setRequested };
}

export function TaskDrawerResize({ drawer, min, max, width, setWidth, label = '调整任务抽屉宽度' }: {
  min: number;
  max: number;
  width: number;
  setWidth: (value:number) => void;
  drawer: RefObject<HTMLElement | null>;
  label?: string;
}) {
  const drag = useRef<{ id: number; x: number; width: number }>(undefined);
  if (max === min) return null;
  return <div className="qps-task-resize" role="slider" tabIndex={0}
    aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
    aria-valuetext={width + ' 像素'}
    onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault();
      const start = drawer.current?.getBoundingClientRect().width ?? width;
      drag.current = { id:event.pointerId, x:event.clientX, width:start };
      event.currentTarget.focus({preventScroll:true});
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      const from = drag.current;
      if (from?.id === event.pointerId) setWidth(Math.round(Math.min(max, Math.max(min, from.width + from.x - event.clientX))));
    }}
    onLostPointerCapture={() => { drag.current = undefined; }}
    onKeyDown={event => {
      const next = { ArrowLeft:width+24, ArrowRight:width-24, Home:min, End:max }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      setWidth(Math.min(max, Math.max(min, next)));
    }}
  />;
}
