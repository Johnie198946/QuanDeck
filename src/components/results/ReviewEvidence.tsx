import { submissionRequirements, savedRequirementsText } from '../../data/projections/taskRequirements';
import { useCallback, useMemo, useState } from 'react';
import type { CollaborationArtifact } from '../../data/collaboration';
import { assessCriterionEvidence } from '../../data/evidencePreflight';
import { markdownFileReferences, projectFilePath } from '../../data/projectFilePath';
import { resultExcerpt } from '../../data/resultExcerpt';
import { downloadOutputFile } from '../../data/outputFiles';
import type { OutputAttachment, Snapshot } from '../../data/types';
import type { ReviewCheckRow } from '../outputs/reviewChecklist';
import { ResultMarkdown } from './ResultDocument';
import { OutputPictures, outputPicture, StoredPicture } from '../outputs/ArtifactThumbnail';
import { OutputAssets } from '../outputs/OutputAssets';
import { deliveryPreviewRunId } from '../../data/deliveryPreview';
import { ReviewPicture, type ReviewPictureSource } from './ReviewPicture';
import './review-evidence.css';

const imageRef = /!\[([^\]]*)\]\(attachment:([\w-]+)\)/gu;
interface Group {text:string; indexes:number[]; images:{name:string;id:string}[]; heading:string}
type Assessment = ReturnType<typeof assessCriterionEvidence>;

export function reviewGroups(rows: ReviewCheckRow[]) {
  const groups:Group[] = [];
  let heading = '', pending:number[] = [];
  for (const row of rows) {
    const line = row.text.trim().replace(/^[-*]\s+/, '');
    const images = Array.from(line.matchAll(imageRef),match=>({name:match[1],id:match[2]}));
    const text = line.replace(imageRef,'').trim();
    if (images.length && !text && groups.length && !pending.length) {
      groups.at(-1)!.images.push(...images);
      groups.at(-1)!.indexes.push(...row.taskIndexes);
    } else if (!images.length && /[:：]$/.test(text) && text.length < 40) {
      heading = text; pending.push(...row.taskIndexes);
    } else {
      groups.push({text:text || '原要求配图', heading, indexes:[...pending,...row.taskIndexes],images});
      pending=[];
    }
  }
  if (pending.length) groups.push({text:heading,heading:'',indexes:pending,images:[]});
  return groups;
}

function matchingExcerpt(body:string, text:string, single:boolean) {
  const paragraphs = body.trim().split(/\r?\n\s*\n/).filter(Boolean);
  if (single && paragraphs.length === 1) return paragraphs[0];
  return paragraphs.find(paragraph=>paragraph.includes(text) && paragraph.trim() !== text && text.length > 3);
}

type Proof = Assessment['rows'][number]['evidence'][number];
function BoundProofs({evidence,artifact,scope,onRead}:{evidence:Proof[];artifact:CollaborationArtifact;scope:ReviewPictureSource;onRead?:(key:string,readable:boolean)=>void}) {
  return <>{evidence.map(proof=>{
    const file = artifact.attachments?.find(item=>item.id===proof.attachmentId);
    const role = { before:'修改前', after:'修改后', result:'实际结果' }[proof.role];
    return <div className="qr-proof" key={proof.criterionIndex+':'+proof.role+':'+proof.attachmentId}>
      <h5>{role}</h5><p>{proof.observation}</p>
      {artifact.outputId && file ? <ReviewPicture name={role+' · '+file.name}
        source={{...scope,outputId:artifact.outputId,file,hash:proof.sha256}} readKey={'proof:'+proof.attachmentId} onRead={onRead}/>
        : <p role="status">这版交付缺少可读取的图片附件。</p>}
    </div>;
  })}</>;
}

