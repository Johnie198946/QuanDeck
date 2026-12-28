import {saveBriefPart} from '../../src/data/taskWorkspaceEditing';
import {noteDefaultDelivery} from '../../src/data/noteRequirement';
import {isDefaultAcceptanceCriterion} from '../../src/data/taskBriefFields';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { taskKey } from '../../src/data/collaboration';
import { criteriaEditReason } from '../../src/data/projections/taskBriefData';
import { BriefAttachmentGallery, isBriefImage } from './BriefAttachmentGallery';
import { formatBriefLists } from './formatBriefLists';
import { noteTaskIntake } from '../../src/data/noteTaskIntake';
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { InboxRow } from '../../src/data/projections/agentInboxData';
import { Icon } from '../../src/components/ui/Icon';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { outcomeUrl } from '../../src/data/noteTodos';
import type { taskReviewFollowUp } from '../../src/data/projections/projectTaskDeliveries';
import { downloadOutputFile, fileSize, removeOutputFile, saveOutputFile } from '../../src/data/outputFiles';
import type { Snapshot, Task, WorkItem } from '../../src/data/types';
import ReactMarkdown from 'react-markdown';
import { PlanIllustration } from '../../src/components/projects/PlanIllustration';
import { TaskDetailCard } from './TaskDetailCard';
import { TaskBriefEditor, type BriefDraft } from './TaskBriefEditor';
import { useBriefChange } from './TaskBriefGuard';
import type { AnalysisTaskRun } from '../../src/data/projections/analysisTaskExecution';
import { downloadMaterialFile, MaterialFileBody } from './MaterialPreview';
import { fileType, type MaterialFile } from '../../src/data/projections/outcomeMaterials';
import { ResultReviewEntry } from './ResultReviewEntry';
import {
  activeBriefRefs, availableBriefFiles, blankPart, briefBook, briefKey, briefSources, fileKey, inheritedBrief, refKey, scopedFiles,
  type BriefPart, type BriefRef, type BriefSection, type BriefSource,
} from '../../src/data/projections/taskBriefData';
import './task-brief-cards.css';

const names={background:'任务背景',plan:'验收方案',deliverable:'输出物'};
const message=(err:unknown)=>err instanceof Error ? err.message : '未能保存，请再试一次。';

function AttachmentRows({files}:{files:MaterialFile[]}) {
  const [active,setActive]=useState('');
  const id=useId();
  return <div className="qbc-bindings">{files.map((source,index)=>{
    const {file}=source,key=fileKey(source),open=active===key;
    return <div key={key} className="qbc-attachment">
      <button type="button" className="qbc-binding" aria-label={'预览附件：'+file.name} aria-expanded={open} aria-controls={open?id+index:undefined}
        onClick={()=>setActive(open?'':key)}>
        <Icon name="attachment" size={16}/><span><strong>{file.name}</strong><small>{fileType(file)} · {fileSize(file.size)}</small></span>
        <Icon name={open?'chevron-down':'chevron-right'} size={14}/>
      </button>
      {open&&<div id={id+index} className="qbc-file-preview" role="region" aria-label={'文件内容：'+file.name}>
        <FileContent source={source}/>
      </div>}
    </div>;
  })}</div>;
}

