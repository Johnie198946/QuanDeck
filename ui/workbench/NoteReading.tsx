import {cardText, readableNoteLines} from './libraryText';
import { FormatGlyph, attachmentFormat } from './collectionPresentation';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { KnowledgeNote, NoteChange } from '../../src/data/knowledgeNotes';
import { KNOWLEDGE_FILES } from '../../src/data/knowledgeNotes';
import { mutateKnowledge } from '../../src/data/knowledgeStore';
import { readNoteFilePreview } from '../../src/data/noteFilePreview';
import { downloadOutputFile, fileSize } from '../../src/data/outputFiles';
import type { ReceiptAnchor } from '../../src/data/noteReceipts';
import type { OutputAttachment, Snapshot } from '../../src/data/types';
import { Icon } from '../../src/components/ui/Icon';
import { PreviewBody } from '../../src/components/runtime/AttachmentPreview';
import { NoteReceiptDetails } from '../../src/components/knowledge/NoteReceiptDetails';
import type { OpenNoteReceipt } from '../../src/components/knowledge/NoteReceiptMarks';
import type { ScheduleProgress } from '../../src/data/scheduleProgress';
import type { ProgressRow } from '../../src/components/knowledge/noteProgressRows';
import type { RuntimeAttachmentPreview } from '../../src/integration/desktop';
import type { PictureInfo } from '../../src/data/notePictureGallery';
import defaultCover from './covers/mist-2.webp';
import { DeferredNoteImage,isPreviewableNotePicture } from '../../src/components/knowledge/NoteThumbnail';
import { ReadingPictures } from './ReadingPictures';
import { ReadingDetailContext, type ReadingView } from './ReadingDetailContext';
import { ReadingUpdateMarks } from './ReadingUpdateMarks';
import { ReadingUpdateEntry } from './ReadingUpdateEntry';
import { ReadingPlacePicker } from './ReadingPlacePicker';
import { ReadingPlacePanel } from './ReadingPlacePanel';
import { linkedPlace, parseItinerary, preferredReadingLocation, rememberReadingLocation, type ReadingLocation, type SavedItinerary } from './readingPlace';
import { readingTextUpdates, readingUpdates } from './readingUpdates';
import { useNoteCover } from './coverStore';
import './note-reading.css';
import './review-floating-tabs.css';

const labels={updates:'更新',messages:'消息',place:'地点',image:'图片',files:'附件'} as const;
const detailKinds = ['updates','messages','image','files'] as const;
const neverAnchors:ReceiptAnchor[]=[];
const noProjects:{events:ScheduleProgress[]}[]=[];
type Props={onUploadPictures?:(files:File[])=>Promise<OutputAttachment[]>;onCitePicture?:(file:OutputAttachment,info?:PictureInfo)=>Promise<void>;children:ReactNode;header:ReactNode;note:KnowledgeNote;body:string;indexed:boolean;title:string;setTitle:(text:string)=>void;changes:NoteChange[];
  progress:ProgressRow[];projectMarks:{events:ScheduleProgress[]}[];anchors?:ReceiptAnchor[];files:OutputAttachment[];urls:ReadonlyMap<string,string>;projects:Snapshot[];onSavePlace:(previous:ReadingLocation,route:SavedItinerary)=>Promise<void>;commitPlace:()=>Promise<unknown>;onOpenReceipt:OpenNoteReceipt};
