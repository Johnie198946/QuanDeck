import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {Snapshot} from '../../data/types';
import {deriveLedger} from '../../data/collaboration';
import {buildProjectBrief,buildProjectMemory,renderProjectBriefDocument,renderTaskMemoryDetail} from '../../data/projectMemory';
import {buildTaskMemoryIndex,queryTaskMemory} from '../../data/taskMemory';
import {projectWorkFacts} from '../../data/projectMemoryFacts';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {ProjectReflection} from './ProjectReflection';
import {DialogCloseButton,ModalDialog} from '../ui/ModalDialog';
import {Icon} from '../ui/Icon';
import {MemoryGoal,TaskRecord,ProjectRules,MemoryChanges} from './ProjectMemoryRecords';
import './projects.css';
import './project-memory.css';

type View='brief'|'tasks'|'sources'|'reflection';
const views=[['brief','项目简报','协作黑板'],['tasks','任务交接','任务台账'],['sources','方向与规范','方向与规范'],['reflection','复盘经验','复盘经验']] as const;
const labels:Record<string,string>={me:'我',human:'我',agent:'Agent'};

export function ProjectMemoryButton({snapshot,taskId}:{snapshot:Snapshot;taskId?:string}){
  const [open,setOpen]=useState(false);
  return <><button type="button" className="qd-link" onClick={()=>setOpen(true)}>
    <Icon name="bookmark" size={15}/>项目记忆</button>
    {open && <ProjectMemoryDialog key={snapshot.project.id} snapshot={snapshot} taskId={taskId} onClose={()=>setOpen(false)}/>}</>;
}

