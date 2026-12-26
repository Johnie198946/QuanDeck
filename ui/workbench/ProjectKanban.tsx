import {useEffect,useLayoutEffect,useRef,useState,type DragEvent} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {useReducedEffects} from '../../src/components/ui/useReducedEffects';
import {boardLanes,cardTakeaway} from '../../src/data/projections/homeBoardData';
import {responsePreview} from '../../src/data/projections/projectBriefs';
import {moveTo,type WorkItem,type Lane} from '../../src/data/projections/projectWork';
import {redactRuntimeText} from '../../src/data/runtimePresentation';
import type {WorkActions} from './ProjectWorkActions';
import {WorkMenu,WorkTitle,WorkDate,WorkIcon,WorkOwner,WorkPriority,ProjectSource} from './ProjectWorkControls';

type Props={items:WorkItem[];actions:WorkActions;cross?:boolean;create:()=>void;project:(id:string)=>void};
const dragFormat='application/x-quandeck-work';

// Animate a real, acknowledged column change. Search, resize, switching
// projects and filling the board for the first time leave cards at rest.
function useCardMove(items:WorkItem[]){
  const root=useRef<HTMLDivElement>(null);
  const last=useRef(new Map<string,{x:number;y:number;state?:string}>());
  const reduced=useReducedEffects();
  const states=JSON.stringify(items.map(item=>[item.key,item.card.state]));
  useLayoutEffect(()=>{
    const el=root.current;
    if(!el)return;
    const cards=Array.from(el.querySelectorAll<HTMLElement>('article[data-work-key]'));
    const before=last.current;
    const next=new Map(cards.map(c=>[c.dataset.workKey!,{x:c.offsetLeft,y:c.offsetTop,state:c.dataset.state}]));
    last.current=next;
    if(reduced||!el.getClientRects().length)return;
    const animations:Animation[]=[];
    for(const card of cards){
      const old=before.get(card.dataset.workKey!),to=next.get(card.dataset.workKey!);
      if(!old||!to||old.state===to.state||!card.animate)continue;
      const dx=old.x-to.x,dy=old.y-to.y;
      if(!dx&&!dy)continue;
      animations.push(card.animate([{transform:'translate('+dx+'px,'+dy+'px)',opacity:.72,zIndex:3},
        {transform:'translate(0,0)',opacity:1,zIndex:3}],{duration:245,easing:'cubic-bezier(.22,.76,.24,1)'}));
    }
    return ()=>animations.forEach(a=>a.cancel());
  },[states,reduced]);
  return root;
}

function KanbanCard({item,actions,cross,project}:Pick<Props,'actions'|'project'|'cross'>&{item:WorkItem}){
  const {card}=item;
  const latest=cardTakeaway(card);
  const request=card.attention;
  const waiting=card.parallelLabel??card.queryLabel??(card.reason==='回复待确认'?card.reason:item.needsMe&&item.handoff.needsMe?item.handoff.label:undefined);
  const blocked=card.state==='blocked';
  const preview=responsePreview(card);
  const detail=preview||blocked&&(item.state?.blockReason||request?.detail||card.reason)||latest?.text;
  return <>
    <div className="qpw-card-top">
      {cross?<ProjectSource item={item} open={project}/>:card.subproject?<span title={card.subproject}>{card.subproject}</span>:
        <span className="qpw-grip"><Icon name="grip" size={16}/>{item.plan.milestone?'里程碑':null}</span>}
      <WorkMenu item={item} actions={actions}/>
    </div>
    <WorkTitle item={item} actions={actions} board/>
    {waiting&&<button type="button" className="qpw-request" onClick={()=>actions.open(item)}>{waiting}</button>}
    {detail&&detail!==card.title&&detail!==waiting&&<button type="button" className="qpw-excerpt" data-blocked={blocked||undefined}
      onClick={()=>actions.open(item)}>{redactRuntimeText(detail.slice(0,280))}</button>}
    {!!card.steps.length&&<button type="button" className="qpw-parts" onClick={()=>actions.open(item)}>
      <Icon name="merge" size={14}/>分工 {card.steps.filter(s=>s.bucket==='done').length} / {card.steps.length}
    </button>}
    <div className="qpw-card-meta">
      <WorkOwner item={item} actions={actions}/>
      {(item.active||item.due)&&<WorkDate item={item} actions={actions} compact/>}
      {card.priority&&item.active&&<WorkPriority item={item} actions={actions}/>}
    </div>
  </>;
}

