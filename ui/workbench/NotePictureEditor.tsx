import { LoadingState } from '../../src/components/ui/LoadingState';
import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from '../../src/components/ui/Icon';
import {acquireNotePicture} from '../../src/components/knowledge/NoteThumbnail';
import {paintPicture,loadPicture,normalized,type PictureBounds} from '../../src/data/pictureComposition';
import {defaultPictureInfo,pictureFonts,saveNotePicture,shortPictureTitle,type PictureFont,type PictureGroup,type PictureInfo,type PicturePoint,type PictureText} from '../../src/data/notePictureGallery';
import type {OutputAttachment} from '../../src/data/types';

export function PictureDialog({title,onClose,busy,children,wide=false}:{title:string;onClose:()=>void;busy?:boolean;children:ReactNode;wide?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const d=ref.current;d?.showModal();return()=>d?.close();},[]);
  return createPortal(<dialog ref={ref} className={'qpg-dialog'+(wide?' qpg-wide':'')} aria-label={title}
    onCancel={e=>{e.preventDefault();if(!busy)onClose();}} onKeyDown={e=>e.stopPropagation()}>
    <header><h2>{title}</h2><button data-qd-dismiss type="button" aria-label={'关闭'+title} disabled={busy} onClick={onClose}><Icon name="close" size={18}/></button></header>
    {children}</dialog>,document.body);
}
export function usePictureSource(noteId:string,file:OutputAttachment|undefined,enabled:boolean) {
  const [img,setImg]=useState<HTMLImageElement>(),[error,setError]=useState('');
  useEffect(()=>{
    setImg(undefined);setError('');
    if(!file || !enabled)return;
    let active=true;const handle=acquireNotePicture(noteId,file,'enlarged');
    void handle.url.then(loadPicture).then(value=>{if(active)setImg(value);},()=>{if(active)setError('暂时无法载入图片。');});
    return()=>{active=false;handle.release();};
  },[noteId,file?.id,file?.size,enabled]);return {img,error};
}
export function PictureCanvas({img,info}:{img:HTMLImageElement;info:PictureInfo}) {
  const ref=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{if(ref.current)paintPicture(ref.current,img,info,1400);},[img,info]);
  return <canvas ref={ref} role="img" aria-label={info.title}/>;
}
const colors=['#ffffff','#141a22','#0969c7','#d14546','#178459','#e3af34'];
type Mode='select'|'pin';
export function NotePictureEditor({noteId,file,current,groups,onClose}:{noteId:string;file:OutputAttachment;current?:PictureInfo;groups:PictureGroup[];onClose:()=>void}) {
  const [initial]=useState(()=>current??defaultPictureInfo(file.name));
  const [draft,setDraft]=useState<PictureInfo>(()=>structuredClone(initial));
  const [selected,setSelected]=useState<string>(),[mode,setMode]=useState<Mode>('select'),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const {img,error:imageError}=usePictureSource(noteId,file,true);
  const canvas=useRef<HTMLCanvasElement>(null),hitRegions=useRef<PictureBounds[]>([]),input=useRef<HTMLInputElement>(null),layerInput=useRef<HTMLTextAreaElement>(null);
  const drag=useRef<{id:string;clientX:number;clientY:number;point:PicturePoint}|undefined>(undefined);
  const layer=draft.layers.find(text=>text.id===selected),pin=draft.pins.find(point=>point.id===selected);
  const change=useCallback((id:string,patch:Partial<PictureText>)=>{
    setDraft(prev=>({...prev,layers:prev.layers.map(row=>row.id===id?{...row,...patch}:row),pins:prev.pins.map(row=>row.id===id?{...row,...patch}:row)}));
  },[]);
  useEffect(()=>{
    const node=canvas.current;if(!node||!img)return;
    const bounds=paintPicture(node,img,draft);hitRegions.current=bounds;
    const active=bounds.find(b=>b.id===selected);const ctx=node.getContext('2d');
    if(active && ctx){ctx.strokeStyle='#0969c7';ctx.lineWidth=Math.max(1,node.width/600);ctx.setLineDash([ctx.lineWidth*4,ctx.lineWidth*2]);
      ctx.strokeRect(active.left*node.width-2,active.top*node.height-2,active.width*node.width+4,active.height*node.height+4);}
  },[img,draft,selected]);
  function addLayer(){
    const id=crypto.randomUUID();
    setDraft(prev=>({...prev,layers:[...prev.layers,{id,text:'文字',x:.5,y:.5,font:'system',size:8,color:'#ffffff',align:'center',bold:true}]}));
    setMode('select');setSelected(id);requestAnimationFrame(()=>{layerInput.current?.focus();layerInput.current?.select();});
  }
  function addPin(x:number,y:number){
    const id=crypto.randomUUID();setDraft(prev=>({...prev,pins:[...prev.pins,{id,text:'',x,y}]}));
    setMode('select');setSelected(id);requestAnimationFrame(()=>input.current?.focus());
  }
  function removeSelected(){
    setDraft(prev=>({...prev,layers:prev.layers.filter(row=>row.id!==selected),pins:prev.pins.filter(row=>row.id!==selected)}));setSelected(undefined);
  }
  async function save(){
    if(busy)return;setBusy(true);setError('');
    try{await saveNotePicture(noteId,file.id,initial.revision,draft);onClose();}
    catch(e){setBusy(false);setError(e instanceof Error?e.message:'未能保存图片。');}
  }
  return <PictureDialog title="编辑图片" wide onClose={onClose} busy={busy}>
    <div className="qpg-editor"><aside className="qpg-layers"><h3>图层</h3>
      <div className="qpg-stage-tools"><button type="button" aria-label="添加文字" title="添加文字" onClick={addLayer} disabled={!img}><b aria-hidden="true">T</b></button>
        <button type="button" aria-label="添加标记" title="添加标记" onClick={()=>{setMode(mode==='pin'?'select':'pin');setSelected(undefined);}} disabled={!img} aria-pressed={mode==='pin'}><Icon name="pin" size={16}/></button></div>
      {(draft.layers.length+draft.pins.length>0)&&<div className="qpg-objects" aria-label="图上的内容">{draft.layers.map((row,i)=><button key={row.id} aria-pressed={selected===row.id} onClick={()=>{setMode('select');setSelected(row.id);}}>T · {row.text||'文字 '+(i+1)}</button>)}
        {draft.pins.map((row,i)=><button key={row.id} aria-pressed={selected===row.id} onClick={()=>{setMode('select');setSelected(row.id);}}>{i+1} · {row.text||'标记'}</button>)}</div>}
    </aside><div className="qpg-stage">
      <div className="qpg-artboard">{img?<canvas ref={canvas} tabIndex={0} aria-label="图片编辑画布" data-placing={mode==='pin'} height={img.naturalHeight} width={img.naturalWidth}
        onPointerDown={e=>{
          const node=e.currentTarget,rect=node.getBoundingClientRect(),x=normalized((e.clientX-rect.left)/rect.width),y=normalized((e.clientY-rect.top)/rect.height);
          if(mode==='pin'){addPin(x,y);return;}
          const hit=[...hitRegions.current].reverse().find(b=>x>=b.left-.01&&x<=b.left+b.width+.01&&y>=b.top-.01&&y<=b.top+b.height+.01);
          setSelected(hit?.id);if(!hit)return;
          const point=[...draft.layers,...draft.pins].find(row=>row.id===hit.id)!;
          drag.current={id:hit.id,clientX:e.clientX,clientY:e.clientY,point};node.setPointerCapture(e.pointerId);
        }} onPointerMove={e=>{
          const d=drag.current;if(!d)return;
          const rect=e.currentTarget.getBoundingClientRect();
          change(d.id,{x:normalized(d.point.x+(e.clientX-d.clientX)/rect.width),y:normalized(d.point.y+(e.clientY-d.clientY)/rect.height)});
        }} onPointerUp={()=>{drag.current=undefined;}} onPointerCancel={()=>{drag.current=undefined;}}
        onKeyDown={e=>{
          if(e.key==='Enter'&&mode==='pin'){e.preventDefault();addPin(.5,.5);return;}
          const point=layer??pin;if(!point)return;
          const delta:Record<string,[number,number]>={ArrowLeft:[-.01,0],ArrowRight:[.01,0],ArrowUp:[0,-.01],ArrowDown:[0,.01]};
          if(delta[e.key]){e.preventDefault();const [dx,dy]=delta[e.key];change(point.id,{x:normalized(point.x+dx),y:normalized(point.y+dy)});}
        }}/> : imageError ? <p role="alert">{imageError}</p> : <LoadingState>正在读取图片</LoadingState>}</div>
      {mode==='pin'&&<p className="qpg-tip">点击图上的位置添加标记。</p>}
    </div><div className="qpg-inspector"><label>图题 <small>{Array.from(draft.title).length}/20</small><input aria-label="图题" value={draft.title} onChange={e=>setDraft({...draft,title:Array.from(e.target.value).slice(0,20).join('')})}/></label>
      <div className="qpg-segments" role="group" aria-label="图题位置">{(['inside','outside'] as const).map(pos=><button key={pos} aria-pressed={draft.titlePosition===pos} onClick={()=>setDraft({...draft,titlePosition:pos})}>{pos==='inside'?'图内标题':'图外标题'}</button>)}</div>
      {groups.length>0&&<label>用途分组<select aria-label="用途分组" value={draft.groupId??''} onChange={e=>setDraft({...draft,groupId:e.target.value||undefined})}><option value="">未分组</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
      <label>图片说明<textarea rows={2} value={draft.description} maxLength={600} onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
      {layer&&<div className="qpg-object-settings"><label>文字内容<textarea ref={layerInput} rows={2} maxLength={180} value={layer.text} onChange={e=>change(layer.id,{text:e.target.value})}/></label>
        <label>字体<select aria-label="字体" value={layer.font} onChange={e=>change(layer.id,{font:e.target.value as PictureFont})}>
          {Object.entries(pictureFonts).map(([key,f])=><option key={key} value={key} style={{fontFamily:f.css}}>{f.name}</option>)}</select></label>
        <label>字号 <small>{layer.size}%</small><input type="range" aria-label="文字字号" min="2" max="28" step=".5" value={layer.size} onChange={e=>change(layer.id,{size:Number(e.target.value)})}/></label>
        <div className="qpg-palette" aria-label="文字颜色">{colors.map(c=><button key={c} aria-label={'颜色 '+c} aria-pressed={layer.color===c} style={{background:c}} onClick={()=>change(layer.id,{color:c})}/>)}<input type="color" aria-label="自定义文字颜色" value={layer.color} onChange={e=>change(layer.id,{color:e.target.value})}/></div>
        <div className="qpg-segments" aria-label="文字对齐">{(['left','center','right'] as const).map((align,i)=><button key={align} aria-pressed={layer.align===align} onClick={()=>change(layer.id,{align})}>{['左对齐','居中','右对齐'][i]}</button>)}</div>
        <label className="qpg-highlight"><input type="checkbox" checked={!!layer.highlight} onChange={e=>change(layer.id,{highlight:e.target.checked?'#f7e69b':undefined})}/>文字底色</label>
        {layer.highlight&&<label className="qpg-highlight">底色颜色<input type="color" aria-label="底色颜色" value={layer.highlight} onChange={e=>change(layer.id,{highlight:e.target.value})}/></label>}
        <button aria-pressed={layer.bold} onClick={()=>change(layer.id,{bold:!layer.bold})}>粗体</button></div>}
      {pin&&<label>标记 {draft.pins.indexOf(pin)+1} 说明<input ref={input} maxLength={120} value={pin.text} onChange={e=>change(pin.id,{text:e.target.value})}/></label>}
      {(layer||pin)&&<button className="qpg-remove" onClick={removeSelected}><Icon name="trash" size={14}/>移除此{layer?'文字层':'标记'}</button>}
    </div></div>
    {error&&<p className="qpg-error" role="alert">{error}</p>}
    <footer><button type="button" onClick={onClose} disabled={busy}>取消</button><button type="button" className="qpg-primary" onClick={()=>void save()} disabled={busy||!img||!shortPictureTitle(draft.title)}>{busy?'正在保存…':'保存图片'}</button></footer>
  </PictureDialog>;
}
