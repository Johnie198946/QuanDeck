import {masterRecord,masterSummary} from '../../data/projections/masterRecord';
import {MemoryChoices} from './ProjectChoices';
import {LedgerOrigin,LedgerFiles,type Section} from './LedgerSections';
import {LedgerFieldView} from './LedgerFieldView';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {Snapshot} from '../../data/types';
import {deriveLedger} from '../../data/collaboration';
import {buildProjectBrief,buildProjectMemory,renderProjectBriefDocument,renderTaskMemoryDetail} from '../../data/projectMemory';
import {buildProjectRelayMemory} from '../../data/projectRelayMemory';
import {exportLedgerView,projectLedgerTable,renderLedgerTable} from '../../data/projectLedgerTable';
import {LedgerTable} from './ProjectLedgerTable';
import {projectWorkFacts} from '../../data/projectMemoryFacts';
import {saveProjectDocument} from '../../integration/projectDocuments';
import {previewProjectMemory} from '../../data/projectBriefAgentInput';
import {useKnowledgeLibrary} from '../knowledge/useKnowledgeLibrary';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {ProjectExperienceDirectory} from '../../../ui/workbench/ExperienceDirectory';
import {DialogCloseButton,ModalDialog} from '../ui/ModalDialog';
import {Icon} from '../ui/Icon';
import {MemoryGoal,TaskRecord,ProjectRules,MemoryChanges} from './ProjectMemoryRecords';
import './projects.css';
import './project-memory.css';

type View='brief'|'tasks'|'sources'|'reflection';
const views=[['tasks','任务交接','任务台账'],['brief','项目简报','协作黑板'],['sources','方向与规范','方向与规范'],['reflection','复盘经验','复盘经验']] as const;
const labels:Record<string,string>={me:'我',human:'我',agent:'Agent'};

export function ProjectMemoryButton({snapshot,taskId,label='项目记忆'}:{snapshot:Snapshot;taskId?:string;label?:string}){
  const [open,setOpen]=useState(false);
  return <><button type="button" className="qd-link" onClick={()=>setOpen(true)}>
    <Icon name="bookmark" size={15}/>{label}</button>
    {open && <ProjectMemoryDialog key={snapshot.project.id} snapshot={snapshot} taskId={taskId} onClose={()=>setOpen(false)}/>}</>;
}

