import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Snapshot } from '../../src/data/types';
import { flushSync } from 'react-dom';
import {ProjectDocuments} from './ProjectDocuments';
import { projectProfile } from '../../src/data/projectUnderstanding';
import { useProductAttention } from '../../src/components/deck/ProductExecution';
import { listSharedDecisions, sharedDecisionTasks } from '../../src/data/sharedDecisions';
import { projectDeliveryStandards } from './projectDeliveryStandards';
import { ProjectDetailMotion, type ProjectDetailTab } from './ProjectDetailMotion';
export type { ProjectDetailTab, ProjectSummaryTab } from './ProjectDetailMotion';
import { taskKey } from '../../src/data/collaboration';
import { SharedDecisions } from '../../src/components/projects/SharedDecisions';
import type { ProjectTreeRow } from '../../src/components/projects/ProjectGantt';
import { AgentLogo } from '../../src/components/ui/AgentLogo';
import { Icon } from '../../src/components/ui/Icon';
import { formatProjectActivityTime, projectActivityRows, projectParticipants } from './projectDetailData';
import './project-detail-review.css';

function AttentionCarousel({snapshot,open}:{snapshot:Snapshot;open:(id:string)=>void}){
  const snapshots=useMemo(()=>[snapshot],[snapshot]);
  const {visible}=useProductAttention(snapshots);
  const [selected,choose]=useState('');
  const touch=useRef<[number,number]|undefined>(undefined);
  const index=Math.max(0,visible.findIndex(row=>row.id===selected));
  const row=visible[index];
  if(!row)return <p className="qr-pd-clear"><Icon name="check-circle" size={15}/>当前没有待处理事项</p>;
  function move(step:number){ choose(visible[(index+visible.length+step)%visible.length].id); }
  return <section className="qr-pd-attention" aria-label="待处理事项" aria-roledescription="轮播" tabIndex={visible.length>1?0:undefined}
    onKeyDown={e=>{if(visible.length<2)return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1);}}}
    onTouchStart={e=>{const p=e.touches[0];touch.current=[p.clientX,p.clientY];}}
    onTouchCancel={()=>{touch.current=undefined;}}
    onTouchEnd={e=>{const p=e.changedTouches[0],start=touch.current;touch.current=undefined;if(start && visible.length>1 && Math.abs(p.clientX-start[0])>54 && Math.abs(p.clientY-start[1])<30)move(p.clientX<start[0]?1:-1);}}>
    <div className="qr-pd-attn-copy" aria-live="polite" aria-atomic="true">
      <small>{row.label}</small><h3>{row.title}</h3>{row.detail && <p>{row.detail}</p>}
    </div>
    <div className="qr-pd-attn-actions">
      {visible.length>1&&<div className="qr-pd-pager"><button type="button" aria-label="上一条待处理事项" onClick={()=>move(-1)}><Icon name="chevron-left" size={15}/></button>
        <span aria-label={'第 '+(index+1)+' 条，共 '+visible.length+' 条'}>{index+1} / {visible.length}</span><button type="button" aria-label="下一条待处理事项" onClick={()=>move(1)}><Icon name="chevron-right" size={15}/></button></div>}
      <button type="button" className="qr-pd-primary" onClick={()=>open(row.id)}>{row.action}<Icon name="arrow-right" size={13}/></button>
    </div>
  </section>;
}

