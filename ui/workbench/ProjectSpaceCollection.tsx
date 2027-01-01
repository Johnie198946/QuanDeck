import { LoadingState } from '../../src/components/ui/LoadingState';
import {ProjectMaterialActions} from './ProjectMaterialActions';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {alreadyCollected,tripProjectMaterials} from '../../src/data/projections/tripProjectMaterials';
import {OrganizeProjectOutcome} from './ProjectOutcomeNote';
import {outcomeFileKey,outcomeReadStatus} from '../../src/data/outcomeGuide';
import {analysisNoteId} from '../../src/data/projectAnalysisIdentity';
import {linkedTripNote} from '../../src/data/projections/projectSpaceCollection';
import {referenceTripMaterials} from '../../src/data/tripReferences';
import {ProjectChoices} from '../../src/components/projects/ProjectChoices';
import {collectionCopy} from '../../src/data/collectionCopy';
import inn from '../../src/assets/route-landmarks/machiya-inn.webp';
import {CollectionReading} from './CollectionReading';
import {useSurfaceChange} from '../../src/components/ui/surfaceMotion';
import {cachedMaterialInsight} from '../../src/data/materialInsight';
import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type Ref } from 'react';
import { CollectionFolderCard, CollectionOrganizer, TagChip, unfiledMaterials, type OrganizerPanel } from './ProjectCollectionOrganizer';
import type { CollectionFolder, CollectionTag } from '../../src/data/projectCollectionIndex';
import {CollectionTripDialog} from './CollectionTripDialog';
import {readTripPlan} from './tripPlanStore';
import { CollectionDialog } from './ProjectCollectionDialog';
import { LinkCard } from '../../src/components/knowledge/NoteInlineCards';
import { safeNoteUrl } from '../../src/data/noteUrl';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import {SavedDirectionsMap} from './TaskResultRouteMap';
import {FlightItineraryCard} from './CheckFlight';
import {CollectionTextPreview} from './CollectionTextPreview';
import {CollectionPreviewHeader, CollectionRow, type CollectionPreviewMode} from './CollectionPreviewHeader';
import { CollectionAddMenu, CollectionMenu } from './CollectionMenus';
import {collectionPlace} from './collectionPlace';
import {PlaceSelect} from './SinglePlaceField';
import type {ReadingPlace} from '../../src/data/maps/readingPlace';
import {pickedPoint} from '../../src/data/maps/routeEditing';
import {travelMapsUrl} from '../../src/data/travelRoute';
import {draftLabels,formatDraft,type DraftKind} from './collectionText';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {createPortal} from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import { fileSize } from '../../src/data/outputFiles';
import {makeSelection, type KnowledgeLibrary, type NoteSelection} from '../../src/data/knowledgeNotes';
import type { Snapshot } from '../../src/data/types';
import { downloadMaterialFile, MaterialFileBody } from './MaterialPreview';
import { CollectionGlyph, FormatGlyph, formatsFor, materialFormat, singleLink } from './collectionPresentation';
import { ProjectCollectionFileSample } from './ProjectCollectionFileSample';
import { ProjectMaterialInsightLabel, ProjectMaterialInsights } from './ProjectMaterialInsights';
import {
  addProjectCollectionRecord, collectionFile, collectionSourceLabels, getProjectSpaceCollection, isTripMaterial, projectCollectionIndex, removeCollectionFolder, removeCollectionMaterial, uploadProjectCollectionFiles,
  type ProjectCollectionItem,
} from './projectSpaceCollectionData';
import './project-space-collection.css';

const dateLabel=new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric'});
const formatDate=(at:string)=>Number.isFinite(Date.parse(at))?dateLabel.format(new Date(at)):'';
export type OpenCollectionNote=(id:string|{noteId:string;progressId?:string;workId?:string},todoId?:string,lineIndex?:number,quote?:string,selection?:NoteSelection,answerId?:string,tripSources?:boolean)=>void;

function ReferenceInTrip({library,snapshot,items,open,fileId,compact}:{library:KnowledgeLibrary;snapshot:Snapshot;
  items:ProjectCollectionItem[];open:OpenCollectionNote;fileId?:string;compact?:boolean}){
  const {api,toast}=useWorkdeck();
  const [busy,wait]=useState(false),pending=useRef(false);
  const trip=linkedTripNote(library,snapshot.project.id);
  const rows=useMemo(()=>trip?[...tripProjectMaterials(library,trip,snapshot,new Set(items.map(i=>i.id))).values()]
    .filter(r=>fileId?r.file?.id===fileId:!r.file||r.item.files?.length===1):[],[trip,library,snapshot,items,fileId]);
  if(!trip||!rows.length||rows.length!==items.length)return null;
  const remaining=rows.filter(r=>!alreadyCollected(trip,r));
  async function send(){
    if(!trip||pending.current)return;
    pending.current=true;wait(true);
    try{
      if(remaining.length){
        const count=await referenceTripMaterials(api,trip.id,remaining.map(r=>r.ref),true);
        if(count)toast('已引用 '+count+' 份项目资料');
      }
      open(trip.id,undefined,undefined,undefined,undefined,undefined,true);
    }catch(e){toast(e instanceof Error?e.message:'请从目标旅行笔记中重新选择。','error')}
    finally{pending.current=false;wait(false)}
  }
  const label=remaining.length?'引用到旅行笔记':'查看旅行素材';
  return <button type="button" className="qsc-to-trip" title={label+' · '+trip.title} aria-label={label+' · '+trip.title}
    disabled={busy} onClick={()=>void send()}><Icon name="map" size={14}/><span>{busy?'正在引用':remaining.length&&!compact?'引用到「'+trip.title+'」':label}</span></button>;
}

