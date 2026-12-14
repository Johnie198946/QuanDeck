import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DialogCloseButton, ModalDialog } from '../../src/components/ui/ModalDialog';
import { Icon } from '../../src/components/ui/Icon';
import type { Snapshot } from '../../src/data/types';
import { useCoverAlbum } from './coverStore';
import { canvasWebp, centerCrop, coverDataUrl, cropRect, isGuidePhoto, readGuidePhoto, saveGuideCover, validateGuidePhoto, type GuideCoverSettings, type GuideCrop } from './projectGuideEdits';

import './note-cover.css';

function prepareProjectCover(file: File) {
  validateGuidePhoto(file);
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return readGuidePhoto(file);
  return new Promise<string>((resolve,reject) => {
    const worker = new Worker(new URL('./projectCover.worker.ts', import.meta.url), {type:'module'});
    worker.onmessage = ({data}: MessageEvent<Blob | null>) => {
      worker.terminate();
      if (data) void coverDataUrl(data).then(resolve,reject);
      else reject(Error('无法读取这张图片，请选择其他文件。'));
    };
    worker.onerror = () => {
      worker.terminate();
      reject(Error('无法处理这张图片，请重试。'));
    };
    worker.postMessage(file);
  });
}

interface Props {project:Snapshot['project'];coverId?:string;coverUrl?:string;settings?:GuideCoverSettings;onClose:()=>void}

