import { useMemo, useRef, useState, type FormEvent } from 'react';
import { CollectionFolderCard, CollectionOrganizer, TagChip, allMaterials, unfiledMaterials, type OrganizerPanel } from './ProjectCollectionOrganizer';
import { ProjectCollectionFilters, clearFacets } from './ProjectCollectionFilters';
import type { CollectionFolder } from '../../src/data/projectCollectionIndex';
import { CollectionDialog } from './ProjectCollectionDialog';
import { LinkCard, safeNoteUrl } from '../../src/components/knowledge/NoteInlineCards';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import {CollectionTextPreview} from './CollectionTextPreview';
import {CollectionAddMenu,CollectionMenu,CollectionSearch} from './CollectionMenus';
import {collectionPlace} from './collectionPlace';
import {draftLabels,formatDraft,type DraftKind} from './collectionText';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {createPortal} from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import { fileSize } from '../../src/data/outputFiles';
import { cachedMaterialInsight } from '../../src/data/materialInsight';
import type { KnowledgeLibrary } from '../../src/data/knowledgeNotes';
import type { Snapshot } from '../../src/data/types';
import { downloadMaterialFile, MaterialFileBody } from './MaterialPreview';
import { attachmentFormat, FormatGlyph, formatsFor, materialFormat, singleLink } from './collectionPresentation';
import { ProjectCollectionFileSample } from './ProjectCollectionFileSample';
import { ProjectMaterialInsightLabel, ProjectMaterialInsights } from './ProjectMaterialInsights';
import {
  addProjectCollectionRecord, collectionFile, collectionSourceLabels, getProjectSpaceCollection, projectCollectionIndex, removeCollectionFolder, removeCollectionMaterial, uploadProjectCollectionFiles,
  type ProjectCollectionItem,
} from './projectSpaceCollectionData';
import './project-space-collection.css';

const dateLabel=new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric'});
const formatDate=(at:string)=>Number.isFinite(Date.parse(at))?dateLabel.format(new Date(at)):'';
interface ReaderProps {
  item:ProjectCollectionItem;
  snapshot:Snapshot;
  library:KnowledgeLibrary;
  onOpenNote?:(id:string)=>void;
  onOpenTask?:(taskId:string,itemId?:string)=>void;
  format:string;
  onOrganize:()=>void;
  onRemove:()=>void;
  onBack:()=>void;
}

function CollectionReader({item,snapshot,library,onOpenNote,onOpenTask,format,onBack,onOrganize,onRemove}:ReaderProps) {
  const [fileIndex,setFileIndex]=useState(()=>Math.max(0,item.files?.findIndex(file=>attachmentFormat(file)===format)??0)),[downloadError,setDownloadError]=useState('');
  const files=item.files??[], activeFile=files[fileIndex];
  const data=activeFile?collectionFile(snapshot.project.id,item,activeFile):undefined;
  const place=collectionPlace(item.text);
  const href=!place && singleLink(item);
  const body=href?item.text.trim().split('\n').slice(1).join('\n').trim():item.text;
  const date=formatDate(item.at);
  return <article className="qsc-reader" aria-label="资料阅读">
    <header className="qsc-reader-head">
      <button type="button" className="qsc-reader-back" onClick={onBack}><Icon name="chevron-left" size={14}/>资料列表</button>
      <div className="qsc-reader-byline"><span><FormatGlyph format={formatsFor(item)[0]}/>{materialFormat(item)}</span>{date && <time dateTime={item.at}>{date}</time>}</div>
      <h3>{item.title}</h3>
      <div className="qsc-attribution">
        {item.noteId && item.source==='note' && onOpenNote?<button type="button" onClick={()=>onOpenNote(item.noteId!)} title="打开来源笔记"><Icon name="pencil" size={14}/>{item.noteTitle || '来源笔记'}<Icon name="external" size={12}/></button>
          : item.taskId && onOpenTask ? <button type="button" onClick={()=>onOpenTask(item.taskId!,item.itemId)}><Icon name="check-square" size={14}/>{snapshot.tasks[item.taskId]?.title || '来源任务'}<Icon name="external" size={12}/></button>
          : <span>{collectionSourceLabels[item.source]}</span>}
        <button type="button" className="qcf-organize" onClick={onOrganize}><Icon name="folder" size={14}/>整理资料</button>
        <button type="button" onClick={onRemove} aria-label="移出项目收藏" title="移出项目收藏"><Icon name="trash" size={14}/></button>
      </div>
    </header>
    <div className="qsc-reading-body">
      {href && <LinkCard url={href} label={new URL(href).hostname}/>}
      {body && <CollectionTextPreview text={body} quote={!!item.quoteId} title={item.title}/>}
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
    <ProjectMaterialInsights item={item} snapshot={snapshot} library={library} onOpenNote={onOpenNote} onOpenTask={onOpenTask}/>
  </article>;
}