function FileContent({source}:{source:MaterialFile}){
  const [error,setError]=useState('');
  async function download(){
    try{setError('');await downloadMaterialFile(source);}catch(reason){setError(message(reason));}
  }
  return <><MaterialFileBody source={source}/><button type="button" className="qbc-link" onClick={()=>void download()}>下载原件</button>
    {error&&<p role="alert">{error}</p>}</>;
}
function ReferenceContent({source,snapshot}:{source?:BriefSource;snapshot:Snapshot}){
  return !source?<p role="status">原成果版本已不可用。</p>:<>
          {source.delivery && <small>{source.delivery.label} · {source.delivery.status}</small>}
          {source.body&&<p className="qbc-copy">{source.body}</p>}
          <AttachmentRows files={source.files}/>
          {source.links.map((link,i)=>{const href=outcomeUrl(link.url);return href?<a key={i} href={href} target="_blank" rel="noopener noreferrer">{link.label||href}<Icon name="external" size={12}/></a>:null;})}
          {source.delivery&&<ResultReviewEntry snapshot={snapshot} taskId={source.ref.task} itemId={source.ref.item}
            artifactId={source.delivery.artifact?.id} result={source.delivery.result}>查看原成果</ResultReviewEntry>}
        </>;
}
function BriefBindings({label,files,refs,sources,snapshot}:{label:string;files:MaterialFile[];refs:BriefRef[];sources:BriefSource[];snapshot:Snapshot}){
  const [active,setActive]=useState(''),id=useId();
  const chips=[
    ...files.filter(file=>!isBriefImage(file)).map(file=>({key:'file'+fileKey(file),kind:'file',title:file.file.name,description:fileType(file.file)+' · '+fileSize(file.file.size),icon:'attachment' as const})),
    ...refs.map(ref=>({key:'ref'+refKey(ref),kind:'ref',title:ref.title,description:ref.source,icon:'link' as const})),
  ];
  const visible=chips.find(item=>item.key===active);
  const file=files.find(f=>'file'+fileKey(f)===active),ref=refs.find(r=>'ref'+refKey(r)===active);
  return <div className="qbg-bindings">
    <BriefAttachmentGallery files={files.filter(isBriefImage)} renderFile={source=><FileContent source={source}/>}/>
    {chips.length>0&&<div className="qbg-chips" role="group" aria-label={label+'材料'}>{chips.map(item=><button type="button" className="qbg-chip" key={item.key}
      title={item.title+' · '+item.description} aria-label={(item.kind==='file'?'预览附件：':'查看引用：')+item.title}
      aria-expanded={active===item.key} aria-controls={active===item.key?id:undefined} onClick={()=>setActive(active===item.key?'':item.key)}>
      <Icon name={item.icon} size={13}/><span>{item.title}</span></button>)}</div>}
    {visible&&<div className={file?'qbc-file-preview':'qbc-ref-preview'} role="region" id={id}
      aria-label={(file?'文件内容：':'引用内容：')+visible.title} key={active}>
      <small>{visible.title} · {visible.description}</small>
      {file?<FileContent source={file}/>:ref&&<ReferenceContent source={sources.find(source=>refKey(source.ref)===refKey(ref))} snapshot={snapshot}/>}
    </div>}
  </div>;
}
function BriefText({text}:{text:string}){
  return <div className="qbg-copy"><ReactMarkdown allowedElements={['p','ul','ol','li','strong','em','h1','h2','h3','h4','h5','h6','blockquote','code','pre','br','a']}
    unwrapDisallowed components={{a:({href,children})=>{const url=href&&outcomeUrl(href);return url?
      <a href={url} target="_blank" rel="noopener noreferrer">{children}</a>:<>{children}</>;}}}>{formatBriefLists(text)}</ReactMarkdown></div>;
}

type DrawerBrief={title:string;started:boolean};
type EditProps={drawer?:DrawerBrief;simple?:boolean;section:BriefSection;sectionLabel?:string;snapshot:Snapshot;owner:string;base:string;taskId:string;itemId?:string;inherited:MaterialFile[];part:BriefPart;
  candidates:MaterialFile[];sources:BriefSource[];ready:boolean};
