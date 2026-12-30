import {fieldNames} from '../../data/ledgerFieldNames';
import {Fragment,useMemo,useState} from 'react';
import type {LedgerRow} from '../../data/collaboration';
import type {Session,Snapshot} from '../../data/types';
import {dispatchMemory,sentTaskMemory,type DispatchMemory} from '../../data/projections/dispatchMemory';
import {formatInboxTime} from '../../data/projections/agentInboxData';
import {projectDispatchRecords,renderProjectRelayMemory} from '../../data/projectRelayMemory';
import {memoryExcerpt,workStateNames} from '../../data/projectMemoryFacts';
import {hashText} from '../../data/contentHash';
import {downloadOutputFile,fileSize} from '../../data/outputFiles';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {Icon} from '../ui/Icon';
import {ProgressBody} from './ProgressBody';

type Scope={snapshot:Snapshot;row:LedgerRow};

function MemoryRows({memory,preview=false}:{memory:DispatchMemory;preview?:boolean}){
  return <>
    {memory.sub&&<><dt>子项目</dt><dd>{memory.sub} · {memory.subCount?memory.subCount+' 条会话与材料':'没有匹配的会话或材料'}</dd></>}
    {!memory.cardCount&&<><dt>验收说明</dt><dd>{preview?'当前没有可携带的说明':'当时未携带卡片说明'}</dd></>}
    {memory.groups.map(({label,items,count})=>{
      if(preview&&['项目目标','生效规范','已确认决定','进展记录','公开回复','批注','已验收成果','附件索引'].includes(label))return null;
      return <Fragment key={label}><dt>{label}</dt><dd>
        {items.map((text,i)=><p key={i} style={{whiteSpace:'pre-wrap'}}>{text}</p>)}
        {count>items.length&&<small>共 {count} 条，展示前 {items.length} 条</small>}
      </dd></Fragment>;
    })}
  </>;
}

export function TaskMemoryReceipt({snapshot,taskId,itemId,session}:{
  snapshot:Snapshot;taskId:string;itemId?:string;session?:Session;
}){
  const [open,setOpen]=useState(false);
  const sent=useMemo(()=>sentTaskMemory(snapshot,taskId,itemId,session),[snapshot,taskId,itemId,session]);
  if(!sent||!session)return null;
  const agent=snapshot.agents.find(a=>a.id===session.agentId)?.name||'Agent';
  const heading=sent.handoff?'接手时的项目记忆':'派发时的项目记忆';
  const original=sent.original;
  const history=original?.groups.find(group=>group.label==='项目历史任务')?.count;
  const summary=original&&[history&&'历史任务 '+history,original.cardCount&&'验收说明 '+original.cardCount,
    original.sub&&'子项目资料 '+original.subCount].filter(Boolean).join(' · ');
  const content=(memory?:DispatchMemory)=>memory?<dl><MemoryRows memory={memory}/></dl>:
    <p>无法核验当时的明细，当前资料可能已有变化。</p>;
  return <details className="qps-memory-receipt" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary><Icon name="folder" size={15}/>{heading}
      {summary&&<span>{summary}</span>}
      <Icon name="chevron-down" size={14}/></summary>
    {open&&<div>
      <strong>{agent} · {sent.at&&formatInboxTime(sent.at)}</strong>
      <p>只显示当时发送的资料摘要。后续编辑不会改动这份记录。</p>
      {content(sent.original)}
      {sent.latest&&<><strong>最近一次补充 · {formatInboxTime(sent.latest.at)}</strong>{content(sent.latest.receipt)}</>}
    </div>}
  </details>;
}

export function TaskSources({snapshot,row}:Scope){
  const {toast}=useWorkdeck();
  const unit=row.workItemId?snapshot.orchestrations?.[row.taskId]?.items[row.workItemId]:snapshot.tasks[row.taskId];
  const inputs=(unit?.inputs??[]).filter(input=>!input.autoReviewCheckpointId);
  const files=[...new Map([...(unit?.attachments??[]),...inputs.flatMap(i=>i.attachments??[])].map(f=>[f.id,f])).values()];
  const [open,setOpen]=useState(false);
  if(!inputs.length && !files.length)return null;
  return <details className="qm-ctx-inputs" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>任务来源　{[inputs.length && inputs.length+' 条输入',files.length && files.length+' 份附件'].filter(Boolean).join(' · ')}</summary>
    {open && <>
      {files.map(file=><button type="button" key={file.id} className="qm-ctx-file" title={file.name} onClick={()=>
        void downloadOutputFile(snapshot.project.id,file).catch(error=>toast(error.message,'error'))}>
        <Icon name="attachment" size={15}/><span>{file.name}</span><small>{fileSize(file.size)}</small></button>)}
      {[...inputs].reverse().map(entry=><div className="qm-ctx-point" key={entry.id}>
        <small>{entry.noteSource?.todoId?'笔记待办':entry.noteSource?'帮你记':'任务补充'} · {new Date(entry.at).toLocaleString('zh-CN')}</small>
        <ProgressBody text={entry.text}/>
      </div>)}
    </>}
  </details>;
}

