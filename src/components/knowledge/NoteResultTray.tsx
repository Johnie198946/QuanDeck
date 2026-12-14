import {useEffect, useId, useRef, useState, type ReactNode} from 'react';
import {desktopHost} from '../../integration/desktop';
import {markdownFileReferences, projectFilePath} from '../../data/projectFilePath';
import {readOutputPreview} from '../../data/outputFiles';
import {Icon} from '../ui/Icon';
import {receiptNarrative} from '../../data/receiptNarrative';
import {resultExcerpt} from '../../data/resultExcerpt';
import type {NoteReceipt} from '../../data/noteReceipts';
import {NoteAnswerCopyButton} from './NoteAnswerCopyButton';
import {NoteRevisionActions, type NoteRevisionTarget} from './NoteRevisionActions';
import {NoteAnswerBody} from './NoteAnswerBody';
import type {OutputAttachment} from '../../data/types';
import type {KnowledgeLibrary, NoteExpansion} from '../../data/knowledgeNotes';

interface Props {
  noteId:string;
  revision?:NoteRevisionTarget;
  files?:OutputAttachment[];
  library?:KnowledgeLibrary;
  imageUrls?:ReadonlyMap<string,string>;
}

type TrayProps = Props & (
  | {row:NoteReceipt; answer?:never; answerTools?:never; open:(trigger:HTMLButtonElement)=>void}
  | {answer:NoteExpansion; row?:never; answerTools?:ReactNode; open?:(trigger:HTMLButtonElement)=>void}
);

function opening(text:string) {
  const prose=receiptNarrative(text).body.replace(/^\s*(?:```|~~~)[^\n]*\n[\s\S]*?^\s*(?:```|~~~).*$/gm,'')
    .replace(/!\[[^\]]*\]\([^)]+\)/g,'');
  return resultExcerpt(prose,108);
}

