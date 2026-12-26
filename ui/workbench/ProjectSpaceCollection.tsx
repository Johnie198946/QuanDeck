import { LoadingState } from '../../src/components/ui/LoadingState';
import {ProjectMaterialActions} from './ProjectMaterialActions';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {alreadyCollected,tripProjectMaterials} from '../../src/data/projections/tripProjectMaterials';
import {linkedTripNote} from '../../src/data/projections/projectSpaceCollection';
import {referenceTripMaterials} from '../../src/data/tripReferences';
import {ProjectChoices} from '../../src/components/projects/ProjectChoices';
import {collectionCopy} from '../../src/data/collectionCopy';
import inn from '../../src/assets/route-landmarks/machiya-inn.webp';
import {CollectionReading} from './CollectionReading';
import {previewTitle} from './previewText';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { CollectionFolderCard, CollectionOrganizer, TagChip, allMaterials, unfiledMaterials, type OrganizerPanel } from './ProjectCollectionOrganizer';
import type { CollectionFolder } from '../../src/data/projectCollectionIndex';
import {CollectionTripDialog} from './CollectionTripDialog';
import {readTripPlan} from './tripPlanStore';
import { CollectionDialog } from './ProjectCollectionDialog';
import { LinkCard, safeNoteUrl } from '../../src/components/knowledge/NoteInlineCards';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import {SavedDirectionsMap} from './TaskResultRouteMap';
import {FlightItineraryCard} from './CheckFlight';
import {CollectionTextPreview} from './CollectionTextPreview';
import {CollectionPreviewHeader, type CollectionPreviewMode} from './CollectionPreviewHeader';
import { CollectionAddMenu } from './CollectionMenus';
import {collectionPlace} from './collectionPlace';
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
export type OpenCollectionNote=(id:string|{noteId:string;progressId:string},todoId?:string,lineIndex?:number,quote?:string,selection?:NoteSelection,answerId?:string,tripSources?:boolean)=>void;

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
  onBack:()=>void;
}