function ActivityStream({snapshot,rows,openTask}:{snapshot:Snapshot;rows:ProjectTreeRow[];openTask:(key:string)=>void}){
  const keys=useMemo(()=>new Set(rows.map(({node})=>taskKey(node.taskId!,node.itemId))),[rows]);
  const events=useMemo(()=>projectActivityRows(snapshot),[snapshot]);
  const [limit,setLimit]=useState(8);
  if(!events.length)return <p className="qr-pd-empty">还没有项目动态。</p>;
  return <section className="qr-pd-feed" aria-label="项目动态"><ol>{events.slice(0,limit).map(e=><li key={e.id}>
    <span className="qr-pd-avatar">{e.agent?<AgentLogo agent={e.agent} size={28}/>:<Icon name={e.who==='QuanDeck'||e.who==='系统服务'?'box':e.who==='操作者未记录'?'clock':'user'} size={15}/>}</span>
    <div><p>{e.who!=='操作者未记录'&&e.who!=='身份未识别'&&<><strong>{e.who}</strong> </>}{e.text}</p>{e.detail && (e.taskKey&&keys.has(e.taskKey)?<button className="qr-pd-target" type="button" onClick={()=>openTask(e.taskKey!)}>{e.detail}<Icon name="chevron-right" size={12}/></button>:<span className="qr-pd-subject">{e.detail}</span>)}
      <time dateTime={e.at}>{formatProjectActivityTime(e.at,snapshot.project.timeZone)}{e.who==='操作者未记录'||e.who==='身份未识别' ? ' · '+e.who : ''}</time></div>
  </li>)}</ol>{limit<events.length&&<button type="button" className="qr-pd-more" onClick={()=>setLimit(n=>n+12)}>显示更早的动态</button>}</section>;
}

function Members({people}:{people:ReturnType<typeof projectParticipants>}){
  if(!people.length)return <p className="qr-pd-empty">还没有记录项目成员。</p>;
  return <ul className="qr-pd-members" aria-label="项目参与者">{people.map(p=><li key={p.key}>
    <span className="qr-pd-avatar" aria-hidden="true">{p.agent?<AgentLogo agent={p.agent} size={28}/>:<Icon name="user" size={16}/>}</span>
    <span><strong>{p.name}</strong><small>{[...p.roles].join(' · ')}</small></span>
  </li>)}</ul>;
}
function ProjectSideFacts({snapshot,rows,openTask,editProject}:{snapshot:Snapshot;rows:ProjectTreeRow[];openTask:(key:string)=>void;editProject:()=>void}) {
  const {goal,background}=projectProfile(snapshot);
  const people=useMemo(()=>projectParticipants(snapshot,rows),[snapshot,rows]);
  const standards=useMemo(()=>projectDeliveryStandards(snapshot,rows),[snapshot,rows]);
  const [allStandards,setAllStandards]=useState(false);
  const done=rows.filter(row=>row.node.bucket==='done').length;
  const keys=new Set(rows.map(({node})=>taskKey(node.taskId!,node.itemId)));
  return <>
    <section><h3>参与者</h3><Members people={people}/></section>
    <section className="qr-pd-standards"><header><h3>交付标准</h3></header>
      {standards.length>0?<ul>{(allStandards?standards:standards.slice(0,4)).map(s=><li key={s.key} data-passed={s.passed} data-state={s.passed?'complete':s.active?'current':'pending'}>
        <span className="qr-pd-check" role="img" aria-label={s.passed?'已完成':s.active||'未完成'}>{s.passed&&<Icon name="check" size={12}/>}</span>
        <span>{s.title}{keys.has(s.taskKey)?<button type="button" className="qr-pd-target" onClick={()=>openTask(s.taskKey)}>{s.context}<Icon name="chevron-right" size={12}/></button>:<small>{s.context}</small>}</span>
      </li>)}</ul>:<p className="qr-pd-empty">尚未设置交付标准。</p>}
      {standards.length>4&&<button type="button" className="qr-pd-more" aria-expanded={allStandards} onClick={()=>setAllStandards(v=>!v)}>{allStandards?'收起标准':'查看全部 '+standards.length+' 项'}</button>}
    </section>
    <section className="qr-pd-description"><header><h3>项目详情</h3>{goal&&<button type="button" className="qr-pd-edit" onClick={editProject}><Icon name="pencil" size={12}/>编辑项目说明</button>}</header>
      <dl><div><dt>项目目标</dt><dd>{goal||<button type="button" className="qr-pd-edit qr-pd-add" onClick={editProject}><Icon name="plus" size={12}/>添加项目说明</button>}</dd></div>
      {background&&background!==goal&&<div><dt>项目背景</dt><dd>{background}</dd></div>}
      {snapshot.project.ownerName&&<div><dt>负责人</dt><dd>{snapshot.project.ownerName}</dd></div>}
      {snapshot.project.deadline&&<div><dt>截止日期</dt><dd>{snapshot.project.deadline}</dd></div>}
      {snapshot.project.createdAt&&<div><dt>创建日期</dt><dd><time dateTime={snapshot.project.createdAt}>{snapshot.project.createdAt.slice(0,10)}</time></dd></div>}
      <div><dt>任务进度</dt><dd>{rows.length ? <div className="qr-pd-progress">
        <progress aria-label="任务完成进度" value={done} max={rows.length}/><span>{done} / {rows.length} 项已完成</span>
      </div> : '暂无任务'}</dd></div>
    </dl></section>
  </>;
}
function MobileProjectFacts({close,children}:{close:()=>void;children:ReactNode}){
  const element=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const d=element.current;d?.showModal();return()=>{d?.close();};},[]);
  return <dialog ref={element} className="qr-pd-mobile-facts" aria-label="项目资料" onCancel={e=>{e.preventDefault();close();}}
    onClick={event=>{if(event.target!==event.currentTarget)return;const r=event.currentTarget.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)close();}}>
    <div className="qr-pd-mobile-head"><strong>项目资料</strong><button data-qd-dismiss className="qr-pd-info-trigger" aria-label="关闭项目资料" type="button" onClick={close}><Icon name="close" size={15}/></button></div>
    <div className="qr-pd-facts">{children}</div></dialog>;
}
type Props={openNote:(id:string)=>void;snapshot:Snapshot;rows:ProjectTreeRow[];header:ReactNode;tab:ProjectDetailTab;
  selectTab:(key:ProjectDetailTab)=>void;openTask:(key:string)=>void;openAttention:(id:string)=>void;onEditProject:(id:string)=>void;children:ReactNode};
