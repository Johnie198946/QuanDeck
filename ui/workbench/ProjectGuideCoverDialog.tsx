import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import type { Snapshot } from '../../src/data/types';
import { useCoverAlbum } from './coverStore';
import { centerCrop, cropRect, isGuidePhoto, readGuidePhoto, saveGuideCover, type GuideCoverSettings, type GuideCrop } from './projectGuideEdits';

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
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const initial=useRef(coverId);
  const dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null),file=useRef<HTMLInputElement>(null);
  const heading=useId(),image=loaded?.url===url?loaded?.image:undefined;
  const drag=useRef<{px:number;py:number;crop:GuideCrop}|undefined>(undefined);
  useEffect(()=>{const node=dialog.current!;node.showModal();return ()=>node.close();},[]);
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
    ctx.clearRect(0,0,node.width,node.height);
    if (!image) return;
    const {x,y,w,h}=cropRect(image.naturalWidth,image.naturalHeight,crop);
    ctx.drawImage(image,x,y,w,h,0,0,node.width,node.height);
  },[image,crop]);
  const choose=(url:string,albumId?:string)=>{setSource({url,albumId});setCrop(centerCrop);setError('');};
  async function upload(input:File) {
    setBusy(true);setError('');
    try {choose(await readGuidePhoto(input));}
    catch (e){setError(e instanceof Error?e.message:'图片读取失败。');}
    finally {setBusy(false);}
  }
  async function save() {
    if (!image || !url || !canvas.current) return;
    setBusy(true);setError('');
    try {
      await saveGuideCover(project,initial.current,source.albumId?{albumId:source.albumId}:{originalUrl:isGuidePhoto(url)?url:undefined},crop,canvas.current.toDataURL('image/webp',.85));
      onClose();
    } catch (e) {setError(e instanceof Error?e.message:'封面保存失败。');setBusy(false);}
  }
  return createPortal(<dialog className="qsg-crop-dialog" aria-labelledby={heading} ref={dialog} onCancel={e=>{e.preventDefault();if (!busy) onClose();}}>
    <header><h2 id={heading}>调整封面</h2><button data-qd-dismiss aria-label="关闭封面编辑" disabled={busy} onClick={onClose}><Icon name="close" size={18}/></button></header>
    <canvas ref={canvas} width={1440} height={600} role="img" aria-label="封面裁切预览" onPointerDown={e=>{
      if(!image||busy)return;e.currentTarget.setPointerCapture(e.pointerId);drag.current={px:e.clientX,py:e.clientY,crop};
    }} onPointerMove={e=>{
      if (!drag.current || !image) return;
      const start=drag.current,rect=e.currentTarget.getBoundingClientRect(),{w,h}=cropRect(image.naturalWidth,image.naturalHeight,start.crop);
      const offset=(v:number,d:number,gap:number,unit:number)=>gap<.01?v:Math.max(0,Math.min(1,v-d*unit/gap));
      setCrop({...start.crop,x:offset(start.crop.x,e.clientX-start.px,image.naturalWidth-w,w/rect.width),
        y:offset(start.crop.y,e.clientY-start.py,image.naturalHeight-h,h/rect.height)});
    }} onLostPointerCapture={()=>{drag.current=undefined;}}/>
    <div className="qsg-crop-sliders">{([{prop:'zoom',label:'缩放',min:1,max:3},{prop:'x',label:'水平位置',min:0,max:1},
      {prop:'y',label:'垂直位置',min:0,max:1}] as const).map(axis=><label key={axis.prop}>{axis.label}
      <input type="range" min={axis.min} max={axis.max} step={.01} value={crop[axis.prop]} disabled={busy||!image}
        onChange={e=>setCrop({...crop,[axis.prop]:Number(e.target.value)})}/></label>)}</div>
    <div className="qsg-crop-choose"><h3>选择图片</h3><button disabled={busy} onClick={()=>file.current?.click()}><Icon name="picture" size={15}/>上传图片</button>
      <input type="file" ref={file} accept="image/jpeg,image/png,image/webp,image/gif,image/avif" hidden onChange={e=>{
        const selected=e.currentTarget.files?.[0];e.currentTarget.value='';if(selected)void upload(selected);
      }}/></div>
    <div className="qsg-crop-album">{album.map((entry,i)=><button type="button" key={entry.id} disabled={busy}
      aria-label={'封面照片 '+(i+1)} aria-pressed={entry.id===source.albumId} onClick={()=>choose(entry.url,entry.id)}>
      <img alt="" src={entry.url} loading="lazy"/></button>)}</div>
    {error && <p role="alert">{error}</p>}
    <footer><button disabled={busy} onClick={onClose}>取消</button><button className="qsg-primary" disabled={busy||!image}
      onClick={()=>void save()}>{busy?'处理中…':'保存封面'}</button></footer>
  </dialog>,document.body);
}
