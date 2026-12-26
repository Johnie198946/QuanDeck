import {useId,useLayoutEffect,useRef,useState,type CSSProperties,type PointerEvent} from 'react';
import {AgentLogo} from '../ui/AgentLogo';
import {Icon} from '../ui/Icon';
import './parallel-flow.css';

export type FlowNode={
  key:string; agentId:string; name:string; caption:string; lead?:boolean;
  state:'available'|'selected'|'running'|'waiting'|'ready'|'blocked';
};
type Point={x:number;y:number};
type Move={from:number;near?:number;point:Point};
type Props={
  nodes:FlowNode[]; selected?:number; onSelect:(i:number)=>void;
  onDrop?:(from:number,to:number)=>void; busy?:boolean;
  collecting?:boolean; title:string; detail:string;
};

const hub=-1;
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const place=(p:Point):CSSProperties=>({left:p.x,top:p.y});
const spark=(c:Point,r:number)=>[c.x-r,c.y,c.x,c.y-r,c.x+r,c.y,c.x,c.y+r].join(' ');

/** Draw in measured CSS pixels, so the magnetic radius, glow and pointer
 * coordinates stay aligned when the drawer or the window is resized. */
export function ParallelFlow({nodes,selected,onSelect,onDrop,busy,collecting,title,detail}:Props) {
  const id='flow'+useId().replace(/[^\da-z]/gi,'');
  const surface=useRef<HTMLDivElement>(null);
  const [width,measure]=useState(560);
  const pointer=useRef<{id:number;from:number;start:Point}|undefined>(undefined);
  const skipClick=useRef(false);
  const [move,setMove]=useState<Move>();
  const [ripple,pulse]=useState<{index:number;at:number}>();
  const small=width<400;
  const origin={x:width/2,y:small?67:70};
  const pitch=Math.min(width/nodes.length,nodes.length===2?width*.39:188);
  const points=nodes.map((_,i)=>({
    x:width/2+(i-(nodes.length-1)/2)*pitch,
    y:small?169:188,
  }));
  const at=(i:number)=>i===hub?origin:points[i];
  const radius=Math.min(small?23:28,pitch*.37);
  const orb=small?31:36;
  const editing=!!onDrop;
  useLayoutEffect(()=>{
    const el=surface.current!;
    const update=()=>measure(el.clientWidth);
    update();
    const observer=new ResizeObserver(update);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[]);
  const coordinate=(event:PointerEvent)=>{
    const rect=surface.current!.getBoundingClientRect();
    return {x:(event.clientX-rect.left)*width/rect.width,y:(event.clientY-rect.top)*surface.current!.clientHeight/rect.height};
  };
  const press=(from:number,event:PointerEvent<HTMLButtonElement>)=>{
    if (!editing || busy || !event.isPrimary || event.button!==0) return;
    skipClick.current=false;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointer.current={id:event.pointerId,from,start:coordinate(event)};
  };
  const locate=(e:PointerEvent)=>{
    const active=pointer.current;
    if (!active || active.id!==e.pointerId) return;
    const point=coordinate(e);
    if (!move && distance(point,active.start)<5) return;
    const {from}=active;
    const near=[hub,...points.map((_,i)=>i)].filter(i=>i!==from && (i===hub || from===hub ||
        nodes[i].state!=='available'||nodes[from].state!=='available'))
      .sort((a,b)=>distance(point,at(a))-distance(point,at(b)))
      .find(i=>distance(point,at(i))<(i===hub?orb+23:radius+18));
    if (near!==undefined) {
      point.x+=(at(near).x-point.x)*.32;point.y+=(at(near).y-point.y)*.32;
    }
    return {from,point,near};
  };
  const clear=()=>{pointer.current=undefined;setMove(undefined);};
  const release=(event:PointerEvent)=>{
    if (pointer.current?.id!==event.pointerId)return;
    const end=locate(event);
    clear();
    if (!end)return;
    skipClick.current=true;
    if (end.near!==undefined && !busy) {
      pulse({index:end.near,at:performance.now()});
      onDrop?.(end.from,end.near);
    }
  };
  const handlers=(index:number)=>({
    onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>press(index,e),
    onPointerMove:(e:PointerEvent)=>{if(pointer.current?.id===e.pointerId)setMove(locate(e));},
    onPointerUp:release,onPointerCancel:clear,onLostPointerCapture:clear,
    onClick:(event:React.MouseEvent)=>{
      if(skipClick.current && event.detail>0){skipClick.current=false;return;}
      onSelect(index===hub?Math.max(0,nodes.findIndex(n=>n.lead)):index);
    },
  });
  const point=move?.point;
  const lift=move?.near;
  return <div className="qf-stage" ref={surface} data-editable={editing||undefined}
    data-dragging={!!move||undefined} data-collecting={collecting||undefined} data-compact={small||undefined}
    role="group" aria-label="任务流向" style={{'--qf-radius':radius+'px','--qf-hub':orb+'px'} as CSSProperties}>
    <div className="qf-corner">{title}</div>
    <div className="qf-corner qf-detail" aria-live="polite">{detail}</div>
    <svg className="qf-wires" width="100%" height="100%" aria-hidden="true">
      <defs>
        <filter id={id+'drop'} x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation="6"/>
          <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 21 -9"/>
        </filter>
        <radialGradient id={id+'water'} cx=".3" cy=".18" r=".86">
          <stop stopColor="var(--qr-surface)"/><stop offset=".27" stopColor="var(--qf-gold)"/>
          <stop offset=".77" stopColor="var(--qr-copper)"/><stop offset="1" stopColor="var(--qr-cream)"/>
        </radialGradient>
      </defs>
      {points.map((p,i)=>{
        const node=nodes[i];
        const path='M '+origin.x+' '+origin.y+' C '+origin.x+' '+(origin.y+75)+' '+p.x+' '+(p.y-89)+' '+p.x+' '+p.y;
        const active=lift===i||ripple?.index===i;
        const live=node.state==='running'||collecting && node.state==='ready';
        const reverse=node.state==='ready';
        return <g key={node.key} data-state={node.state} data-active={active||undefined}
          data-return={reverse||undefined} style={{'--qf-delay':(i*.14)+'s'} as CSSProperties}>
          <path d={path} className="qf-rail"/>
          {node.state!=='available' && <path d={path} className="qf-light"/>}
          {(live||node.state==='ready'||active) && <g className="qf-packet" data-loop={live||undefined} key={String(live)+ripple?.at}>
            <path d={path} pathLength="100" strokeDasharray="16 110" className="qf-trail"/>
            <path d={path} pathLength="100" strokeDasharray="3 123" className="qf-current"/>
          </g>}
        </g>;
      })}
      {[orb+10,orb+19,orb+28].map((r,i)=><circle key={r} cx={origin.x} cy={origin.y} r={r}
        className="qf-orbit" strokeDasharray={i===1?'1 5':undefined} opacity={.26-i*.08}/>)}
      {[-1,1].map(dir=><polygon key={dir} points={spark({x:origin.x+dir*(orb+19),y:origin.y},2.4)} className="qf-jewel"/>)}
      {point && <g className="qf-fluid" filter={'url(#'+id+'drop)'}>
        {[hub,...points.map((_,i)=>i)].filter(i=>i===move.from||distance(at(i),point)<90).map(i=>
          <circle key={i} cx={at(i).x} cy={at(i).y} r={(i===hub?orb:radius)-1}/>)}
        <circle cx={point.x} cy={point.y} r={18}/>
      </g>}
      {point && <circle cx={point.x} cy={point.y} r={16.5} fill={'url(#'+id+'water)'}/>}
    </svg>
    {point && move.from>=0 && nodes[move.from] && <span className="qf-carried" data-near={lift!==undefined||undefined}
      style={place(point)} aria-hidden="true">
      <AgentLogo agent={{id:nodes[move.from].agentId,name:nodes[move.from].name,color:'var(--qr-muted)'}} size={22}/>
    </span>}
    <button className="qf-source" type="button" style={place(origin)} data-near={lift===hub||undefined}
      aria-label={editing?'任务核心，拖到 Agent 分配任务':'查看牵头 Agent'} disabled={busy} {...handlers(hub)}>
      <span className="qf-pearl" aria-hidden="true">
        <span className="qf-swirl"/><span className="qf-refract"/><span className="qf-glint"/>
      </span>
    </button>
    {ripple && (ripple.index===hub || points[ripple.index]) && <i className="qf-ripple" key={ripple.at} style={place(at(ripple.index))}
      onAnimationEnd={()=>pulse(undefined)} aria-hidden="true"/>}
    {nodes.map((node,i)=><button className="qf-agent" key={node.key} type="button" disabled={busy}
      aria-label={node.state==='available'?'添加 '+node.name:'分工 '+(i+1)+' · '+node.name+' · '+node.caption}
      aria-pressed={selected===i} data-state={node.state} data-near={lift===i||undefined} data-lead={node.lead||undefined}
      data-agent={node.agentId} {...handlers(i)} style={{...place(points[i]),width:pitch-3}}>
      <span className="qf-lens" key={node.agentId} data-drag={move?.from===i||undefined} aria-hidden="true">
        <AgentLogo agent={{id:node.agentId,name:node.name,color:'var(--qr-muted)'}} size={Math.round(radius*1.16)}/>
        {node.state==='available'?<b><Icon name="plus" size={13}/></b>:
          node.state==='ready'?<b><Icon name="check" size={12}/></b>:node.lead?<b><Icon name="star" size={11}/></b>:null}
      </span>
      <strong>{node.name}</strong>
      <span className="qf-caption">{node.caption}</span>
    </button>)}
  </div>;
}
