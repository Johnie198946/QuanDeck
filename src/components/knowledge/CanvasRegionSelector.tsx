import {useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject} from 'react';
import {dragBounds, enclosedRunScope, type CanvasBounds, type CanvasRunScope} from '../../data/canvasRegion';
import type {CanvasPoint, InspirationBoard} from '../../data/inspirationCanvas';
import {Icon} from '../ui/Icon';
import './canvas-region.css';

function worldBounds(rect: DOMRect, origin: DOMRect, scale: number): CanvasBounds {
  return {left:(rect.left-origin.left)/scale, top:(rect.top-origin.top)/scale,
    right:(rect.right-origin.left)/scale, bottom:(rect.bottom-origin.top)/scale};
}

function measureScope(board: InspirationBoard, surface: HTMLElement, box: CanvasBounds, scale: number) {
  const origin = surface.getBoundingClientRect();
  const cards = new Map<string,CanvasBounds>();
  for (const handle of surface.querySelectorAll<HTMLElement>('[data-drag-note]')) {
    const rect = handle.closest('.qd-logic-node')?.getBoundingClientRect();
    if (!rect) continue;
    const bounds = worldBounds(rect,origin,scale);
    // Include the visible connector dots at the left and right edges.
    cards.set(handle.dataset.dragNote!, {...bounds, left:bounds.left-6, right:bounds.right+6});
  }
  const wires = new Map<string,CanvasBounds>();
  for (const group of surface.querySelectorAll<SVGGElement>('[data-edge]')) {
    const path = group.querySelector('.qd-logic-wire');
    if (path) wires.set(group.dataset.edge!, worldBounds(path.getBoundingClientRect(),origin,scale));
  }
  for (const label of surface.querySelectorAll<HTMLElement>('[data-edge-label]')) {
    const bounds = wires.get(label.dataset.edgeLabel!);
    if (!bounds) continue;
    const text = worldBounds(label.getBoundingClientRect(),origin,scale);
    bounds.top = Math.min(bounds.top-2,text.top);
    bounds.left = Math.min(bounds.left-2,text.left);
    bounds.right = Math.max(bounds.right+2,text.right);
    bounds.bottom = Math.max(bounds.bottom+2,text.bottom);
  }
  return enclosedRunScope(board, box, cards, wires);
}

export function CanvasRegionSelector({board, surface, scale, busy, run, close}: {
  board: InspirationBoard; surface: RefObject<HTMLDivElement | null>; scale: number; busy: boolean;
  run: (scope:CanvasRunScope)=>void; close:()=>void;
}) {
  const overlay = useRef<HTMLDivElement>(null);
  const start = useRef<CanvasPoint | undefined>(undefined);
  const [box,setBox] = useState<CanvasBounds>();
  const [drawing,setDrawing] = useState(false);
  const [scope,setScope] = useState<CanvasRunScope>();
  useLayoutEffect(()=>{overlay.current?.focus({preventScroll:true});},[]);
  useLayoutEffect(()=>{
    setScope(!drawing && box && surface.current ? measureScope(board,surface.current,box,scale) : undefined);
  },[board,box,drawing,scale,surface]);

  function coords(event:PointerEvent) {
    const rect = surface.current!.getBoundingClientRect();
    return {x:(event.clientX-rect.left)/scale,y:(event.clientY-rect.top)/scale};
  }
  return <div ref={overlay} tabIndex={0} role="group" aria-label="框选运行范围，拖动绘制；回车框选可见区域，Esc 退出"
    className="qd-canvas-region-layer"
    onPointerDown={event=>{
      event.stopPropagation();
      if (!event.isPrimary || event.button !== 0 || !surface.current || (event.target as Element).closest('button')) return;
      start.current = coords(event);
      setBox(dragBounds(start.current,start.current)); setDrawing(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event=>{
      if (!start.current || !event.isPrimary) return;
      event.stopPropagation(); setBox(dragBounds(start.current,coords(event)));
    }}
    onPointerUp={event=>{
      event.stopPropagation();
      if (!start.current || !event.isPrimary) return;
      setBox(dragBounds(start.current,coords(event)));
      start.current = undefined; setDrawing(false);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }}
    onPointerCancel={()=>{start.current=undefined; setDrawing(false); setBox(undefined);}}
    onKeyDown={event=>{
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Enter' || event.target !== event.currentTarget || !surface.current) return;
      const frame = surface.current.closest('.qd-logic-stage-scroll');
      if (!frame) return;
      event.preventDefault();
      const view = worldBounds(frame.getBoundingClientRect(),surface.current.getBoundingClientRect(),scale);
      view.left += parseFloat(getComputedStyle(frame).paddingLeft) / scale || 0;
      setBox(view);
    }}>
    {box && box.right > box.left && box.bottom > box.top && <div className="qd-canvas-region-box" style={{
      left:box.left*scale + (surface.current?.offsetLeft ?? 0),top:box.top*scale + (surface.current?.offsetTop ?? 0),width:(box.right-box.left)*scale,height:(box.bottom-box.top)*scale,
    } as CSSProperties}>
      <svg aria-hidden="true"><rect x="1" y="1" rx="5"/></svg>
      {!drawing && scope && <button className="qd-region-run" type="button" title="局部运行" aria-label="局部运行"
        disabled={busy} onClick={()=>run(scope)}><Icon name="play" size={16}/></button>}
    </div>}
    <span className="qd-region-hint" role="status">{scope ? `已框选 ${scope.nodeIds.length} 张卡片 · ${scope.linkIds.length} 条连线` :
      '拖动框选方法、结果卡及其完整连线'}</span>
  </div>;
}