function sharedProjectPictures(snapshot:Snapshot, current:CollaborationArtifact, previous:CollaborationArtifact) {
  function source(artifact:CollaborationArtifact) {
    const run = artifact.runId && snapshot.collaboration?.runs[artifact.runId];
    const session = run && run.sessionId && snapshot.sessions[run.sessionId];
    const turn = session && [session.runtime,...(session.previousTurns ?? []).map(prior=>prior.runtime)]
      .find(rt=>rt?.collaboration?.runId===artifact.runId && rt?.projectId===snapshot.project.id);
    const scope = artifact.outputId ? {projectId:snapshot.project.id,outputId:artifact.outputId,files:artifact.attachments ?? []} : undefined;
    const paths = markdownFileReferences(artifact.body).flatMap(ref=>{
      const path=projectFilePath(ref.address);
      return path && /\.(png|jpe?g|webp|gif)$/i.test(path) && !outputPicture(scope,ref.address) ? [path] : [];
    });
    return {directory:turn && turn.connection?.projectPath, paths:new Set(paths)};
  }
  const a=source(current), b=source(previous);
  if(a.directory && b.directory && a.directory!==b.directory) return;
  const shared=[...a.paths].filter(path=>b.paths.has(path));
  if(!shared.length) return;
  return {shared, sameDirectory:!!a.directory && a.directory===b.directory};
}

interface EvidenceProps {
  rows:ReviewCheckRow[]; snapshot:Snapshot; artifact:CollaborationArtifact;
  assessment:Assessment;
  taskPanel?: boolean;
  headingTitle?: string;
  sharedDocument?: boolean;
}

