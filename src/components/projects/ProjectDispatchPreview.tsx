import {useMemo,useState} from 'react';
import type {LedgerRow} from '../../data/collaboration';
import type {Snapshot} from '../../data/types';
import {projectDispatchRecords,renderProjectRelayMemory} from '../../data/projectRelayMemory';
import {memoryExcerpt,workStateNames} from '../../data/projectMemoryFacts';
import {hashText} from '../../data/contentHash';
import {downloadOutputFile,fileSize} from '../../data/outputFiles';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {Icon} from '../ui/Icon';
import {ProgressBody} from './ProgressBody';

type Scope={snapshot:Snapshot;row:LedgerRow};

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
  return <div className="qm-ctx-read">
    <small>按当前版本预览，实际内容以派发时为准。</small>
    <dl>
      <dt>项目目标</dt><dd>{ledger.project.goal || '尚未填写'}</dd>
      {!!ledger.projectSpec && <><dt>项目规范</dt><dd>{ledger.projectSpec.title} · v{ledger.projectSpec.version}</dd></>}
      {!!rules.length && <><dt>生效条件</dt><dd>{rules.map(rule=><p key={rule.id}>{rule.text}</p>)}</dd></>}
      {!!ledger.dimensions.length && <><dt>已核对字段</dt><dd>{ledger.dimensions.map(d=>
        <div key={d.id}><small>{d.inputId?'输入':d.key?'任务':'项目'} · v{d.revision}</small>
          {Object.entries(d.values).map(([field,value])=><p key={field}>{field}　{value}</p>)}
          {d.metrics.map(m=><p key={m.name}>{m.name}　目标 {m.target}{m.unit}{m.actual && ' · 实测 '+m.actual+m.unit}</p>)}</div>)}</dd></>}
      {!!ledger.outputLinks.length && <><dt>采用依据</dt><dd>已核对 {ledger.outputLinks.length} 份输出</dd></>}
      {!!ledger.transfers.length && <><dt>上游交接</dt><dd>{ledger.transfers.length} 条有效交接</dd></>}
      <dt>任务范围</dt><dd>{selected.map(item=><p key={item.key}>{item.key===current?'本次 · ':''}{item.title} · v{item.specRevision}</p>)}</dd>
      {active && <><dt>当前状态</dt><dd>{workStateNames[active.state]??active.state}</dd></>}
      {progress && <><dt>最近进展</dt><dd>{memoryExcerpt(progress.text)}</dd></>}
      {reply && <><dt>公开回复</dt><dd>{reply.excerpt}</dd></>}
      {!!ledger.annotations.length && <><dt>交接批注</dt><dd>{ledger.annotations.map(row=><p key={row.id}>{row.text}</p>)}</dd></>}
      {!!files.length && <><dt>附件索引</dt><dd>{files.map(file=><p key={file.id}>{file.name}</p>)}</dd></>}
      {!!accepted.length && <><dt>已验收</dt><dd>{accepted.map(item=><p key={item.id}>{item.title}</p>)}</dd></>}
    </dl>
    <details><summary>查看交接原文</summary><pre tabIndex={0}>{doc}</pre>
      <small>记忆校验值　{hashText(doc).slice(0,12)}</small></details>
  </div>;
}
