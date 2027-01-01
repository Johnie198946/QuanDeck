import { submissionRequirements, savedRequirementsText } from '../../src/data/projections/taskRequirements';
import { LoadingState } from '../../src/components/ui/LoadingState';
import {plainDeliveryIssue} from '../../src/data/publicResearch';
import { AnnotationTray, HtmlAnnotationContext } from '../../src/components/runtime/HtmlAnnotationContext';
import type { HtmlAnnotation } from '../../src/components/runtime/htmlAnnotation';
import { reviewDrafts } from './reviewDrafts';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ReviewDialogFrame } from './ReviewDialogFrame';
import { Icon } from '../../src/components/ui/Icon';
import { MonitorReviewDecisions, MonitorReviewHistory } from './MonitorReviewDecisions';
import { ReviewEvidenceDetails } from '../../src/components/results/ReviewEvidence';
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
import './review-reader.css';


type ReviewPosition = {asset?:string; page?:number; mode?:'layout'|'text'; current?:string; draft?:Anchor; text?:string; editing?:{id:string;text:string}};

export function MonitorReviewDialog({s,target,close,openSource,openRelated,sourceError,inline}:{s:Snapshot;target:ReviewTarget;close:()=>void;openSource?:()=>void;openRelated?:(projectId:string,taskId:string)=>void;sourceError?:string;inline?:boolean}){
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
  const [candidate,setCandidate]=useState<Anchor>();
  const [showMarks,setShowMarks]=useState(false);
  const markPanel=useRef<HTMLDivElement>(null);
  const [acceptanceHost,setAcceptanceHost]=useState<HTMLDivElement|null>(null);
  const [infoHost,setInfoHost]=useState<HTMLDivElement|null>(null);
  const layer=useRef<HTMLDivElement>(null), popover=useRef<HTMLDivElement>(null);
  const root=useRef<HTMLDivElement>(null), chat=useRef<HTMLDivElement>(null);
  const [readingScroll, setReadingScroll] = useState(false);
  const scrollIdle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(scrollIdle.current), []);
  function onReaderScroll() {
    setReadingScroll(true);
    clearTimeout(scrollIdle.current);
    scrollIdle.current = setTimeout(() => setReadingScroll(false), 1000);
  }

  useLayoutEffect(()=>{
    const box=chat.current, view=root.current;
    if(!box||!view)return;
    const size=()=>view.style.setProperty('--review-chat-height',box.offsetHeight+'px');
    const observer=new ResizeObserver(size);observer.observe(box);size();
    return ()=>observer.disconnect();
  },[]);

  useLayoutEffect(()=>{
    try {reviewDrafts.setItem(key+'.position',JSON.stringify({asset,page,mode,draft,text,current,editing:editingMark}));}
    catch {setError('设备存储空间不足，批注草稿未能保存。');}
  },[key,asset,page,mode,draft,text,current,editingMark]);
  function clearSubmittedDraft() {
    // Keep submitted pins attached to this exact version; only new annotations travel in a later reply.
    const sent=new Set(marks.filter(mark=>!excluded.has(mark.id)).map(mark=>mark.id));
    try {
      const next=readMarks(key).map(mark=>sent.has(mark.id)?{...mark,submitted:true}:mark);
      reviewDrafts.setItem(key,JSON.stringify(next));setMarks(next);
      reviewDrafts.removeItem(key+'.position');
    } catch {setError('验收已记录，本机批注状态未能保存。');}
    markPanel.current?.hidePopover();setCandidate(undefined);setDraft(undefined);setText('');setEditingMark(undefined);setCurrent('');
  }
  const [loaded,setLoaded]=useState<{id:string;data?:RuntimeAttachmentPreview;error?:string}>();
  const [attempt,setAttempt]=useState(0);
  const file=files.find(f=>f.id===asset);
  const body=product?.body??'',reader=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{if(!file)return;let alive=true;setLoaded(undefined);
    void loadReviewFile(s.project.id,target.output,file,target.artifact && target.hash ? {kind:'review',artifactId:target.artifact,scope:target.scope,hash:target.hash} : undefined).then(data=>{if(alive)setLoaded({id:file.id,data});}).catch(e=>{if(alive)setLoaded({id:file.id,error:e instanceof Error?e.message:'附件无法读取。'});});return()=>{alive=false;};
  },[s.project.id,target.output,target.artifact,target.scope,target.hash,file?.id,file?.type,file?.name,file?.size,file?.sha256,attempt]);
  useEffect(()=>{
    if(!current || !showMarks)return;
    const pin=reader.current?.querySelector('[data-review-anchor="'+CSS.escape(current)+'"]');
    pin?.scrollIntoView({block:'nearest',inline:'nearest'});
  },[current,showMarks,page,loaded,mode]);
  const unfinishedMark = !!(draft && text.trim());
  const openMark = useCallback((m:ReviewMark)=>{
    if(unfinishedMark){input.current?.focus();return;}
    setDraft(undefined);setCandidate(undefined);markPanel.current?.showPopover();setAsset(m.anchor.file);
    setPage(m.anchor.page);setCurrent(m.id);if(m.anchor.html)setMode('layout');else if(m.anchor.segments)setMode('text');
  },[unfinishedMark]);
  const pickMark = useCallback((id:string)=>{
    const selected=marks.find(m=>m.id===id);
    if(selected)openMark(selected);
  },[marks,openMark]);
  const proposeMark=useCallback((anchor:Anchor)=>{
    if(unfinishedMark){input.current?.focus();return;}
    setDraft(undefined);setCandidate(anchor);setCurrent('');markPanel.current?.hidePopover();
  },[unfinishedMark]);
  const pageChanged=useCallback((value:number)=>{setPage(value);setCandidate(undefined);},[]);
  const modeChanged=useCallback((value:'text'|'layout')=>{setMode(value);setCandidate(undefined);},[]);
  function changeFile(id:string){setCandidate(undefined);if(id)lastAttachment.current=id;setAsset(id);setPage(0);setMode('layout');setCurrent('');}
  function includeMark(id:string,include:boolean){
    const next=new Set(excluded);
    if(include)next.delete(id);else next.add(id);
    setExcluded(next);
    try{reviewDrafts.setItem(key+'.excluded',JSON.stringify([...next]));}catch{setError('本次选择已应用，但本次选择未能保存到设备。');}
  }
  function saveEditedMark(){
    if(!editingMark?.text.trim()||!canAnnotate)return;
    try{const list=readMarks(key);if(!list.some(m=>m.id===editingMark.id && !m.submitted))throw Error('找不到这条批注。');
      const next=list.map(m=>m.id===editingMark.id?{...m,text:editingMark.text.trim()}:m);
      reviewDrafts.setItem(key,JSON.stringify(next));setMarks(next);setEditingMark(undefined);setError('');
    }catch{setError('批注修改未能保存，请保留输入并重试。');}
  }
  function saveMark(anchor:Anchor,comment:string,id:string){
    if (!canAnnotate) return;
    try{const next=[...readMarks(key),{id,at:new Date().toISOString(),text:comment,anchor}];
      reviewDrafts.setItem(key,JSON.stringify(next));setMarks(next);setCurrent(next[next.length-1].id);markPanel.current?.hidePopover();setDraft(undefined);setText('');setError('');
    }catch{setError('批注未能保存，请保留输入并重试。');}
  }
  function save(){
    if (draft && text.trim()) saveMark(draft,text.trim(),crypto.randomUUID());
  }
  function addHtmlMark(mark:HtmlAnnotation){
    if (!file) return;
    saveMark({file:asset,name:file.name,page,part:'html-layout',label:mark.section || '网页选段',
      quote:mark.quote,html:mark},mark.comment,mark.id);
  }
  const bodyPreview=useMemo<RuntimeAttachmentPreview|undefined>(()=>body?{kind:'text',text:body,name:'正文内容',path:'',size:body.length}:undefined,[body]);
  const data=file?(loaded?.id===asset?loaded.data:undefined):bodyPreview;
  const prior=ledger?.reviews.find(x=>x.key===target.scope&&x.submissionId===target.submission);
  const reviewState=art&&deliveryReview(s,art.id);
  const fresh=reviewState?.reviewable;
  // History is reviewed against the requirements that were attached to that
  // submission, even after the task or a subsequent version has changed.
  const submission=ledger?.submissions.find(item=>item.key===target.scope&&item.artifactId===art?.id);
  const sent=savedRequirementsText(submissionRequirements(s,submission));
  const requirements=submission&&ledger?.specs.find(item=>item.key===target.scope&&item.revision===submission.specRevision);
  const canAnnotate = present && (art ? !!fresh || !!(reviewState?.current && reviewState.accepted) : !prior);
  const activeAnchor = canAnnotate && (draft ?? candidate);
  const showPopover = !!activeAnchor && activeAnchor.file===asset && activeAnchor.page===page;
  useLayoutEffect(()=>{
    const pane=reader.current, host=layer.current, bubble=popover.current;
    if(!showPopover || !pane || !host || !bubble)return;
    function place(){
      if(!pane||!host||!bubble)return;
      const marker=host.querySelector<HTMLElement>('[data-review-anchor="draft"]');
      if(!marker){bubble.hidden=true;return;}
      bubble.hidden=false;
      const base=host.getBoundingClientRect(), point=marker.getBoundingClientRect(), frame=pane.getBoundingClientRect();
      const left=Math.max(3,Math.min(host.clientWidth-bubble.offsetWidth-3,point.left-base.left-bubble.offsetWidth/2));
      const above=point.top-frame.top>bubble.offsetHeight+12;
      bubble.style.left=left+'px';
      bubble.style.top=Math.max(0,(above?point.top-base.top-bubble.offsetHeight-9:point.bottom-base.top+9))+'px';
    }
    place();
    const observer=new ResizeObserver(place);
    observer.observe(pane);observer.observe(host);observer.observe(bubble);
    return ()=>observer.disconnect();
  },[showPopover,activeAnchor,asset,page,mode,loaded]);
  useLayoutEffect(()=>{if(draft && showPopover)input.current?.focus({preventScroll:true});},[draft,showPopover]);
  useEffect(()=>{
    if(!candidate || draft)return;
    function dismiss(event:Event){
      if(event.type==='keydown' && (event as KeyboardEvent).key!=='Escape')return;
      if(event.type==='pointerdown' && popover.current?.contains(event.target as Node))return;
      if(event.type==='keydown'){event.preventDefault();event.stopPropagation();}
      setCandidate(undefined);
    }
    document.addEventListener('pointerdown',dismiss,true);document.addEventListener('keydown',dismiss,true);
    return ()=>{document.removeEventListener('pointerdown',dismiss,true);document.removeEventListener('keydown',dismiss,true);};
  },[candidate,draft]);
  const dismissEditor=()=>{setDraft(undefined);setCandidate(undefined);setText('');};
  const review = <div className="qmr-reader" ref={root}>
    <section className="qmr-document" aria-label="交付预览">
      {present&&<div className="qmr-files">
        <div className="qmr-content-tabs" role="group" aria-label="验收内容">
          <button type="button" aria-pressed={!asset} onClick={()=>changeFile('')}>正文内容</button>
          <button type="button" aria-pressed={!!asset} disabled={!files.length} onClick={()=>changeFile(files.find(item=>item.id===lastAttachment.current)?.id??files[0]?.id??'')}>附件预览</button>
        </div>
        {file&&files.length>1&&<select aria-label="选择附件" value={asset} onChange={e=>changeFile(e.target.value)}>
          {files.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select>}
        {art&&<small className="qmr-version">v{art.version}</small>}
        {reviewState&&!reviewState.current&&<small>历史版本</small>}
        {prior&&<small>{prior.verdict==='accepted'?'已验收':'已退回修改'}</small>}
        {prior&&openSource&&reviewState&&!reviewState.task.archived&&s.tasks[reviewState.task.taskId]&&!s.deletedTasks?.[reviewState.task.taskId]&&
          <button type="button" onClick={openSource}>查看原任务</button>}
        {file&&<button onClick={()=>void downloadOutputFile(s.project.id,file).catch(e=>setError(e.message))}>下载原文件</button>}
        <div ref={setAcceptanceHost} className="qmr-preview-actions"/>
      </div>}
      {requirements&&(requirements.criteria.length||sent)?<details className="qmr-requirements" key={submission!.id}>
        <summary>交付标准{requirements.criteria.length?' · '+requirements.criteria.length+' 项':''}</summary>
        {sent&&<p className="whitespace-pre-wrap">派发时的要求{'\n'}{sent}</p>}
        <ol>{requirements.criteria.map((text,index)=><li key={index}>{text}</li>)}</ol>
      </details>:null}
      <div className="qmr-document-view" ref={reader} onScroll={onReaderScroll}><div className="qmr-reader-layer" ref={layer}>
        {!file && <ReviewResultLinks links={product?.links} body={body}/>}
        {!present?<div className="qmr-placeholder"><Icon name="box" size={28}/><strong>{target.artifact?'此版本已不可用':'尚无可验收的交付'}</strong>
          {openSource&&<button onClick={openSource}>查看原任务</button>}</div>
        :file&&loaded?.id===asset&&loaded.error?<div className="qmr-placeholder"><Icon name="attachment" size={22}/><strong>{file.name}</strong><p role="status">{loaded.error}</p><button type="button" onClick={()=>setAttempt(x=>x+1)}>重新读取</button></div>
        :data?<HtmlAnnotationContext.Provider value={data.kind==='html' ? {
          marks:marks.flatMap(mark=>mark.anchor.file===asset && mark.anchor.html ? [mark.anchor.html] : []),
          add:addHtmlMark,remove:id=>includeMark(id,false),readOnly:!canAnnotate,
        } : undefined}><MonitorReviewDocument key={asset} data={data} file={asset} markdown={!file} page={page} onPage={pageChanged} mode={mode} onMode={modeChanged}
          marks={marks} canAnnotate={canAnnotate} draft={activeAnchor||undefined} selecting={!!candidate && !draft} current={current}
          onPick={pickMark} onDraft={proposeMark}/></HtmlAnnotationContext.Provider>
        :file ? <LoadingState>正在读取附件</LoadingState> : <p className="qmr-placeholder" role="status">没有交付正文。</p>}
        {showPopover&&<div ref={popover} className="qmr-inline-comment"
            onKeyDown={event=>{if(event.key==='Escape' && !event.nativeEvent.isComposing){event.stopPropagation();event.preventDefault();dismissEditor();}}}>
          {draft?<form onSubmit={event=>{event.preventDefault();save();}}>
            <textarea ref={input} aria-label="批注内容" rows={1} maxLength={1500} placeholder="添加注释…" value={text} onChange={event=>setText(event.target.value)}
              onKeyDown={event=>{if(event.key==='Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode!==229){event.preventDefault();if(!event.repeat)save();}}}/>
            <button type="button" aria-label="取消批注" title="取消批注" onClick={dismissEditor}><Icon name="close" size={14}/></button>
            <button className="qmr-send-icon" aria-label="保存批注" title="保存批注" disabled={!text.trim()}><Icon name="send" size={16}/></button>
          </form>:<button className="qmr-write-comment" onMouseDown={event=>event.preventDefault()} onClick={()=>{setDraft(candidate);setCandidate(undefined);window.getSelection()?.removeAllRanges();}}>
            <Icon name="message" size={15}/>写批注</button>}
        </div>}
        <div ref={setInfoHost}/>
        {art && requirements && reviewState && (reviewState.reviewable || reviewState.accepted) &&
          (!!art.criterionEvidence?.length || !!art.criterionReviewHash || art.version>1) &&
          <ReviewEvidenceDetails key={art.id} artifact={art} snapshot={s} criteria={requirements.criteria}
            history={reviewState.accepted} taskPanel sharedDocument/>}
        <MonitorReviewHistory snapshot={s} taskKey={target.scope} artifactId={target.artifact}/>
        {reviewState?.accepted&&reviewState.current&&reviewState.fresh&&<AcceptedResultNextStep s={s} target={target} onOpenTask={openRelated}/>}
        {!fresh&&!prior&&<p role="status">{!art?'尚无可提交验收决定的候选版本。':reviewState?.reason}</p>}
      </div></div>
    </section>
    {error&&<p role="alert" className="qmr-error">{error}</p>}
    {sourceError&&<p role="alert" className="qmr-error">{sourceError}</p>}
    <div className="qmr-floating-chat" ref={chat} data-reading-scroll={readingScroll || undefined}>
      {!!marks.length&&<AnnotationTray count={marks.length} panelRef={markPanel} onOpenChange={setShowMarks}>
        <section aria-label="批注" className="qmr-comments">
          <ol>{marks.map((m,i)=><li key={m.id}><button type="button" aria-current={current===m.id||undefined} onClick={()=>openMark(m)}>
            <small>{i+1} · {m.anchor.name} · {m.anchor.label}</small>{m.anchor.quote&&<q>{m.anchor.quote}</q>}<span>{m.text}</span></button>
            {m.submitted&&<small>已提交</small>}{canAnnotate&&art&&!m.submitted&&<label className="qmr-include-mark"><input type="checkbox" checked={!excluded.has(m.id)}
              aria-label={'随本次提交第 '+(i+1)+' 条批注'} onChange={event=>includeMark(m.id,event.target.checked)}/>随本次提交</label>}</li>)}</ol>
          {canAnnotate&&!editingMark&&current&&marks.some(m=>m.id===current&&!m.submitted)&&<button type="button" className="qmr-edit-mark"
            onClick={()=>{const mark=marks.find(m=>m.id===current);if(mark)setEditingMark({id:mark.id,text:mark.text});}}>编辑此条批注</button>}
          {canAnnotate&&editingMark&&<form onSubmit={event=>{event.preventDefault();saveEditedMark();}}><label>编辑批注内容<textarea maxLength={1500}
            value={editingMark.text} onChange={event=>setEditingMark({...editingMark,text:event.target.value})}/></label>
            <div className="qmr-actions"><button type="button" onClick={()=>setEditingMark(undefined)}>取消编辑</button><button disabled={!editingMark.text.trim()}>保存修改</button></div></form>}
        </section>
      </AnnotationTray>}
      {reviewState&&<MonitorReviewDecisions key={reviewState.artifact.id} snapshot={s} view={reviewState} acceptanceHost={acceptanceHost} infoHost={infoHost}
        marks={reviewMarkNote(marks,excluded)} onSubmitted={clearSubmittedDraft}/>}
    </div>
  </div>;
  if(inline) return <section className="qmr-inline" aria-label="验收成果">
    <h4>{product?.title || row.title}</h4>{review}
  </section>;
  return <ReviewDialogFrame title={fresh?'验收成果':'查看成果'} caption={[s.project.name,row.title,product?.title!==row.title&&product?.title].filter(Boolean).join(' / ')} large close={close}>{review}</ReviewDialogFrame>;
}

type BlockProps={s:Snapshot;row:ProductAttention;close:()=>void;openTask:(task:string,item?:string)=>void;openSession:(id:string)=>void;sourceError?:string};
export function MonitorReasonDialog({s,row,close,openTask,openSession,sourceError}:BlockProps){
  const t=s.collaboration?.tasks[taskKey(row.taskId??'',row.itemId)];
  const sub=s.collaboration?.submissions.find(x=>x.key===t?.key&&x.id===t.latestSubmissionId);
  const review=sub && s.collaboration?.reviews.find(x=>x.submissionId===sub.id&&x.verdict==='needs_changes');
  const sessionId=row.blockedSessionId??row.partialSessionId??row.entry?.sessionId,session=sessionId?s.sessions[sessionId]:undefined;
  const repair=automaticReceiptRepair(s,sub?.artifactId),wait=session&&reviewWaitPresentation(s,session);
  const reasons=Array.from(new Set([session?.runtime?.submissionIssue?.message,t?.blockReason,
    repair?.state==='needs_help'?repair.reason:undefined,wait?.needsHelp?wait.detail:undefined,row.entry?.detail].map(v=>v&&plainDeliveryIssue(redactRuntimeText(v)).trim()).filter((v):v is string=>!!v)));
  const deps=t?.dependencies.map(k=>s.collaboration?.tasks[k]).filter(x=>x&&!taskDependencyReady(s,t.key,x.key))??[];
  return <ReviewDialogFrame title="查看原因" caption={s.project.name+' / '+row.title} close={close}><div className="qmr-reason">
    <h3>{row.title}</h3><p className="qmr-status">{row.label}</p><h4>受阻原因</h4>
    {reasons.length?reasons.map(reason=><p key={reason}>{reason}</p>):<p>{plainDeliveryIssue(row.detail)}{!review&&' 目前没有更具体的原因记录。'}</p>}
    {t&&<MonitorReviewHistory snapshot={s} taskKey={t.key}/>}
    {deps.length>0&&<section><h4>前置任务</h4>{deps.map(dep=>dep&&<button key={dep.key} type="button" onClick={()=>openTask(dep.taskId,dep.workItemId)}>{dep.title}<Icon name="arrow-right" size={13}/></button>)}</section>}
    {!!sub?.unresolved.length&&<section><h4>这版还缺什么</h4><ul>{sub.unresolved.map((v,i)=><li key={i}>{plainDeliveryIssue(v)}</li>)}</ul></section>}
    {!!sub?.nextSteps.length&&<section><h4>下一步</h4><ul>{sub.nextSteps.map((v,i)=><li key={i}>{v}</li>)}</ul></section>}
    {row.blockedSessionId&&session?.runtime?.runId&&<BlockedTaskMaterials snapshot={s} session={session}/>}
  </div>{sourceError&&<p role="alert" className="qmr-error">{sourceError}</p>}<footer className="qmr-actions qmr-reason-actions">{session&&<button onClick={()=>openSession(session.id)}>查看执行记录</button>}
    {row.taskId&&<button className="qmr-primary" onClick={()=>openTask(row.taskId!,row.itemId)}>打开原任务</button>}</footer></ReviewDialogFrame>;
}