function EvidenceGroup({group, groupIndex, groupCount, snapshot, artifact, previous, answerPreview, assessment, taskPanel, headingTitle, sharedDocument}:Omit<EvidenceProps,'rows'> & {
  group:Group;groupIndex:number;groupCount:number;previous?:CollaborationArtifact;answerPreview?:string;
}) {
  const ledger=snapshot.collaboration!, binding=ledger.tasks[artifact.key];
  const task = binding.workItemId ? snapshot.orchestrations?.[binding.taskId]?.items[binding.workItemId] : snapshot.tasks[binding.taskId];
  const inputs = task?.inputs ?? [];
  const scope = {projectId:snapshot.project.id,taskId:binding.taskId,itemId:binding.workItemId};
  const files = [...new Map([...(task?.attachments ?? []),...inputs.flatMap(input=>input.attachments ?? [])].map(file=>[file.id,file])).values()];
  const [readable,setReadable]=useState<Record<string,boolean>>({});
  const onRead = useCallback((key:string,value:boolean)=>setReadable(prior=>prior[key]===value?prior:{...prior,[key]:value}),[]);
  const currentRows = assessment.rows.filter(row=>group.indexes.includes(row.index));
  const proofs=currentRows.flatMap(row=>row.evidence);
  const required = currentRows.some(row=>row.required);
  const missing = [...new Set(currentRows.filter(row=>!row.ready).map(row=>row.reason))];
  const original = group.images.map(image=>{
    const origin = inputs.find(input=>input.noteSource && Array.from(input.text.matchAll(imageRef),match=>match[2]).includes(image.id));
    // Copies made at dispatch receive a project attachment ID. For older copies
    // only reuse a filename when it identifies one source reference and one frozen file.
    const namedCopies = origin?.attachments?.filter(file=>file.name===image.name) ?? [];
    const namedRefs = new Set(Array.from((origin?.text ?? '').matchAll(imageRef))
      .filter(match=>match[1]===image.name).map(match=>match[2]));
    const copy = files.find(file=>file.id===image.id) ??
      (namedCopies.length===1 && namedRefs.size===1 ? namedCopies[0] : undefined);
    return {...image,noteId:origin?.noteSource?.noteId,file:copy};
  });
  const imageKeys = [...proofs.map(proof=>'proof:'+proof.attachmentId),...original.map(image=>'original:'+image.id)];
  const ready = !missing.length && imageKeys.every(key=>readable[key]);
  const imageRequired = currentRows.some(row=>row.requiresImage);
  const install = currentRows.some(row=>row.requiresInstall && row.ready) ? artifact.clientInstallReceipt : undefined;
  // A screenshot can establish the visible state, while a click, persistence,
  // or a conversation handoff still needs a functional check.
  const needsActionCheck = imageRequired && currentRows.some(row=>
    /(?:点击|点开|双击|拖动|拖拽|回车|快捷键|保存后|保存到|刷新后|重启|重新打开|重新启动|持久化|提交(?:后|时|表单|反馈|修改意见)|(?:继续|沿用|复用|原|同一|同一个).{0,4}(?:会话|session)|发送到|同步到|跳转到|打开后|导出为|可下载|\b(?:on click|after (?:saving|restart|reload)|persist|resume the session)\b)/iu.test(row.text));
  const machineChecked = required && !needsActionCheck;
  const findings = artifact.criterionVisualReview?.findings?.filter(f=>currentRows.some(r=>r.index===f.criterionIndex && r.requiresImage && r.ready)) ?? [];
  const [showPrevious,setShowPrevious] = useState(false);
  const previousRows = previous ? assessCriterionEvidence(snapshot,previous).rows.filter(row=>group.indexes.includes(row.index)) : [];
  const excerpt = !answerPreview && !required && !proofs.length ? matchingExcerpt(artifact.body,group.text,groupCount===1) : '';
  const previousExcerpt = previous && !previousRows.some(row=>row.required || row.evidence.length)
    ? matchingExcerpt(previous.body,group.text,groupCount===1) : '';
  const wholeCurrent = !artifact.criterionReviewHash && !proofs.length && !install && (!answerPreview || !!previous);
  const wholePrevious = !!previous && !previous.criterionReviewHash && !previousRows.some(row=>row.evidence.length);
  const sharedPictures = previous && (wholeCurrent || wholePrevious) && sharedProjectPictures(snapshot,artifact,previous);
  const summaryFirst = taskPanel && !!answerPreview;
  const criterion = !(summaryFirst && groupCount===1 && !group.heading && group.text.trim()===headingTitle?.trim()) &&
    <div className="qr-item-heading">{(!taskPanel || groupCount>1) ? <small>要求 {groupIndex+1} / {groupCount}</small> :
      summaryFirst && <small className="qr-criterion-label">验收要求</small>}
      <h4>{group.heading && <span>{group.heading} </span>}{group.text}</h4></div>;
  return <div className="qr-item" aria-label={'要求 '+(groupIndex+1)}>
    {!summaryFirst && criterion}
    {!!original.length && <section className="qr-original"><h5>原要求配图</h5>{original.map(image=>
      <ReviewPicture key={image.id} name={image.name || '原要求配图'} source={{...scope,noteId:image.noteId,noteFileId:image.id,file:image.file}} readKey={'original:'+image.id} onRead={onRead}/>)}</section>}
    {sharedPictures && <p className="qr-shared-pictures">
      <strong>{sharedPictures.sameDirectory ? '两版引用同一图片' : '两版引用同名图片'}</strong><span>{sharedPictures.shared.join('、')}。历史图片未分别保存。</span>
    </p>}
    <div className="qr-versions" data-compare={!!wholePrevious || undefined}>
    {wholeCurrent ? <WholeVersion snapshot={snapshot} artifact={artifact} label="本次交付"/> :
    <section className={answerPreview ? "qr-current qr-answer-preview" : "qr-current"} data-shared={sharedDocument || undefined}><h5>{taskPanel ? (answerPreview ? '交付结果' : '本次交付') : (answerPreview ? 'Agent 答复（供人工核对）' : '本次交付')+' · v'+artifact.version}</h5>
      {answerPreview && <><p>{answerPreview}</p>{!sharedDocument && <OriginalDelivery snapshot={snapshot} artifact={artifact} label="阅读完整答复"/>}</>}
      <BoundProofs evidence={proofs} artifact={artifact} scope={scope} onRead={onRead}/>
      {findings.map(f=><p className="qr-verdict" key={f.criterionIndex}><strong>AI 看图结果</strong><span>{f.observation}</span></p>)}
      {install && <p>本机 QuanDeck {install.installedVersion} 与本次构建一致。<small>{new Date(install.checkedAt).toLocaleString()}</small></p>}
      {excerpt && <ResultMarkdown text={excerpt} runId={deliveryPreviewRunId(snapshot,artifact)}/>}
      {!!missing.length && <p className="qr-gap" role="status">{missing.join(' ')}</p>}
      {!proofs.length && !answerPreview && !excerpt && !install && !missing.length && <p className="qr-unlinked">这版成果没有单独标明与本项对应的段落。</p>}
    </section>}
    {previous && wholePrevious ? <WholeVersion snapshot={snapshot} artifact={previous} label="上一版"/> : previous && <details className="qr-previous" onToggle={event=>setShowPrevious(event.currentTarget.open)}>
      <summary>对照上一版 · v{previous.version}</summary>
      {showPrevious && (previousRows.some(row=>row.evidence.length) ? <BoundProofs evidence={previousRows.flatMap(row=>row.evidence)} artifact={previous} scope={scope}/> :
        previousExcerpt ? <ResultMarkdown text={previousExcerpt} runId={deliveryPreviewRunId(snapshot,previous)}/> : <p>上一版没有留存本项的对应证据。</p>)}
      {taskPanel && previous && showPrevious && <OriginalDelivery snapshot={snapshot} artifact={previous}/>}
    </details>}
    </div>
    {wholeCurrent && !!missing.length && <p className="qr-gap" role="status">{missing.join(' ')}</p>}
    {summaryFirst && criterion}
    <div className="qr-decide">
      {ready && needsActionCheck && <p>画面已核对，操作结果仍待验证。</p>}
      {machineChecked && <span className={ready ? "qr-verified" : "qr-unlinked"}>{ready ?
        (imageRequired ? 'AI 已核对本项画面' : '本机安装已核对') : (missing.length ? '待补证' : '等待读取附件')}</span>}
    </div>
  </div>;
}

