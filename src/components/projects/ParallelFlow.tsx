import {useId,useLayoutEffect,useRef,useState,type CSSProperties,type PointerEvent} from 'react';
import {effectsReduced} from '../ui/useReducedEffects';
import {AgentLogo} from '../ui/AgentLogo';
import {Icon} from '../ui/Icon';
import {FlowDrop,FlowLens,FlowStrand,type FlowPoint as Point} from './FlowArt';
import './parallel-flow.css';

export type FlowNode={
  key:string; agentId:string; name:string; caption:string; lead?:boolean;
  assignment?:string; stage?:string; amount?:string;
  state:'available'|'selected'|'running'|'waiting'|'ready'|'blocked';
};
type Move={from:number;near?:number;point:Point};
type Props={
  nodes:FlowNode[]; selected?:number; onSelect:(i:number)=>void; onMaster?:()=>void;
  onDrop?:(from:number,to:number)=>void; busy?:boolean;
  collecting?:boolean; archived?:boolean; reading?:boolean; title:string; detail:string;
};

const hub=-1;
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const place=(p:Point):CSSProperties=>({left:p.x,top:p.y});

/** Draw in measured CSS pixels, so the magnetic radius, glow and pointer
 * coordinates stay aligned when the drawer or the window is resized. */
export function ParallelFlow({nodes,selected,onSelect,onMaster,onDrop,busy,collecting,archived,reading,title,detail}:Props) {
  const id='flow'+useId().replace(/[^\da-z]/gi,'');
  const surface=useRef<HTMLDivElement>(null);
  const [width,measure]=useState(560);
  const pointer=useRef<{id:number;from:number;start:Point}|undefined>(undefined);
  const skipClick=useRef(false);
  const [move,setMove]=useState<Move>();
  const [ripple,pulse]=useState<{index:number;at:number}>();
  const editing=!!onDrop;
  const small=width<420;
  // Assignments remain in their original lanes after a quota handoff, even
  // when a single agent ends up handling multiple parts of the same task.
  const head=42;
  const rowHeight=small?(nodes.some(node=>node.stage)?91:78):nodes.length===2?106:nodes.length===3?86:76;
  const height=editing?(small?256:280):head+nodes.length*rowHeight+10;
  const pitch=Math.min(width/nodes.length,nodes.length===2?width*.39:188);
  const radius=editing?Math.min(small?22:27,pitch*.34):small?17:22;
  const orb=editing?(small?30:36):small?Math.min(24,width*.08):Math.min(39,width*.061);
  const origin=editing ? {x:width/2,y:small?68:73} : {x:orb+(small?2:Math.min(39,width*.04)),y:head+rowHeight*nodes.length/2};
  const points=nodes.map((_,i)=>editing?{
    x:width/2+(i-(nodes.length-1)/2)*pitch,y:small?165:179,
  }:{
    x:Math.min(260,width*(small ? .266 : .335)),y:head+rowHeight*(i+.5),
  });
  const at=(i:number)=>i===hub?origin:points[i];
  useLayoutEffect(()=>{
    const el=surface.current!;
    const update=()=>{if(el.clientWidth)measure(el.clientWidth);};
    update();
    const observer=new ResizeObserver(update);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[]);
  const clear=()=>{pointer.current=undefined;setMove(undefined);};
  useLayoutEffect(()=>{
    if (!editing) return;
    window.addEventListener('blur',clear);
    return ()=>window.removeEventListener('blur',clear);
  },[editing]);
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
  const release=(event:PointerEvent)=>{
    if (pointer.current?.id!==event.pointerId)return;
    const end=locate(event);
    clear();
    if (!end)return;
    skipClick.current=true;
    if (end.near!==undefined && !busy) {
      if(!effectsReduced())pulse({index:end.near,at:performance.now()});
      onDrop?.(end.from,end.near);
    }
  };
  const handlers=(index:number)=>({
    onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>press(index,e),
    onPointerMove:(e:PointerEvent)=>{if(pointer.current?.id===e.pointerId)setMove(locate(e));},
    onPointerUp:release,onPointerCancel:clear,onLostPointerCapture:clear,
    onClick:(event:React.MouseEvent)=>{
      if(skipClick.current && event.detail>0){skipClick.current=false;return;}
      if(index===hub && onMaster){onMaster();return;}
      onSelect(index===hub?Math.max(0,nodes.findIndex(n=>n.lead)):index);
    },
  });
  const point=move?.point;
  const lift=move?.near;
  const focus=lift??selected;
  return <div className="qf-stage qf-routes" ref={surface} data-editable={editing||undefined}
    data-dragging={!!move||undefined} data-collecting={collecting||undefined} data-compact={small||undefined}
    data-archived={archived||undefined} role="group" aria-label="任务流向"
    style={{height,'--qf-radius':radius+'px','--qf-hub':orb+'px'} as CSSProperties}>
    <div className="qf-heading">
      <span className="qf-corner">{title}</span>
      <span className="qf-detail" aria-live="polite">{!editing && <span className="qf-count" aria-hidden="true">
        {nodes.map(node=><i key={node.key} data-state={node.state}/>)}
      </span>}{detail}</span>
    </div>
    <svg className="qf-wires" width="100%" height="100%" aria-hidden="true">
      <defs>
        <filter id={id+'drop'} x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation="6"/>
          <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 21 -9"/>
        </filter>
        <radialGradient id={id+'water'} cx=".3" cy=".18" r=".86">
          <stop stopColor="var(--qr-surface)"/><stop offset=".27" stopColor="var(--qf-glass)"/>
          <stop offset=".77" stopColor="var(--qf-sky)"/><stop offset="1" stopColor="var(--qr-cream)"/>
        </radialGradient>
      </defs>
      {points.map((p,i)=><FlowStrand key={nodes[i].key} from={origin} to={p} vertical={editing} index={i}
        state={nodes[i].state} active={focus===i||ripple?.index===i} collecting={collecting}
        eventKey={nodes[i].agentId+'-'+(nodes[i].stage||'')+'-'+(ripple?.index===i?ripple.at:'')}/>)}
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
      aria-label={editing?'任务核心，拖到 Agent 分配任务':'查看主 Agent 的任务理解与评估'} disabled={busy} {...handlers(hub)}>
      <FlowDrop received={archived}/>
    </button>
    {ripple && (ripple.index===hub || points[ripple.index]) && <i className="qf-ripple" key={ripple.at} style={place(at(ripple.index))}
      onAnimationEnd={()=>pulse(undefined)} aria-hidden="true"/>}
    {nodes.map((node,i)=><button className="qf-agent" key={node.key} type="button" disabled={busy}
      aria-label={node.state==='available'?'添加 '+node.name:
        ['分工 '+(i+1),node.name,node.assignment,node.caption,node.stage,node.amount,node.lead?'兼任主 Agent':''].filter(Boolean).join(' · ')}
      aria-pressed={reading?undefined:selected===i} aria-expanded={reading?undefined:selected===i}
      aria-description={reading?'阅读这份分工的结果':undefined} data-slot={i} data-state={node.state}
      data-near={lift===i||undefined} data-has-step={!!node.stage||undefined} data-lead={node.lead||undefined}
      data-agent={node.agentId} {...handlers(i)} style={editing?{...place(points[i]),width:pitch-3}:
        {left:points[i].x-radius,top:points[i].y-rowHeight/2+2,right:0,height:rowHeight-4}}>
      <FlowLens key={node.agentId} dragging={move?.from===i}>
        <AgentLogo agent={{id:node.agentId,name:node.name,color:'var(--qr-muted)'}} size={Math.round(radius*1.16)}/>
        {editing && (node.state==='available'?<b><Icon name="plus" size={13}/></b>:node.lead?<b><Icon name="star" size={11}/></b>:null)}
      </FlowLens>
      {editing ? <>
        <strong>{node.name}</strong>
        <span className="qf-caption">{node.caption}</span>
      </> : <>
        <span className="qf-duty" title={node.assignment}>{node.assignment}</span>
        <span className="qf-who">
          <strong>{node.name}</strong>
          {node.lead && <span className="qf-lead">主责</span>}
        </span>
        {node.stage && <span className="qf-now" title={node.stage}>{node.stage}</span>}
        <span className="qf-caption">
          {node.state==='running'?<span className="qf-signal" aria-hidden="true"><i/><i/><i/></span>:
            <Icon name={node.state==='ready'?'check-circle':node.state==='blocked'?'alert':'clock'} size={14}/>}
          {node.caption}
          {node.amount && <span className="qf-amount" title={node.amount}>{node.amount.replace(/^本轮(已完成)?\s*/,'')}</span>}
        </span>
        <span className="qf-open"><Icon name="chevron-down" size={15}/></span>
      </>}
    </button>)}
  </div>;
}
