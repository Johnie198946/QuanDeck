import { useEffect, useState } from 'react';
import { PaperThumb, usePictureQueue } from './PaperPictures';
import { desktopHost } from '../../integration/desktop';
import type { CardMedia, CardPicture } from '../../data/agentCard';
import { Icon } from '../ui/Icon';
import { LoadingDots } from '../ui/LoadingDots';

export function Thumb({photo}:{photo:CardPicture}){
 const queue=usePictureQueue();
 return queue?<PaperThumb key={JSON.stringify([photo.url,photo.display])} photo={photo} queue={queue}/>:<ImmediateThumb photo={photo}/>;
}
function ImmediateThumb({photo}:{photo:CardPicture}){
 const [data,show]=useState<string>();
 const [failed,fail]=useState(false);
 useEffect(()=>{
   let live=true;
   fail(false);show(undefined);
   const host=desktopHost();
   if(photo.display)show(photo.url);
   else if(host?.travelPicture) void host.travelPicture(photo.url).then(url=>{if(live)show(url)},()=>{if(live)fail(true)});
   else show(photo.url);
   return ()=>{live=false};
 },[photo.url,photo.display]);
 if(failed)return <span className="qac-album-failure">照片暂不可用</span>;
 return data?<img src={data} alt={photo.subject+(photo.caption&&photo.caption!==photo.subject?' · '+photo.caption:'')} referrerPolicy="no-referrer" onError={()=>fail(true)}/>:<span role="status" aria-label="正在读取照片"><LoadingDots/></span>;
}

export function CardAlbum({media}:{media:CardMedia}){
 const [active,set]=useState<string>();
 const {pictures}=media;
 if(!pictures.length)return null;
 const index=pictures.findIndex(p=>p.url===active);
 const spread=index<0&&pictures.length>1;
 const focus=pictures[Math.max(index,0)];
 const shown=spread?pictures.slice(0,3):[focus];
 const turn=(step:number)=>set(pictures[(index+step+pictures.length)%pictures.length].url);
 return <figure className="qac-album">
    <div className="qac-montage" data-count={shown.length}>
      {shown.map((photo,i)=>{
        const alt=spread?'放大'+photo.subject+'照片 '+(i+1):pictures.length>1?'收起照片':'查看'+photo.subject+'来源';
        const content=<><Thumb key={photo.url} photo={photo}/><span className="qac-photo-name">{photo.subject}</span>
          {spread&&i===2&&pictures.length>3&&<b>+{pictures.length-3}</b>}</>;
        return pictures.length>1?<button type="button" key={photo.url} aria-label={alt} onClick={()=>set(spread?photo.url:undefined)}>{content}</button>:
        <a key={photo.url} href={photo.page} target="_blank" rel="noreferrer" aria-label={alt}>{content}</a>
      })}
    </div>
    {!spread&&<figcaption>
      <a href={focus.page} target="_blank" rel="noreferrer">{focus.credit||'图片来源'} <Icon name="external" size={11}/></a>
      {focus.license&&<a href={focus.license} target="_blank" rel="noreferrer">{focus.lic||'许可'}</a>}
      {pictures.length>1&&<span>
        <button type="button" onClick={()=>turn(-1)} aria-label="上一张照片"><Icon name="chevron-left" size={14}/></button>
        {index+1} / {pictures.length}
        <button type="button" onClick={()=>turn(1)} aria-label="下一张照片"><Icon name="chevron-right" size={14}/></button>
        <button type="button" onClick={()=>set(undefined)}>收起</button></span>}
    </figcaption>}
    {spread&&<details><summary>图片来源 · {pictures.length}</summary>
      {pictures.map((p,i)=><div key={p.url}><button type="button" onClick={()=>set(p.url)}>{i+1} · {p.subject}</button>
        <a href={p.page} target="_blank" rel="noreferrer">{p.credit||'图片来源'} <Icon name="external" size={11}/></a>
        {p.license&&<a href={p.license} target="_blank" rel="noreferrer">{p.lic||'许可'}</a>}
      </div>)}
    </details>}
 </figure>
}
