import {useObjectTools} from './ObjectTools';
import {useState} from 'react';
import {Thumb} from '../../../src/components/knowledge/CardAlbum';
import {WorkArt} from '../../../src/components/knowledge/WorkArt';
import type {WorkImage} from '../../../src/data/workNote';
import {Editable,hostOf,I} from './common';
import type {Block} from './model';

export function Visual({image:v}:{image:WorkImage}){
 if(v.photo)return <Thumb photo={v.photo}/>;
 return v.drawing?<WorkArt art={v.drawing} name={v.title}/>:null;
}
export function Media({data:b,change,preview}:{data:Block;change:(v:Block,label?:string)=>void;preview?:boolean}){
 const list=b.images||[],gallery=b.gallery??[0];
 const {root,active,show}=useObjectTools();
 const [view,choose]=useState(gallery[0]||0);
 const at=list[view]?view:0,v=list[at];
 if(!v)return <p>这组图片没有可读取的内容。</p>;
 // A thumbnail previews and picks a single photo. Once several are checked,
 // browsing must leave their explicit order alone.
 function viewImage(i:number){
   choose(i);
   if(gallery.length<2&&!gallery.includes(i))change({...b,gallery:[i]});
 }
 function toggle(i:number){
   const picked=gallery.includes(i)?gallery.filter(j=>j!==i):[...gallery,i];
   choose(picked.includes(i)||!picked.length?i:picked[0]);
   change({...b,gallery:picked});
 }
 const update=(field:Partial<WorkImage>,action?:string)=>change({...b,text:field.title||b.text,images:list.map((v,i)=>i===at?{...v,...field}:v)},action);
 const picture=!!v.photo&&!preview;
 return <div className="workMedia" ref={root} data-photo-frame={picture?v.frame:undefined} data-selected={active||undefined}>
   <figure onClick={picture?()=>show(!active):undefined} role={picture?'button':undefined}
     aria-label={picture?'图片工具 · '+v.title:undefined} aria-expanded={picture?active:undefined} tabIndex={picture?0:undefined}
     onKeyDown={e=>{
       if(picture&&(e.key==='Enter'||e.key===' ')){e.preventDefault();show(!active)}
     }}><Visual image={v}/></figure>
   {picture&&active&&<div className="photoTools" role="toolbar" aria-label="图片工具">
     {([['natural','原图'],['wide','横幅'],['square','方形']] as const).map(([frame,name])=>
       <button type="button" key={frame} aria-pressed={(v.frame||'natural')===frame}
         onClick={()=>update({frame},'调整图片比例')}>{name}</button>)}
     <button type="button" onClick={()=>root.current?.querySelector<HTMLElement>('.caption.editable')?.focus()}><I n="pencil" size={13}/>图注</button>
     <button type="button" aria-label="收起图片工具" onClick={()=>{show(false);root.current?.querySelector('figure')?.focus({preventScroll:true})}}><I n="close" size={14}/></button>
   </div>}
   {!!v.drawing?.labels?.length&&<details className="qd-art-labels">
     <summary>编辑图中标注</summary><div>{v.drawing.labels.map((label,index)=>
       <input key={index} maxLength={9} aria-label={'插画标注 '+(index+1)} value={label}
         onChange={e=>update({drawing:{...v.drawing!,labels:v.drawing!.labels!.map((t,i)=>index===i?e.target.value:t)}})}/>)}</div>
   </details>}
   {list.length>1&&<div className="imageChoices">{list.map((m,i)=>
     <div key={i}><button aria-pressed={i===at} onClick={()=>viewImage(i)} title={gallery.length>1?'查看图片':'选择这张图'} aria-label={'查看第 '+(i+1)+' 张 · '+m.title}><Visual image={m}/></button>
     <button className="chooseImage" aria-pressed={gallery.includes(i)} aria-label={'选择第 '+(i+1)+' 张'+m.title}
       title={gallery.includes(i)?'取消选中':'加入所选'} onClick={()=>toggle(i)}>{gallery.includes(i)?gallery.indexOf(i)+1:<I n="plus" size={12}/>}</button></div>)}</div>}
   <Editable text={v.caption} write={caption=>update({caption})} name={preview?'待插入图片说明':'图片说明 · '+v.title} placeholder="加一句图注…" cls="caption" single/>
   <div className="creditLine"><small>{v.photo?<a href={v.photo.page} target="_blank" rel="noreferrer">{v.photo.credit||hostOf(v.photo.page)} <I n="external" size={12}/></a>:(b.provider==='codex'?'Codex':b.provider||'Agent')+' 生成插画'}</small>
   {v.photo?.license?<a href={v.photo.license} target="_blank" rel="noreferrer">{v.photo.lic||'照片许可'}</a>:v.photo?.lic&&<small>{v.photo.lic}</small>}
   {preview&&list.length>1&&<><small aria-live="polite">已选 {gallery.length} / {list.length}</small>{!gallery.includes(at)&&<button className="useImage" onClick={()=>toggle(at)}><I n="plus" size={13}/>加入所选</button>}</>}</div>
 </div>
}