interface ReaderProps {
  related:ProjectCollectionItem[];choose:(item:ProjectCollectionItem)=>void;
  item:ProjectCollectionItem;
  snapshot:Snapshot;
  library:KnowledgeLibrary;
  onOpenNote?:OpenCollectionNote;
  onOpenTask?:(taskId:string,itemId?:string)=>void;
  onRemove:()=>void;
  onOrganize?:()=>void;
  tags:CollectionTag[];
  onBack:()=>void;
}

export function materialReadReceipt(library:KnowledgeLibrary,projectId:string,item:ProjectCollectionItem,index=0){
  const file=item.files?.[index];
  if(!file)return;
  const note=library.notes.find(row=>row.id===analysisNoteId(projectId)&&!row.archivedAt);
  const key=outcomeFileKey(projectId,file,!!item.noteId);
  const receipt=note?.projectOutcome?.coverage?.find(row=>row.fileKey===key);
  if(!receipt&&note?.projectOutcome&&!note.projectOutcome.manual&&!note.projectOutcome.coverage?.some(row=>row.fileKey))
    return {status:undefined,label:'已保存 · 暂无读取记录'};
  return {status:receipt?.status,label:outcomeReadStatus(receipt?.status)+(receipt?.characters?' · '+receipt.characters+' 字':'')};
}