export function ProjectDetailReview({snapshot,openNote,rows,header,tab,selectTab,openTask,openAttention,onEditProject,children}:Props){
  const [narrow,setNarrow]=useState(()=>matchMedia('(max-width:760px)').matches),[info,setInfo]=useState(false);
  useEffect(()=>{const media=matchMedia('(max-width:760px)');function resize(){setNarrow(media.matches);if(!media.matches)setInfo(false);}
    media.addEventListener('change',resize);resize();return()=>media.removeEventListener('change',resize);},[]);
  const infoTrigger=useRef<HTMLElement|null>(null);
  function showInfo(){infoTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setInfo(true);}
  function closeInfo(){setInfo(false);requestAnimationFrame(()=>{if(infoTrigger.current?.isConnected)infoTrigger.current.focus({preventScroll:true});});}
  function editProject(){
    if(info){
      // Close the native facts dialog before opening settings so only one modal owns focus.
      flushSync(()=>setInfo(false));
      infoTrigger.current?.focus({preventScroll:true});
    }
    onEditProject(snapshot.project.id);
    requestAnimationFrame(()=>{
      const field=document.querySelector<HTMLTextAreaElement>('dialog[open] #qd-project-description');
      if(field){field.focus();field.setSelectionRange(field.value.length,field.value.length);}
    });
  }
  const decided=listSharedDecisions(snapshot);
  const facts=<ProjectSideFacts snapshot={snapshot} rows={rows} editProject={editProject} openTask={key=>{setInfo(false);openTask(key);}}/>;
  return <div className="qr-pd-layout"><ProjectDetailMotion tab={tab} select={selectTab} narrow={narrow} showInfo={showInfo}
    header={<>{header}<AttentionCarousel snapshot={snapshot} open={openAttention}/></>}>
    {(tab==='activity'||tab==='results')&&<ProjectDocuments key={snapshot.project.id} snapshot={snapshot} open={openNote}/>}
    {tab==='activity'&&<ActivityStream snapshot={snapshot} rows={rows} openTask={openTask}/>}
    {tab==='decisions'&&<div className="qr-pd-decisions"><SharedDecisions openTask={openTask}/>
      {!decided.length&&<p className="qr-pd-empty">{sharedDecisionTasks(snapshot).length<2?'至少需要两项任务才能建立共同决定。':'当前没有已建立的共同决定。'}</p>}</div>}
    {children}
  </ProjectDetailMotion>{narrow ? info&&<MobileProjectFacts close={closeInfo}>{facts}</MobileProjectFacts> : <aside className="qr-pd-facts qr-pd-sticky" aria-label="项目摘要">{facts}</aside>}</div>;
}