const noImages:ReadonlyMap<string,string>=new Map();
export function NoteResultTray({noteId,row,answer,revision,imageUrls=noImages,files:noteFiles,library,open,answerTools}:TrayProps) {
  const panelId=useId();
  const content=useRef<HTMLDivElement>(null);
  const inline=!!(answer || revision);
  const [expanded,setExpanded]=useState(false);
  const [visited,setVisited]=useState(false);
  const id=answer?.id ?? row!.id, projectId=row?.projectId;
  const text=answer?.answer ?? row!.text;
  const heading=answer && /^#{1,3}\s+(.+)$/m.exec(text)?.[1]?.trim();
  const kind=answer ? (answer.sourceIdeaId ? '想法回答' : '选段回答') : '任务成果';
  const title=heading || answer?.question || row?.title || kind;
  const [visible,setVisible]=useState(false);
  const [cover,setCover]=useState<{id:string;url:string}>();
  const [retry,setRetry]=useState(0);
  const [failedUrls,setFailedUrls]=useState<string[]>([]);
  const button=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if (visible || !button.current) return;
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect();}
    },{rootMargin:'160px'});
    observer.observe(button.current);
    return ()=>observer.disconnect();
  },[visible]);

  // A receipt can be reprojected on each progress event. Primitive identities keep a pending cover request alive.
  const files=row?.entry?.inlineAttachments ?? row?.entry?.record.attachments ?? [];
  const pictures=files.filter(file=>/\.(png|jpe?g|gif|webp)$/i.test(file.name));
  const sorted=[...pictures].sort((a,b)=>Number(/封面|cover/i.test(b.name))-Number(/封面|cover/i.test(a.name)));
  const outputId=row?.entry?.record.outputId, runId=row?.entry?.runId;
  const refs=markdownFileReferences(text).filter(ref=>ref.image).map(ref=>ref.address);
  const direct=refs.map(src=>src.startsWith('attachment:') ? imageUrls?.get(src.slice(11)) :
    /^https:\/\//i.test(src) ? src : undefined).find(url=>url && !failedUrls.includes(url));
  const paths=refs.map(projectFilePath).filter((path):path is string=>!!path);
  const local=JSON.stringify(paths);
  const stored=JSON.stringify(sorted);
  const attachment=answer && refs.find(src=>src.startsWith('attachment:'))?.slice(11);
  useEffect(()=>{
    if(!visible)return;
    const host=desktopHost();
    let active=true,objectUrl='',timer:ReturnType<typeof setTimeout>;
    function display(blob:Blob) {
      if(!active)return;
      objectUrl=URL.createObjectURL(blob);
      setCover({id,url:objectUrl});
    }
    async function usePicture(bytes:Uint8Array<ArrayBuffer>,type?:string) {
      const blob=new Blob([bytes],{type});
      try {
        const decoded=await createImageBitmap(blob);
        decoded.close();
        display(blob);
        return true;
      } catch { return false; }
    }
    async function load() {
      if(projectId && outputId) {
        for (const file of JSON.parse(stored) as typeof pictures) {
          if (!active)return;
          const preview=await readOutputPreview(projectId,outputId,file).catch(()=>undefined);
          if(preview?.kind==='image' && await usePicture(Uint8Array.from(preview.bytes),preview.mime))return;
        }
      }
      if(!active)return;
      if(direct){setCover({id,url:direct});return;}
      if(attachment && host?.readKnowledgeImage) {
        const bytes=await host.readKnowledgeImage(noteId,attachment).catch(()=>undefined);
        if(bytes && await usePicture(Uint8Array.from(bytes)))return;
      }
      if(runId && host?.previewRunAttachment) {
        for(const path of JSON.parse(local) as string[]) {
          if(!active)return;
          const preview=await host.previewRunAttachment(runId,path).catch(()=>undefined);
          if(preview?.kind==='image' && await usePicture(Uint8Array.from(preview.bytes),preview.mime))return;
        }
      }
      if(!active || !host?.noteResultCover)return;
      try {
        const svg=await host.noteResultCover(noteId,projectId ? {kind:'receipt',id,projectId} : {kind:'answer',id});
        if(svg)display(new Blob([svg],{type:'image/svg+xml'}));
      } catch {
        if(active && projectId)timer=setTimeout(()=>setRetry(n=>n+1),300500);
      }
    }
    void load();
    return ()=>{active=false;clearTimeout(timer);if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[visible,id,noteId,projectId,outputId,stored,runId,local,direct,attachment,retry]);
  const url=cover?.id===id && !failedUrls.includes(cover.url) ? cover.url : undefined;
  const summary=<button ref={button} type="button" className={'qnr-tray'+(answer?' qnb-idea-answer':'')} onClick={event=>{
    if (!inline) {open?.(event.currentTarget);return;}
    setVisited(true);
    setExpanded(!expanded);
  }} aria-expanded={inline ? expanded : undefined} aria-controls={inline ? panelId : undefined}
    aria-label={(inline && expanded?'收起':'打开')+kind+' '+title}>
    {url && <span className="qnr-tray-visual"><img src={url} alt="" referrerPolicy="no-referrer" onError={()=>setFailedUrls(previous=>previous.includes(url)?previous:[...previous,url])}/></span>}
    <span className="qnr-tray-copy">
      {revision && <span className="qnr-revision-label"><Icon name="reply" size={12}/>{kind} · 原文建议</span>}
      <strong>{title}</strong>
      <small>{answer && !revision ? kind+' · '+(expanded?'收起回答':'展开回答') : opening(text) || row?.projectName}</small>
      <Icon name={inline?'chevron-down':'arrow-right'} size={15}/>
    </span>
  </button>;
  if (!inline) return summary;
  return <div className="qnr-answer-card" data-expanded={expanded} data-answer-card-id={answer?.id} data-revision={revision ? id : undefined}>
    {summary}
    <div id={panelId} className="qnr-answer-reveal" inert={!expanded} aria-hidden={!expanded}>
      <div className="qnr-answer-clip">{visited && <div className="qnr-answer-document">
        {revision && <blockquote className="qnr-revision-original">{revision.selection.quote}</blockquote>}
        <div ref={content}><NoteAnswerBody full text={text} noteId={noteId} files={noteFiles} expansion={answer} library={library} imageUrls={imageUrls}/></div>
        {revision && <NoteRevisionActions target={revision} markdown={text} content={content}/>}
        <div className="qnr-answer-footer">
          {revision && <NoteAnswerCopyButton answer={text} noteId={noteId} files={noteFiles}/>}
          {answerTools ?? (open && <button type="button" className="qnr-answer-details" onClick={event=>open(event.currentTarget)}>{answer ? '回答详情' : '查看任务详情'}<Icon name="arrow-right" size={14}/></button>)}
        </div>
      </div>}</div>
    </div>
  </div>;
}
