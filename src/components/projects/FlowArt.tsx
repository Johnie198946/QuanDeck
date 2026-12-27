import {useId, type CSSProperties, type ReactNode} from 'react';
import './flow-art.css';

export type FlowPoint={x:number;y:number};

export function FlowLens({children,dragging}:{children:ReactNode;dragging?:boolean}) {
  return <span className="qf-lens" data-drag={dragging||undefined} aria-hidden="true">{children}</span>;
}

/** A folded sheet in a lens. The same mark carries the task through
 * assignment, the live stream and the compact receipt. */
export function FlowDrop({received=false}:{received?:boolean}) {
  const id='fold'+useId().replace(/[^a-z0-9]/gi,'');
  return <span className="qf-pearl" aria-hidden="true" data-received={received||undefined}>
    <svg viewBox="0 0 64 64" fill="none">
      <defs>
        <linearGradient id={id+'face'} x1="0" y1="0" x2=".84" y2="1">
          <stop stopColor="var(--qr-surface)"/>
          <stop offset=".61" stopColor="var(--qf-sky)"/>
          <stop offset="1" stopColor="var(--qr-info)"/>
        </linearGradient>
        <linearGradient id={id+'wing'} x1="1" y1=".15" x2=".42" y2=".92">
          <stop stopColor="var(--qr-surface)"/>
          <stop offset="1" stopColor="var(--qf-sky)"/>
        </linearGradient>
      </defs>
      {received ? <path d="m19 32 9 9 18-19" stroke="var(--qr-success)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/>:
        <g strokeLinejoin="round" strokeWidth=".8">
          <path d="m13 30 36-14-22 19-14-5Z" fill={'url(#'+id+'wing)'} stroke="var(--qf-sky)"/>
          <path d="m27 35 22-19-18 29-4-10Z" fill="var(--qr-info)" stroke="var(--qr-info)"/>
          <path d="m30.8 45 1.1-8 5 2.2-6.1 5.8Z" fill="var(--qf-sky)" stroke="var(--qf-sky)"/>
          <path d="M32 37 49 16l-5 27-12-6Z" fill={'url(#'+id+'face)'} stroke="var(--qf-sky)"/>
          <path d="M32 37 49 16 27 35" stroke="var(--qr-surface)" strokeLinecap="round"/>
        </g>}
    </svg>
  </span>;
}

/** A collapsed copy of the routes. The slot order, not arrival time,
 * determines which line is filled. */
export function FlowTrace({receipts}:{receipts:readonly boolean[]}) {
  return <svg className="qf-trace" width="38" height="26" viewBox="0 0 38 26" fill="none"
    strokeLinecap="round" aria-hidden="true">
    {receipts.map((ready,i)=>{
      const y=4+18*i/Math.max(1,receipts.length-1);
      return <g key={i} stroke={ready?'var(--qr-forest)':'var(--qr-info)'}>
        <path d={'M3 '+y+' C19 '+y+' 16 13 35 13'} strokeWidth="1.25"
          strokeOpacity={ready ? .8 : .42} strokeDasharray={ready?undefined:'2 3'}/>
        <circle cx="3" cy={y} r="1.9" fill={ready?'var(--qr-forest)':'var(--qr-surface)'}/>
      </g>;
    })}
  </svg>;
}

type StrandProps={
  from:FlowPoint;to:FlowPoint;vertical:boolean;index:number;state:string;
  active?:boolean;collecting?:boolean;eventKey?:string;
};

/** Selected routes pulse once. Executions and receipts keep their own timing. */
export function FlowStrand({from,to,vertical,index,state,active,collecting,eventKey}:StrandProps) {
  const reverse=state==='ready';
  const live=state==='running'||(collecting && reverse);
  const spread=Math.min(1,Math.abs(vertical?to.y-from.y:to.x-from.x)/125);
  const ribbon=(offset:number)=>{
    const dx=to.x-from.x,dy=to.y-from.y,drift=offset*spread;
    const c1=vertical?[from.x+drift,from.y+dy*.63]:[from.x+dx*.58,from.y+drift];
    const c2=vertical?[to.x-drift*.6,from.y+dy*.33]:[from.x+dx*.48,to.y+drift*.68];
    return 'M'+from.x+','+from.y+' C'+c1+' '+c2+' '+to.x+','+to.y;
  };
  const path=ribbon(0);
  const quiet=state==='available'||state==='waiting'||state==='blocked';
  return <g className="qf-strand" data-slot={index} data-state={state} data-active={active||undefined}
    data-return={reverse||undefined} style={{'--qf-delay':(index*.14)+'s'} as CSSProperties}>
    {!quiet && <>
      <path className="qf-wash" d={path}/>
      {[-19,-12,-6,6,12,19].map(n=><path d={ribbon(n)} key={n} opacity={.36-Math.abs(n)*.012}/>)}
    </>}
    <path className="qf-rail" d={path}/>
    {(live||reverse||active && state==='selected') && <g className="qf-packet" data-loop={live||undefined} key={state+String(collecting)+eventKey}>
      <path d={path} pathLength="100" strokeDasharray="12 113" className="qf-trail"/>
      <path d={path} pathLength="100" strokeDasharray=".1 124.9" className="qf-current"/>
    </g>}
  </g>;
}