export function ProjectMemoryDialog({snapshot:initial,taskId,onClose}:{snapshot:Snapshot;taskId?:string;onClose:()=>void}){
  const titleId=useId(), body=useRef<HTMLDivElement>(null);
  const {snap,projectSnapshots}=useWorkdeck();
  const projects=useMemo(()=>{
    const all=new Map<string,Snapshot>();
    for(const next of [initial,snap,...projectSnapshots]){
      const {id}=next.project;
      if(id && (all.get(id)?.version??-1)<=next.version)all.set(id,next);
    }
    return [...all.values()].filter(next=>!next.project.deletedAt);
  },[initial,snap,projectSnapshots]);
  const [scope,setScope]=useState(initial.project.id);
  const {library,ready}=useKnowledgeLibrary();
  const current=projects.find(p=>p.project.id===scope)??initial;
  const snapshot=useMemo(()=>ready?previewProjectMemory(current,projects,library.notes):current,
    [ready,current,projects,library.notes]);
  const [view,setView]=useState<View>('tasks');
  const [sheet,setSheet]=useState<Section>();
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState<string|undefined>(taskId);
  const [annotate,setAnnotate]=useState(false);
  const [downloadMenu,toggleDownload]=useState(false);
  const [message,setMessage]=useState('');
  const [pending,setPending]=useState(false);
  const [editing,setEditing]=useState(false);
  const [discard,setDiscard]=useState(false);
  const [nav,setNav]=useState<()=>void>();
  const project=snapshot.project;
  function choose(id:string){
    if(!id||id===scope)return;
    guard(()=>{
      setScope(id);setSelected(undefined);setSheet(undefined);setQuery('');setAnnotate(false);
      setMessage('');toggleDownload(false);setNav(undefined);
    });
  }
  useEffect(()=>{
    if(projects.length&&!projects.some(p=>p.project.id===scope))onClose();
  },[projects,scope,onClose]);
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
  const table=useMemo(()=>view==='tasks'?projectLedgerTable(buildProjectRelayMemory(snapshot,project.id)):undefined,[snapshot,project.id,view]);
  useEffect(()=>{body.current?.scrollTo({top:0});},[selected,sheet,scope]);
  const row=rows.find(item=>item.key===selected);
  const rules=useMemo(()=>view==='sources'?buildProjectMemory(snapshot,[]):undefined,[snapshot,view]);
  function guard(action:()=>void){
    if(pending)return;
    if(editing){setDiscard(true);setNav(()=>action);return;}
    action();
  }
  function openSheet(page?:Section,target?:string){
    guard(()=>{setAnnotate(false);setSheet(page);if(target)setSelected(target);setMessage('');toggleDownload(false);});
  }
  function change(tab:View,target?:string){
    if(view===tab && !target && !selected && !sheet)return;
    guard(()=>{
      setView(tab);setSheet(undefined);setMessage('');setSelected(target);setAnnotate(false);toggleDownload(false);if(tab!==view)setQuery('');
      body.current?.scrollTo({top:0});
    });
  }
  function showTask(key:string){change('tasks',key);}
  const editor={snapshot,setPending,setEditing,pending};
  async function download(json=false){
    const current=view==='tasks' && !sheet && row;
    const text=json&&table?JSON.stringify(exportLedgerView(table),null,2):current?'# '+project.name+' · 任务交接\n\n'+renderTaskMemoryDetail(snapshot,current.key):
      table?'# '+project.name+'\n\n'+renderLedgerTable(table,false):renderProjectBriefDocument(brief);
    const label=current?current.title+'-交接':table?'任务台账':'项目简报';
    toggleDownload(false);
    try {
      const path=await saveProjectDocument({projectId:project.id,title:(project.name+'-'+label).slice(0,120),format:json?'json':'md',text});
      setMessage(path?'已保存到 '+path:'已导出'+label);
    } catch(error) { setMessage(error instanceof Error?error.message:'导出失败。'); }
  }
  return createPortal(<ModalDialog className={table&&(!row||!!sheet)?"qm-context qm-wide":"qm-context"} aria-labelledby={titleId} busy={pending}
      onDismiss={()=>downloadMenu?toggleDownload(false):discard?setDiscard(false):guard(onClose)}>
    <header className="qm-ctx-head"><DialogCloseButton className="qm-ctx-icon" label="关闭项目记忆" onClick={()=>guard(onClose)}/>
      <div className="qm-scope">
        <h2 id={titleId}>项目记忆</h2>
        <label title={project.name}><span>{project.name}</span><Icon name="chevron-down" size={14}/>
          <select aria-label="切换记忆项目" disabled={pending} value={project.id} onChange={e=>choose(e.target.value)}>
            {projects.map(({project:p})=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>
      {(table||view==='brief') && <button type="button" className="qm-ctx-export" aria-label={table?row&&!sheet?'导出这项交接':'导出任务台账':'导出项目简报'}
        aria-expanded={table&&(!row||!!sheet)?downloadMenu:undefined} onClick={()=>table&&(!row||!!sheet)?toggleDownload(!downloadMenu):download()}>
        <Icon name="external" size={15}/>导出</button>}
      {downloadMenu && <div className="qm-register-download" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))toggleDownload(false);}}>
        <button type="button" autoFocus onClick={()=>download()}>Markdown 表格</button>
        <button type="button" onClick={()=>download(true)}>JSON 台账</button>
        <small>包含项目记录、任务和材料路径</small>
      </div>}
    </header>
    <nav aria-label="记忆内容">{views.map(([id,label,title])=><button key={id} type="button"
      title={label} aria-label={title} aria-pressed={view===id} onClick={()=>change(id)}>{title}</button>)}</nav>
    <div ref={body} className="qm-ctx-scroll" key={JSON.stringify([scope,view])}>
      {(view==='brief'||(view==='tasks'&&!row&&!sheet))&&<MemoryChoices key={scope} snapshot={snapshot}/>}
      {view==='brief' && <div className="qm-ctx-board">
        <MemoryGoal {...editor}/>
        <section className="qm-ctx-section" aria-label="当前分工">
          <div className="qm-ctx-row"><h3>当前分工 <small>{brief.coverage.actionableTotal}</small></h3>
            <span className="qm-ctx-metric">已完成 {brief.counts.completed} / {brief.counts.leafCount}</span></div>
          {brief.entries.map(item=>{
            const fact=facts.get(item.key)!;
            const record=masterRecord(snapshot,snapshot.tasks[item.key]);
            const summary=item.blocker || record?.board.issue || fact.returned?.note || item.reply?.excerpt || item.latestProgress?.text ||
              (item.handoff ? item.summary : fact.checkpoint?.note);
            const next=item.nextStepsSource!=='current-state'?item.nextSteps[0]:undefined;
            return <button key={item.key} type="button" className="qm-ctx-line" onClick={()=>showTask(item.key)}>
              <span><span className="qm-ctx-kicker">{[item.subproject?.name,labels[item.owner]??item.owner,item.schedule].filter(Boolean).join(' · ')}</span>
                <strong>{item.title}</strong>
                {record && <span className="qm-ctx-summary">{masterSummary(snapshot,record)}</span>}
                {summary && <span className="qm-ctx-summary">{summary}</span>}
                {next && <span className="qm-ctx-next">下一步　{next}</span>}
              </span><span className="qm-ctx-badge" data-state={item.state}>{item.label}</span>
              <Icon name="chevron-right" size={15}/></button>;
          })}
          {!brief.entries.length && <p className="qm-ctx-muted">{brief.counts.total?'当前任务都已处理。':'从笔记或项目库创建任务后，分工会显示在这里。'}</p>}
        </section>
        {!!brief.appointments.length&&<section className="qm-ctx-section" aria-label="关联日程">
          <h3>关联日程</h3>
          {brief.appointments.map(p=><div className="qm-ctx-line" key={p.key}>
            <span><span className="qm-ctx-kicker">{[p.group,p.schedule].filter(Boolean).join(' · ')}</span>
              <strong>{p.title}</strong></span>
            <span className="qm-ctx-badge">{p.done?'日程已完成':'待办'}</span>
          </div>)}
        </section>}
        {!!brief.agendaProgress.length&&<section className="qm-ctx-section" aria-label="日程进展">
          <h3>日程进展</h3>
          {brief.agendaProgress.map(p=><details key={p.key}>
            <summary className="qm-ctx-line"><span>
              {(p.group||p.schedule)&&<span className="qm-ctx-kicker">{[p.group,p.schedule].filter(Boolean).join(' · ')}</span>}
              <strong>{p.title}</strong><span className="qm-ctx-summary">{p.text}</span>
            </span><span className="qm-ctx-badge">{p.done?'日程已完成':'待办'}</span><Icon name="chevron-down" size={15}/></summary>
            {p.nextStep&&<p className="qm-ctx-muted">下一步　{p.nextStep}</p>}
            <p className="qm-ctx-muted">记录于 {new Date(p.at).toLocaleString('zh-CN')}</p>
            {p.prior&&<p className="qm-ctx-muted">此前　{p.prior.text}</p>}
          </details>)}
        </section>}
        {!!completed.length && <section className="qm-ctx-section"><h3>最近完成</h3>
          {completed.slice(0,3).map(item=><button type="button" key={item.key} className="qm-ctx-line" onClick={()=>showTask(item.key)}>
            <span><strong>{item.title}</strong><span className="qm-ctx-summary">{facts.get(item.key)?.reply?.excerpt || item.handoff?.record.content.summary}</span></span>
            <span className="qm-ctx-badge" data-state="done">{facts.get(item.key)?.label}</span><Icon name="chevron-right" size={15}/></button>)}</section>}
        {!!project.notebookMemory?.conversations?.length&&<section className="qm-ctx-section">
          <h3>关联会话 · {project.notebookMemory.conversations.length}</h3>
          {project.notebookMemory.conversations.map(row=><details key={row.noteId+':'+row.turnId}>
            <summary className="qm-ctx-line"><span>
              <strong>{row.unanswered?'未答 · ':''}{row.review?'待核对 · ':''}{row.request}</strong>
              <small className="qm-ctx-summary">{snapshot.projectPlanning?.subprojects?.find(s=>s.id===row.sub)?.name||project.name} · {new Date(row.at).toLocaleString()}</small>
            </span><Icon name="chevron-down" size={15}/></summary>
            {row.replies?.map((reply,i)=><p className="qm-ctx-muted" key={i}>用户补充 · {reply}</p>)}
            <p className="qm-ctx-muted">{row.unanswered?'已记录要求，尚无完成回执。':row.receipt?
              [row.receipt.clarification?'需要补充信息':'原笔记有答复',row.receipt.places?row.receipt.places+' 处候选':'',
                row.receipt.days?row.receipt.days+' 天建议':'','不代表已预订或验收'].filter(Boolean).join(' · '):
              row.suggestion?'未确认建议 · '+row.suggestion:'本轮只保留了用户要求。'}</p>
          </details>)}
        </section>}
        <button type="button" className="qm-ctx-jump" onClick={()=>change('tasks')}>查看全部任务交接 <Icon name="arrow-right" size={15}/></button>
        {brief.coverage.actionableTotal>brief.entries.length && <p className="qm-ctx-muted">简报列出 {brief.coverage.taskIncluded}/{brief.coverage.actionableTotal} 项待推进或需核对任务。全部 {brief.coverage.taskTotal} 项任务的完整交接可按需查阅。</p>}
      </div>}
      {table && <section className="qm-ctx-ledger" aria-label="本项目任务交接">
        {sheet?<div className="ql-page" key={sheet}>
          <button type="button" className="qm-ctx-back" onClick={()=>openSheet()}><Icon name="chevron-left" size={15}/>
            {row?'返回任务':'返回台账'}</button>
          <small>{row?.title||project.name}</small>
          {sheet==='origin' && <LedgerOrigin table={table} onTask={showTask}/>}
          {sheet==='fields' && <LedgerFieldView {...editor} table={table} entry={table.rows.find(t=>t.key===row?.key)}/>}
          {sheet==='files' && <LedgerFiles table={table} entry={table.rows.find(t=>t.key===row?.key)}/>}
        </div>:<>
          {row?<TaskRecord key={row.key} {...editor} row={row} table={table} openSheet={openSheet} annotate={annotate} fact={facts.get(row.key)!}
            onBack={()=>change('tasks')} onTask={showTask}/>:
            <LedgerTable table={table} snapshot={snapshot} openSheet={openSheet} query={query} onSearch={setQuery}
              onOpen={(key,edit)=>{setSelected(key);setAnnotate(!!edit);setMessage('');toggleDownload(false);}}/>}
        </>}
      </section>}
      {rules && <ProjectRules {...editor} rules={rules} onTask={showTask}/>}
      {view==='reflection' && <div className="qm-ctx-board"><ProjectExperienceDirectory snapshot={snapshot}/></div>}
    </div>
    <footer className="qm-ctx-foot"><span role="status">{message || ({tasks:'随项目和任务自动更新',brief:'按当前分工和待办整理',sources:'确认后随下次任务派发',reflection:'与帮你记共用经验库'})[view]}</span>
      <MemoryChanges snapshot={snapshot}/></footer>
    {discard && <div className="qm-ctx-alert" role="alert">还有未保存的内容
      <button type="button" onClick={()=>setDiscard(false)}>继续编辑</button>
      <button type="button" onClick={()=>{setEditing(false);setDiscard(false);nav?.();}}>放弃编辑</button>
    </div>}
  </ModalDialog>,document.body);
}
