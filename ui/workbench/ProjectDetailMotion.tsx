import { effectsReduced } from '../../src/components/ui/useReducedEffects';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';

const tabs=[
  ['activity','动态'],['tasks','研究'],['plan','任务计划'],['decisions','共同决定'],
  ['timeline','甘特图'],['results','成果'],['memory','项目规范'],
] as const;
export type ProjectDetailTab=typeof tabs[number][0];
export type ProjectSummaryTab='activity'|'plan'|'decisions';
const indexOf=(id:ProjectDetailTab)=>tabs.findIndex(([key])=>id===key);
export function ProjectDetailMotion({tab,select,header,children,narrow,showInfo}:{tab:ProjectDetailTab;select:(tab:ProjectDetailTab)=>void;
  header:ReactNode;children:ReactNode;narrow:boolean;showInfo:()=>void}) {
  const [collapsed,setCollapsed]=useState(false);
  const stage=useRef<HTMLDivElement>(null), main=useRef<HTMLDivElement>(null);
  const previous=useRef(tab);
  const transition=useRef<ViewTransition|undefined>(undefined);
  const selectionVersion=useRef(0);
  const buttons=useRef(new Map<ProjectDetailTab,HTMLButtonElement>());
  function stopTransition(){
    selectionVersion.current++;
    transition.current?.skipTransition();
    transition.current=undefined;
    delete document.documentElement.dataset.qrProjectSlide;
  }
  useEffect(()=>stopTransition,[]);
  useLayoutEffect(()=>{
    if(previous.current===tab)return;
    const forward=indexOf(tab)>indexOf(previous.current);
    previous.current=tab;
    setCollapsed(true);
    if(stage.current&&!transition.current&&!effectsReduced()){
      stage.current.animate([{opacity:.25,transform:'translateX('+(forward?'32px':'-32px')+')'},{opacity:1,transform:'translateX(0)'}],
        {duration:280,easing:'cubic-bezier(.16,1,.3,1)'});
    }
  },[tab]);
  function choose(next:ProjectDetailTab){
    stopTransition();
    setCollapsed(true);
    if(next===tab)return;
    if(!document.startViewTransition||effectsReduced()){select(next);return;}
    document.documentElement.dataset.qrProjectSlide=indexOf(next)>indexOf(tab)?'forward':'back';
    // Capture the two sides of this panel without duplicating its inputs or its project commands.
    const version=selectionVersion.current;
    const motion=document.startViewTransition(()=>{
      if(selectionVersion.current===version)flushSync(()=>select(next));
    });
    transition.current=motion;
    void motion.ready.catch(()=>{}); // Superseding a transition explicitly skips its snapshot.
    const finish=()=>{if(transition.current===motion){transition.current=undefined;delete document.documentElement.dataset.qrProjectSlide;}};
    void motion.finished.then(finish,finish);
  }
  function reveal(){
    stopTransition();
    setCollapsed(false);
    requestAnimationFrame(()=>main.current?.scrollIntoView({block:'start',behavior:'instant'}));
  }
  return <div className="qr-pd-main" ref={main} data-folded={collapsed}>
    <div className="qr-pd-top" inert={collapsed}><div className="qr-pd-top-clip">{header}</div></div>
    <div className="qr-pd-navline"><button type="button" className="qr-pd-reveal" title={collapsed?'展开项目概览':'收起项目概览'}
      aria-expanded={!collapsed} aria-label={collapsed?'展开项目概览':'收起项目概览'} onClick={collapsed?reveal:()=>setCollapsed(true)}><Icon name="chevron-down" size={14}/></button>
      <nav className="qr-pd-tabs" aria-label="项目页签">{tabs.map(([id,label],i)=><button key={id} type="button"
        ref={node=>{if(node)buttons.current.set(id,node);else buttons.current.delete(id);}}
        aria-current={tab===id?'page':undefined} onClick={()=>choose(id)} onKeyDown={e=>{
          const jump=e.key==='ArrowRight'?i+1:e.key==='ArrowLeft'?i-1:e.key==='Home'?0:e.key==='End'?tabs.length-1:undefined;
          if(jump===undefined)return;e.preventDefault();const destination=tabs[(jump+tabs.length)%tabs.length][0];buttons.current.get(destination)?.focus();choose(destination);
        }}>{label}</button>)}</nav>
      {narrow&&<button type="button" className="qr-pd-info-trigger" onClick={showInfo} aria-label="项目资料" title="项目资料" aria-haspopup="dialog"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M15 5v14"/></svg></button>}
    </div>
    <div ref={stage} className="qr-pd-panel" data-detail-tab={tab}>{children}</div>
  </div>;
}