function CollectionReader({related,choose,item,snapshot,library,onOpenNote,onOpenTask,onBack,onRemove}:ReaderProps) {
  const [fileIndex,setFileIndex]=useState(0),[downloadError,setDownloadError]=useState('');
  const files=item.files??[], activeFile=files[fileIndex];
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
      <div className="qsc-reader-byline"><span>{copy.stays?<><CollectionGlyph name="bed" size={15}/>住宿</>:<><FormatGlyph format={formatsFor(item)[0]}/>{materialFormat(item)}</>}</span>{date && <time dateTime={item.at}>{date}</time>}</div>
      <h3>{copy.title}</h3>
      <div className="qsc-attribution">
        {item.noteId && item.source==='note' && onOpenNote?<button type="button" onClick={openSource} title="打开来源笔记"><Icon name="pencil" size={14}/>{item.noteTitle || '来源笔记'}<Icon name="external" size={12}/></button>
          : item.taskId && onOpenTask ? <button type="button" onClick={()=>onOpenTask(item.taskId!,item.itemId)}><Icon name="check-square" size={14}/>{snapshot.tasks[item.taskId]?.title || '来源任务'}<Icon name="external" size={12}/></button>
          : <span>{item.flight?'任务收藏':collectionSourceLabels[item.source]}</span>}
        <ProjectMaterialActions snapshot={snapshot} items={[item]} onTask={onOpenTask}/>
        {onOpenNote&&!item.flight&&<ReferenceInTrip snapshot={snapshot} library={library} items={[item]} open={onOpenNote} fileId={activeFile?.id}/>}
        {!item.flight && <button type="button" className="qsc-remove-item" onClick={onRemove} aria-label="移出项目收藏" title="移出项目收藏"><Icon name="trash" size={14}/></button>}
      </div>
    </header>
    <div className="qsc-reading-body" hidden={copy.summary===''}>
      {href && <><LinkCard url={href} label={new URL(href).hostname}/><SavedDirectionsMap text={href}/></>}
      {(body || item.flight) && <CollectionReading item={item} body={body} related={related} choose={choose}/>}
      {files.length>1 && <label className="qsc-file-chooser">附件<select value={fileIndex} onChange={event=>{setFileIndex(Number(event.target.value));setDownloadError('');}}>
        {files.map((file,index)=><option key={file.id} value={index}>{file.name}</option>)}</select></label>}
      {data && <section className="qsc-document" aria-label={'附件预览 · '+data.file.name}>
        <div className="qsc-document-bar"><span>{files.length===1 && item.title===data.file.name?fileSize(data.file.size):data.file.name+' · '+fileSize(data.file.size)}</span>
          <button type="button" onClick={()=>{setDownloadError('');void downloadMaterialFile(data).catch(cause=>setDownloadError(cause instanceof Error?cause.message:'原件下载失败'));}}>下载原件<Icon name="external" size={12}/></button></div>
        <MaterialFileBody key={data.file.id} source={data}/>
        {downloadError && <p role="alert">{downloadError}</p>}
      </section>}
      {!body && !href && !files.length && <p className="qsc-muted">这份资料只有标题。</p>}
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

function NewCollectionRecord({snapshot,mode,folder,onClose,onSaved,initialFiles}:{snapshot:Snapshot;mode:DraftKind;folder?:CollectionFolder;onClose:()=>void;onSaved:(ids?:string[])=>void;initialFiles?:File[]}) {
  const isLink=mode==='link' || mode==='place';
  const isText=!isLink && mode!=='file';
  const [title,setTitle]=useState(''),[body,setBody]=useState(''),[link,setLink]=useState(''),[note,setNote]=useState('');
  const [files,setFiles]=useState<File[]>(initialFiles??[]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0);
  const saving=useRef(false);
  const href=safeNoteUrl(link.trim());
  function append(batch:File[]) {
    setFiles(prev=>[...prev,...batch.filter(file=>!prev.some(old=>old.name===file.name && old.size===file.size && old.lastModified===file.lastModified))]);
    setError('');
  }
  async function submit(event:FormEvent) {
    event.preventDefault();
    if(saving.current)return;
    saving.current=true;setBusy(true);setError('');setProgress(0);
    try{
      if(mode==='file')return onSaved(await uploadProjectCollectionFiles(snapshot.project,files,setProgress,folder?.id));
      else if(isLink){
        if(!href)throw Error('请输入有效的 http 或 https 链接。');
        const place=collectionPlace(href);
        if(mode==='place' && !place)throw Error('请粘贴含地点名、地点编号或坐标的地图链接。');
        await addProjectCollectionRecord(snapshot.project,title.trim() || place?.label || place?.point || new URL(href).hostname,[href,note.trim()].filter(Boolean).join('\n\n'),folder?.id);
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
      {isLink && <label>{mode==='place'?'地图链接':'网页地址'}<input aria-label={mode==='place'?'地图链接':'网页地址'} disabled={busy} type="url" required autoFocus placeholder="https://" value={link} onChange={event=>setLink(event.target.value)}/></label>}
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

interface Props {
  snapshot:Snapshot;
  initialItemId?:string;
  initialMode?:CollectionPreviewMode;
  title?:string;
  onOpenTrip?:(destination:string)=>void;
  onOpenNote?:OpenCollectionNote;
  onOpenTask?:(taskId:string,itemId?:string)=>void;
}

export function ProjectSpaceCollection({snapshot,initialItemId,initialMode,title,onOpenNote,onOpenTask,onOpenTrip}:Props) {
  const {library,ready,error}=useKnowledgeLibrary();
  const items=useMemo(()=>getProjectSpaceCollection(library,snapshot.project.id,snapshot),[library,snapshot]);
  const index=useMemo(()=>projectCollectionIndex(library,snapshot.project.id),[library,snapshot.project.id]);
  const [folderId,setFolderId]=useState<string|undefined>(initialItemId || initialMode==='notes'?allMaterials:undefined);
  const folder=index.folders.find(row=>row.id===folderId);
  const [creating,setCreating]=useState<{kind:DraftKind;files?:File[]}>(),[selected,setSelected]=useState(initialItemId),[panel,setPanel]=useState<OrganizerPanel>();
  const [reading,setReading]=useState(!!initialItemId),[limit,setLimit]=useState(30),[message,setMessage]=useState('');
  const [removal,setRemoval]=useState<{kind:'item';item:ProjectCollectionItem}|{kind:'folder';folder:CollectionFolder}>();
  const [removing,setRemoving]=useState(false),[removeError,setRemoveError]=useState('');
  const [composeTrip,setComposeTrip]=useState(false);
  const [uploaded,remember]=useState<string[]>([]);
  const batch=items.filter(item=>uploaded.includes(item.id));
  const section=useRef<HTMLElement>(null);
  const assigned=useMemo(()=>new Set(index.folders.flatMap(folder=>folder.itemIds)),[index]);
  const itemTags=(id:string)=>index.tags.filter(tag=>index.itemTags[id]?.includes(tag.id));
  const unfiled=items.filter(item=>!assigned.has(item.id));
  const visible=folder ? items.filter(item=>folder.itemIds.includes(item.id))
    : folderId===unfiledMaterials ? unfiled : items;
  const tripItems=visible.filter(isTripMaterial);
  const active=selected?visible.find(item=>item.id===selected):visible[0];
  const system=(id:string,name:string,entries:ProjectCollectionItem[])=>({id,name,icon:'folder' as const,items:entries,itemIds:entries.map(item=>item.id),tagIds:[],builtin:true});
  const cards=[...index.folders.map(folder=>({...folder,items:items.filter(item=>folder.itemIds.includes(item.id)),builtin:false})),
    ...(unfiled.length && index.folders.length?[system(unfiledMaterials,'待归档',unfiled)]:[])];
  function choose(item:ProjectCollectionItem) {
    if(!folderId)setFolderId(allMaterials);
    setSelected(item.id);setReading(true);
    requestAnimationFrame(()=>{const back=section.current?.querySelector<HTMLButtonElement>('.qsc-reader-back');if(back?.offsetParent)back.focus();});
  }
  function go(id?:string) {
    setFolderId(id);
    setSelected(undefined);
    setReading(false);
    setLimit(30);
    setMessage('');
  }
  function newMaterials(kind:DraftKind='note',files?:File[]) {setCreating({kind,files});setMessage('');}
  async function remove() {
    if(!removal || removing)return;
    setRemoving(true);setRemoveError('');
    try {
      if(removal.kind==='folder'){await removeCollectionFolder(snapshot.project,removal.folder.id);go();}
      else {await removeCollectionMaterial(snapshot.project,removal.item);setSelected(undefined);setReading(false);}
      setRemoval(undefined);setMessage(removal.kind==='folder'?'已删除收藏夹，资料已保留。':'已移出项目收藏。');
    } catch(cause){setRemoveError(cause instanceof Error?cause.message:'操作失败，请重试。');}
    finally{setRemoving(false);}
  }
  return <section ref={section} className={'qsc-collection'+(reading?' is-reading':'')} aria-label="项目资料">
    <CollectionPreviewHeader title={title} mode={folderId?'notes':'cards'} onPreview={mode=>go(mode==='notes' ? allMaterials : undefined)}>
      {onOpenTrip && tripItems.length>0 && <button type="button" className="qsc-header-action" onClick={()=>setComposeTrip(true)}>合成行程攻略</button>}
      <CollectionAddMenu onAdd={newMaterials} onNewFolder={()=>setPanel({mode:'folder'})} onManageTags={()=>setPanel({mode:'tags'})}/>
    </CollectionPreviewHeader>
    <ProjectChoices snapshot={snapshot} library={library} onOpenMaterial={id=>{
      const item=items.find(row=>row.id===id);
      if(item){setFolderId(allMaterials);choose(item);}
    }}/>
    {batch.length>0&&batch.length===uploaded.length&&<div className="qpm-uploaded" tabIndex={-1}>
      <span role="status"><Icon name="check-circle" size={16}/>已加入 {batch.length} 份资料</span>
      <ProjectMaterialActions snapshot={snapshot} items={batch} onTask={onOpenTask} onDone={()=>remember([])}/>
      {onOpenNote&&<ReferenceInTrip compact snapshot={snapshot} library={library} items={batch} open={onOpenNote}/>}
      <button type="button" className="qsc-keep" onClick={()=>remember([])} title="仅收藏" aria-label="仅收藏"><Icon name="close" size={15}/></button>
    </div>}
    <div className="qsc-preview-body">
      {error?<p role="alert">{error}</p>:!ready?<LoadingState>正在读取资料</LoadingState>:<>
        {selected&&!active&&<p role="status" className="qsc-empty">这份资料已移出项目，原引用已保留。
          <button type="button" onClick={()=>go(allMaterials)}>查看现有资料</button></p>}
        {folderId && folderId!==allMaterials && <div className="qsc-folder-toolbar">
          <h2 title={folder?.name}>{previewTitle(folder?.name ?? '待归档')}</h2>
          {folder && <><button type="button" className="qcf-secondary" onClick={()=>setPanel({mode:'items',folder})}><Icon name="folder" size={14}/>管理资料</button>
            <button className="qcl-remove-folder" type="button" aria-label="删除收藏夹" title="删除收藏夹" onClick={()=>{setRemoveError('');setRemoval({kind:'folder',folder});}}><Icon name="trash" size={15}/></button></>}
        </div>}
        {!folderId && cards.length>0 && <ul className="qcf-folders" aria-label="收藏夹">{cards.map(card=><CollectionFolderCard key={card.id} folder={card} projectId={snapshot.project.id}
          tags={index.tags.filter(tag=>card.tagIds.includes(tag.id))} onOpen={()=>go(card.id)} onEdit={card.builtin?undefined:()=>setPanel({mode:'folder',entry:card})}/>)}</ul>}
        {visible.length>0?<div className={folderId?'qsc-split':'qsc-card-preview'}>
          <div className={folderId?'qsc-browser':undefined}><ul className="qsc-list" aria-label={folderId?'资料列表':'资料卡片'}>{visible.slice(0,limit).map(item=>{
            const file=item.files?.[0];
            const copy=collectionCopy(item);
            const ticket=!folderId && item.flight;
            return <li key={item.id} className={ticket?'qsc-flight':undefined} data-added={uploaded.includes(item.id)||undefined} data-selected={!!folderId && item.id===active?.id}>
              <button type="button" className="qsc-item" onClick={()=>choose(item)} aria-current={(!!folderId && item.id===active?.id) || undefined}>
                <span className="qsc-card-meta"><span>{copy.stays?<><CollectionGlyph name="bed" size={15}/>住宿</>:<><FormatGlyph format={formatsFor(item)[0]}/>{materialFormat(item)}</>}</span><time dateTime={item.at}>{formatDate(item.at)}</time></span>
                <strong title={copy.title}>{copy.title}</strong>
                {copy.summary!==undefined ? copy.summary && <span className="qsc-sample-prose">{copy.summary}</span>
                  : !ticket && !file && <CollectionTextPreview text={item.text} title={item.title} quote={!!item.quoteId} sample/>}
              </button>
              {ticket && <FlightItineraryCard fields={ticket}/>}
              {file && <ProjectCollectionFileSample source={collectionFile(snapshot.project.id,item,file)}/>}
              <div className="qsc-card-foot"><span>{item.flight?'任务收藏':collectionSourceLabels[item.source]}</span><ProjectMaterialInsightLabel item={item} library={library} projectId={snapshot.project.id}/>
                {itemTags(item.id).slice(0,2).map(tag=><TagChip key={tag.id} tag={tag}/>)}</div>
            </li>;
          })}</ul>{visible.length>limit && <button type="button" className="qsc-more" onClick={()=>setLimit(n=>n+30)}>加载更多 · 还有 {visible.length-limit} 份</button>}</div>
          {folderId && active && <CollectionReader related={visible} choose={choose} key={active.id} item={active} library={library} snapshot={snapshot} onOpenNote={onOpenNote} onOpenTask={onOpenTask}
            onRemove={()=>{setRemoveError('');setRemoval({kind:'item',item:active});}} onBack={()=>{setReading(false);requestAnimationFrame(()=>section.current?.querySelector<HTMLButtonElement>('.qsc-item[aria-current="true"]')?.focus());}}/>}
        </div>:null}
        {!visible.length && (folderId || !cards.length || !items.length) && <div className="qsc-empty"><p>{!folderId || folderId===allMaterials?'项目中还没有资料':'收藏夹中还没有资料'}</p>
          <CollectionFileDrop empty choose={files=>newMaterials('file',files)}/>
          {folder && items.length>0 && <button type="button" onClick={()=>setPanel({mode:'items',folder})}>从项目资料中选择</button>}</div>}
      </>}
      {message && <p className="qsc-feedback" role="status">{message}</p>}
    </div>
    {composeTrip && onOpenTrip && <CollectionTripDialog snapshot={snapshot} items={tripItems}
      days={readTripPlan(library,snapshot.project.id,snapshot.project.name).days} onClose={()=>setComposeTrip(false)}
      onSaved={destination=>{setComposeTrip(false);onOpenTrip(destination);}}/>}
    {creating && <NewCollectionRecord snapshot={snapshot} mode={creating.kind} initialFiles={creating.files} folder={folder} onClose={()=>setCreating(undefined)} onSaved={ids=>{
      go(folderId);remember(ids??[]);setCreating(undefined);
      if(ids)requestAnimationFrame(()=>section.current?.querySelector<HTMLElement>('.qpm-uploaded')?.focus());
      else setMessage('已添加到'+(folder?.name??'项目资料')+'。');
    }}/>}
    {removal && createPortal(<ConfirmDialog className="qcl-confirm" destructive title={removal.kind==='folder'?'删除收藏夹？':'移出项目收藏？'} subject={removal.kind==='folder'?removal.folder.name:collectionCopy(removal.item).title}
      text={removal.kind==='folder'?'夹内资料仍可在「全部资料」中查看。':'仅移除这份资料在本项目中的收藏，来源内容会保留。'} confirmLabel={removal.kind==='folder'?'确认删除':'确认移除'}
      error={removeError} busy={removing} onClose={()=>setRemoval(undefined)} onConfirm={()=>void remove()}/>,document.body)}
    {panel && <CollectionOrganizer key={panel.mode} panel={panel} setPanel={setPanel} items={items} index={index} project={snapshot.project}/>}
  </section>;
}
