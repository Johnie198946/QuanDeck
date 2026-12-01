import { reviewDrafts } from './reviewDrafts';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import { MonitorReviewDecisions, MonitorReviewHistory } from './MonitorReviewDecisions';
import { AcceptedResultNextStep } from './AcceptedResultNextStep';
import { downloadOutputFile } from '../../src/data/outputFiles';
import { automaticReceiptRepair } from '../../src/data/automaticReceiptRepair';
import { taskDependencyReady, taskKey } from '../../src/data/collaboration';
import { deliveryReview } from '../../src/data/deliveryReview';
import type { ProductAttention } from '../../src/data/productAttention';
import type { Snapshot } from '../../src/data/types';
import type { RuntimeAttachmentPreview } from '../../src/integration/desktop';
import { BlockedTaskMaterials } from '../../src/components/deck/BlockedTaskMaterials';
import { reviewWaitPresentation } from '../../src/data/reviewWaitPresentation';
import { redactRuntimeText } from '../../src/data/runtimePresentation';
import { MonitorReviewDocument } from './MonitorReviewDocument';
import { loadReviewFile } from './monitorFile';
import { ReviewResultLinks } from './ReviewResultLinks';
import { markKey, readMarks, reviewMarkNote, type Anchor, type ReviewMark, type ReviewTarget } from './monitorAnnotations';
import './monitor-review.css';

function Dialog({title,caption,close,large,children}:{title:string;caption:string;close:()=>void;large?:boolean;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{const el=ref.current,prev=document.activeElement;if(el&&!el.open)el.showModal();return()=>{el?.close();if(prev instanceof HTMLElement&&prev.isConnected)prev.focus({preventScroll:true});};},[]);
  return createPortal(<dialog ref={ref} className={'qmr-dialog'+(large?' qmr-large':'')} aria-label={title} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{
    if(e.target!==ref.current)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}}>
    <header className="qmr-heading"><div><h2>{title}<span>{caption}</span></h2></div><button autoFocus type="button" aria-label="关闭弹窗" onClick={close}><Icon name="close" size={18}/></button></header>{children}</dialog>,document.body);
}
type ReviewPosition = {asset?:string; page?:number; mode?:'layout'|'text'; current?:string; draft?:Anchor; text?:string; editing?:{id:string;text:string}};