function ProjectMemoryDialog({snapshot:initial,taskId,onClose}:{snapshot:Snapshot;taskId?:string;onClose:()=>void}){
  const titleId=useId(), body=useRef<HTMLDivElement>(null);
  const {snap,projectSnapshots}=useWorkdeck();
  const snapshot=[initial,snap,...projectSnapshots].reduce((best,row)=>
    row.project.id===initial.project.id && row.version>best.version ? row : best);
  const [view,setView]=useState<View>(taskId?'tasks':'brief');
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState<string|undefined>(taskId);
  const [cursors,setCursors]=useState<(string|undefined)[]>([undefined]);
  const [message,setMessage]=useState('');
  const [pending,setPending]=useState(false);
  const [editing,setEditing]=useState(false);
  const [discard,setDiscard]=useState(false);
  const [nav,setNav]=useState<()=>void>();
  const project=snapshot.project;
  const data=useMemo(()=>{
    const rows=deriveLedger(snapshot).filter(row=>!row.key.startsWith('planning:'));
    const facts=projectWorkFacts(snapshot,rows);
    const brief=buildProjectBrief(snapshot,rows);
    const completed=rows.filter(row=>!row.archived && facts.get(row.key)?.settled && row.status!=='cancelled')
      .sort((a,b)=>(facts.get(b.key)?.reply?.at??b.latestArtifact?.createdAt??'')
        .localeCompare(facts.get(a.key)?.reply?.at??a.latestArtifact?.createdAt??''));
    return {rows,facts,brief,completed};
  },[snapshot]);
  const {brief,facts,rows,completed}=data;
  const index=useMemo(()=>view==='tasks'?buildTaskMemoryIndex(snapshot):undefined,[snapshot,view]);
  useEffect(()=>setCursors([undefined]),[query,index?.identity]);
  const matches=useMemo(()=>{
    if(!index)return;
    const request={projectId:project.id,query,limit:12,includeArchived:true};
    try{return queryTaskMemory(snapshot,{...request,cursor:cursors.at(-1)},index);}
    catch{return queryTaskMemory(snapshot,request,index);}
  },[snapshot,project.id,index,query,cursors]);
  const row=rows.find(item=>item.key===selected);
  const rules=useMemo(()=>view==='sources'?buildProjectMemory(snapshot,[]):undefined,[snapshot,view]);
  function guard(action:()=>void){
    if(pending)return;
    if(editing){setDiscard(true);setNav(()=>action);return;}
    action();
  }
  function change(tab:View,target?:string){
    if(view===tab && !target)return;
    guard(()=>{
      setView(tab);setMessage('');setSelected(target);setQuery('');
      body.current?.scrollTo({top:0});
    });
  }
  function showTask(key:string){change('tasks',key);}
  const editor={snapshot,setPending,setEditing,pending};
  function download(){
    const current=view==='tasks' && row;
    const text=current?'# '+project.name+' · 任务交接\n\n'+renderTaskMemoryDetail(snapshot,current.key):renderProjectBriefDocument(brief);
    const link=document.createElement('a'),url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));
    link.href=url;link.download=(project.name+'-'+(current?current.title+'-交接':'项目记忆')).replace(/[\\/:*?"<>|]/g,'-').slice(0,120)+'.md';
    link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    setMessage(current?'已导出所选任务的完整交接':'已导出当前项目记忆');
  }
  return createPortal(<ModalDialog className="qm-context" aria-labelledby={titleId} busy={pending}
      onDismiss={()=>discard?setDiscard(false):guard(onClose)}>
    <header className="qm-ctx-head"><DialogCloseButton className="qm-ctx-icon" label="关闭项目记忆" onClick={()=>guard(onClose)}/>
      <h2 id={titleId}>项目记忆</h2>
      <button type="button" className="qm-ctx-export" aria-label={view==='tasks' && row?'导出这项交接':'导出项目简报'} onClick={download}>
        <Icon name="external" size={15}/>导出</button>
    </header>
    <nav aria-label="记忆内容">{views.map(([id,label,title])=><button key={id} type="button"
      title={label} aria-label={title} aria-pressed={view===id} onClick={()=>change(id)}>{title}</button>)}</nav>
    <div ref={body} className="qm-ctx-scroll" key={view}>
      {view==='brief' && <div className="qm-ctx-board">
        <MemoryGoal {...editor}/>
        <section className="qm-ctx-section" aria-label="当前分工">
          <div className="qm-ctx-row"><h3>当前分工 <small>{brief.coverage.actionableTotal}</small></h3>
            <span className="qm-ctx-metric">已完成 {brief.counts.completed} / {brief.counts.leafCount}</span></div>
          {brief.entries.map(item=>{
            const fact=facts.get(item.key)!;
            const summary=item.blocker || fact.returned?.note || item.reply?.excerpt || item.latestProgress?.text ||
              (item.handoff ? item.summary : fact.checkpoint?.note);
            const next=item.nextStepsSource!=='current-state'?item.nextSteps[0]:undefined;
            return <button key={item.key} type="button" className="qm-ctx-line" onClick={()=>showTask(item.key)}>
              <span><span className="qm-ctx-kicker">{[item.subproject?.name,labels[item.owner]??item.owner,item.schedule].filter(Boolean).join(' · ')}</span>
                <strong>{item.title}</strong>
                {summary && <span className="qm-ctx-summary">{summary}</span>}
                {next && <span className="qm-ctx-next">下一步　{next}</span>}
              </span><span className="qm-ctx-badge" data-state={item.state}>{item.label}</span>
              <Icon name="chevron-right" size={15}/></button>;
          })}
          {!brief.entries.length && <p className="qm-ctx-muted">{brief.counts.total?'当前任务都已处理。':'从笔记或项目库创建任务后，分工会显示在这里。'}</p>}
        </section>
        {!!completed.length && <section className="qm-ctx-section"><h3>最近完成</h3>
          {completed.slice(0,3).map(item=><button type="button" key={item.key} className="qm-ctx-line" onClick={()=>showTask(item.key)}>
            <span><strong>{item.title}</strong><span className="qm-ctx-summary">{facts.get(item.key)?.reply?.excerpt || item.handoff?.record.content.summary}</span></span>
            <span className="qm-ctx-badge" data-state="done">{facts.get(item.key)?.label}</span><Icon name="chevron-right" size={15}/></button>)}</section>}
        <button type="button" className="qm-ctx-jump" onClick={()=>change('tasks')}>查看全部任务交接 <Icon name="arrow-right" size={15}/></button>
        {brief.coverage.omittedTasks>0 && <p className="qm-ctx-muted">简报列出 {brief.coverage.taskIncluded}/{brief.coverage.actionableTotal} 项待推进或需核对任务。全部 {brief.coverage.taskTotal} 项任务的完整交接可按需查阅。</p>}
      </div>}
      {view==='tasks' && <section className="qm-ctx-ledger" aria-label="本项目任务交接" data-reading={!!row}>
        <aside>
          <h3>{project.name}</h3>
          <label><Icon name="search" size={16}/><input type="search" value={query} aria-label="查找任务或结论"
            onChange={e=>setQuery(e.target.value)} placeholder="搜索任务、进展或结论"/></label>
          <small>{matches?.total??0} 项匹配</small>
          {matches?.items.map(item=><button key={item.key} type="button" aria-label={item.title+' '+item.label}
            aria-pressed={row?.key===item.key} onClick={()=>{if(row?.key!==item.key)guard(()=>{setSelected(item.key);setMessage('');});}}>
            <strong>{item.title}</strong><small>{[item.group,item.label].filter(Boolean).join(' · ')}</small>
          </button>)}
          {!!matches && (matches.nextCursor || cursors.length>1) && <div className="qm-ctx-pager">
            <button type="button" disabled={cursors.length===1} onClick={()=>setCursors(a=>a.slice(0,-1))}>上一页</button>
            <button type="button" disabled={!matches.nextCursor} onClick={()=>setCursors(a=>[...a,matches.nextCursor])}>下一页</button>
          </div>}
        </aside>
        {row?<TaskRecord key={row.key} {...editor} row={row} fact={facts.get(row.key)!} onBack={()=>guard(()=>setSelected(undefined))} onTask={showTask}/>:
          <div className="qm-ctx-prompt"><Icon name="bookmark" size={26}/><strong>查看任务交接</strong>
            <span>选择一项任务，查看要求、最新进展和交付依据。</span></div>}
      </section>}
      {rules && <ProjectRules {...editor} rules={rules} onTask={showTask}/>}
      {view==='reflection' && <div className="qm-ctx-board"><ProjectReflection snapshot={snapshot}/></div>}
    </div>
    <footer className="qm-ctx-foot"><span role="status">{message || (view==='tasks'?'台账保留版本与来源。下一次交接使用当前有效记录。':'子项目共用这份项目记忆。任务批注仅在适用范围内传递。')}</span>
      <MemoryChanges snapshot={snapshot}/></footer>
    {discard && <div className="qm-ctx-alert" role="alert">还有未保存的内容
      <button type="button" onClick={()=>setDiscard(false)}>继续编辑</button>
      <button type="button" onClick={()=>{setEditing(false);setDiscard(false);nav?.();}}>放弃编辑</button>
    </div>}
  </ModalDialog>,document.body);
}