function FileView({id,file,ready}:{id:string;file:OutputAttachment;ready?:RuntimeAttachmentPreview}) {
  const [data,setData]=useState(ready), [error,setError]=useState('');
  useEffect(()=>{let active=true;if(!ready)void readNoteFilePreview(id,file).then(x=>{if(active)setData(x);},e=>{if(active)setError(e instanceof Error?e.message:'附件暂时无法预览');});return()=>{active=false;};},[id,file.id,ready]);
  return <><p className="qr-file-meta">{fileSize(file.size)} <button type="button" onClick={()=>void downloadOutputFile(KNOWLEDGE_FILES,file).catch(()=>setError('下载失败，请重试。'))}>下载原件</button></p>
    {error && <p role="alert">{error}</p>}{data ? <div className="qr-reading-file"><PreviewBody data={data}/></div> : !error && <p role="status">正在读取附件…</p>}</>;
}
export function NoteReading({onUploadPictures,onCitePicture,children,header,note,body,indexed,title,setTitle,changes,progress,projectMarks=noProjects,anchors=neverAnchors,files,urls,projects,onSavePlace,commitPlace,onOpenReceipt}:Props){
  const layoutQuery='(max-width: 760px)';
  const [compact,setCompact]=useState(()=>matchMedia(layoutQuery).matches);
  const [panes,setPanes]=useState({wide:true,narrow:false});
  const isOpen=compact ? panes.narrow : panes.wide;
  const [visited,setVisited]=useState(!compact);
  const [view,setView]=useState<ReadingView>({kind:'updates'});
  const [shownReceipt,setShownReceipt]=useState<string>();
  const main=useRef<HTMLDivElement>(null),root=useRef<HTMLDivElement>(null),panel=useRef<HTMLElement>(null),closeButton=useRef<HTMLButtonElement>(null);
  const trigger=useRef<HTMLElement|null>(null);
  const focusPanel=useRef(false);
  const caret=useRef<{editor:HTMLElement;range:Range;backward:boolean;scroll:[Element,number][]}|undefined>(undefined);
  const stopScrollRestore=useRef<(()=>void)|undefined>(undefined);
  useEffect(()=>()=>stopScrollRestore.current?.(),[]);
  function restoreScroll(scroll:[Element,number][]) {
    if(!scroll.length)return;
    stopScrollRestore.current?.();
    let frame=0;
    const end=performance.now()+500;
    const stop=()=>{
      cancelAnimationFrame(frame);
      for(const name of ['pointerdown','keydown','wheel','touchstart'])window.removeEventListener(name,stop,true);
      stopScrollRestore.current=undefined;
    };
    const restore=()=>{
      for(const [node,y] of scroll)if(node.isConnected && Math.abs(node.scrollTop-y)>0.5)node.scrollTop=y;
      if(performance.now()<end)frame=requestAnimationFrame(restore);else stop();
    };
    stopScrollRestore.current=stop;
    for(const name of ['pointerdown','keydown','wheel','touchstart'])window.addEventListener(name,stop,{capture:true,passive:true});
    restore();
  }
  function rememberPosition(target:EventTarget|null) {
    if(!(target instanceof Element) || !target.closest('.qr-reading-toggle,.qr-detail-collapse,[data-reading-stop],.qd-writer-content a,.qr-note-when,.qr-change-pins,.qnr-pill,.qn-file-actions,.qn-inline-picture,img[data-note-image]'))return;
    const editor=main.current?.querySelector<HTMLElement>('.qd-writer-content');
    const selection=window.getSelection();
    if(!editor || !selection?.rangeCount || !editor.contains(selection.getRangeAt(0).commonAncestorContainer))return;
    const range=selection.getRangeAt(0).cloneRange(), scroll:[Element,number][]=[];
    for(let node:Element|null=editor;node;node=node.parentElement){
      if(node.scrollHeight>node.clientHeight && (node===document.scrollingElement || /(auto|scroll)/.test(getComputedStyle(node).overflowY)))scroll.push([node,node.scrollTop]);
    }
    caret.current={editor,range,backward:selection.anchorNode===range.endContainer && selection.anchorOffset===range.endOffset,scroll};
  }
  const cover=useNoteCover(note.coverId);
  const heroPicture=files.find(isPreviewableNotePicture);
  const [placeEdit,setPlaceEdit]=useState<{location:ReadingLocation;id:string;source:HTMLElement}>();
  const location=useMemo(()=>preferredReadingLocation(note.id,body),[note.id,body,view,placeEdit]);
  function configurePlace(source:HTMLElement) {
    setPlaceEdit({location,id:location.itinerary?.id ?? crypto.randomUUID(),source});
  }
  const place=location.place;
  const textUpdates = useMemo(() => readingTextUpdates(note, changes), [note, changes]);
  const updates=useMemo(()=>readingUpdates(note,body,textUpdates,progress,anchors,projectMarks),[note,body,textUpdates,progress,anchors,projectMarks]);
  const file=view?.kind==='files' ? files.find(f=>f.id===view.id) : undefined;
  const id=useId();
  function expand(source?:HTMLElement) {
    if(source && !panel.current?.contains(source)) trigger.current=source;
    if(!isOpen) {
      focusPanel.current=true;
      setPanes(prev=>({...prev,[compact?'narrow':'wide']:true}));
    }
  }
  function open(next:ReadingView,source?:HTMLElement) {
    if(next.kind==='place') {
      if(!next.place)next={kind:'place',...preferredReadingLocation(note.id,body)};
      rememberReadingLocation(note.id,next);
    }
    expand(source);
    setShownReceipt(next.kind==='messages'?next.receiptIds?.[0]:undefined);setView(next);
    if(isOpen && source && !panel.current?.contains(source) && next.kind!=='image') {
      requestAnimationFrame(()=>panel.current?.querySelector<HTMLButtonElement>('[role=tab][aria-selected=true]')?.focus({preventScroll:true}));
    }
  }
  const [receiptError,setReceiptError]=useState('');
  function selectReceipt(receipt:NonNullable<typeof updates[number]['receipt']>) {
    setShownReceipt(shownReceipt===receipt.id?undefined:receipt.id);
    if(receipt.silent || note.readReceiptIds?.includes(receipt.id))return;
    setReceiptError('');
    void mutateKnowledge(library=>{
      const saved=library.notes.find(n=>n.id===note.id);
      if(saved)saved.readReceiptIds=[...new Set([...(saved.readReceiptIds??[]),receipt.id])];
    }).catch(()=>setReceiptError('已读标记未保存。'));
  }
  function close(fromToggle?:HTMLElement){
    const saved=fromToggle ? undefined : caret.current, previous=fromToggle??trigger.current;
    caret.current=undefined;trigger.current=null;
    setPanes(prev=>({...prev,[compact?'narrow':'wide']:false}));
    requestAnimationFrame(()=>{
      if(saved && saved.editor.contains(saved.range.commonAncestorContainer)){
        saved.editor.focus({preventScroll:true});
        const s=window.getSelection(),r=saved.range;
        if(saved.backward)s?.setBaseAndExtent(r.endContainer,r.endOffset,r.startContainer,r.startOffset);
        else s?.setBaseAndExtent(r.startContainer,r.startOffset,r.endContainer,r.endOffset);
        restoreScroll(saved.scroll);
      } else {
        const outside=previous?.isConnected ? previous.closest<HTMLElement>('button,a[href],input,textarea,[contenteditable=true]') : null;
        (outside??root.current?.querySelector<HTMLElement>('.qr-reading-toggle'))?.focus({preventScroll:true});
      }
    });
  }
  useEffect(()=>{
    const media=matchMedia(layoutQuery);
    const refresh=()=>{
      const previousFocus=document.activeElement;
      const focusedPane=panel.current?.contains(previousFocus);
      const focusedMain=main.current?.contains(previousFocus);
      if(panel.current?.querySelector('.qpg-lightbox[open]')) {
        setPanes(previous=>({...previous,[media.matches?'narrow':'wide']:true}));
      }
      setCompact(media.matches);
      if(focusedPane || focusedMain)requestAnimationFrame(()=>{
        if(focusedPane && panel.current?.closest('[inert]'))root.current?.querySelector<HTMLElement>('.qr-reading-toggle')?.focus({preventScroll:true});
        if(focusedMain && main.current?.inert)closeButton.current?.focus({preventScroll:true});
      });
    };
    media.addEventListener('change',refresh);
    return()=>media.removeEventListener('change',refresh);
  },[]);
  useLayoutEffect(()=>{
    if(!isOpen)return;
    setVisited(true);
    if(focusPanel.current){focusPanel.current=false;closeButton.current?.focus({preventScroll:true});}
  },[isOpen]);
  useLayoutEffect(()=>{
    const el=root.current;if(!el)return;
    const size=new ResizeObserver(()=>{el.style.setProperty('--qr-note-left',el.getBoundingClientRect().left+'px');});size.observe(el);return()=>size.disconnect();
  },[]);
  const edits=useMemo(()=>updates.filter(update=>!update.receipt),[updates]);
  const displayed=edits.filter(u=>view.kind==='updates' && (view.updateIds ? view.updateIds.includes(u.id) : view.line===undefined||view.line===u.line));
  const messages=updates.flatMap(update=>update.receipt ? [update.receipt] : []);
  const visibleMessages=view.kind==='messages' && view.receiptIds ? messages.filter(receipt=>view.receiptIds!.includes(receipt.id)) : messages;
  return <ReadingDetailContext.Provider value={{open,cover,title,setTitle,configurePlace,commitPlace,updates:edits.length,place,files,current:isOpen?view:undefined,panelId:id+'-drawer',toggle:source=>isOpen?close(source):expand(source)}}>
    <div ref={root} className="qr-reading-layout" data-open={isOpen || undefined} data-cover={!!cover || undefined}
      onPointerDownCapture={e=>{if(!panel.current?.contains(e.target as Node))caret.current=undefined;rememberPosition(e.target);}}
      onKeyDownCapture={e=>{if(e.key==='Enter' || e.key===' ')rememberPosition(e.target);}}
      onKeyDown={e=>{if(e.key==='Escape' && isOpen && panel.current?.contains(e.target as Node) && !e.defaultPrevented){e.preventDefault();close();}}}>
      <div className="qr-reading-page-head">{header}</div>
      <div className="qr-reading-main" ref={main} inert={isOpen && compact} onInputCapture={()=>{caret.current=undefined;}} onClick={e=>{
        const el=e.target;
        if(el instanceof Element && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
          const station=el.closest<HTMLElement>('[data-reading-stop]');
          const group=station?.closest<HTMLElement>('[data-reading-itinerary]');
          if(station && group) {
            const itinerary=parseItinerary(group.dataset.readingItinerary ?? '');
            const stopIndex=Number(station.dataset.readingStop);
            if(itinerary?.stops[stopIndex]){
              const location={place:itinerary.stops[stopIndex],itinerary,stopIndex};
              if(e.defaultPrevented)rememberReadingLocation(note.id,location);
              else {e.preventDefault();open({kind:'place',...location},station);}
              return;
            }
          }
          const link=el.closest<HTMLAnchorElement>('.qd-writer-content a[href]');
          const imported=link && linkedPlace(link.href,link.textContent?.trim());
          if(link && imported && !getSelection()?.toString()){
            if(e.defaultPrevented)rememberReadingLocation(note.id,{place:imported});
            else {e.preventDefault();open({kind:'place',place:imported},link);}
            return;
          }
        }
        if(el instanceof HTMLImageElement && el.dataset.noteImage && el.closest('.qd-writer-content') && !getSelection()?.toString())open({kind:'image',id:el.dataset.noteImage},el);
      }}>{children}</div>
      {indexed && <ReadingUpdateMarks host={main} body={body} updates={edits} openKey={isOpen && view.kind==='updates'?view.pin:undefined} open={(pin,el)=>open({kind:'updates',line:pin.line,pin:pin.key,updateIds:pin.ids},el)}/>}
      <div id={id+'-drawer'} className="qr-reading-aside-slot" hidden={!isOpen} inert={!isOpen}>
      {(isOpen || visited) && <aside ref={panel} className="qr-reading-aside" aria-label="笔记详情分栏">
        <div className="qr-detail-controls qr-note-overview"><header className="qr-drawer-bar"><Icon name="bookmark" size={15}/><span>{view.kind==='messages' && view.receiptIds ? '任务回执' : '笔记详情'}</span><button ref={closeButton} type="button" className="qr-detail-collapse" aria-label="收起右侧分栏" title="收起右侧分栏" onClick={()=>close()}><Icon name="close" size={16}/></button></header>
          <div className="qr-reading-drawer-title"><strong>{title || '未命名笔记'}</strong><p>{cardText(readableNoteLines(body).join(' '),92)}</p></div>
          <div className="qr-overview-photo">{!cover && heroPicture ? <DeferredNoteImage noteId={note.id} file={heroPicture} alt={heroPicture.name} thumbnail/> : <img src={cover||defaultCover} alt=""/>}</div>
          <div className="qr-floating-tabs" role="tablist" aria-label="详情内容">{detailKinds.map((kind,index)=>
            <button key={kind} type="button" role="tab" id={id+'-'+kind} aria-selected={kind===view.kind}
              aria-controls={id} tabIndex={kind===view.kind?0:-1} onClick={event=>open({kind},event.currentTarget)}
              onKeyDown={event=>{
                const next={ArrowLeft:(index+detailKinds.length-1)%detailKinds.length, ArrowRight:(index+1)%detailKinds.length, Home:0, End:detailKinds.length-1};
                if (!(event.key in next) || event.altKey || event.metaKey || event.ctrlKey) return;
                event.preventDefault();
                const nextKind=detailKinds[next[event.key as keyof typeof next]];
                const target=document.getElementById(id+'-'+nextKind);
                if(target){open({kind:nextKind},target);target.focus({preventScroll:true});}
              }}>{labels[kind]}</button>)}</div>

        </div>
        <div id={id} role="tabpanel" tabIndex={0} aria-label={view.kind==='place'?'地点':undefined} aria-labelledby={view.kind==='place'?undefined:id+'-'+view.kind} className="qr-reading-detail-content" key={view.kind}>
        {view.kind==='place' && <ReadingPlacePanel place={location.place} itinerary={location.itinerary} stopIndex={location.stopIndex}/>}
        {view.kind==='updates' && <>
          {view.line!==undefined && <div className="qr-update-scope"><strong>第 {view.line+1} 行</strong><button type="button" onClick={()=>open({kind:'updates'})}>全部更新</button></div>}
          {!displayed.length && (view.line!==undefined?<p className="qr-reading-empty">这行还没有更新记录。</p>:<div className="qr-note-history"><h3>笔记动态</h3>{[['最近保存',note.updatedAt],['创建笔记',note.createdAt]].map(([label,at])=><div key={label}><Icon name={label==='最近保存'?'check-square':'pencil'} size={15}/><span>{label}</span><time dateTime={at}>{new Date(at).toLocaleString('zh-CN',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time></div>)}</div>)}
          <ol className="qr-reading-updates">{displayed.map(update=><ReadingUpdateEntry key={update.id} update={update}/>)}</ol>
        </>}
        {view.kind==='messages' && <>
          {!visibleMessages.length && <p className="qr-reading-empty">还没有任务消息。</p>}
          <ol className="qr-reading-updates">{visibleMessages.map(receipt=><NoteReceiptDetails key={receipt.id} row={receipt} expanded={shownReceipt===receipt.id}
            unread={!receipt.silent && !note.readReceiptIds?.includes(receipt.id)} project={projects.find(p=>p.project.id===receipt.projectId)}
            onOpen={onOpenReceipt} onSelect={()=>selectReceipt(receipt)}/>)}</ol>
          {receiptError && <p role="alert">{receiptError}</p>}
        </>}
        {view.kind==='image' && <ReadingPictures key={note.id} note={note} onUpload={onUploadPictures} onCite={onCitePicture} body={body} files={files} urls={urls}
          selectedId={view.id} select={id=>open({kind:'image',id})}/>}
        {view.kind==='files' && <>{files.length ? <div className="qr-reading-file-table"><table aria-label="笔记附件"><thead><tr><th scope="col">文件</th><th scope="col">大小</th></tr></thead><tbody>{files.map(f=><tr key={f.id} data-selected={file?.id===f.id}>
          <td><button type="button" aria-current={file?.id===f.id||undefined} onClick={()=>open({kind:'files',id:f.id})}><FormatGlyph format={attachmentFormat(f)}/>{f.name}</button></td><td>{fileSize(f.size)}</td>
          </tr>)}</tbody></table></div> : <p className="qr-reading-empty">尚未添加附件。</p>}
          {file && <FileView key={file.id} id={note.id} file={file} ready={view.preview}/>}</>}
        </div>
      </aside>}
      </div>
    </div>
    {placeEdit && <ReadingPlacePicker value={placeEdit.location.itinerary ?? (placeEdit.location.place ? {stops:[placeEdit.location.place],roadTrip:false} : undefined)}
      initialStop={placeEdit.location.stopIndex ?? 0}
      onConfirm={async itinerary=>{
        const route={...itinerary,id:placeEdit.id};
        await onSavePlace(placeEdit.location,route);
        const stopIndex=Math.min(placeEdit.location.stopIndex ?? 0,route.stops.length - 1);
        const selected={itinerary:route,place:route.stops[stopIndex],stopIndex};
        rememberReadingLocation(note.id,selected);
        if (view.kind==='place') setView({kind:'place',...selected});
      }}
      onClose={()=>{setPlaceEdit(undefined);placeEdit.source.focus({preventScroll:true});}}/>}
    </ReadingDetailContext.Provider>;
}