function CollectionReader({related,choose,item,snapshot,library,onOpenNote,onOpenTask,onBack,onRemove,onOrganize,tags}:ReaderProps) {
  const [fileIndex,setFileIndex]=useState(0),[downloadError,setDownloadError]=useState('');
  const files=item.files??[], activeFile=files[fileIndex];
  const receipt=materialReadReceipt(library,snapshot.project.id,item,fileIndex);
  const data=activeFile?collectionFile(snapshot.project.id,item,activeFile):undefined;
  const place=collectionPlace(item.text);
  const href=!place && singleLink(item);
  const body=href?item.text.trim().split('\n').slice(1).join('\n').trim():item.text;
  const date=formatDate(item.at);
  const copy=collectionCopy(item);
  function openSource() {
    const source=library.notes.find(note=>note.id===item.noteId);
    if(!item.noteId || !onOpenNote)return;
    const filing=source?.projectQuotes?.find(quote=>quote.id===item.quoteId);
    const record=source?.records?.find(record=>record.id===item.recordId);
    const text=record?.body ?? filing?.markdown ?? filing?.text;
    const original=source?.body;
    const start=text?original?.indexOf(text) ?? -1:-1;
    const fallback=text && original && start>=0 && original.indexOf(text,start+1)===-1
      ? makeSelection(original,start,start+text.length) : undefined;
    onOpenNote(item.noteId,undefined,filing?.lineIndex,filing?.text,record?.selection ?? fallback);
  }
  return <article className="qsc-reader" aria-label="资料阅读">
    <header className="qsc-reader-head" data-stays={copy.stays || undefined}>
      {copy.stays && <img src={inn} alt="" className="qcr-inn"/>}
      <button type="button" className="qsc-reader-back" onClick={onBack}><Icon name="chevron-left" size={14}/>资料列表</button>
      <div className="qsc-reader-byline"><span>{copy.stays?<><CollectionGlyph name="bed" size={15}/>住宿</>:<><FormatGlyph format={formatsFor(item)[0]} item={item}/>{materialFormat(item)}</>}</span>{date && <time dateTime={item.at}>{date}</time>}
        {item.noteId && item.source==='note' && onOpenNote?<button type="button" onClick={openSource} title="打开来源笔记"><Icon name="pencil" size={14}/>{item.noteTitle || '来源笔记'}<Icon name="external" size={12}/></button>
          : item.taskId && onOpenTask ? <button type="button" onClick={()=>onOpenTask(item.taskId!,item.itemId)}><Icon name="check-square" size={14}/>{snapshot.tasks[item.taskId]?.title || '来源任务'}<Icon name="external" size={12}/></button>
          : <span>{item.projectFile?'项目原件':item.flight?'任务收藏':collectionSourceLabels[item.source]}</span>}
        {tags.map(tag=><TagChip tag={tag} key={tag.id}/>)}
        {(onOrganize||(!item.flight&&!item.projectFile)) && <CollectionMenu label="资料操作" trigger={<Icon name="sliders" size={16}/>}>{close=><>
          {onOrganize && <button type="button" onClick={()=>{close();onOrganize();}}><Icon name="folder" size={15}/>整理资料</button>}
          {!item.flight&&!item.projectFile && <button type="button" className="qsc-remove-item" onClick={()=>{close();onRemove();}}><Icon name="trash" size={15}/>移出项目收藏</button>}
        </>}</CollectionMenu>}
      </div>
      <h3>{copy.title}</h3>
      <div className="qsc-attribution">
        <ProjectMaterialActions snapshot={snapshot} items={[item]} onTask={onOpenTask}/>
        {onOpenNote&&!item.flight&&<ReferenceInTrip snapshot={snapshot} library={library} items={[item]} open={onOpenNote} fileId={activeFile?.id}/>}
      </div>
    </header>
    <div className="qsc-reading-body" hidden={copy.summary===''&&!files.length}>
      {href && <><LinkCard url={href} label={new URL(href).hostname}/><SavedDirectionsMap text={href}/></>}
      {(body || item.flight) && <CollectionReading item={item} body={body} related={related} choose={choose}/>}
      {files.length>1 && <label className="qsc-file-chooser">附件<select value={fileIndex} onChange={event=>{setFileIndex(Number(event.target.value));setDownloadError('');}}>
        {files.map((file,index)=><option key={file.id} value={index}>{file.name}</option>)}</select></label>}
      {data && <section className="qsc-document" aria-label={'附件预览 · '+data.file.name}>
        <div className="qsc-document-bar"><span>{files.length===1 && item.title===data.file.name?fileSize(data.file.size):data.file.name+' · '+fileSize(data.file.size)}</span>
          {receipt&&<span className="qor-file-status" data-status={receipt.status}>{receipt.label}</span>}
          <button type="button" onClick={()=>{setDownloadError('');void downloadMaterialFile(data).catch(cause=>setDownloadError(cause instanceof Error?cause.message:'原件下载失败'));}}>下载原件<Icon name="external" size={12}/></button></div>
        <MaterialFileBody key={data.file.id} source={data}/>
        {downloadError && <p role="alert">{downloadError}</p>}
      </section>}
      {!body && !href && !files.length && !item.flight && <p className="qsc-muted">这份资料只有标题。</p>}
    </div>
    <details className="qcr-insights"><summary>整理与引用</summary><ProjectMaterialInsights item={item} snapshot={snapshot} library={library} onOpenNote={onOpenNote} onOpenTask={onOpenTask}/></details>
  </article>;
}

function CollectionFileDrop({choose,empty,busy}:{choose:(files:File[])=>void;empty?:boolean;busy?:boolean}) {
  const picker=useRef<HTMLInputElement>(null);
  const [dragging,drag]=useState(false);
  function receive(files:FileList|null) {
    if(!busy && files?.length)choose(Array.from(files));
  }
  return <>
    <input ref={picker} type="file" multiple hidden disabled={busy} aria-label={empty?'选择项目文件':'选择上传文件'}
      onChange={event=>{receive(event.target.files);event.target.value='';}}/>
    <button type="button" className={'qsc-drop'+(dragging?' is-dragging':'')} disabled={busy} onClick={()=>picker.current?.click()}
      onDragOver={event=>{if(event.dataTransfer.types.includes('Files')){event.preventDefault();drag(true);}}}
      onDragLeave={event=>{if(!(event.relatedTarget instanceof Node)||!event.currentTarget.contains(event.relatedTarget))drag(false);}}
      onDrop={event=>{event.preventDefault();drag(false);receive(event.dataTransfer.files);}}>
      <Icon name="attachment" size={22}/><strong>{empty?'添加文件':'选择文件，或拖到这里'}</strong>
      <small>{empty?'拖入或选择多份文件，保存在本机':'支持一次添加多个文件'}</small>
    </button>
  </>;
}