export function ProjectGuideCoverDialog({project,coverId,coverUrl,settings,onClose}:Props) {
  const album=useCoverAlbum();
  const saved=settings?.coverId===coverId ? settings : undefined;
  const [source,setSource]=useState<{url?:string;albumId?:string}>(()=>({
    url:saved?.originalUrl??coverUrl??album[0]?.url,
    albumId:saved?.albumId??(saved?.originalUrl ? undefined : album.find(choice=>choice.id===coverId || choice.url===coverUrl)?.id ?? (!coverUrl?album[0]?.id:undefined)),
  }));
  const url=album.find(choice=>choice.id===source.albumId)?.url??source.url;
  const [crop,setCrop]=useState<GuideCrop>(saved?.crop??centerCrop);
  const [loaded,setLoaded]=useState<{url:string;image:HTMLImageElement}>();
  const [busy,setBusy]=useState<'upload'|'save'>(),[error,setError]=useState('');
  const initial=useRef(coverId);
  const canvas=useRef<HTMLCanvasElement>(null),file=useRef<HTMLInputElement>(null);
  const heading=useId(),image=loaded?.url===url?loaded?.image:undefined;
  const drag=useRef<{px:number;py:number;crop:GuideCrop}|undefined>(undefined);
  useEffect(()=>{
    if (!url) return;
    let active=true;
    const next=new Image();
    next.onload=()=>{if(active)setLoaded({url,image:next});};
    next.onerror=()=>{if(active)setError('这张封面暂时无法打开，请重新选择。');};
    next.src=url;
    return ()=>{active=false;};
  },[url]);
  useEffect(()=>{
    const node=canvas.current,ctx=node?.getContext('2d');
    if (!node || !ctx) return;
    const frame=requestAnimationFrame(()=>{
      ctx.clearRect(0,0,node.width,node.height);
      if (!image) return;
      const {x,y,w,h}=cropRect(image.naturalWidth,image.naturalHeight,crop);
      ctx.drawImage(image,x,y,w,h,0,0,node.width,node.height);
    });
    return ()=>cancelAnimationFrame(frame);
  },[image,crop]);
  const choose=(url:string,albumId?:string)=>{setSource({url,albumId});setCrop(centerCrop);setError('');};
  async function upload(input:File) {
    setBusy('upload');setError('');
    try {choose(await prepareProjectCover(input));}
    catch (e){setError(e instanceof Error?e.message:'图片读取失败。');}
    finally {setBusy(undefined);}
  }
  async function save() {
    if (!image || !url || busy) return;
    setBusy('save');setError('');
    try {
      const output=document.createElement('canvas');
      output.width=1440;
      output.height=600;
      const ctx=output.getContext('2d');
      if (!ctx) throw Error('无法生成封面。');
      const {x,y,w,h}=cropRect(image.naturalWidth,image.naturalHeight,crop);
      ctx.drawImage(image,x,y,w,h,0,0,output.width,output.height);
      const cropped=await coverDataUrl(await canvasWebp(output,.85));
      await saveGuideCover(project,initial.current,source.albumId?{albumId:source.albumId}:{originalUrl:isGuidePhoto(url)?url:undefined},crop,cropped);
      onClose();
    } catch (e) {setError(e instanceof Error?e.message:'封面保存失败。');setBusy(undefined);}
  }
  return createPortal(<ModalDialog className="qr-cover-dialog qsg-project-cover" aria-labelledby={heading} onDismiss={onClose} busy={!!busy} dismissOnBackdrop>
    <header><DialogCloseButton label="关闭封面编辑" disabled={!!busy} onClick={onClose}/><h2 id={heading}>更换项目封面</h2></header>
    <div className="qr-cover-scroll">
    <canvas ref={canvas} width={720} height={300} role="img" aria-label="封面裁切预览" onPointerDown={e=>{
      if(!image||busy)return;e.currentTarget.setPointerCapture(e.pointerId);drag.current={px:e.clientX,py:e.clientY,crop};
    }} onPointerMove={e=>{
      if (!drag.current || !image) return;
      const start=drag.current,rect=e.currentTarget.getBoundingClientRect(),{w,h}=cropRect(image.naturalWidth,image.naturalHeight,start.crop);
      const offset=(v:number,d:number,gap:number,unit:number)=>gap<.01?v:Math.max(0,Math.min(1,v-d*unit/gap));
      setCrop({...start.crop,x:offset(start.crop.x,e.clientX-start.px,image.naturalWidth-w,w/rect.width),
        y:offset(start.crop.y,e.clientY-start.py,image.naturalHeight-h,h/rect.height)});
    }} onLostPointerCapture={()=>{drag.current=undefined;}}/>
    <div className="qsg-crop-sliders" role="group" aria-label="构图">
      {([{prop:'zoom',label:'缩放',min:1,max:3},{prop:'x',label:'水平',min:0,max:1},
        {prop:'y',label:'垂直',min:0,max:1}] as const).map(axis=><label key={axis.prop}>{axis.label}
        <input type="range" min={axis.min} max={axis.max} step={.01} value={crop[axis.prop]} disabled={!!busy||!image}
          onChange={e=>setCrop({...crop,[axis.prop]:Number(e.target.value)})}/></label>)}
    </div>
    <input type="file" ref={file} accept="image/jpeg,image/png,image/webp,image/gif,image/avif" hidden onChange={e=>{
      const selected=e.currentTarget.files?.[0];e.currentTarget.value='';if(selected)void upload(selected);
    }}/>
    <div className="qr-cover-grid" role="group" aria-label="封面照片">
      {album.map((entry,i)=><button className="qr-cover-choice" type="button" key={entry.id} disabled={!!busy}
        aria-label={'封面照片 '+(i+1)} aria-pressed={entry.id===source.albumId} onClick={()=>choose(entry.url,entry.id)}>
        <img alt="" src={entry.url} decoding="async" loading="lazy"/>
        {entry.id===source.albumId && <span className="qr-cover-check"><Icon name="check" size={13}/></span>}
      </button>)}
      <button className="qr-cover-choice qr-upload-cover" type="button" disabled={!!busy}
        aria-label="上传图片" onClick={()=>file.current?.click()}><Icon name="plus" size={19}/><span>上传图片</span></button>
    </div>
    </div>
    {busy==='upload' && <p className="qr-cover-wait" role="status">正在处理图片…</p>}
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" disabled={!!busy} onClick={onClose}>取消</button>
      <button type="button" className="qr-cover-apply" disabled={!!busy||!image}
        onClick={()=>void save()}>{busy==='save'?'正在保存…':'保存封面'}</button></footer>
  </ModalDialog>,document.body);
}