function EditableCard({drawer,simple,section,sectionLabel,snapshot,owner,base,taskId,itemId,inherited,part,candidates,sources,ready}:EditProps) {
  const project=snapshot.project.id,name=sectionLabel??names[section],focus=useRef<HTMLButtonElement>(null);
  const [draft,setDraft]=useState<BriefDraft>(),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  const lock=useRef(false);
  const text=part.text??base;
  const files=useMemo(()=>scopedFiles(project,[...inherited.filter(f=>!part.hidden.includes(fileKey(f))),...part.extra.map(f=>({...f,owner:{kind:'brief' as const,taskId,itemId,section}}))]),[project,inherited,part,taskId,itemId,section]);
  const refs=activeBriefRefs(snapshot,part.refs).filter(ref=>briefKey(ref.task,ref.item)!==owner);
  const dirty=!!draft&&(draft.text!==text || !!draft.uploads.length ||
    JSON.stringify(draft.files.map(fileKey))!==JSON.stringify(files.map(fileKey)) ||
    JSON.stringify(draft.refs.map(refKey))!==JSON.stringify(refs.map(refKey)));
  const escape=useBriefChange(name,dirty,saving);
  function finish() {setDraft(undefined);setError('');requestAnimationFrame(()=>focus.current?.focus({preventScroll:true}));}
  async function save() {
    if(!draft||lock.current)return;
    lock.current=true;setSaving(true);setError('');
    const added:MaterialFile[]=[];
    try {
      for(const upload of draft.uploads)added.push({storage:project,file:await saveOutputFile(project,upload)});
      const selected=scopedFiles(project,[...draft.files,...added]);
      const ids=new Set(selected.map(fileKey)),originals=new Set(inherited.map(fileKey));
      await saveBriefPart(snapshot.project,owner,section,{text:draft.text===base?undefined:draft.text,
        extra:selected.filter(f=>!originals.has(fileKey(f))),hidden:inherited.filter(f=>!ids.has(fileKey(f))).map(fileKey),refs:draft.refs},draft.expected);
      finish();
    } catch(reason){
      await Promise.allSettled(added.map(f=>removeOutputFile(project,f.file.id)));
      setError(message(reason));
    } finally {lock.current=false;setSaving(false);}
  }
  const begin=()=>{setError('');setDraft({text,files,refs,uploads:[],expected:part.version});};
  const background=section==='background';
  const showArt=drawer && background && !draft && !!text.trim() && text.length<=120 && text.split('\n').length<=3;
  if(simple&&background&&!draft&&part.text===undefined&&!files.length&&!refs.length&&
    (!text.trim()||text.trim()===snapshot.tasks[taskId]?.title.trim())){
    return <button ref={focus} className="qbc-add-context" type="button" disabled={!ready} onClick={begin}>
      <Icon name="plus" size={16}/>补充任务说明和附件
    </button>;
  }
  // A newly scheduled task may inherit the title as its entire brief. Keep
  // that text in the editor, and use the space for a single preparation action.
  if(drawer && !drawer.started && background && !itemId && !draft && part.text===undefined &&
    !snapshot.tasks[taskId]?.brief?.background && !files.length && !refs.length && text.trim()===drawer.title.trim()){
    return <TaskDetailCard label="任务准备" icon="pin" className="qbc-card qbg-card" data-brief-section="background">
      <PlanIllustration/>
      <button className="qps-prepare-brief" ref={focus} type="button" disabled={!ready} onClick={begin}>
        <Icon name="plus" size={16}/>补充背景和要求
      </button>
    </TaskDetailCard>;
  }
  return <TaskDetailCard label={background?'任务目标':section==='deliverable'?'预期成果':name} icon={background?(drawer?'pin':'check-square'):section==='deliverable'?'box':'list-numbers'} className="qbc-card qbg-card" data-brief-section={section}
    action={<button data-qd-dismiss={!!draft || undefined} className="qbc-edit" ref={focus} type="button" aria-label={(draft?'取消编辑':'编辑')+name}
      title={(draft?'取消编辑':'编辑')+name} disabled={!ready||saving} onClick={draft?finish:begin}><Icon name={draft?'close':'pencil'} size={14}/></button>}>
    {showArt && <PlanIllustration/>}
    {draft?<TaskBriefEditor label={name} draft={draft} setDraft={setDraft} candidates={candidates} sources={sources}
      saving={saving} error={error} onCancel={finish} onEscape={()=>escape(finish)} onSubmit={save}/>:<>
      {text.trim()&&(text.length>460||text.split('\n').length>8?<details><summary>查看完整{name}</summary><BriefText text={text}/></details>:<BriefText text={text}/>)}
      {!text.trim()&&!files.length&&!refs.length&&<p className="qbc-empty">{section==='plan'?'执行时由 AI 选择核对步骤。':'尚未记录'+name+'。'}</p>}
      {(files.length>0||refs.length>0)&&<BriefBindings label={name} files={files} refs={refs} sources={sources} snapshot={snapshot}/>}
    </>}
  </TaskDetailCard>;
}