function TaskFiles({files,scope}:{files:OutputAttachment[];scope:ReviewPictureSource}) {
  const [open,setOpen]=useState(false),[error,setError]=useState('');
  return <details className="qr-original-files" onToggle={e=>setOpen(e.currentTarget.open)}><summary>原任务附件 · {files.length}</summary>
    {open && files.map(file=> <div key={file.id}>{/^image\//.test(file.type) && <ReviewPicture name={file.name} source={{...scope,file}}/>}
      <button type="button" className="qd-link" onClick={()=>void downloadOutputFile(scope.projectId,file).catch(()=>setError('附件暂时无法下载。'))}>{file.name} · 下载</button></div>)}
    {error && <p role="alert">{error}</p>}</details>;
}

type VersionProps = {snapshot:Snapshot; artifact:CollaborationArtifact};
function DeliveryBody({snapshot,artifact}:VersionProps) {
  const files=artifact.attachments ?? [];
  const scope=artifact.outputId ? {projectId:snapshot.project.id,outputId:artifact.outputId,files} : undefined;
  const inline=new Set(Array.from(artifact.body.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g),match=>outputPicture(scope,match[1])?.id));
  const images=scope ? files.filter(file=>/^image\//.test(file.type)) : [];
  const others=files.filter(file=>!images.includes(file));
  return <div><h4>{artifact.title}</h4>
      <OutputPictures.Provider value={scope}>
        <ResultMarkdown text={artifact.body} runId={deliveryPreviewRunId(snapshot,artifact)}/>
        {scope && images.filter(file=>!inline.has(file.id)).map(file=><StoredPicture key={file.id} {...scope} file={file} inline/>)}
      </OutputPictures.Provider>
      {(others.length>0 || !!artifact.links?.length) && <OutputAssets projectId={snapshot.project.id}
        report={{id:artifact.id,title:artifact.title,text:artifact.body,at:artifact.createdAt,links:artifact.links,attachments:others}}/>}
    </div>;
}

function WholeVersion({snapshot,artifact,label}:VersionProps & {label:string}) {
  return <section className="qr-whole-version" aria-label={label+' v'+artifact.version}>
    <header><h5>{label} · v{artifact.version}</h5><small>完整交付 · 未逐项关联</small></header>
    <DeliveryBody snapshot={snapshot} artifact={artifact}/>
  </section>;
}

function OriginalDelivery({snapshot,artifact,label='查看原交付'}:VersionProps & {label?:string}) {
  const [open,setOpen] = useState(false);
  return <details className="qr-original-files" onToggle={event=>{if(event.target===event.currentTarget)setOpen(event.currentTarget.open)}}>
    <summary>{label} · v{artifact.version}</summary>
    {open && <DeliveryBody snapshot={snapshot} artifact={artifact}/>}
  </details>;
}

export function ReviewEvidenceDetails({criteria, history, ...props}: Omit<EvidenceProps,'rows'|'assessment'> & {
  criteria: readonly string[];
  history?: boolean;
}) {
  const [open,setOpen]=useState(false);
  return <details className="qd-review-options" onToggle={event=>{
    if(event.target===event.currentTarget)setOpen(event.currentTarget.open);
  }}>
    <summary>{history?'验收记录':'验收详情'}</summary>
    {open && <ReviewEvidence {...props} assessment={assessCriterionEvidence(props.snapshot,props.artifact)}
      rows={criteria.map((text,index)=>({text,taskIndexes:[index],itemIndexes:[]}))}/>}
  </details>;
}

function ReviewEvidence(props:EvidenceProps) {
  const {snapshot,artifact,rows,assessment}=props;
  const ledger=snapshot.collaboration!, binding=ledger.tasks[artifact.key];
  const task = binding.workItemId ? snapshot.orchestrations?.[binding.taskId]?.items[binding.workItemId] : snapshot.tasks[binding.taskId];
  const submission = ledger.submissions.find(s=>s.key===binding.key && s.artifactId===artifact.id);
  const saved=savedRequirementsText(submissionRequirements(snapshot,submission));
  const priorIds = new Set(ledger.submissions.filter(s=>s.key===binding.key && s.specRevision===submission?.specRevision).map(s=>s.artifactId));
  let previous: CollaborationArtifact | undefined;
  for(const candidate of ledger.artifacts){
    if(candidate.key===binding.key && candidate.version<artifact.version && priorIds.has(candidate.id) &&
      (!previous || candidate.version>previous.version)) previous=candidate;
  }
  const groups=useMemo(()=>reviewGroups(rows),[rows]), [selected,setSelected]=useState(0);
  const onlyRow = assessment.rows.length === 1 && assessment.rows[0];
  const answerPreview = groups.length === 1 && onlyRow && !onlyRow.required && !onlyRow.evidence.length
    ? resultExcerpt(artifact.body, 220) : '';
  const originals=new Set(groups.flatMap(g=>g.images.map(img=>img.id)));
  const supporting=[...new Map([...(task?.attachments ?? []),...(task?.inputs?.flatMap(i=>i.attachments??[]) ?? [])].map(f=>[f.id,f])).values()].filter(file=>!originals.has(file.id));
  return <div className="qr-evidence">
    {saved&&<details><summary>派发时的验收说明与要求</summary><p className="whitespace-pre-wrap">{saved}</p></details>}
    {groups.length>1 && <div className="qr-tabs" aria-label="选择核对要求">{groups.map((g,i)=><button type="button" key={g.indexes.join(':')} aria-pressed={selected===i} onClick={()=>setSelected(i)}>要求 {i+1}{assessment.rows.some(row=>g.indexes.includes(row.index)&&!row.ready) ? ' · 待补证' : ''}</button>)}</div>}
    {groups[selected] && <EvidenceGroup key={groups[selected].indexes.join(':')} {...props} group={groups[selected]} groupIndex={selected} groupCount={groups.length} previous={previous} answerPreview={answerPreview}/>}
    {!answerPreview && !props.sharedDocument && !!(artifact.criterionReviewHash || artifact.criterionEvidence?.length) && <OriginalDelivery snapshot={snapshot} artifact={artifact}/>}
    {previous && !props.taskPanel && !!(previous.criterionReviewHash || previous.criterionEvidence?.length) && <OriginalDelivery snapshot={snapshot} artifact={previous}/>}
    {!!supporting.length && <TaskFiles files={supporting} scope={{projectId:snapshot.project.id,taskId:binding.taskId,itemId:binding.workItemId}}/>}
  </div>;
}
