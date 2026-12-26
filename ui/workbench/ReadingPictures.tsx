import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { downloadOutputFile } from '../../src/data/outputFiles';
import { KNOWLEDGE_FILES, type KnowledgeNote } from '../../src/data/knowledgeNotes';
import type { OutputAttachment } from '../../src/data/types';
import { acquireNotePicture, isPreviewableNotePicture } from '../../src/components/knowledge/NoteThumbnail';
import { Icon } from '../../src/components/ui/Icon';
import { LoadingDots } from '../../src/components/ui/LoadingDots';
import {defaultPictureInfo,type PictureInfo} from '../../src/data/notePictureGallery';
import {pictureAnalysisForFile} from '../../src/data/pictureAI';
import {NotePictureEditor,PictureCanvas} from './NotePictureEditor';
import './reading-pictures.css';

type Picture = { id: string; name: string; file?: OutputAttachment; url?: string };

export function pictureGroups(body: string, files: KnowledgeNote['attachments'], urls: ReadonlyMap<string,string>) {
  const saved = new Map(files.filter(isPreviewableNotePicture).map(file => [file.id,file]));
  const seen = new Set<string>();
  const groups: Picture[][] = [];
  let current: Picture[] = [];
  const finish = () => { if(current.length)groups.push(current);current=[]; };
  for (const line of body.split('\n')) {
    if (!line.trim()) continue;
    const links = [...line.matchAll(/(!?)\[([^\]\n]*)\]\(attachment:([\w-]+)\)/g)];
    const onlyPictures = links.length && !line.replace(/!?\[[^\]\n]*\]\(attachment:[\w-]+\)/g,'').trim() &&
      links.every(([,image,,id])=>saved.has(id)||image&&urls.has(id));
    if(!onlyPictures)finish();
    for (const [,image,alt,id] of links) {
      const originalId = saved.get(id)?.pictureSourceId ?? id;
      const file = saved.get(originalId);
      // Only unsaved paste placeholders may be shown before attachment ownership is recorded.
      const url = image && (file || originalId.startsWith('pending-')) ? urls.get(originalId) : undefined;
      if (seen.has(originalId) || (!file && !url)) continue;
      seen.add(originalId);
      current.push({id:originalId,name:alt || file?.name || '正文图片',file,url});
    }
    if(!onlyPictures)finish();
  }
  finish();
  for (const file of saved.values()) if (!file.inline && !file.pictureSourceId && !seen.has(file.id)) current.push({id:file.id,name:file.name,file,url:urls.get(file.id)});
  finish();
  return groups;
}

function Tile({ picture,noteId,info,selected,choose,navigate,onShape }: {
  picture:Picture;noteId:string;info?:PictureInfo;selected:boolean;choose:()=>void;onShape?:(portrait:boolean)=>void;navigate:(event:KeyboardEvent<HTMLButtonElement>)=>void;
}){
  const ref=useRef<HTMLButtonElement>(null);
  const [near,setNear]=useState(false),[src,setSrc]=useState<string>(),[img,setImg]=useState<HTMLImageElement>(),[failed,setFailed]=useState(false);
  useEffect(()=>{
    const node=ref.current;if(!node || near)return;
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))setNear(true);},{rootMargin:'170px'});
    observer.observe(node);return()=>observer.disconnect();
  },[near]);
  useEffect(()=>{
    setImg(undefined);setFailed(false);setSrc(undefined);
    if(!selected&&!near || !picture.file||picture.url)return;
    let active=true;const handle=acquireNotePicture(noteId,picture.file,selected?'enlarged':'thumbnail');
    void handle.url.then(url=>{if(active)setSrc(url);},()=>{if(active)setFailed(true);});return()=>{active=false;handle.release();};
  },[noteId,picture.id,picture.file?.size,picture.url,near,selected]);
  useEffect(()=>{if(selected)ref.current?.focus({preventScroll:true});},[selected]);
  const title=info?.title??defaultPictureInfo(picture.name).title, url=picture.url??src;
  const paints=!!info&&(info.pins.length>0||info.layers.length>0||info.titlePosition==='inside');
  return <button type="button" ref={ref} className="qr-picture-tile" data-picture-id={picture.id}
    aria-label={(selected?'收起图片，':'放大图片，')+(info?.title??picture.name)}
    aria-pressed={selected} onClick={choose} onKeyDown={navigate}>
    <span className="qr-picture-frame">{url&&!failed?<><img src={url} alt={title} draggable={false} loading={selected?'eager':'lazy'}
      style={{display:paints&&img?'none':undefined}} onLoad={e=>{const image=e.currentTarget;setImg(image);onShape?.(image.naturalHeight>image.naturalWidth);}} onError={()=>setFailed(true)}/>
      {paints&&img&&<PictureCanvas img={img} info={info}/>}</>:<span className="qr-picture-fallback">
        {failed ? <><Icon name="picture" size={18}/>无法读取图片</> : (near || selected) && <span role="status" aria-label="正在读取图片"><LoadingDots/></span>}
      </span>}</span>
    {info?.titlePosition!=='inside'&&<span className="qpg-tile-title">{title}</span>}
  </button>;
}

