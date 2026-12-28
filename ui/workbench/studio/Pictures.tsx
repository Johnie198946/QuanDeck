import {atlasPreview} from '../../../src/data/atlasGuide';
import {rememberDialogueCover} from '../../../src/data/studioStore';
import {atlasCover,canFindCover,createAtlasPreviews,publicCover} from '../../../src/data/placePreview';
import {LoadingState} from '../../../src/components/ui/LoadingState';
import {PlaceIllustration} from './PlaceIllustration';
import {guidePhotos,placeAlbum,usePlaceCover,viewPhotoId,type ViewPhoto} from './placeCovers';
import {acquireNotePicture} from '../../../src/components/knowledge/NoteThumbnail';
import {useStudio} from './context';
import {sceneHint} from '../../../src/data/placeContinuity';
import {useEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {desktopHost} from '../../../src/integration/desktop';
import {publicImageLink} from '../../../src/data/outcomePictures';
import {recommendationPoint,type StudioPlace} from '../../../src/data/travelStudio';
import {noteMapGeneration,subscribeNoteMapGeneration} from '../map/noteMapSession';
import type {PlaceGuide} from '../../../src/data/noteMap';
import {loadGuide} from '../PlaceGuidePanel';

export type {ViewPhoto} from './placeCovers';
export function useGuide(place:StudioPlace,enabled=true,first?:string){
  const {note,studio}=useStudio();
  const [resolved,receive]=useState<{key:string;guide?:PlaceGuide;issue?:string}>();
  const [attempt,retry]=useState(0);
  const generation=useSyncExternalStore(subscribeNoteMapGeneration,noteMapGeneration);
  const point=recommendationPoint(place);
  const key=JSON.stringify([place.key,point.label,point.address,point.matchNames,point.placeId,point.lat,point.lon,point.openSource,generation,attempt]);
  // Reuse an already displayed cover while the full album is loading.
  const dialogue=studio.turns.some(t=>t.id===place.turn&&t.dialogue);
  const lookup=(!dialogue||!!attempt||!!place.capture?.google)&&!place.point.personalPin&&(!place.added||place.added.lookup||!!point.placeId);
  const {cover,online,repair}=usePlaceCover(note.id,place,lookup,true);
  useEffect(()=>{
    if(!online||!lookup||!enabled&&!attempt)return;
    let live=true;
    void loadGuide(point).then(r=>{
      if(live)receive({key,guide:r.guide,issue:r.issue?.message});
    },()=>{if(live)receive({key})});
    return ()=>{live=false};
  },[online,enabled,key,lookup]);
  const result=resolved?.key===key?resolved:undefined;
  const guide=result?.guide;
  const photos:ViewPhoto[]=[];
  const matched=guidePhotos(place,guide);
  const google=matched.filter(p=>p.google);
  for(const p of [...google,google.length?undefined:cover?.google,...place.profile.photos,...place.profile.photoLinks?.filter(publicCover)??[],cover?.wiki,cover?.preview,...matched]){
    if(!p||photos.some(x=>x.url===p.url))continue;
    photos.push(p);
    if(photos.length>=8)break;
  }
  // Loading Maps must not displace a photo the reader explicitly opened.
  const chosen=place.profile.photos.find(p=>p.url===first);
  if(chosen&&!photos.some(p=>p.url===first))photos.splice(7,1,chosen);
  const album=placeAlbum(place,photos);
  return {guide,photos:album,loading:lookup&&online&&!!(cover?.searching||cover?.repairing||(enabled||attempt)&&!result),
    issue:!lookup?undefined:online?result?.issue||cover?.issue:'已离线，联网后自动重试。',retry:()=>{
      retry(i=>i+1);
      const turn=studio.turns.find(t=>t.id===place.turn);
      if(online&&(place.added?.lookup||canFindCover(turn)))repair(true);
    }};
}

export function PlaceCover({place,children,count,compact}:{place:StudioPlace;children?:ReactNode;count?:boolean;compact?:boolean|'slot'}){
  const {note,studio,jobs}=useStudio();
  const node=useRef<HTMLSpanElement>(null);
  const [visible,show]=useState(false);
  useEffect(()=>{
    if(!node.current||visible)return;
    if(typeof IntersectionObserver==='undefined'){show(true);return}
    const observer=new IntersectionObserver(([entry])=>{
      if(entry.isIntersecting){show(true);observer.disconnect()}
    },{rootMargin:'80px'});
    observer.observe(node.current);
    return ()=>observer.disconnect();
  },[visible]);
  const turn=studio.turns.find(t=>t.id===place.turn);
  const lookup=jobs?.find(j=>j.id===place.turn);
  const serverCover=!!place.profile.catalogAt&&place.profile.photos.some(p=>atlasCover(p.url));
  const enabled=(!serverCover&&!turn?.dialogue||!!place.capture?.google)&&!lookup?.cancelled&&!turn?.stopped&&!turn?.dismissed&&!place.point.personalPin&&(!place.added||place.added.lookup);
  const {key,cover,online,fail,repair}=usePlaceCover(note.id,place,enabled,!visible);
  const [broken,skip]=useState<string[]>([]);
  const [ready,showMap]=useState('');
  useEffect(()=>{if(online)skip([])},[place.key,online]);
  const album=place.capture?.album;
  const google=enabled&&cover?.google&&(!album?.photos.length&&!album?.cover||viewPhotoId(cover.google)===album?.cover)?cover.google:undefined;
  const local=placeAlbum(place,place.profile.photos).filter(p=>!broken.includes(p.url));
  const linked=place.profile.photoLinks?.filter(p=>!broken.includes(p.url)&&!album?.hidden.includes(p.url)&&!!publicCover(p));
  const selected=album?.cover&&linked?.find(p=>p.url===album.cover);
  const attached=turn?.dialogue&&!turn.stopped&&!turn.dismissed&&linked?.[0];
  const backup=selected||local[0]||attached||(!turn?.dialogue&&(cover?.wiki||cover?.preview));
  const missing=visible&&enabled&&online&&!google&&!backup&&(place.added?.lookup||canFindCover(turn));
  const delay=cover?.searching&&!cover.issue?800:0;
  useEffect(()=>{
    if(!missing||!cover)return;
    // Neither the source pass nor a slow Maps frame owns this deadline.
    const timer=setTimeout(()=>repair(),delay);
    return ()=>clearTimeout(timer);
  },[note.id,place.turn,key,place.profile.id,missing,!!cover,cover?.recheck,delay]);
  const active=!!google&&ready===google.url;
  const credit=active&&<span className="qds-photo-credit"><span translate="no">Google Maps</span>
    {google.authors?.map(a=><span key={a.name+a.url}>{a.name}</span>)}</span>;
  const visual=<span ref={node} className="qds-visual" data-place-cover="" data-map-photo={active||undefined}>
    {turn?.dialogue?backup?<span className="qds-no-image" role="status" aria-label="正在加载实景"><Icon name="picture" size={24}/></span>:
      <Picture photos={[]} alt={place.name}/>:<PlaceIllustration place={place}/>}
    {!active&&backup&&<SourceImage key={backup.url} photo={backup} alt={place.name} cover={visible} shared={!!place.profile.catalogAt}
      dialogue={turn?.dialogue} onReady={turn?.dialogue&&!local.length?()=>rememberDialogueCover(note.id,place,backup):undefined}
      fail={()=>{if(enabled)fail(backup.url);skip(old=>old.includes(backup.url)?old:[...old,backup.url])}}/>}
    {google&&<SourceImage key={google.url} photo={google} alt={place.name} cover onReady={()=>showMap(google.url)}
      fail={()=>{showMap('');fail(google.url)}}/>}
    {count&&local.length>1&&!active&&<small><Icon name="picture" size={12}/>{local.length}</small>}
    {!compact&&credit}
    {!compact&&children}
  </span>;
  return compact?<>{visual}<span className={compact==='slot'?'qds-slot-title':undefined}>{children}{credit}</span></>:visual;
}

// The same verified cover can appear in chat and in the grid. Share the
// native thumbnail read and only use the remote URL if that read fails.
const previews=createAtlasPreviews();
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
type ImageProps={dialogue?:boolean;shared?:boolean;photo:ViewPhoto;alt:string;full?:boolean;zoom?:boolean;fail:()=>void;cover?:boolean;onReady?:()=>void};

function SourceImage(props:ImageProps){
  if(props.photo.fileId)return <SavedImage {...props}/>;
  return <PublishedImage {...props}/>;
}

function SavedImage({photo,alt,full,fail,onReady}:ImageProps){
  const {note}=useStudio();
  const file=note.attachments.find(f=>f.id===photo.fileId);
  const [url,show]=useState('');
  const failed=useRef(fail);
  failed.current=fail;
  useEffect(()=>{
    if(!file){failed.current();return}
    let live=true;
    const image=acquireNotePicture(note.id,file,full?'enlarged':'thumbnail');
    void image.url.then(src=>{if(live)show(src)},()=>{if(live)failed.current()});
    return ()=>{live=false;image.release()};
  },[file?.id,note.id,full]);
  return url?<img src={url} alt={alt} data-ready onLoad={onReady} onError={fail}/>:null;
}
function PublishedImage(props:ImageProps){
  const {photo,zoom,alt,cover,full,onReady}=props;
  // A live server cover is authoritative. Only supplementary guide photos
  // may use their packaged preview, never the cover of a search result.
  const id=atlasCover(photo.url)?undefined:atlasPreview(photo);
  const [broken,skip]=useState(false);
  const [ready,show]=useState(false);
  const [expanded,expand]=useState('');
  useEffect(()=>{
    // Display the packaged preview immediately even when offline. A user
    // must expand a photo before a higher resolution is requested.
    if(!id||!zoom||expanded||!photo.preview)return;
    const url=publicImageLink(photo.url);
    if(!url||!/^https:\/\/(?:thumb|upload)\.wikimedia\.org\//.test(url))return;
    const image=new Image();
    image.referrerPolicy='no-referrer';
    image.crossOrigin='anonymous';
    image.onload=()=>{if(image.naturalWidth>300)expand(url)};
    image.src=url;
    return ()=>{image.onload=null};
  },[id,zoom,expanded,photo.url,photo.preview]);
  if(!id||broken)return <RemoteImage {...props}/>;
  return <img loading={full||cover?'eager':'lazy'} decoding="async" alt={alt} referrerPolicy="no-referrer"
    crossOrigin={expanded?'anonymous':undefined} data-ready={ready||undefined}
    src={expanded||import.meta.env.BASE_URL+'travel/'+id+'.webp'}
    onLoad={()=>{show(true);onReady?.()}} onError={()=>expanded?expand(''):skip(true)}/>;
}
function RemoteImage({photo,alt,full,fail,cover,onReady,dialogue,shared}:ImageProps){
  const failure=useRef(fail);
  failure.current=fail;
  const url=publicImageLink(photo.url);
  const atlas=!!(shared&&!full&&!photo.cached&&!photo.google&&url&&url===photo.url&&atlasCover(url)&&desktopHost()?.travelPicture);
  const [rescue,load]=useState<string|undefined>(()=>(photo.cached&&!full||atlas)?undefined:'');
  const [ready,show]=useState(false);
  useEffect(()=>{
    if(!url){fail();return}
    if(rescue!==undefined||atlas&&!cover)return;
    // The desktop catalogue connection is already warm. Wait for visible
    // covers only, and fall back to HTTPS if the native read stalls.
    const cached=atlas&&previews.get(url);
    if(cached){load(cached);return}
    let live=true;
    const timer=atlas?setTimeout(()=>{live=false;load('')},450):undefined;
    const task=thumbnail(url);
    if(task)void task.then(data=>{if(live){clearTimeout(timer);load(data||'')}});
    else {clearTimeout(timer);load('')}
    return ()=>{live=false;clearTimeout(timer)};
  },[url,rescue,atlas,cover]);
  // Keep fast originals. If the publisher stalls, Chat and Ideas share
  // one native thumbnail request. Never replace a photo already displayed.
  useEffect(()=>{
    if(!url||!cover||!shared||atlas||full||ready||rescue!=='')return;
    let live=true;
    const timer=setTimeout(()=>{
      void thumbnail(url)?.then(data=>{if(live&&data)load(data)});
    },1200);
    return ()=>{live=false;clearTimeout(timer)};
  },[url,cover,shared,atlas,full,ready,rescue]);
  useEffect(()=>{
    if(!cover||ready)return;
    const timer=setTimeout(()=>failure.current(),dialogue?45000:6000);
    return ()=>clearTimeout(timer);
  },[url,ready,cover,dialogue]);
  if(!url||rescue===undefined)return null;
  // The public Commons CDN may set its own cookies. Never send those back
  // from the reader, even when the user cycles through the whole album.
  const anonymous=/^https:\/\/(?:thumb|upload)\.wikimedia\.org\//.test(url);
  return <img loading={full||cover?'eager':'lazy'} decoding="async" referrerPolicy="no-referrer"
    crossOrigin={anonymous?'anonymous':undefined} alt={alt}
    src={rescue||url} data-ready={ready||undefined} onLoad={e=>{
      const {naturalWidth:w,naturalHeight:h}=e.currentTarget;
      if(dialogue?w<200||h<120||w*h>48000000:w<150||h<96){
        if(atlas&&rescue){previews.remove(url);load('')}else fail();
        return;
      }
      if(atlas&&rescue&&!previews.get(url))previews.put(url,rescue);
      show(true);onReady?.();
    }} onError={()=>{
      if(atlas){
        if(rescue){previews.remove(url);load('')}else fail();
        return;
      }
      const host=desktopHost();
      if(rescue||photo.google||photo.cached&&!full||!host?.travelPicture){fail();return}
      const retry=full?host.travelPicture(url,true):thumbnail(url);
      if(!retry){fail();return}
      void retry.then(data=>data?load(data):fail(),fail);
    }}/>;
}
export function Picture({photos,alt,full,zoom,onFail}:{photos:ViewPhoto[];alt:string;full?:boolean;zoom?:boolean;onFail?:(url:string)=>void}){
  const [bad,skip]=useState<string[]>([]);
  const photo=photos.find(p=>!bad.includes(p.url));
  return photo?<SourceImage key={photo.url} photo={photo} alt={alt} full={full} zoom={zoom}
    fail={()=>{skip(old=>[...old,photo.url]);onFail?.(photo.url)}}/>:
    <span className="qds-no-image" role="img" aria-label={photos.length?'照片加载失败':'还没有可用的实景'}>
      <Icon name="picture" size={27}/><span aria-hidden="true">{photos.length?'照片加载失败':'暂无实景'}</span>
    </span>;
}
export function Gallery({place,photos,loading,first,intent="",issue,retry}:{intent?:string;place:StudioPlace;photos:ViewPhoto[];loading:boolean;first?:string;issue?:string;retry?:()=>void}){
  const [selected,select]=useState(first),[failed,drop]=useState<string[]>([]),[large,enlarge]=useState(!!first);
  const list=photos.filter(p=>!failed.includes(p.url)),n=Math.max(0,list.findIndex(p=>p.url===selected));
  const pick=(index:number)=>select(list[index]?.url);
  const active=list[n],step=(inc:number)=>pick((n+inc+list.length)%list.length);
  if(!active)return <div className="qds-empty-gallery">
    <span className="qds-visual"><Picture photos={[]} alt={place.name}/></span>
    {loading?<LoadingState size="inline">正在找现场照片</LoadingState>:photos.length?'照片加载失败':issue||'暂未找到可核实的实景照片'}
    {!loading&&(retry||photos.length>0)&&<button type="button" className="qds-action" onClick={()=>{drop([]);pick(0);retry?.()}}>重试</button>}
    {!loading&&place.sources[0]&&<a className="qds-action" rel="noreferrer" target="_blank" href={place.sources[0][2]}>查看来源<Icon name="external" size={12}/></a>}
  </div>;
  const mosaic=!large&&list.length>=5&&!list.some(p=>p.google);
  return <figure className="qds-gallery" data-large={large||undefined} onKeyDown={e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();step(e.key==='ArrowRight'?1:-1)}
    if(e.key==='Escape'&&large){e.preventDefault();e.stopPropagation();enlarge(false)}
  }}>
    <div className="qds-stage" data-mosaic={mosaic||undefined}>
      <button type="button" className="qds-shot" aria-label={large?'缩小照片':'放大照片'} onClick={()=>enlarge(!large)}>
        <PlaceIllustration place={place}/>
        <Picture photos={[active]} full zoom={large} alt={active.caption||place.name} onFail={s=>drop(prev=>[...prev,s])}/>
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
    {list.length>1&&!mosaic&&!list.some(p=>p.google)&&<div className="qds-strip">{list.map((p,i)=><button type="button" key={p.url} aria-label={'第 '+(i+1)+' 张 · '+p.caption}
      aria-pressed={n===i} onClick={()=>pick(i)}><Picture photos={[p]} alt="" onFail={s=>drop(prev=>[...prev,s])}/></button>)}</div>}
    <figcaption><span>{[sceneHint(active,intent),mosaic||active.caption===place.name?'':active.caption].filter(Boolean).join(' · ')}</span>
      {loading&&list.length<8&&<LoadingState size="inline">正在加载更多照片</LoadingState>}
      {mosaic?<button type="button" onClick={()=>enlarge(true)}>查看照片与出处 <Icon name="chevron-right" size={12}/></button>:null}
      {active.authors?.length?active.authors.map(a=><a key={a.name+a.url} href={a.url||active.page} rel="noreferrer" target="_blank">{a.name}</a>):null}
      {!active.fileId&&(active.page?<a target="_blank" rel="noreferrer" translate={active.google?'no':undefined} href={active.page}>{active.google?'Google Maps':active.credit||'图片来源'} <Icon name="external" size={11}/></a>:<span>{active.credit}</span>)}
      {!atlasCover(active.url)&&atlasPreview(active)&&<small>预览图经缩放</small>}
      {active.license&&<a href={active.license} target="_blank" rel="noreferrer">{active.lic||'许可'}</a>}
    </figcaption>
  </figure>;
}