export function NewCollectionRecord({snapshot,mode,folder,onClose,onSaved,initialFiles}:{snapshot:Snapshot;mode:DraftKind;folder?:CollectionFolder;onClose:()=>void;onSaved:(ids?:string[],count?:number)=>void;initialFiles?:File[]}) {
  const isLink=mode==='link' || mode==='place';
  const isText=!isLink && mode!=='file';
  const [title,setTitle]=useState(''),[body,setBody]=useState(''),[link,setLink]=useState(''),[note,setNote]=useState('');
  const [files,setFiles]=useState<File[]>(initialFiles??[]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0);
  const saving=useRef(false);
  const href=safeNoteUrl(link.trim());
  const [picked,pick]=useState<ReadingPlace>();
  function append(batch:File[]) {
    setFiles(prev=>[...prev,...batch.filter(file=>!prev.some(old=>old.name===file.name && old.size===file.size && old.lastModified===file.lastModified))]);
    setError('');
  }
  async function submit(event:FormEvent) {
    event.preventDefault();
    if(saving.current)return;
    saving.current=true;setBusy(true);setError('');setProgress(0);
    try{
      if(mode==='file')return onSaved(await uploadProjectCollectionFiles(snapshot.project,files,setProgress,folder?.id),files.length);
      else if(isLink){
        if(!href)throw Error('请输入有效的 http 或 https 链接。');
        const place=collectionPlace(href);
        if(mode==='place' && !place)throw Error('请粘贴含地点名、地点编号或坐标的地图链接。');
        await addProjectCollectionRecord(snapshot.project,title.trim() || picked?.label || place?.label || place?.point || new URL(href).hostname,[href,note.trim()].filter(Boolean).join('\n\n'),folder?.id,picked);
      }else await addProjectCollectionRecord(snapshot.project,title,formatDraft(mode,title,body),folder?.id);
      onSaved();
    }catch(cause){setError(cause instanceof Error?cause.message:'保存失败，请重试。');}
    finally{saving.current=false;setBusy(false);}
  }
  const disabled=isText?(!body.trim() || (mode==='section' && !title.trim())):isLink?!href:!files.length;
  const placeholders:Partial<Record<DraftKind,string>>={note:'写下需要收藏的内容…',section:'写下本章内容…',highlight:'粘贴希望保留的原文…',grid:'粘贴表头和数据行，可使用 Markdown 表格或从电子表格复制。',html:'粘贴 HTML 文档或片段…'};
  return <CollectionDialog title={mode==='file'?'添加文件':'添加'+draftLabels[mode]} onClose={onClose} busy={busy}>
    <form className="qsc-form" onSubmit={submit}>
      {isText && <><label>资料标题{mode==='section'?'':'（可选）'}<input aria-label="资料标题" autoFocus={mode==='section'} disabled={busy} maxLength={150} placeholder="填写标题" value={title} onChange={event=>setTitle(event.target.value)}/></label>
        <textarea className="qsc-note-input" aria-label="内容" disabled={busy} autoFocus={mode!=='section'} required rows={7} placeholder={placeholders[mode]} value={body} onChange={event=>setBody(event.target.value)}/>
        <small className="qcl-counter">{Array.from(body).length} 字</small></>}
      {mode==='place'&&<div className="qsc-select-place">
        <PlaceSelect label="地点" value={picked?.label??''} place={picked} disabled={busy} caption={picked?.label||'搜索地点'}
          onPick={p=>{pick(p);setLink(travelMapsUrl(pickedPoint(p)));setError('')}}/>
      </div>}
      {isLink && <label>{mode==='place'?'地图链接':'网页地址'}<input aria-label={mode==='place'?'地图链接':'网页地址'} disabled={busy} type="url" required autoFocus placeholder="https://" value={link} onChange={event=>{pick(undefined);setLink(event.target.value);setError('')}}/></label>}
      {mode==='file'?<>
        <CollectionFileDrop choose={append} busy={busy}/>
        {files.length>0 && <ul className="qsc-pending">{files.map((file,index)=><li key={index}><span>{file.name}</span><small>{fileSize(file.size)}</small><button type="button" disabled={busy} aria-label={(busy?(index<progress?'已保存 ':index===progress?'正在保存 ':'等待保存 '):'移除 ')+file.name}
          onClick={()=>setFiles(list=>list.filter((_,i)=>i!==index))}><Icon name={busy?(index<progress?'check':'attachment'):'close'} size={14}/></button></li>)}</ul>}
        {busy&&<progress aria-label="文件保存进度" max={files.length} value={progress}/>}
      </>:isLink?<details className="qsc-extra" key={mode}><summary>添加标题或备注</summary>
        <label>资料标题<input disabled={busy} maxLength={150} value={title} onChange={event=>setTitle(event.target.value)}/></label>
        {isLink && <label>备注<textarea rows={2} disabled={busy} value={note} onChange={event=>setNote(event.target.value)}/></label>}
      </details>:null}
      {error && <p role="alert">{error}</p>}
      <footer className="qsc-form-actions"><span><Icon name="folder" size={14}/>{folder?.name || snapshot.project.name}</span>
        <button className="qsc-primary" disabled={busy || disabled}>{busy?(mode==='file'?`正在保存 ${progress}/${files.length}`:'正在保存…'):(mode==='file'&&files.length>1?`添加 ${files.length} 份资料`:'保存资料')}</button></footer>
    </form>
  </CollectionDialog>;
}