function NewCollectionRecord({snapshot,mode,folder,onClose,onSaved}:{snapshot:Snapshot;mode:DraftKind;folder?:CollectionFolder;onClose:()=>void;onSaved:()=>void}) {
  const isLink=mode==='link' || mode==='place';
  const isText=!isLink && mode!=='file';
  const [title,setTitle]=useState(''),[body,setBody]=useState(''),[link,setLink]=useState(''),[note,setNote]=useState('');
  const [files,setFiles]=useState<File[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0);
  const [dragging,setDragging]=useState(false);
  const saving=useRef(false),picker=useRef<HTMLInputElement>(null);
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
      if(mode==='file') await uploadProjectCollectionFiles(snapshot.project,files,setProgress,folder?.id);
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
  return <CollectionDialog title={'添加'+draftLabels[mode]} onClose={onClose} busy={busy}>
    <form className="qsc-form" onSubmit={submit}>
      {isText && <><label>资料标题{mode==='section'?'':'（可选）'}<input aria-label="资料标题" autoFocus={mode==='section'} disabled={busy} maxLength={150} placeholder="填写标题" value={title} onChange={event=>setTitle(event.target.value)}/></label>
        <textarea className="qsc-note-input" aria-label="内容" disabled={busy} autoFocus={mode!=='section'} required rows={7} placeholder={placeholders[mode]} value={body} onChange={event=>setBody(event.target.value)}/>
        <small className="qcl-counter">{Array.from(body).length} 字</small></>}
      {isLink && <label>{mode==='place'?'地图链接':'网页地址'}<input aria-label={mode==='place'?'地图链接':'网页地址'} disabled={busy} type="url" required autoFocus placeholder="https://" value={link} onChange={event=>setLink(event.target.value)}/></label>}
      {mode==='file'?<>
        <input ref={picker} type="file" multiple hidden disabled={busy} aria-label="选择上传文件" onChange={event=>{append(Array.from(event.target.files??[]));event.target.value='';}}/>
        <button type="button" className={'qsc-drop'+(dragging?' is-dragging':'')} disabled={busy} onClick={()=>picker.current?.click()}
          onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)}
          onDrop={event=>{event.preventDefault();setDragging(false);if(!busy)append(Array.from(event.dataTransfer.files));}}>
          <Icon name="attachment" size={24}/><strong>选择文件，或拖到这里</strong><small>支持一次添加多个文件</small></button>
        {files.length>0 && <ul className="qsc-pending">{files.map((file,index)=><li key={index}><span>{file.name}</span><small>{fileSize(file.size)}</small><button type="button" disabled={busy} aria-label={'移除 '+file.name}
          onClick={()=>setFiles(list=>list.filter((_,i)=>i!==index))}><Icon name="close" size={14}/></button></li>)}</ul>}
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
  onOpenNote?:(id:string)=>void;
  onOpenTask?:(taskId:string,itemId?:string)=>void;
}