export function ProjectKanban({items,actions,cross,create,project}:Props){
  const root=useCardMove(items);
  const reduced=useReducedEffects();
  const source=useRef<WorkItem|undefined>(undefined);
  const [moving,drag]=useState<WorkItem>();
  const [over,highlight]=useState<Lane>();
  const scroll=useRef({speed:0,frame:0});
  const lanes=boardLanes(items.map(item=>item.card));
  function stopScroll(){
    cancelAnimationFrame(scroll.current.frame);
    scroll.current={speed:0,frame:0};
  }
  function reset(){
    stopScroll();source.current=undefined;drag(undefined);highlight(undefined);
  }
  useEffect(()=>{
    const finish=()=>reset();
    document.addEventListener('dragend',finish);
    document.addEventListener('drop',finish);
    window.addEventListener('blur',finish);
    return ()=>{
      stopScroll();document.removeEventListener('dragend',finish);
      document.removeEventListener('drop',finish);window.removeEventListener('blur',finish);
    };
  },[]);
  function autoScroll(x:number){
    const node=root.current;
    if(!node)return;
    const rect=node.getBoundingClientRect(),edge=Math.min(55,rect.width/5);
    scroll.current.speed=x<rect.left+edge?-9:x>rect.right-edge?9:0;
    if(scroll.current.frame||!scroll.current.speed)return;
    function tick(){
      const state=scroll.current;
      if(!state.speed||!root.current||!source.current){stopScroll();return;}
      const before=root.current.scrollLeft;
      root.current.scrollLeft+=state.speed;
      if(before===root.current.scrollLeft){stopScroll();return;}
      state.frame=requestAnimationFrame(tick);
    }
    scroll.current.frame=requestAnimationFrame(tick);
  }
  function begin(e:DragEvent,item:WorkItem){
    if(actions.busy||e.target instanceof Element&&e.target.closest(':popover-open')){e.preventDefault();return;}
    e.dataTransfer.effectAllowed='move';
    // The payload identifies our own drag. No project content leaves the window.
    e.dataTransfer.setData(dragFormat,'move');
    source.current=item;drag(item);
  }
  function drop(e:DragEvent,state:Lane){
    const item=source.current;
    if(!item||!e.dataTransfer.types.includes(dragFormat))return;
    e.preventDefault();reset();
    void actions.move(item,state);
  }
  function jump(state:Lane){
    const board=root.current;
    const lane=board?.querySelector<HTMLElement>('[data-lane="'+state+'"]');
    if(!board||!lane)return;
    lane.focus({preventScroll:true});
    board.scrollTo({left:lane.offsetLeft-1,top:0,behavior:reduced?'instant':'smooth'});
  }
  return <>
    <div className="qpw-jump" role="group" aria-label="定位看板列">
      {lanes.map(([state,label])=>{
        const title=state==='blocked'?'受阻':label;
        const count=items.filter(i=>i.card.state===state).length;
        return <button key={state} type="button" onClick={()=>jump(state)}
          aria-label={'前往'+title+'列，共 '+count+' 项'}>{title}<small>{count}</small></button>;
      })}
    </div>
    <div ref={root} className="qpw-board" aria-label="按状态分栏" role="group" data-moving={!!moving||undefined}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null)){stopScroll();highlight(undefined)}}}>
    {lanes.map(([state,label])=>{
      const rows=items.filter(i=>i.card.state===state);
      const effect=moving&&moveTo(moving,state);
      const hint=effect?.type==='details'?effect.reason:effect?.type==='block'?'松开后填写受阻原因':
        effect?.type==='complete'?'松开后确认完成':effect?.type==='reopen'?'松开后确认重新打开':effect?.type==='set'?'移至'+label:'';
      return <section className="qpw-lane" key={state} tabIndex={-1} aria-label={state==='blocked'?'受阻':label} data-lane={state}
        data-over={state===over&&effect?.type!=='unchanged'?effect?.type:undefined}
        onDragOver={e=>{
          if(!source.current||!e.dataTransfer.types.includes(dragFormat))return;
          e.preventDefault();e.dataTransfer.dropEffect='move';highlight(state);autoScroll(e.clientX);
        }} onDrop={e=>drop(e,state)}>
        <header><WorkIcon state={state}/><h3>{state==='blocked'?'受阻':label}</h3><span>{rows.length}</span>
          {state==='pending'&&<button aria-label="添加待开始任务" title="新建任务" type="button" onClick={create}><Icon name="plus" size={16}/></button>}
        </header>
        {over===state&&hint&&<div className="qpw-drop" role="status">{hint}</div>}
        {!rows.length&&<div className="qpw-no-cards">{state==='pending'?<button type="button" onClick={create}><Icon name="plus" size={15}/>添加任务</button>:
          state==='review'?'提交后在这里验收':'暂无任务'}</div>}
        {rows.map(item=><article key={item.key} draggable={!actions.busy} data-work-key={item.key}
          aria-busy={actions.busy===item.key||undefined} aria-label={item.card.title} className="qpw-card" data-state={state}
          data-dragging={moving?.key===item.key||undefined} onDragStart={e=>begin(e,item)} onDragEnd={reset}
          onClick={e=>{if(!(e.target as Element).closest('button,[popover]')&&!source.current)actions.open(item);}}>
          <KanbanCard {...{actions,item,cross,project}}/>
        </article>)}
      </section>;
    })}
    </div>
  </>;
}