function CollectionCard({item,projectId,library,tags,open}:{
  item:ProjectCollectionItem;projectId:string;library:KnowledgeLibrary;tags:CollectionTag[];open:()=>void;
}) {
  const file=item.files?.[0],copy=collectionCopy(item);
  const receipt=materialReadReceipt(library,projectId,item);
  const format=copy.stays?'住宿':materialFormat(item);
  const link=!file && !collectionPlace(item.text) && singleLink(item);
  const notes=link && item.text.trim().split('\n').slice(1).join(' ').trim();
  return <>
    <button type="button" className="qsc-item" onClick={open} aria-label={copy.title}>
      <span className="qsc-card-meta">
        <span data-format={format}>{copy.stays?<CollectionGlyph name="bed" size={15}/>:<FormatGlyph format={formatsFor(item)[0]} item={item}/>}{format}</span>
        <time dateTime={item.at}>{formatDate(item.at)}</time>
      </span>
      <strong title={copy.title}>{copy.title}</strong>
    </button>
    {item.flight?<FlightItineraryCard fields={item.flight}/>:
      file?<ProjectCollectionFileSample source={collectionFile(projectId,item,file)}/>:
      link?<span className="qsc-sample-prose">{notes || (copy.title!==new URL(link).hostname ? new URL(link).hostname : link)}</span>:
      copy.summary!==undefined ? copy.summary && <span className="qsc-sample-prose">{copy.summary}</span>:
      <CollectionTextPreview text={item.text} title={item.title} quote={!!item.quoteId} sample point={item.tripMap?.from}/>}
    <div className="qsc-card-foot">
      {item.source!=='project' && <span>{item.flight?'任务收藏':collectionSourceLabels[item.source]}</span>}
      {receipt&&<span className="qor-file-status" data-status={receipt.status}>{item.projectFile?'项目原件 · ':''}{receipt.label}</span>}
      <ProjectMaterialInsightLabel item={item} library={library} projectId={projectId}/>
      {tags.slice(0,2).map(tag=><TagChip key={tag.id} tag={tag}/>)}{tags.length>2&&<span>+{tags.length-2}</span>}
    </div>
  </>;
}

export type CollectionNavigation = {back:()=>boolean};

interface Props {
  snapshot:Snapshot;
  initialItemId?:string;
  navigation?:Ref<CollectionNavigation>;
  title?:string;
  embedded?:boolean;
  travel?:boolean;
  onOpenTrip?:(destination:string)=>void;
  onGuide?:()=>void;
  onOpenNote?:OpenCollectionNote;
  onOpenTask?:(taskId:string,itemId?:string)=>void;
}

