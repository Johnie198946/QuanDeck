import {useRef,type ComponentProps,type ReactNode} from 'react';
import type {ParallelPlan} from '../../data/parallelTask';
import {AgentLogo} from '../ui/AgentLogo';
import {Icon} from '../ui/Icon';
import {ExecutionPicker,ParallelEntry,TaskComposer} from './TaskComposer';
import {ParallelPlanEditor,useResumeParallelPlan} from './ParallelPlanEditor';
import './dispatch-composer.css';

// Picker-only value. Empty string remains an explicit choice of the project root.
export const chooseSubproject='@select-group';

// Show only the current recipients. A generic mark denotes a choice the
// user has not made yet, never a predicted Agent or an execution status.
export function DispatchHeading({children,recipients,available}:{
  children:ReactNode;recipients:string[];available:ReadonlyMap<string,string>;
}){
  const ids=[...new Set(recipients)];
  const shown=ids.length>3?[...ids.slice(0,2),'+'+(ids.length-2)]:ids;
  return <div className="qd-dispatch-heading">
    {children}
    {!!shown.length&&<div aria-hidden="true" className="qd-dispatch-flight" key={JSON.stringify(shown)}>
      <svg width="100" height="52" viewBox="0 0 100 52" fill="none">
        <path d="M9 40C19 40 24 29 37 31C48 33 48 19 61 20C71 20 70 14 83 16Q93 18 97 39Z" fill="var(--qr-peach)"/>
        <path d="M3 32C20 47 39 37 34 26S14 31 32 35Q45 38 60 27" stroke="var(--qr-sienna)" strokeWidth="1.35"
          strokeLinecap="round" strokeDasharray="2 4" className="qd-dispatch-flight-tail"/>
        <g className="qd-dispatch-flight-fold" stroke="var(--qr-copper)" strokeWidth=".9" strokeLinejoin="round">
          <path d="M47 20 85 7 71 39 62 26Z" fill="var(--qr-paper)"/>
          <path d="M47 20 85 7 60 26Z" fill="var(--qr-peach)"/>
          <path d="M60 26 85 7 64 28 61 37Z" fill="var(--qr-sienna)"/>
          <path d="m64 28 7 11 14-32Z" fill="var(--qr-cream)"/>
          <path d="m61 37 3-9 3 5Z" fill="var(--qr-surface)"/>
        </g>
        <path d="M37 13h6m-3-3v6m47 19h5m-2.5-2.5v5" stroke="var(--qr-sienna)" strokeWidth="1.3" strokeLinecap="round"/>
      </svg>
      <div className="qd-dispatch-flight-people">{shown.map((id,i)=>{
        const name=available.get(id);
        return <span key={id} style={{animationDelay:(95+i*60)+'ms'}}>
          {name?<AgentLogo agent={{id,name,color:'var(--qr-muted)'}} size={20}/>:id.startsWith('+')?id:
            <Icon size={15} name={id==='@me'?'user':id==='@auto'?'merge':id==='@link'?'link':'bookmark'}/>}
        </span>;
      })}</div>
    </div>}
  </div>;
}

// Keep the real select and its menu. A separate caption reserves space for
// the chevron even when the platform picker clips long selected options.
export function DispatchSelect({children,caption,...props}:ComponentProps<'select'>&{caption:string}){
  return <label className="qd-path-select" title={caption}>
    <select {...props}>{children}</select>
    <span className="qd-path-caption" aria-hidden="true">
      <Icon name="folder" size={16}/><span>{caption}</span><Icon name="chevron-down" size={14}/>
    </span>
  </label>;
}

export function DispatchPath({parent,child,via,stamp,label='所属项目',parentAction,childAction}:{
  parent:ReactNode;child?:ReactNode;via?:string;stamp:string;label?:ReactNode;parentAction?:ReactNode;childAction?:ReactNode;
}){
  return <section className="qd-dispatch-path" aria-label="项目路径" data-root={!child||undefined}>
    <div className="qd-path-part">
      <div className="qd-path-label">{label}
        {via&&<small className="qd-path-via"><Icon name="link" size={12}/>{via}</small>}
        {parentAction}
      </div>
      {parent}
    </div>
    {child&&<><span className="qd-path-link" key={stamp} aria-hidden="true"><Icon name="chevron-right" size={16}/></span>
      <div className="qd-path-part"><div className="qd-path-label">子项目{childAction}</div>{child}</div></>}
  </section>;
}

type Route=ComponentProps<typeof ExecutionPicker>;
// Keep a user's edits when they compare execution modes. The parent changes
// the scope key on project switches, so no plan crosses that boundary.
export function DispatchComposer({children,tools,available,agentId,defaultId,canAdjust,busy,choices,plan,change,disabled,existing,parallelOnly}:{
  children:ReactNode;tools?:ReactNode;available:Route['available'];agentId:string;defaultId:string;
  canAdjust:boolean;busy:boolean;choices:NonNullable<Route['choices']>;plan?:ParallelPlan;
  change:(value:string,plan?:ParallelPlan)=>void;disabled?:boolean;existing?:boolean;parallelOnly?:boolean;
}){
  const resume=useResumeParallelPlan(plan);
  const root=useRef<HTMLDivElement>(null);
  function select(value:string){
    if(value!=='@adjust'){change(value);return;}
    const next=resume(available,available.has(agentId)?agentId:defaultId);
    change(value,next);
    requestAnimationFrame(()=>{
      const editor=root.current?.querySelector<HTMLElement>('.qd-parallel-edit');
      editor?.querySelector<HTMLElement>('.qf-agent')?.focus({preventScroll:true});
      editor?.scrollIntoView({block:'nearest'});
    });
  }
  // Keep the same input (and its caret) when a title begins or stops matching an existing task.
  const team=existing?undefined:plan;
  return <div ref={root} className="qd-dispatch-compose" data-team={!!team||undefined}>
    <TaskComposer tools={<>
      {!existing&&(parallelOnly
        ? canAdjust&&!plan&&<ParallelEntry agents={available} busy={busy||disabled} open={()=>select('@adjust')}/>
        : <ExecutionPicker available={available} choices={choices} agentId={agentId} adjusting={!!plan}
            canAdjust={canAdjust} change={select} busy={busy||!!disabled}/>)}
      {team&&<span className="qd-team-outcome" role="status">{team.assignments.length} 位协作<Icon name="arrow-right" size={13}/>1 份结果</span>}
      {tools}
    </>}>{children}</TaskComposer>
    {team&&<div className="qd-dispatch-team">
      <ParallelPlanEditor agents={available} plan={team} change={next=>change('@adjust',next)} busy={busy||!!disabled}/>
    </div>}
  </div>;
}