export function MonitorReviewDialog({s,target,close,openSource,openRelated,sourceError}:{s:Snapshot;target:ReviewTarget;close:()=>void;openSource?:()=>void;openRelated?:(projectId:string,taskId:string)=>void;sourceError?:string}){
  const {row}=target,key=markKey(target),ledger=s.collaboration;
  const art=ledger?.artifacts.find(x=>x.id===target.artifact&&x.key===target.scope&&x.hash===target.hash);
  const stored=target.output?s.outputs?.[target.output]:undefined;
  const output=stored?.taskId===row.taskId&&(stored?.workItemId??'')===(row.itemId??'')&&(!target.updated||stored?.updatedAt===target.updated)?stored:undefined;
  const product=art??(!target.artifact?output:undefined);
  const files=art?.attachments??(!target.artifact?output?.attachments:undefined)??[];
  const present=target.artifact?!!art:!!output;
  const [restored]=useState<ReviewPosition>(()=>{try{return JSON.parse(reviewDrafts.getItem(key+'.position')??'{}')??{};}catch{return {}; }});
  const initialAsset=product?.body ? '' : files[0]?.id??'';
  const restoredAsset=restored.asset;
  const [asset,setAsset]=useState(()=>restoredAsset!==undefined && (restoredAsset==='' && product?.body || files.some(f=>f.id===restoredAsset)) ? restoredAsset : initialAsset);
  const lastAttachment=useRef(asset || files[0]?.id || '');
  const [page,setPage]=useState(restored.page??0),[mode,setMode]=useState<'layout'|'text'>(restored.mode??'layout');
  const [marks,setMarks]=useState<ReviewMark[]>(()=>{try{return readMarks(key);}catch{return [];}});
  const [excluded,setExcluded]=useState<Set<string>>(()=>{try{const list:unknown=JSON.parse(reviewDrafts.getItem(key+'.excluded')??'[]');
    return new Set(Array.isArray(list)?list.filter((id):id is string=>typeof id==='string'):[]);}catch{return new Set();}});
  const [editingMark,setEditingMark]=useState<{id:string;text:string}|undefined>(restored.editing);
  const [draft,setDraft]=useState<Anchor|undefined>(restored.draft),[text,setText]=useState(restored.text??''),[current,setCurrent]=useState(restored.current??''),[error,setError]=useState('');
  const committed=useRef(false);
  useLayoutEffect(()=>{
    if(committed.current)return;
    try {reviewDrafts.setItem(key+'.position',JSON.stringify({asset,page,mode,draft,text,current,editing:editingMark}));}
    catch {setError('设备存储空间不足，批注草稿未能保存。');}
  },[key,asset,page,mode,draft,text,current,editingMark]);
  function clearSubmittedDraft() {
    committed.current=true;
    try {for (const field of ['', '.position', '.excluded'])reviewDrafts.removeItem(key+field);}
    catch {setError('验收已记录，本机草稿未能清理。');}
    setExcluded(new Set());setMarks([]);setDraft(undefined);setText('');setEditingMark(undefined);
  }
  const [loaded,setLoaded]=useState<{id:string;data?:RuntimeAttachmentPreview;error?:string}>();
  const [attempt,setAttempt]=useState(0);
  const file=files.find(f=>f.id===asset);
  const body=product?.body??'',reader=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{if(!file)return;let alive=true;setLoaded(undefined);
    void loadReviewFile(s.project.id,target.output,file,target.artifact && target.hash ? {kind:'review',artifactId:target.artifact,scope:target.scope,hash:target.hash} : undefined).then(data=>{if(alive)setLoaded({id:file.id,data});}).catch(e=>{if(alive)setLoaded({id:file.id,error:e instanceof Error?e.message:'附件无法读取。'});});return()=>{alive=false;};
  },[s.project.id,target.output,target.artifact,target.scope,target.hash,file?.id,file?.type,file?.name,file?.size,file?.sha256,attempt]);
  useEffect(()=>{if(!current)return;const m=marks.find(v=>v.id===current);const part=m?.anchor.part;
    const el=part&&reader.current?.querySelector<HTMLElement>('[data-part="'+CSS.escape(part)+'"]');
    if(el)el.scrollIntoView({block:'nearest',inline:'nearest'});},[current,page,loaded,mode,marks]);
  function openMark(m:ReviewMark){if(!text.trim())setDraft(undefined);setAsset(m.anchor.file);setPage(m.anchor.page);setCurrent(m.id);if(m.anchor.segments)setMode('text');}
  function changeFile(id:string){if(id)lastAttachment.current=id;setAsset(id);setPage(0);setMode('layout');setCurrent('');}
  function includeMark(id:string,include:boolean){
    const next=new Set(excluded);
    if(include)next.delete(id);else next.add(id);
    setExcluded(next);
    try{reviewDrafts.setItem(key+'.excluded',JSON.stringify([...next]));}catch{setError('本次选择已应用，但本次选择未能保存到设备。');}
  }
  function saveEditedMark(){
    if(!editingMark?.text.trim()||!canAnnotate)return;
    try{const list=readMarks(key);if(!list.some(m=>m.id===editingMark.id))throw Error('找不到这条批注。');
      const next=list.map(m=>m.id===editingMark.id?{...m,text:editingMark.text.trim()}:m);
      reviewDrafts.setItem(key,JSON.stringify(next));setMarks(next);setEditingMark(undefined);setError('');
    }catch{setError('批注修改未能保存，请保留输入并重试。');}
  }
  function save(){
    if(!draft||!text.trim()||!canAnnotate)return;
    try{const next=[...readMarks(key),{id:crypto.randomUUID(),at:new Date().toISOString(),text:text.trim(),anchor:draft}];
      reviewDrafts.setItem(key,JSON.stringify(next));setMarks(next);setCurrent(next[next.length-1].id);setDraft(undefined);setText('');setError('');
    }catch{setError('批注未能保存，请保留输入并重试。');}
  }
  const data:RuntimeAttachmentPreview|undefined=file?loaded?.id===asset?loaded.data:undefined:body?{kind:'text',text:body,name:'正文内容',path:'',size:body.length}:undefined;
  const prior=ledger?.reviews.find(x=>x.key===target.scope&&x.submissionId===target.submission);
  const reviewState=art&&deliveryReview(s,art.id);
  const fresh=reviewState?.reviewable;
  const canAnnotate = present && (art ? !!fresh : !prior);
  return <Dialog title="验收成果" caption={s.project.name+' / '+row.title} large close={close}>
    <div className="qmr-workspace"><section className="qmr-document" aria-label="交付预览">
      {present&&<div className="qmr-files">
        <div className="qmr-content-tabs" role="group" aria-label="验收内容">
          <button type="button" aria-pressed={!asset} onClick={()=>changeFile('')}>正文内容</button>
          <button type="button" aria-pressed={!!asset} disabled={!files.length} onClick={()=>changeFile(files.find(item=>item.id===lastAttachment.current)?.id??files[0]?.id??'')}>附件预览</button>
        </div>
        {file&&files.length>1&&<select aria-label="选择附件" value={asset} onChange={e=>changeFile(e.target.value)}>
          {files.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select>}
        {reviewState&&!reviewState.current&&<small>历史版本</small>}
        {prior&&<small>{prior.verdict==='accepted'?'已验收':'已退回修改'}</small>}
        {canAnnotate&&draft&&<button onClick={()=>{input.current?.scrollIntoView({block:'nearest'});input.current?.focus({preventScroll:true});}}>写批注</button>}
        {file&&<button onClick={()=>void downloadOutputFile(s.project.id,file).catch(e=>setError(e.message))}>下载原文件</button>}</div>}
      <div className="qmr-document-view" ref={reader}>{!file && <ReviewResultLinks links={product?.links} body={body}/>}{!present?<div className="qmr-placeholder"><Icon name="box" size={28}/><strong>{target.artifact?'此版本已不可用':'尚无可验收的交付'}</strong><p>可以打开原任务核对提交记录。</p></div>
        :file&&loaded?.id===asset&&loaded.error?<div className="qmr-placeholder"><Icon name="attachment" size={22}/><strong>{file.name}</strong><p role="status">{loaded.error}</p><button type="button" onClick={()=>setAttempt(x=>x+1)}>重新读取</button></div>
        :data?<MonitorReviewDocument key={asset} data={data} file={asset} markdown={!file} page={page} onPage={setPage} mode={mode} onMode={setMode}
          marks={marks} canAnnotate={canAnnotate} draft={canAnnotate?draft:undefined} current={current} onPick={id=>{const m=marks.find(x=>x.id===id);if(m)openMark(m);}}
          onDraft={a=>{if(draft&&text.trim())return;setDraft(a);setCurrent('');}}/>
        :<p className="qmr-placeholder" role="status">{file?'正在读取附件…':'没有交付正文。'}</p>}</div>
    </section><aside className="qmr-comments" aria-label="批注"><h3>批注 <small>{marks.length}</small></h3>
      <ol>{marks.map((m,i)=><li key={m.id}><button type="button" aria-current={current===m.id||undefined} onClick={()=>openMark(m)}>
        <small>{i+1} · {m.anchor.name} · {m.anchor.label}</small>{m.anchor.quote&&<q>{m.anchor.quote}</q>}<span>{m.text}</span></button>
        {canAnnotate&&art&&<label className="qmr-include-mark"><input type="checkbox" checked={!excluded.has(m.id)}
          aria-label={'随本次提交第 '+(i+1)+' 条批注'} onChange={event=>includeMark(m.id,event.target.checked)}/>随本次提交</label>}</li>)}</ol>
      {canAnnotate&&!editingMark&&current&&marks.some(m=>m.id===current)&&<button type="button" className="qmr-edit-mark"
        onClick={()=>{const mark=marks.find(m=>m.id===current);if(mark)setEditingMark({id:mark.id,text:mark.text});}}>编辑此条批注</button>}
      {canAnnotate&&editingMark&&<form onSubmit={e=>{e.preventDefault();saveEditedMark();}}><label>编辑批注内容<textarea maxLength={1500}
        value={editingMark.text} onChange={e=>setEditingMark({...editingMark,text:e.target.value})}/></label>
        <div className="qmr-actions"><button type="button" onClick={()=>setEditingMark(undefined)}>取消编辑</button><button disabled={!editingMark.text.trim()}>保存修改</button></div></form>}
      {!marks.length&&(!draft||!canAnnotate)&&<p className="qmr-hint">{canAnnotate?'选择文字或图片中的位置，即可写批注。':'暂无批注。'}</p>}
      {canAnnotate&&draft&&<form onSubmit={e=>{e.preventDefault();save();}}><div><small>{draft.name} · {draft.label}</small>{draft.quote&&<q>{draft.quote}</q>}</div>
        <label>批注内容<textarea ref={input} value={text} maxLength={1500} onChange={e=>setText(e.target.value)}/></label><div className="qmr-actions">
        <button type="button" onClick={()=>{setDraft(undefined);setText('');}}>取消</button><button className="qmr-primary" disabled={!text.trim()}>保存批注</button></div></form>}
      <MonitorReviewHistory snapshot={s} taskKey={target.scope} artifactId={target.artifact}/>
    </aside></div>{error&&<p role="alert" className="qmr-error">{error}</p>}
    {sourceError&&<p role="alert" className="qmr-error">{sourceError}</p>}
    <footer className="qmr-decision">{row.taskId&&openSource&&<button type="button" className="qmr-source" onClick={openSource}>打开原任务<Icon name="arrow-right" size={13}/></button>}
      {art&&<MonitorReviewDecisions key={art.id} snapshot={s} artifactId={art.id} marks={reviewMarkNote(marks,excluded)} onSubmitted={clearSubmittedDraft}/>}
      {reviewState?.accepted&&reviewState.current&&reviewState.fresh&&<AcceptedResultNextStep s={s} target={target} onOpenTask={openRelated}/>}
      {!fresh&&!prior&&<p role="status">{!art?'尚无可提交验收决定的候选版本。':reviewState?.reason}</p>}</footer>
  </Dialog>;
}