export function ProjectSpaceCollection({snapshot,initialItemId,navigation,title,embedded,travel,onOpenNote,onOpenTask,onOpenTrip,onGuide}:Props) {
  const {library,ready,error}=useKnowledgeLibrary();
  const report=library.notes.find(note=>note.id===analysisNoteId(snapshot.project.id)&&!note.archivedAt);
  const items=useMemo(()=>getProjectSpaceCollection(library,snapshot.project.id,snapshot),[library,snapshot]);
  const index=useMemo(()=>projectCollectionIndex(library,snapshot.project.id),[library,snapshot.project.id]);
  const [folderId,setFolderId]=useState<string>();
  const folder=index.folders.find(row=>row.id===folderId);
  const [mode,setMode]=useState<CollectionPreviewMode>(initialItemId?'notes':'cards');
  const [query,setQuery]=useState(''),[expandedFolders,expandFolders]=useState(false);
  const [creating,setCreating]=useState<{kind:DraftKind;files?:File[]}>(),[selected,setSelected]=useState(initialItemId),[panel,setPanel]=useState<OrganizerPanel>();
  const [reading,setReading]=useState(!!initialItemId),[limit,setLimit]=useState(30),[message,setMessage]=useState('');
  const [removal,setRemoval]=useState<{kind:'item';item:ProjectCollectionItem}|{kind:'folder';folder:CollectionFolder}>();
  const [removing,setRemoving]=useState(false),[removeError,setRemoveError]=useState('');
  const [composeTrip,setComposeTrip]=useState(false);
  const [uploaded,remember]=useState<string[]>([]);
  const [uploadReceipt,setUploadReceipt]=useState('');
  const batch=items.filter(item=>uploaded.includes(item.id));
  const section=useRef<HTMLElement>(null);
  const previousMode=useRef<CollectionPreviewMode|undefined>(undefined);
  const root=useRef({query:'',limit:30});
  const cards=mode==='cards',unfiled=folderId===unfiledMaterials;
  const bodyRef=useSurfaceChange<HTMLDivElement>(mode+'|'+(folderId??''),'page');
  const term=query.trim().toLocaleLowerCase();
  const {groups,scope,visible,tagMap}=useMemo(()=>{
    const ids=new Set(items.map(item=>item.id));
    const assigned=new Set(index.folders.flatMap(row=>row.itemIds));
    const other=items.filter(item=>!assigned.has(item.id));
    const tagMap=new Map(index.tags.map(tag=>[tag.id,tag]));
    const folderItems=new Set(folder?.itemIds);
    const scope=folder?items.filter(item=>folderItems.has(item.id)):unfiled?other:items;
    const matches=(value?:string)=>!!value?.toLocaleLowerCase().includes(term);
    const tagged=(tags?:string[])=>tags?.some(id=>matches(tagMap.get(id)?.name));
    const groups=folder||unfiled ? [] : index.folders.filter(row=>!term || matches(row.name) || tagged(row.tagIds))
      .map(row=>({folder:row,count:row.itemIds.filter(id=>ids.has(id)).length}));
    if(!folder&&!unfiled&&other.length&&index.folders.length&&(!term||matches('待归档'))){
      groups.push({folder:{id:unfiledMaterials,name:'待归档',icon:'folder',itemIds:[],tagIds:[]},count:other.length});
    }
    const visible=!term ? scope : scope.filter(item=>matches(item.title)||matches(item.text)||matches(item.noteTitle)||
      item.files?.some(file=>matches(file.name))||tagged(index.itemTags[item.id])||matches(collectionCopy(item).title));
    return {groups,scope,visible,tagMap};
  },[items,index,folder,unfiled,term]);
  const tagsFor=(ids:string[]=[])=>ids.flatMap(id=>tagMap.get(id)??[]);
  const tripItems=visible.filter(isTripMaterial);
  const compose=onOpenTrip && tripItems.length ? ()=>setComposeTrip(true) : undefined;
  const showTripAction=travel || tripItems.some(item=>item.tripMap || item.tripPictures?.length);
  const missing=selected && !visible.some(item=>item.id===selected);
  const active=missing?undefined:visible.find(item=>item.id===selected)??visible[0];
  const shown=Math.max(limit,selected?visible.findIndex(item=>item.id===selected)+1:0);
  function focusSelection() {
    const host=section.current;
    const selectedRow=host?.querySelector<HTMLElement>('.qsc-list > [data-selected=true] button');
    const back=host?.querySelector<HTMLElement>('.qsc-reader-back');
    if(back?.getClientRects().length) {back.focus();return;}
    const target=selectedRow??host?.querySelector<HTMLElement>('.qsc-list button')??
      host?.querySelector<HTMLElement>('.qcf-folder-open,.qsc-drop')??
      host?.querySelector<HTMLElement>('.qcl-menu-primary summary');
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'nearest'});
  }
  // Move focus in the same render as the reader. A quick Escape must
  // return to the list instead of clearing the still-focused search field.
  const restoreSelection=useRef(false);
  useLayoutEffect(()=>{
    if(!restoreSelection.current)return;
    restoreSelection.current=false;
    focusSelection();
  });
  function choose(item:ProjectCollectionItem) {
    if(reading && selected===item.id){focusSelection();return;}
    if(!reading)previousMode.current=mode;
    restoreSelection.current=true;
    setMode('notes');setSelected(item.id);setReading(true);
  }
  function changeFolder(id?:string) {
    if(id)root.current={query,limit};
    previousMode.current=undefined;
    setFolderId(id);setSelected(undefined);setReading(false);setMessage('');
    setQuery(id?'':root.current.query);
    setLimit(id?30:root.current.limit);
    requestAnimationFrame(()=>{
      const host=section.current;
      const returning=folderId && !id && host?.querySelector<HTMLElement>(`[data-folder-id="${CSS.escape(folderId)}"] .qcf-folder-open`);
      const next=returning||host?.querySelector<HTMLElement>('.qsc-heading-start button,.qsc-preview-title,.qd-directory-field input,.qcl-menu-primary summary');
      next?.focus({preventScroll:true});
      next?.scrollIntoView({block:'nearest'});
    });
  }
  function preview(next:CollectionPreviewMode) {
    previousMode.current=undefined;
    if(selected && (reading||mode!==next))restoreSelection.current=true;
    setMode(next);setReading(false);
  }
  function back() {
    // A direct link from the plan or itinerary belongs to the project history.
    if(reading && previousMode.current)preview(previousMode.current);
    else if(folderId)changeFolder();
    else return false;
    return true;
  }
  useImperativeHandle(navigation,()=>({back}));
  function filter(value:string) {
    previousMode.current=undefined;
    setQuery(value);setSelected(undefined);setReading(false);setLimit(30);setMessage('');
  }
  function newMaterials(kind:DraftKind='note',files?:File[]) {setCreating({kind,files});setMessage('');}
  async function remove() {
    if(!removal || removing)return;
    setRemoving(true);setRemoveError('');
    try {
      if(removal.kind==='folder'){await removeCollectionFolder(snapshot.project,removal.folder.id);changeFolder();}
      else {
        await removeCollectionMaterial(snapshot.project,removal.item);
        setSelected(undefined);setReading(false);
        if(previousMode.current)setMode(previousMode.current);
        previousMode.current=undefined;
        requestAnimationFrame(focusSelection);
      }
      setRemoval(undefined);setMessage(removal.kind==='folder'?'已删除收藏夹，资料已保留。':'已移出项目收藏。');
    } catch(cause){setRemoveError(cause instanceof Error?cause.message:'操作失败，请重试。');}
    finally{setRemoving(false);}
  }
  return <section ref={section} className={'qsc-collection'+(reading&&active?' is-reading':'')} aria-label="项目资料"
    onKeyDown={event=>{
      if(event.key!=='Escape'||event.defaultPrevented||event.nativeEvent.isComposing||
        document.querySelector('dialog[open],:popover-open')||!section.current?.contains(event.target as Node))return;
      if(!reading&&!folderId)return;
      event.preventDefault();event.stopPropagation();
      if(!back())preview('notes');
    }}>
    <CollectionPreviewHeader title={title} mode={mode} onPreview={preview} hasItems={scope.length>0||groups.length>0||!!query||(!folder&&index.folders.length>0)}
      folder={folder?.name??(unfiled?'待归档':undefined)} onBack={()=>changeFolder()} query={query} onQuery={filter} onFirst={focusSelection}
      onEnter={()=>{if(visible.length)choose(visible[0]);else if(groups.length)changeFolder(groups[0].folder.id);}}
      folderMenu={folder&&<CollectionMenu label="收藏夹操作" trigger={<Icon name="chevron-down" size={16}/>}>{close=><>
        <button type="button" onClick={()=>{close();setPanel({mode:'items',folder});}}><Icon name="folder" size={15}/>管理资料</button>
        <button type="button" onClick={()=>{close();setPanel({mode:'folder',entry:folder});}}><Icon name="pencil" size={15}/>编辑收藏夹</button>
        <button className="qcl-remove-folder" type="button" onClick={()=>{close();setRemoveError('');setRemoval({kind:'folder',folder});}}><Icon name="trash" size={15}/>删除收藏夹</button>
      </>}</CollectionMenu>}>
      {showTripAction && compose && <button type="button" className="qsc-header-action" aria-label="合成行程攻略" title="合成行程攻略" onClick={compose}><Icon name="map" size={16}/><span>合成行程攻略</span></button>}
      {onGuide&&!travel&&items.some(item=>item.files?.length)&&<OrganizeProjectOutcome snapshot={snapshot} checkFiles
        current={report?.projectOutcome??report?.projectOutcomeDraft}
        onSaved={onGuide}/>}
      <CollectionAddMenu onCompose={showTripAction?undefined:compose} onAdd={newMaterials} onNewFolder={()=>setPanel({mode:'folder'})} onManageTags={()=>setPanel({mode:'tags'})}/>
    </CollectionPreviewHeader>
    {!embedded && <ProjectChoices snapshot={snapshot} library={library} onOpenMaterial={id=>{
      const item=items.find(row=>row.id===id);
      if(item){setFolderId(undefined);setQuery('');choose(item);}
    }}/>}
    {batch.length>0&&batch.length===uploaded.length&&<div className="qpm-uploaded" tabIndex={-1}>
      <span role="status"><Icon name="check-circle" size={16}/>{uploadReceipt}</span>
      <ProjectMaterialActions snapshot={snapshot} items={batch} onTask={onOpenTask} onDone={()=>remember([])}/>
      {onOpenNote&&<ReferenceInTrip compact snapshot={snapshot} library={library} items={batch} open={onOpenNote}/>}
      <button type="button" className="qsc-keep" onClick={()=>remember([])} title="仅收藏" aria-label="仅收藏"><Icon name="close" size={15}/></button>
    </div>}
    <div className="qsc-preview-body" ref={bodyRef}>
      {error?<p role="alert">{error}</p>:!ready?<LoadingState>正在读取资料</LoadingState>:<>
        {missing&&<p role="status" className="qsc-missing">{items.some(row=>row.id===selected)?'这份资料已不在当前列表。':'这份资料已移出项目，原引用已保留。'}
          <button type="button" onClick={()=>changeFolder()}>查看现有资料</button></p>}
        {groups.length>0 && <ul className="qcf-folders" aria-label="收藏夹">
          {groups.slice(0,expandedFolders?undefined:6).map(({folder:group,count})=>
            <CollectionFolderCard key={group.id} folder={group} count={count} tags={tagsFor(group.tagIds)}
              onOpen={()=>changeFolder(group.id)} onEdit={group.id===unfiledMaterials?undefined:()=>setPanel({mode:'folder',entry:group})}/>)}
          {groups.length>6&&<li><button type="button" aria-expanded={expandedFolders} className="qsc-more" onClick={()=>expandFolders(!expandedFolders)}>
            {expandedFolders?'收起收藏夹':'另有 '+(groups.length-6)+' 个收藏夹'}<Icon name="chevron-down" size={14}/></button></li>}
        </ul>}
        {!!term && !!(groups.length||visible.length) && <span className="qsc-results-count" role="status">
          {[groups.length&&groups.length+' 个收藏夹',visible.length&&visible.length+' 份匹配资料'].filter(Boolean).join(' · ')}
        </span>}
        {visible.length>0 && <div className={cards?'qsc-card-preview':'qsc-split'}>
          <div className={cards?undefined:'qsc-browser'}>
            <ul className="qsc-list" aria-label={cards?'资料卡片':'资料列表'}>{visible.slice(0,shown).map(item=>{
              const current=item.id===(cards?selected:active?.id);
              return <li key={item.id} className={cards&&item.flight?'qsc-flight':undefined} data-added={uploaded.includes(item.id)||undefined} data-selected={current}>
                {cards ? <CollectionCard item={item} projectId={snapshot.project.id} library={library}
                  tags={tagsFor(index.itemTags[item.id])} open={()=>choose(item)}/> :
                  <CollectionRow item={item} selected={current} insight={materialReadReceipt(library,snapshot.project.id,item)?.label??cachedMaterialInsight(library,snapshot.project.id,item)?.points[0]?.text} onOpen={()=>choose(item)}/>}
              </li>;
            })}</ul>
            {visible.length>shown && <button type="button" className="qsc-more" onClick={()=>setLimit(shown+30)}>加载更多 · 还有 {visible.length-shown} 份</button>}
          </div>
          {!cards && active && <CollectionReader related={visible} choose={choose} key={active.id} item={active} library={library} snapshot={snapshot}
            onOpenNote={onOpenNote} onOpenTask={onOpenTask} tags={tagsFor(index.itemTags[active.id])}
            onOrganize={index.folders.length||index.tags.length?()=>setPanel({mode:'file',item:active}):undefined}
            onRemove={()=>{setRemoveError('');setRemoval({kind:'item',item:active});}}
            onBack={()=>preview(previousMode.current??'notes')}/>}
        </div>}
        {!visible.length && term && !groups.length && <div className="qsc-empty" role="status">
          <p>没有匹配的资料</p><button type="button" onClick={()=>{filter('');section.current?.querySelector<HTMLInputElement>('.qd-directory-field input')?.focus();}}>查看全部资料</button>
        </div>}
        {!scope.length && !term && <div className="qsc-empty"><p>{folder?'收藏夹中还没有资料':unfiled?'所有资料都已归档':'项目中还没有资料'}</p>
          <CollectionFileDrop empty choose={files=>newMaterials('file',files)}/>
          {folder && items.length>0 && <button type="button" onClick={()=>setPanel({mode:'items',folder})}>从项目资料中选择</button>}</div>}
      </>}
      {message && <p className="qsc-feedback" role="status">{message}</p>}
    </div>
    {composeTrip && onOpenTrip && <CollectionTripDialog snapshot={snapshot} items={tripItems}
      days={readTripPlan(library,snapshot.project.id,snapshot.project.name).days} onClose={()=>setComposeTrip(false)}
      onSaved={destination=>{setComposeTrip(false);onOpenTrip(destination);}}/>}
    {creating && <NewCollectionRecord snapshot={snapshot} mode={creating.kind} initialFiles={creating.files} folder={folder} onClose={()=>setCreating(undefined)} onSaved={(ids,count)=>{
      const added=ids?.filter(id=>!items.some(item=>item.id===id)).length??0;
      const reused=(count??0)-added;
      setUploadReceipt([added>0&&'已加入 '+added+' 份资料',reused>0&&'已复用 '+reused+' 份原件'].filter(Boolean).join(' · '));
      filter('');remember(ids??[]);setCreating(undefined);
      if(ids)requestAnimationFrame(()=>section.current?.querySelector<HTMLElement>('.qpm-uploaded')?.focus());
      else setMessage('已添加到'+(folder?.name??'项目资料')+'。');
    }}/>}
    {removal && createPortal(<ConfirmDialog className="qcl-confirm" destructive title={removal.kind==='folder'?'删除收藏夹？':'移出项目收藏？'} subject={removal.kind==='folder'?removal.folder.name:collectionCopy(removal.item).title}
      text={removal.kind==='folder'?'夹内资料仍可在「全部资料」中查看。':'仅移除这份资料在本项目中的收藏，来源内容会保留。'} confirmLabel={removal.kind==='folder'?'确认删除':'确认移除'}
      error={removeError} busy={removing} onClose={()=>setRemoval(undefined)} onConfirm={()=>void remove()}/>,document.body)}
    {panel && <CollectionOrganizer key={panel.mode} panel={panel} setPanel={setPanel} items={items} index={index} project={snapshot.project}/>}
  </section>;
}
