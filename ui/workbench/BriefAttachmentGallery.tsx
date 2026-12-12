import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import { readMaterialFile } from './readMaterialFile';
import type { MaterialFile } from '../../src/data/projections/outcomeMaterials';
import { fileKey } from '../../src/data/projections/taskBriefData';

export function isBriefImage({file}:MaterialFile) {
  return /^image\//i.test(file.type) || /\.(png|jpe?g|gif|webp|heic|heif|avif|bmp|svg|ico)$/i.test(file.name);
}

const thumbnailQueue:(()=>Promise<void>)[]=[];
let inFlight=0;
function drainThumbnails() {
  while(inFlight<3 && thumbnailQueue.length) {
    const job=thumbnailQueue.shift()!;
    inFlight++;
    void job().finally(()=>{inFlight--;drainThumbnails();});
  }
}

function useMaterialThumbnail<T extends HTMLElement>(source: MaterialFile) {
  const tile=useRef<T>(null);
  const [url,setUrl]=useState('');
  const identity=JSON.stringify([fileKey(source),source.file.name,source.file.size,source.owner]);
  useEffect(()=>{
    let live=true, objectUrl='';
    setUrl('');
    async function job() {
      if(!live)return;
      await readMaterialFile(source,true).then(preview=>{
        if(!live || preview.kind!=='image' || !preview.bytes)return;
        objectUrl=URL.createObjectURL(new Blob([new Uint8Array(preview.bytes)],{type:preview.mime}));
        setUrl(objectUrl);
      }).catch(()=>{ /* The labeled tile still opens the preview and download controls. */ });
    }
    function load() {thumbnailQueue.push(job);drainThumbnails();}
    const observer=typeof IntersectionObserver==='function' ? new IntersectionObserver(([entry])=>{
      if(entry.isIntersecting){observer?.disconnect();load();}
    },{rootMargin:'160px'}) : undefined;
    if(observer && tile.current)observer.observe(tile.current);else load();
    return ()=>{live=false;observer?.disconnect();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[identity]);
  return {tile,url};
}

export function MaterialThumbnail({source,fallback}:{source:MaterialFile;fallback:ReactNode}) {
  const {tile,url}=useMaterialThumbnail<HTMLSpanElement>(source);
  return <span className="qh-entry-picture" ref={tile}>{url?<img alt="" src={url}/>:fallback}</span>;
}

function ImageTile({source,onOpen}:{source:MaterialFile;onOpen:()=>void}) {
  const {tile,url}=useMaterialThumbnail<HTMLButtonElement>(source);
  return <button ref={tile} type="button" className="qbc-image-tile" aria-label={'放大图片：'+source.file.name} onClick={onOpen}>
    {url?<img src={url} alt="" draggable={false}/>:<><Icon name="attachment" size={17}/><span>{source.file.name}</span></>}
  </button>;
}

export function BriefAttachmentGallery({files,renderFile}:{files:MaterialFile[];renderFile:(source:MaterialFile)=>ReactNode}) {
  const [active,setActive]=useState<MaterialFile>();
  const dialog=useRef<HTMLDialogElement>(null),label=useId();
  const groups=Array.from({length:Math.ceil(files.length/4)},(_,index)=>files.slice(index*4,index*4+4));
  useEffect(()=>{
    const modal=dialog.current;
    if(!modal)return;
    modal.showModal();
    return ()=>modal.close();
  },[active]);
  if(!files.length)return null;
  return <>
    <div className="qbc-image-gallery" aria-label="图片预览">{groups.map(group=>
      <div className="qbc-image-group" data-count={group.length} key={fileKey(group[0])}>
        {group.map(source=><ImageTile key={fileKey(source)} source={source} onOpen={()=>setActive(source)}/>)}
      </div>)}</div>
    {active && createPortal(<dialog ref={dialog} className="qd-discussion-dialog qbc-image-dialog" aria-labelledby={label}
      onCancel={event=>{event.preventDefault();setActive(undefined);}}
      onClick={event=>{if(event.target===event.currentTarget)setActive(undefined);}}>
      <div className="qbc-image-view">
        <header><h2 id={label}>{active.file.name}</h2><button data-qd-dismiss type="button" aria-label="关闭图片预览" onClick={()=>setActive(undefined)}><Icon name="close" size={18}/></button></header>
        {renderFile(active)}
      </div>
    </dialog>,document.body)}
  </>;
}