export function ProjectDispatchPreview({snapshot,row}:Scope){
  const [open,setOpen]=useState(false);
  // Build only while open. Rendering a preview must never create a context,
  // reserve a run, or mark the displayed facts as sent.
  const packet=useMemo(()=>open?projectDispatchRecords(snapshot,row.key):undefined,[open,snapshot,row.key]);
  if(row.archived || row.status==='cancelled' || snapshot.tasks[row.taskId]?.manualClosure)return null;
  return <details className="qm-ctx-dispatch" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>下次派发的项目记忆</summary>
    {packet && <PreviewContent packet={packet}/>}
  </details>;
}

function PreviewContent({packet}:{packet:ReturnType<typeof projectDispatchRecords>}){
  const {ledger,blackboard}=packet;
  const selected=ledger.tasks.filter(item=>'scope' in item && item.scope==='task');
  const rules=blackboard.confirmedDecisions;
  const current=blackboard.focus?.key;
  const active=selected.find(row=>row.key===current);
  const progress=active && 'progress' in active ? active.progress?.[0] : undefined;
  const reply=active && 'publicReply' in active ? active.publicReply : undefined;
  const accepted=ledger.artifacts.filter(item=>item.authority==='accepted');
  const files=ledger.files.filter(f=>f.evidence==='registered-attachment');
  const doc=useMemo(()=>renderProjectRelayMemory(packet),[packet]);
  const memory=useMemo(()=>dispatchMemory(packet),[packet]);
  return <div className="qm-ctx-read">
    <small>按当前版本预览，实际内容以派发时为准。</small>
    <dl>
      <dt>项目目标</dt><dd>{ledger.project.goal || '尚未填写'}</dd>
      {!!ledger.projectSpec && <><dt>项目规范</dt><dd>{ledger.projectSpec.title} · v{ledger.projectSpec.version}</dd></>}
      {!!rules.length && <><dt>生效条件</dt><dd>{rules.map(rule=><p key={rule.id}>{rule.text}</p>)}</dd></>}
      {!!ledger.dimensions.length && <><dt>已核对字段</dt><dd>{ledger.dimensions.map(d=>
        <div key={d.id}><small>{d.inputId?'输入':d.key?'任务':'项目'} · v{d.revision}</small>
          {Object.entries(d.values).map(([field,value])=><p key={field}>{fieldNames.get(field)??field}　{value}</p>)}
          {d.metrics.map(m=><p key={m.name}>{m.name}　目标 {m.target}{m.unit}{m.actual && ' · 实测 '+m.actual+m.unit}</p>)}</div>)}</dd></>}
      {!!ledger.transfers.length && <><dt>上游交接</dt><dd>{ledger.transfers.length} 条有效交接</dd></>}
      <dt>任务范围</dt><dd>{selected.map(item=><p key={item.key}>{item.key===current?'本次 · ':''}{item.title} · v{item.specRevision}</p>)}</dd>
      {memory&&<MemoryRows memory={memory} preview/>}
      {active && <><dt>当前状态</dt><dd>{workStateNames[active.state]??active.state}</dd></>}
      {progress && <><dt>最近进展</dt><dd>{memoryExcerpt(progress.text)}</dd></>}
      {reply && <><dt>公开回复</dt><dd>{reply.excerpt}</dd></>}
      {!!ledger.annotations.length && <><dt>交接批注</dt><dd>{ledger.annotations.map(row=><p key={row.id}>{row.text}</p>)}</dd></>}
      {!!files.length && <><dt>附件索引</dt><dd>{files.map(file=><p key={file.id}>{file.name}</p>)}</dd></>}
      {!!accepted.length && <><dt>已验收</dt><dd>{accepted.map(item=><p key={item.id}>{item.title}</p>)}</dd></>}
    </dl>
    <small>交接版本　{hashText(doc).slice(0,12)}</small>
  </div>;
}
