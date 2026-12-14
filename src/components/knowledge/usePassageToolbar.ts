import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { observeSelectionGesture } from '../ui/selectionGesture';

export function usePassageToolbar<T>(read:()=>T | undefined, owns:(target:Element)=>boolean) {
  const [picked,setPicked]=useState<T>();
  const toolbar=useRef<HTMLDivElement>(null);
  const readSelection=useEffectEvent(read);
  const ownsSelection=useEffectEvent(owns);
  useEffect(() => {
    let frame = 0;
    const inspect = () => {
      if (!toolbar.current?.contains(document.activeElement)) setPicked(readSelection());
    };
    const drag=observeSelectionGesture({
      owns:ownsSelection,
      onStart:()=>setPicked(undefined),
      onSettle:inspect,
    });
    const queue = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!drag.active()) inspect();
      });
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !toolbar.current?.contains(event.target)) setPicked(undefined);
    };
    const key = (event: KeyboardEvent) => {
      const bar = toolbar.current;
      if (!bar) return;
      if (event.key === 'Escape') {event.preventDefault(); event.stopPropagation(); setPicked(undefined); window.getSelection()?.removeAllRanges();}
      if (event.key === 'Tab' && !event.shiftKey && !bar.contains(document.activeElement)) {event.preventDefault(); bar.querySelector('button')?.focus({preventScroll:true});}
    };
    document.addEventListener('selectionchange',queue);
    document.addEventListener('select',queue,true);
    document.addEventListener('scroll',queue,true);
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',key,true);
    window.addEventListener('resize',queue);
    return () => {drag.dispose(); cancelAnimationFrame(frame); document.removeEventListener('selectionchange',queue); document.removeEventListener('select',queue,true); document.removeEventListener('scroll',queue,true);
      document.removeEventListener('pointerdown',outside); document.removeEventListener('keydown',key,true); window.removeEventListener('resize',queue);};
  }, []);
  return {picked,setPicked,toolbar};
}