function CriteriaCard({snapshot,task,item,criteria,children,renderList}:{
  snapshot:Snapshot;task:Task;item?:WorkItem;criteria:string[];children?:ReactNode;renderList?:(criteria:string[])=>ReactNode;
}) {
  const {api,refreshProjects}=useWorkdeck();
  const unit=snapshot.collaboration?.tasks[taskKey(task.id,item?.id)];
  const spec=snapshot.collaboration?.specs.find(candidate=>candidate.key===unit?.key && candidate.revision===unit.specRevision);
  const activeRun=unit?.activeRunId ? snapshot.collaboration?.runs[unit.activeRunId] : undefined;
  const blocked=!unit || !spec || unit.archived || !!task.manualClosure || ['done','cancelled','in_review','running'].includes(unit.status) ||
    !!activeRun && !['failed','cancelled','lost','succeeded'].includes(activeRun.status);
  const [draft,setDraft]=useState<{text:string;version:number;goal:string}>();
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const escape=useBriefChange('验收标准',!!draft&&draft.text!==criteria.join('\n'),saving);
  const inputId=useId(),editButton=useRef<HTMLButtonElement>(null),savingLock=useRef(false);
  function close() {
    setDraft(undefined);setError('');
    requestAnimationFrame(()=>editButton.current?.focus({preventScroll:true}));
  }
  async function save() {
    if(!draft || blocked || savingLock.current)return;
    if(draft.text===criteria.join('\n')){close();return;}
    const lines=draft.text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
    if(lines.length>50 || lines.some(line=>line.length>2000)){
      setError('最多可设置 50 条验收标准，每条最多 2000 字。');return;
    }
    savingLock.current=true;setSaving(true);setError('');
    try {
      const result=await api.collaborate({
        type:'revise_task',projectId:snapshot.project.id,taskId:task.id,workItemId:item?.id,
        idempotencyKey:crypto.randomUUID(),expectedVersion:draft.version,
        payload:{goal:draft.goal,criteria:lines,reason:criteriaEditReason},
      });
      if(!result.ok)throw Error(result.message || '保存验收标准失败。');
      close();
      void refreshProjects().catch(()=>{});
    } catch(reason){setError(message(reason));}
    finally{savingLock.current=false;setSaving(false);}
  }
  return <TaskDetailCard label="验收标准" icon="check-circle" className="qbc-card qbg-card" data-brief-section="criteria"
    action={<button data-qd-dismiss={!!draft || undefined} ref={editButton} className="qbc-edit" type="button" aria-label={draft?'取消编辑验收标准':'编辑验收标准'}
      title={blocked&&!draft?'当前任务状态无法修改验收标准':'编辑验收标准'} disabled={saving||blocked&&!draft}
      onClick={()=>draft?close():unit&&spec&&setDraft({text:criteria.join('\n'),version:unit.version,goal:spec.goal})}>
      <Icon name={draft?'close':'pencil'} size={14}/>
    </button>}>
    {draft?<form className="qbc-criteria-editor" onKeyDown={e=>{
      if(e.key==='Escape'&&!e.defaultPrevented&&!e.nativeEvent.isComposing){
        e.preventDefault();e.stopPropagation();if(!saving)escape(close);
      }
    }} onSubmit={event=>{event.preventDefault();void save();}}>
      <label htmlFor={inputId}>每行一条验收标准，留空由 AI 判断</label>
      <textarea id={inputId} rows={6} autoFocus value={draft.text} disabled={saving}
        onChange={event=>setDraft({...draft,text:event.target.value})}/>
      {error&&<p role="alert">{error}</p>}
      {blocked&&<p role="status">任务状态已变化，暂时无法保存。</p>}
      <div className="qbc-criteria-actions">
        <button type="button" className="qd-btn ghost" disabled={saving} onClick={close}>取消</button>
        <button type="submit" data-activity-control="action.brief" className="qd-btn primary" disabled={saving||blocked}>{saving?'保存中…':'保存'}</button>
      </div>
    </form>:<div className="qdc-body qbc-acceptance">
      {criteria.length?(renderList ? renderList(criteria) : <ul className="qbc-criteria">{criteria.map((value,index)=><li key={index}><BriefText text={value}/></li>)}</ul>)
        :<p className="qbc-empty">AI 会根据任务目标制定标准，并在成果中说明核对结果。</p>}
      {children}
    </div>}
  </TaskDetailCard>;
}

type Props={drawer?:DrawerBrief;snapshot:Snapshot;task:Task;item?:WorkItem;row?:InboxRow;run?:AnalysisTaskRun;foldDefaults?:boolean;materials?:ReactNode;
  runs?:Readonly<Record<string,AnalysisTaskRun>>;renderCriteria?:(criteria:string[])=>ReactNode;children?:ReactNode};
