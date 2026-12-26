import {useId,useLayoutEffect,useRef} from 'react';
import {sailingPeriod, sailingTrail, sailX} from './sailingPath';
import {useReducedEffects} from './useReducedEffects';
import './sailing-toc.css';

export type ContentsEntry = {title:string; level:number; caption?:string};

// Based on the sailing interaction in LeiBox. Use measured centers rather
// than a row height so wrapped titles, fonts and zoom all land on the line.
export function SailingToc({entries,active,choose}:{
  entries:ContentsEntry[]; active:number; choose:(index:number)=>void;
}) {
  const id=useId();
  const list=useRef<HTMLOListElement>(null);
  const vessel=useRef<HTMLSpanElement>(null);
  const y=useRef<number|undefined>(undefined);
  const direction=useRef(1);
  const reduced=useReducedEffects();

  useLayoutEffect(()=>{
    const ol=list.current!, boat=vessel.current!, pane=ol.parentElement!;
    const row=ol.children[active] as HTMLLIElement|undefined;
    if (!row) return;
    let frame=0;
    function paint(at:number, roll=0) {
      y.current=at;
      boat.style.transform=`translate3d(${sailX(at)-20}px,${at-20}px,0) rotate(${roll}deg) scaleX(${direction.current})`;
    }
    let target=-1;
    function measure() {
      if (!row || !row.offsetHeight) return;
      const next=row.offsetTop+row.offsetHeight/2;
      if(next===target)return;
      target=next;
      cancelAnimationFrame(frame);
      const half=pane.clientHeight/2;
      const top=next-half;
      const margin=Math.min(half,row.offsetHeight/2+12);
      if(next-pane.scrollTop<margin || next-pane.scrollTop>pane.clientHeight-margin) {
        pane.scrollTo({top,behavior:reduced||y.current===undefined?'instant':'smooth'});
      }
      const from=y.current;
      if (reduced||from===undefined||Math.abs(from-next)<1) return paint(next);
      direction.current=next>from?1:-1;
      const start=performance.now(), duration=Math.min(1320,560+Math.abs(next-from)*1.55);
      function tick(time:number) {
        const t=Math.min(1,Math.max(0,(time-start)/duration));
        const travel=t*t*(3-2*t);
        paint(from!+(next-from!)*travel, direction.current*7*Math.sin(Math.PI*2*t));
        if(t<1)frame=requestAnimationFrame(tick);
      }
      frame=requestAnimationFrame(tick);
    }
    measure();
    const resize=new ResizeObserver(measure);
    resize.observe(ol);
    resize.observe(row);
    resize.observe(pane);
    return ()=>{cancelAnimationFrame(frame);resize.disconnect()};
  },[active,entries,reduced]);

  return <div className="qd-sailing">
    <ol ref={list} onKeyDown={e=>{
      if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
      const items=Array.from(e.currentTarget.querySelectorAll('button'));
      const i=items.indexOf(e.target as HTMLButtonElement);
      const n=e.key==='Home'?0:e.key==='End'?items.length-1:e.key==='ArrowDown'?i+1:e.key==='ArrowUp'?i-1:null;
      if(i<0||n==null)return;
      e.preventDefault();
      items[Math.min(items.length-1,Math.max(0,n))]?.focus();
    }}>
      {entries.map(({title,level,caption},i)=><li key={i}>
        <button type="button" aria-current={i===active?'location':undefined} title={title}
          data-depth={Math.min(5,level)} onClick={()=>choose(i)}>
          {caption&&<small>{caption}</small>}
          <span>{title}</span>
        </button>
      </li>)}
    </ol>
    <div className="qd-sailing-current" aria-hidden="true">
      <svg width="40" height="100%" className="qd-sailing-route">
        <defs><pattern id={id} width="40" height={sailingPeriod} patternUnits="userSpaceOnUse">
          <path d={sailingTrail} stroke="currentColor" strokeDasharray="2 4" strokeLinecap="round" fill="none"/>
        </pattern></defs>
        <rect width="40" height="100%" fill={`url(#${id})`}/>
      </svg>
      <span ref={vessel}>
        <svg key={active} viewBox="0 0 40 40" width="40" height="40" fill="none" stroke="currentColor"
          strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 29V6l6 2-6 2" fill="var(--qr-sienna,#ae5127)"/>
          <path d="M16 11C15 16 11 22 6 25q5-2 10-1z" fill="var(--qr-surface,#fff)"/>
          <path d="M21 10q9 7 11 16-5-3-11-2z" fill="#ffd192"/>
          <path d="M5 28q13 1 30-1l-5 5H10Z" fill="var(--qr-sienna,#ae5127)"/>
          <path d="M4 34q4 2 8 0 4 2 8 0 4 2 8 0 4 2 8 0" strokeWidth="1.05"/>
        </svg>
      </span>
    </div>
  </div>;
}