function PictureDetail({onClose,children,portrait}:{onClose:()=>void;children:ReactNode;portrait:boolean}) {
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=dialog.current,opener=document.activeElement;el?.showModal();return()=>{el?.close();if(opener instanceof HTMLElement && opener.isConnected)opener.focus({preventScroll:true});};},[]);
  return <dialog ref={dialog} className="qpg-lightbox" data-portrait={portrait} aria-label="图片介绍" onKeyDown={e=>e.stopPropagation()}
    onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===dialog.current){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}}>
    <button data-qd-dismiss type="button" className="qpg-lightbox-close" aria-label="关闭图片介绍" onClick={onClose} autoFocus><Icon name="close" size={18}/></button>
    <div className="qpg-lightbox-grid">{children}</div>
  </dialog>;
}

export function ReadingPictures({note,body,files,urls,selectedId,select,onUpload,onCite}:{
  note:KnowledgeNote;body:string;files:KnowledgeNote['attachments'];urls:ReadonlyMap<string,string>;selectedId?:string;select:(id?:string)=>void;
  onUpload?:(files:File[])=>Promise<OutputAttachment[]>;onCite?:(file:OutputAttachment,info?:PictureInfo)=>Promise<void>;
}) {
  const picker=useRef<HTMLInputElement>(null),gallery=useRef<HTMLDivElement>(null);
  const [editing,setEditing]=useState(false),[portrait,setPortrait]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState('');
  const base=useMemo(()=>pictureGroups(body,files,urls),[body,files,urls]);
  const all=base.flat(),meta=note.pictureGallery,alias=files.find(file=>file.id===selectedId)?.pictureSourceId;
  const selected=all.find(p=>p.id===(alias??selectedId)),info=selected&&meta?.pictures[selected.id];
  async function work(run:()=>Promise<void>){
    if(busy)return;setBusy(true);setError('');setStatus('');
    try{await run();}catch(e){setError(e instanceof Error?e.message:'操作未完成，请重试。');}finally{setBusy(false);}
  }
  function navigate(event:KeyboardEvent<HTMLButtonElement>,picture:Picture) {
    if(event.key==='Escape'&&selected){event.preventDefault();event.stopPropagation();select();return;}
    const index=all.findIndex(p=>p.id===picture.id);
    const positions:Record<string,number>={ArrowLeft:Math.max(0,index-1),ArrowRight:Math.min(all.length-1,index+1),Home:0,End:all.length-1};
    const next=positions[event.key];if(next===undefined)return;
    event.preventDefault();if(selected)select(all[next].id);else gallery.current?.querySelector<HTMLButtonElement>('[data-picture-id="'+CSS.escape(all[next].id)+'"]')?.focus();
  }
  const analysis=selected?.file&&pictureAnalysisForFile(note,selected.file);
  const purpose=analysis?.purpose || meta?.groups.find(group=>group.id===info?.groupId)?.name;
  useEffect(()=>setPortrait(false),[selected?.id]);
  return <div className="qpg" ref={gallery}>
    <div className="qpg-toolbar">{selected?<button type="button" onClick={()=>select()}><Icon name="chevron-left" size={14}/>全部图片</button>:<h3>图片 <small>{all.length}</small></h3>}
      {!selected&&<div>
        {onUpload&&<button className="qpg-primary" type="button" disabled={busy} onClick={()=>picker.current?.click()}><Icon name="plus" size={14}/>上传图片</button>}</div>}
    </div>
    <input type="file" multiple hidden ref={picker} aria-label="上传图库图片" accept="image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,.heic,.heif"
      onChange={e=>{const batch=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';if(!batch.length||!onUpload)return;
        void work(async()=>{const added=await onUpload(batch);setStatus('已上传 '+added.length+' 张图片');
        });
      }}/>
    {!selected&&error&&<p role="alert" className="qpg-error">{error}</p>}{!selected&&status&&<p role="status" className="qpg-status">{status}</p>}
    {selected&&<PictureDetail portrait={portrait} onClose={()=>select()}><div className="qpg-current"><Tile noteId={note.id} picture={selected} selected info={info} onShape={setPortrait} choose={()=>select()} navigate={e=>navigate(e,selected)}/></div>
      <section className="qpg-picture-details">
        <div className="qpg-detail-body"><h3>{info?.title??defaultPictureInfo(selected.name).title}</h3>{info?.description&&<p>{info.description}</p>}
        <dl className="qpg-origin"><div><dt>来源笔记</dt><dd data-kind="source"><Icon name="pencil" size={12}/>{note.title}</dd></div>
          {purpose&&<div><dt>用途</dt><dd data-kind="purpose"><Icon name="bulb" size={12}/>{purpose}</dd></div>}
          {analysis?.category&&<div><dt>分类</dt><dd data-kind="category">{analysis.category}</dd></div>}</dl>
        {!!info?.pins.length&&<ol className="qpg-pin-list">{info.pins.map((p,i)=><li key={p.id}><b>{i+1}</b>{p.text}</li>)}</ol>}
        {selected.file&&<div className="qpg-detail-actions"><button type="button" className="qpg-primary" aria-label="编辑图片" title="编辑图片" onClick={()=>setEditing(true)}><Icon name="pencil" size={16}/></button>
          {onCite&&<button type="button" aria-label="引用到正文" title="引用到正文" disabled={busy} onClick={()=>void work(async()=>{await onCite(selected.file!,info);setStatus('已引用到笔记正文');})}><Icon name="link" size={16}/></button>}
          <button type="button" aria-label="下载原件" title="下载原件" disabled={busy} onClick={()=>void work(()=>downloadOutputFile(KNOWLEDGE_FILES,selected.file!))}><Icon name="external" size={16}/></button></div>}
        {status&&<p role="status" className="qpg-status">{status}</p>}{error&&<p role="alert" className="qpg-error">{error}</p>}
      </div></section></PictureDetail>}{<>{!all.length&&<div className="qpg-empty"><Icon name="picture" size={28}/><p>上传这篇笔记的第一张图片</p></div>}
        <div className="qr-pictures" aria-label="笔记图片"><div className="qr-picture-group" data-count={all.length}>{all.map(p=><Tile key={p.id}
          noteId={note.id} picture={p} selected={false} info={meta?.pictures[p.id]} choose={()=>select(p.id)} navigate={e=>navigate(e,p)}/>)}
        </div></div></>}
    {editing&&selected?.file&&<NotePictureEditor file={selected.file} noteId={note.id} current={info} groups={[]} onClose={()=>setEditing(false)}/>}
  </div>;
}