export function TaskBriefCards({drawer,snapshot,task,item,row,run,runs,children,renderCriteria,foldDefaults,materials}:Props) {
  const project=snapshot.project.id,owner=briefKey(task.id,item?.id);
  const {library,ready,error:readError}=useKnowledgeLibrary();
  const book=useMemo(()=>briefBook(library,project),[library,project]);
  const intake=!item ? noteTaskIntake(library,project,task.id) : undefined;
  const original=useMemo(()=>inheritedBrief(snapshot,task,row,run,item,intake?.report),[snapshot,task,row,run,item,intake]);
  const all=useMemo(()=>briefSources(snapshot,runs),[snapshot,runs]);
  const sources=useMemo(()=>all.filter(s=>briefKey(s.ref.task,s.ref.item)!==owner),[all,owner]);
  const candidates=useMemo(()=>availableBriefFiles(snapshot,book,all),[snapshot,book,all]);
  const criteria=original.criteria.filter(text=>!isDefaultAcceptanceCriterion(text));
  const fold=foldDefaults&&!criteria.length&&!original.plan&&original.deliverable===noteDefaultDelivery&&
    !book[owner]?.plan&&!book[owner]?.deliverable;
  const criteriaCard=<CriteriaCard key={owner} snapshot={snapshot} task={task} item={item}
    criteria={criteria} renderList={renderCriteria}>{children}</CriteriaCard>;
  function card(section:BriefSection){
    return <EditableCard drawer={drawer} simple={foldDefaults} key={JSON.stringify([project,owner,section])} section={section} taskId={task.id} itemId={item?.id} snapshot={snapshot} owner={owner}
      ready={ready&&!readError} base={original[section]} inherited={section==='background'?original.files:[]}
      candidates={candidates} sources={sources} part={book[owner]?.[section]??blankPart}/>;
  }
  const extras=<>{card('deliverable')}{criteriaCard}{card('plan')}</>;
  return <div className="qat-info-cards qbc-cards">
    {readError&&<p role="alert">{readError}</p>}
    {drawer ? <div className="qps-task-goal">{card('background')}{materials}</div> : <>{card('background')}{materials}</>}
    {fold?<details className="qbc-more"><summary><Icon name="chevron-right" size={14}/>补充预期成果与验收要求</summary>{extras}</details>:extras}
  </div>;
}

export function TaskReviewNotice({projectId,decision,open,pendingReply,children}:{
  projectId:string;decision:NonNullable<ReturnType<typeof taskReviewFollowUp>>;open:()=>void;pendingReply?:boolean;children?:ReactNode;
}) {
  const {review,artifact,kind}=decision;
  const [error,setError]=useState('');
  const returned=kind!=='accepted';
  const supplement=returned?decision.supplement:undefined;
  const note=(supplement||review.note).trim();
  const title=supplement?'待补充内容':kind==='previous'?'上版修改意见':returned?'修改意见':'已验收';
  return <section className="qbc-review" aria-label={title} data-verdict={kind}>
    <div>
      <strong><Icon name={returned?'pencil':'check-circle'} size={15}/>{title}</strong>
      <button className="qd-text-btn" type="button" onClick={open}>查看 v{artifact.version} 成果<Icon name="chevron-right" size={13}/></button>
    </div>
    {kind==='previous'&&<small>任务要求已更新，请按新要求核对下一版。</small>}
    {pendingReply&&!supplement&&kind==='returned'&&<small>意见已保存在本机，还没发给 Agent。</small>}
    {returned&&!note&&!review.attachments?.length&&<p>请查看上版成果中需要补充的内容。</p>}
    {note&&(note.length>200||note.split('\n').length>5
      ? <details>
          <summary><span>{Array.from(note.split('\n')[0]).slice(0,72).join('')}… 展开全文</span><span>收起全文</span></summary>
          <p>{note}</p>
        </details>
      : <p>{note}</p>)}
    {!!review.attachments?.length&&<div className="qps-task-files">{review.attachments.map(file=>
      <button type="button" key={file.id} onClick={()=>void downloadOutputFile(projectId,file).catch(cause=>setError(cause.message))}>
        {file.name} · 下载</button>)}</div>}
    {error&&<p role="alert">{error}</p>}
    {children}
  </section>;
}