type BlockProps={s:Snapshot;row:ProductAttention;close:()=>void;openTask:(task:string,item?:string)=>void;openSession:(id:string)=>void;sourceError?:string};
export function MonitorReasonDialog({s,row,close,openTask,openSession,sourceError}:BlockProps){
  const t=s.collaboration?.tasks[taskKey(row.taskId??'',row.itemId)];
  const sub=s.collaboration?.submissions.find(x=>x.key===t?.key&&x.id===t.latestSubmissionId);
  const review=sub && s.collaboration?.reviews.find(x=>x.submissionId===sub.id&&x.verdict==='needs_changes');
  const sessionId=row.blockedSessionId??row.partialSessionId??row.entry?.sessionId,session=sessionId?s.sessions[sessionId]:undefined;
  const repair=automaticReceiptRepair(s,sub?.artifactId),wait=session&&reviewWaitPresentation(s,session);
  const reasons=Array.from(new Set([session?.runtime?.submissionIssue?.message,t?.blockReason,
    repair?.state==='needs_help'?repair.reason:undefined,wait?.needsHelp?wait.detail:undefined,row.entry?.detail].map(v=>v&&redactRuntimeText(v).trim()).filter((v):v is string=>!!v)));
  const deps=t?.dependencies.map(k=>s.collaboration?.tasks[k]).filter(x=>x&&!taskDependencyReady(s,t.key,x.key))??[];
  return <Dialog title="查看原因" caption={s.project.name+' / '+row.title} close={close}><div className="qmr-reason">
    <h3>{row.title}</h3><p className="qmr-status">{row.label}</p><h4>受阻原因</h4>
    {reasons.length?reasons.map(reason=><p key={reason}>{reason}</p>):<p>{row.detail}{!review&&' 目前没有更具体的原因记录。'}</p>}
    {t&&<MonitorReviewHistory snapshot={s} taskKey={t.key}/>}
    {deps.length>0&&<section><h4>前置任务</h4>{deps.map(dep=>dep&&<button key={dep.key} type="button" onClick={()=>openTask(dep.taskId,dep.workItemId)}>{dep.title}<Icon name="arrow-right" size={13}/></button>)}</section>}
    {!!sub?.unresolved.length&&<section><h4>待解决</h4><ul>{sub.unresolved.map((v,i)=><li key={i}>{v}</li>)}</ul></section>}
    {!!sub?.nextSteps.length&&<section><h4>下一步</h4><ul>{sub.nextSteps.map((v,i)=><li key={i}>{v}</li>)}</ul></section>}
    {row.blockedSessionId&&session?.runtime?.runId&&<BlockedTaskMaterials snapshot={s} session={session}/>}
  </div>{sourceError&&<p role="alert" className="qmr-error">{sourceError}</p>}<footer className="qmr-actions qmr-reason-actions">{session&&<button onClick={()=>openSession(session.id)}>查看执行记录</button>}
    {row.taskId&&<button className="qmr-primary" onClick={()=>openTask(row.taskId!,row.itemId)}>打开原任务</button>}</footer></Dialog>;
}
