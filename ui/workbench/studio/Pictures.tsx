import {coverList} from '../../../src/data/placePreview';
import {useStudio} from './context';
import {sceneHint} from '../../../src/data/placeContinuity';
import {useEffect,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {desktopHost} from '../../../src/integration/desktop';
import {publicImageLink} from '../../../src/data/outcomePictures';
import type {TravelPhotoRef,StudioPlace} from '../../../src/data/travelStudio';
import type {PlaceGuide} from '../../../src/data/noteMap';
import {loadGuide} from '../PlaceGuidePanel';

export type ViewPhoto=TravelPhotoRef & {authors?:PlaceGuide['photos'][number]['authors'];google?:boolean;cached?:boolean};
export function useGuide(place:StudioPlace|undefined,enabled=true,coverOnly=false){
  const [resolved,receive]=useState<{key:string;guide?:PlaceGuide}>();
  const key=JSON.stringify([place?.turn,place?.key,coverOnly]);
  useEffect(()=>{
    if(!enabled||!place)return;
    let live=true;
    void loadGuide(place.point,undefined,coverOnly).then(r=>{if(live)receive({key,guide:r.guide})},()=>{if(live)receive({key})});
    return ()=>{live=false};
  },[enabled,key]);
  const guide=resolved?.key===key&&(!coverOnly||enabled)?resolved.guide:undefined;
  const photos:ViewPhoto[]=[...(place?.profile.photos||[])];
  if(guide)for(const p of coverOnly?guide.photos.slice(0,1):guide.photos){
    if(photos.length>=8||photos.some(x=>x.url===p.url||x.page===p.source&&!p.authors)||!publicImageLink(p.url))continue;
    const page=p.source||guide.map||guide.summarySource;
    if(page)photos.push({url:p.url,page,credit:p.credit,authors:p.authors,google:!!p.authors||guide.summaryProvider==='Google Maps',caption:place?.name||guide.title});
  }
  return {guide,photos,loading:enabled&&!!place&&resolved?.key!==key};
}

// Wait briefly for the native cache. If a language lookup or the source
// pass stalls, the map provider may already have a verified single cover.
// Chat and the list share the in-flight lookup via loadGuide.
export function usePlaceCover(place:StudioPlace,visible=true){
  const {studio,jobs}=useStudio();
  const turn=studio.turns.find(t=>t.id===place.turn);
  const lookup=jobs?.find(j=>j.id===place.turn);
  const list=turn?.mode==='ideas'||coverList(turn?.result??turn?.candidates);
  const [broken,fail]=useState<string>();
  const missing=!place.profile.photos.length||place.profile.photos.every(p=>p.url===broken);
  const finding=!!(list&&missing&&lookup&&!lookup.cancelled&&!lookup.progress.coversReady);
  const key=place.turn+'|'+place.key;
  const [slow,rescue]=useState<string>();
  useEffect(()=>{
    if(!finding||!visible)return;
    const timer=setTimeout(()=>rescue(key),1400);
    return ()=>clearTimeout(timer);
  },[key,visible,finding]);
  const enabled=visible&&missing&&(!finding||slow===key)&&!lookup?.cancelled&&!turn?.stopped;
  const {photos,loading}=useGuide(place,enabled,list);
  return {photos,loading:loading||finding,fail};
}

// The same verified cover can appear in chat and in the grid. Share the
// native thumbnail read and only use the remote URL if that read fails.
const thumbnails=new Map<string,Promise<string>>();
function thumbnail(url:string){
  const prior=thumbnails.get(url);
  if(prior)return prior;
  const request=desktopHost()?.travelPicture?.(url);
  if(request){
    const task=request.catch(()=>'').finally(()=>thumbnails.delete(url));
    thumbnails.set(url,task);
    return task;
  }
}
function SourceImage({photo,alt,full,fail}:{photo:ViewPhoto;alt:string;full?:boolean;fail:()=>void}){
  const [rescue,load]=useState<string|undefined>(()=>photo.cached&&!full?undefined:'');
  const [ready,show]=useState(false);
  const url=publicImageLink(photo.url);
  useEffect(()=>{
    if(!url){fail();return}
    if(rescue!==undefined)return;
    let live=true;
    const task=thumbnail(url);
    if(task)void task.then(data=>{if(live)load(data)});
    else load('');
    return ()=>{live=false};
  },[url,rescue]);
  if(!url||rescue===undefined)return null;
  return <img loading={full?'eager':'lazy'} decoding="async" referrerPolicy="no-referrer" alt={alt}
    src={rescue||url} data-ready={ready||undefined} onLoad={e=>{
      if(e.currentTarget.naturalWidth<150||e.currentTarget.naturalHeight<96)fail();else show(true);
    }} onError={()=>{
      const host=desktopHost();
      if(rescue||photo.google||photo.cached&&!full||!host?.travelPicture){fail();return}
      void host.travelPicture(url,full).then(load,fail);
    }}/>;
}
export function Picture({photos,alt,full,onFail}:{photos:ViewPhoto[];alt:string;full?:boolean;onFail?:(url:string)=>void}){
  const [bad,skip]=useState<string[]>([]);
  const photo=photos.find(p=>!bad.includes(p.url));
  return photo?<SourceImage key={photo.url} photo={photo} alt={alt} full={full}
    fail={()=>{skip(old=>[...old,photo.url]);onFail?.(photo.url)}}/>:
    <span className="qds-no-image" role="img" aria-label={photos.length?'照片加载失败':'还没有可用的实景'}>
      <Icon name="picture" size={27}/><span aria-hidden="true">{photos.length?'照片加载失败':'暂无实景'}</span>
    </span>;
}
export function Gallery({place,photos,loading,first,intent=""}:{intent?:string;place:StudioPlace;photos:ViewPhoto[];loading:boolean;first?:string}){
  const [cursor,pick]=useState(Math.max(0,photos.findIndex(x=>x.url===first))),[failed,drop]=useState<string[]>([]),[large,enlarge]=useState(!!first);
  const list=photos.filter(p=>!failed.includes(p.url)),n=Math.min(cursor,Math.max(0,list.length-1));
  const active=list[n],step=(inc:number)=>pick((n+inc+list.length)%list.length);
  if(!active)return <div className={'qds-empty-gallery'+(loading?' qds-wave':'')}><Icon name="picture" size={23}/>
    {loading?'正在找现场照片':photos.length?'照片加载失败':'暂未找到可核实的实景照片'}
    {!loading&&photos.length>0&&<button type="button" className="qds-action" onClick={()=>{drop([]);pick(0)}}>重试</button>}
    {!loading&&place.sources[0]&&<a className="qds-action" rel="noreferrer" target="_blank" href={place.sources[0][2]}>查看来源<Icon name="external" size={12}/></a>}
  </div>;
  const mosaic=!large&&list.length>=5;
  return <figure className="qds-gallery" data-large={large||undefined} onKeyDown={e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();step(e.key==='ArrowRight'?1:-1)}
    if(e.key==='Escape'&&large){e.preventDefault();e.stopPropagation();enlarge(false)}
  }}>
    <div className="qds-stage" data-mosaic={mosaic||undefined}>
      <button type="button" className="qds-shot" aria-label={large?'缩小照片':'放大照片'} onClick={()=>enlarge(!large)}>
        <Picture photos={[active]} full alt={active.caption||place.name} onFail={s=>drop(prev=>[...prev,s])}/>
      </button>
      {mosaic&&[1,2,3,4].map(offset=>{
        const i=(n+offset)%list.length;
        const photo=list[i];
        return <button type="button" key={photo.url} className="qds-facet" aria-label={'放大第 '+(i+1)+' 张照片'} onClick={()=>{pick(i);enlarge(true)}}>
          <Picture full photos={[photo]} alt={photo.caption||place.name} onFail={s=>drop(prev=>[...prev,s])}/>
        </button>;
      })}
      {list.length>1&&!mosaic&&<><button type="button" className="qds-round prev" aria-label="上一张照片" onClick={()=>step(-1)}><Icon name="chevron-left" size={16}/></button>
      <button type="button" className="qds-round next" aria-label="下一张照片" onClick={()=>step(1)}><Icon name="chevron-right" size={16}/></button></>}
      <span>{mosaic?<><Icon name="picture" size={13}/>{list.length} 张照片</>:<>{n+1} / {list.length}</>}</span>
    </div>
    {list.length>1&&!mosaic&&<div className="qds-strip">{list.map((p,i)=><button type="button" key={p.url} aria-label={'第 '+(i+1)+' 张 · '+p.caption}
      aria-pressed={n===i} onClick={()=>pick(i)}><Picture photos={[p]} alt="" onFail={s=>drop(prev=>[...prev,s])}/></button>)}</div>}
    <figcaption><span>{[sceneHint(active,intent),mosaic||active.caption===place.name?'':active.caption].filter(Boolean).join(' · ')}</span>
      {loading&&list.length<8&&<span role="status">正在加载更多照片…</span>}
      {mosaic?<button type="button" onClick={()=>enlarge(true)}>查看照片与出处 <Icon name="chevron-right" size={12}/></button>:null}
      {active.authors?.length?active.authors.map(a=><a key={a.name+a.url} href={a.url||active.page} rel="noreferrer" target="_blank">{a.name}</a>):null}
      <a target="_blank" rel="noreferrer" href={active.page}>{active.google?'Google Maps':active.credit||'图片来源'} <Icon name="external" size={11}/></a>
      {active.license&&<a href={active.license} target="_blank" rel="noreferrer">{active.lic||'许可'}</a>}
    </figcaption>
  </figure>;
}