export function ProjectSpaceCollection({snapshot,initialItemId,onOpenNote,onOpenTask}:Props) {
  const {library,ready,error}=useKnowledgeLibrary();
  const items=useMemo(()=>getProjectSpaceCollection(library,snapshot.project.id,snapshot),[library,snapshot]);
  const index=useMemo(()=>projectCollectionIndex(library,snapshot.project.id),[library,snapshot.project.id]);
  const [folderId,setFolderId]=useState<string|undefined>(initialItemId?allMaterials:undefined);
  const folder=index.folders.find(row=>row.id===folderId);
  const [facets,setFacets]=useState(clearFacets),[query,setQuery]=useState('');
  const [creating,setCreating]=useState<DraftKind>(),[selected,setSelected]=useState(initialItemId),[panel,setPanel]=useState<OrganizerPanel>();
  const [reading,setReading]=useState(!!initialItemId),[limit,setLimit]=useState(30),[message,setMessage]=useState('');
  const [removal,setRemoval]=useState<{kind:'item';item:ProjectCollectionItem}|{kind:'folder';folder:CollectionFolder}>();
  const [removing,setRemoving]=useState(false),[removeError,setRemoveError]=useState('');
  const heading=useRef<HTMLHeadingElement>(null),section=useRef<HTMLElement>(null);
  const formats=[...new Set(items.flatMap(formatsFor))],sources=[...new Set(items.map(item=>item.source))];
  const insights=useMemo(()=>new Map(items.map(item=>[item.id,cachedMaterialInsight(library,snapshot.project.id,item)])),[items,library,snapshot.project.id]);
  const categories=[...new Set([...insights.values()].flatMap(insight=>insight?[insight.category]:[]))];
  const assigned=useMemo(()=>new Set(index.folders.flatMap(folder=>folder.itemIds)),[index]);
  const terms=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const {category,source,format,tag}=facets;
  const filtered=!!terms.length||!!(source||category||format||tag);
  const itemTags=(id:string)=>index.tags.filter(tag=>index.itemTags[id]?.includes(tag.id));
  const matched=items.filter(item=>{
    const insight=insights.get(item.id);
    if ((category && category!==insight?.category) || (source && source!==item.source) || (format && !formatsFor(item).includes(format))) return false;
    const containing=index.folders.filter(folder=>folder.itemIds.includes(item.id));
    const tags=[...new Set([...(index.itemTags[item.id]??[]),...containing.flatMap(folder=>folder.tagIds)])];
    if(tag && !tags.includes(tag))return false;
    const text=[item.title,item.text,item.noteTitle,collectionSourceLabels[item.source],materialFormat(item),insight?.category,
      ...containing.map(folder=>folder.name),...index.tags.filter(label=>tags.includes(label.id)).map(label=>label.name),
      ...(insight?.points.map(point=>point.text)??[]),...(insight?.uses??[]),...(item.files?.map(file=>file.name)??[])].join(' ').toLocaleLowerCase();
    return terms.every(term=>text.includes(term));
  });
  const inFolder=(item:ProjectCollectionItem)=>folder?folder.itemIds.includes(item.id):folderId===unfiledMaterials?!assigned.has(item.id):true;
  const visible=matched.filter(inFolder);
  const active=visible.find(item=>item.id===selected) ?? visible[0];
  const title=folder?.name ?? (folderId===allMaterials?'全部资料':folderId===unfiledMaterials?'待归档':'资料收藏');
  const system=(id:string,name:string,entries:ProjectCollectionItem[])=>({id,name,icon:'folder' as const,items:entries,itemIds:entries.map(item=>item.id),tagIds:[],builtin:true});
  const unfiled=items.filter(item=>!assigned.has(item.id));
  const cards=[...index.folders.map(folder=>({...folder,items:items.filter(item=>folder.itemIds.includes(item.id)),builtin:false})),
    system(allMaterials,'全部资料',items),...(unfiled.length && index.folders.length?[system(unfiledMaterials,'待归档',unfiled)]:[])];
  const matchingIds=new Set(matched.map(item=>item.id));
  const shownCards=cards.filter(card=>!filtered || card.items.some(item=>matchingIds.has(item.id)) ||
    !source&&!format&&!category&&(!tag||card.tagIds.includes(tag))&&terms.every(term=>card.name.toLocaleLowerCase().includes(term)));
  function choose(item:ProjectCollectionItem) {
    setSelected(item.id);setReading(true);
    requestAnimationFrame(()=>{const back=section.current?.querySelector<HTMLButtonElement>('.qsc-reader-back');if(back?.offsetParent)back.focus();});
  }
  function reset() {setFacets(clearFacets);setQuery('');setLimit(30);}
  function go(id?:string,keepFilters=false) {
    setFolderId(id);setSelected(undefined);setReading(false);setMessage('');
    if(!keepFilters)reset();
  }
  function newMaterials(kind:DraftKind='note') {setCreating(kind);setMessage('');}
  function selectSearch(item:ProjectCollectionItem) {
    if (!folderId || !inFolder(item))setFolderId(allMaterials);
    reset();choose(item);
  }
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
    {folderId && <button type="button" className="qcf-back" onClick={()=>go()}><Icon name="chevron-left" size={13}/>资料收藏</button>}
    <header className="qsc-heading"><div><h2 ref={heading} tabIndex={-1}><CollectionMenu label="切换收藏夹" trigger={<>{title}<Icon name="chevron-down" size={16}/></>}>{close=><>
        {[{id:'',name:'资料收藏'},...cards].map(card=><button key={card.id} type="button" aria-current={(folderId??'')===card.id || undefined} onClick={()=>{close();go(card.id||undefined);}}><Icon name="folder" size={14}/>{card.name}</button>)}
      </>}</CollectionMenu></h2>{ready && <small>{folderId?items.filter(inFolder).length+' 份':items.length+' 份资料'}</small>}</div>
      <div className="qcf-header-actions">{folderId && folder && <button type="button" className="qcf-secondary" onClick={()=>setPanel({mode:'items',folder})}><Icon name="folder" size={14}/>管理资料</button>}
        {folder && <button className="qcl-remove-folder" type="button" aria-label="删除收藏夹" title="删除收藏夹" onClick={()=>{setRemoveError('');setRemoval({kind:'folder',folder});}}><Icon name="trash" size={15}/></button>}
        <CollectionAddMenu onAdd={newMaterials} onNewFolder={()=>setPanel({mode:'folder'})} onManageTags={()=>setPanel({mode:'tags'})}/>
</div></header>
    {error?<p role="alert">{error}</p>:!ready?<p className="qsc-empty" role="status">正在读取资料…</p>:<>
      <ProjectCollectionFilters search={<CollectionSearch value={query} onChange={value=>{setQuery(value);setLimit(30);}} folders={cards.filter(card=>!card.builtin)} items={visible}
        onFolder={id=>go(id)} onItem={selectSearch}/>} facets={facets} onFacets={value=>{setFacets(value);setLimit(30);}}
        formats={formats} categories={categories} sources={sources} tags={index.tags}/>
      {formats.length>0 && <nav className="qcl-format-tabs" aria-label="资料格式">
        {['',...formats].map(value=><button type="button" key={value} aria-pressed={format===value} onClick={()=>{setFacets({...facets,format:value});setLimit(30);}}>{value?<FormatGlyph format={value}/>:<Icon name="list-bullets" size={13}/>} {value||'全部'}</button>)}
      </nav>}
      {!folderId && shownCards.length>0?<ul className="qcf-folders" aria-label="收藏夹">{shownCards.map(card=><CollectionFolderCard key={card.id} folder={card} projectId={snapshot.project.id}
        tags={index.tags.filter(tag=>card.tagIds.includes(tag.id))} onOpen={()=>go(card.id,filtered && card.items.some(item=>matchingIds.has(item.id)))} onEdit={card.builtin?undefined:()=>setPanel({mode:'folder',entry:card})}/>)}</ul>:null}
      {folderId && visible.length>0?<div className="qsc-split">
        <div className="qsc-browser"><ul className="qsc-list" aria-label="资料列表">{visible.slice(0,limit).map(item=>{
          const file=item.files?.[0];
          return <li key={item.id} data-selected={item.id===active?.id}>
            <button type="button" className="qsc-item" onClick={()=>choose(item)} aria-current={item.id===active?.id || undefined}>
              <span className="qsc-card-meta"><span><FormatGlyph format={formatsFor(item)[0]}/>{materialFormat(item)}</span><time dateTime={item.at}>{formatDate(item.at)}</time></span>
              <strong>{item.title}</strong>{!file && <CollectionTextPreview text={item.text} title={item.title} quote={!!item.quoteId} sample/>}
            </button>
            {file && <ProjectCollectionFileSample source={collectionFile(snapshot.project.id,item,file)}/>}
            <div className="qsc-card-foot"><span>{collectionSourceLabels[item.source]}</span><ProjectMaterialInsightLabel item={item} library={library} projectId={snapshot.project.id}/>
              {itemTags(item.id).slice(0,2).map(tag=><TagChip key={tag.id} tag={tag}/>)}</div>
          </li>;
        })}</ul>{visible.length>limit && <button type="button" className="qsc-more" onClick={()=>setLimit(n=>n+30)}>加载更多 · 还有 {visible.length-limit} 份</button>}</div>
        {active && <CollectionReader key={JSON.stringify([active.id,format])} format={format} item={active} library={library} snapshot={snapshot} onOpenNote={onOpenNote} onOpenTask={onOpenTask}
          onOrganize={()=>setPanel({mode:'file',item:active})} onRemove={()=>{setRemoveError('');setRemoval({kind:'item',item:active});}} onBack={()=>{setReading(false);requestAnimationFrame(()=>heading.current?.focus());}}/>}
      </div>:null}
      {(!folderId&&!shownCards.length || folderId&&!visible.length) && <div className="qsc-empty"><p>{filtered?'没有匹配的资料或收藏夹':'收藏夹中还没有资料'}</p>
        {filtered?<button type="button" onClick={reset}>清除搜索和筛选</button>:folder&&items.length>0?<button type="button" onClick={()=>setPanel({mode:'items',folder})}>从项目资料中选择</button>:<button type="button" onClick={()=>newMaterials()}>添加资料</button>}</div>}
      {!folderId && filtered && matched.length>0 && <section className="qcf-results"><h3>匹配的资料 <small>{matched.length}</small></h3><ul>{matched.slice(0,limit).map(item=><li key={item.id}>
        <button type="button" onClick={()=>{setFolderId(allMaterials);choose(item);}}><FormatGlyph format={formatsFor(item)[0]}/><span>{item.title}</span><Icon name="chevron-right" size={13}/></button>
      </li>)}</ul>{matched.length>limit && <button type="button" className="qsc-more" onClick={()=>setLimit(limit+30)}>加载更多</button>}</section>}
    </>}
    {message && <p className="qsc-feedback" role="status">{message}</p>}
    {creating && <NewCollectionRecord snapshot={snapshot} mode={creating} folder={folder} onClose={()=>setCreating(undefined)} onSaved={()=>{go(folder?.id??allMaterials);setCreating(undefined);setMessage('已添加到'+(folder?.name??'项目资料')+'。');}}/>}
    {removal && createPortal(<ConfirmDialog className="qcl-confirm" destructive title={removal.kind==='folder'?'删除收藏夹？':'移出项目收藏？'} subject={removal.kind==='folder'?removal.folder.name:removal.item.title}
      text={removal.kind==='folder'?'夹内资料仍可在「全部资料」中查看。':'仅移除这份资料在本项目中的收藏，来源内容会保留。'} confirmLabel={removal.kind==='folder'?'确认删除':'确认移除'}
      error={removeError} busy={removing} onClose={()=>setRemoval(undefined)} onConfirm={()=>void remove()}/>,document.body)}
    {panel && <CollectionOrganizer key={panel.mode} panel={panel} setPanel={setPanel} items={items} index={index} project={snapshot.project}/>}
  </section>;
}
