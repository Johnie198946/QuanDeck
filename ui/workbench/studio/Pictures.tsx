import {areaLandmark,packagedPhoto} from '../map/placeSearchPhotos';
import {areaKind} from '../../../src/data/maps/areaReference';
import {placeIcon,symbolGroup} from '../../../src/data/maps/placeSymbol';
import {currentPlacePhoto} from '../../../src/integration/placeLookup';
import {desktopHost} from '../../../src/integration/desktop';
import {atlasPreview} from '../../../src/data/atlasGuide';
import {atlasBadge} from '../../../src/data/atlasCredit';
import {rememberDialogueCover} from '../../../src/data/studioStore';
import {atlasCover,canFindCover,coverList,publicCover} from '../../../src/data/placePreview';
import {ImageLoading,LoadingState} from '../../../src/components/ui/LoadingState';
import {PlaceIllustration} from './PlaceIllustration';
import {placeAlbum,usePlaceCover,viewPhotoId,type ViewPhoto} from './placeCovers';
import {acquireNotePicture} from '../../../src/components/knowledge/NoteThumbnail';
import {StudioContext,useStudio} from './context';
import {useOnline} from '../../../src/components/layout/useOnline';
import {sameTripOwner,sameTripRequest} from '../../../src/data/tripContinuity';
import {usePlannedPlace} from './PlannedPlace';
import {useSubjectPhotos} from './VisitGuide';
import {cardImageFile,catalogPhotoView} from '../../../src/data/tripBundledPhotos';
import {sceneHint} from '../../../src/data/placeContinuity';
import {useContext,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {useReducedEffects} from '../../../src/components/ui/useReducedEffects';
import {Icon} from '../../../src/components/ui/Icon';
import {RemoteImage,type ImageProps} from '../map/RemoteImage';
import {publicImageLink} from '../../../src/data/outcomePictures';
import type {StudioPlace} from '../../../src/data/travelStudio';
import type {PlaceSearchResult} from '../../../src/data/noteMap';

export type {ViewPhoto} from './placeCovers';
function areaImage(place:StudioPlace):ViewPhoto|undefined{
  const {point,capture}=place;
  if(place.profile.localPicturesOnly||capture?.album?.hidden.length||!areaKind(point.kind))return;
  const ref=areaLandmark({...point,locationType:point.kind});
  if(ref)return {url:ref.url,caption:ref.caption,credit:ref.credit,page:ref.source,license:ref.licenseUrl,lic:ref.license};
}
// Share only current, public results. A name in an ordinary dialogue is
// insufficient to start a lookup. A verified map marker can arrive later.
function useCoverScope(place:StudioPlace){
  const {note,studio,jobs,cardCovers}=useStudio();
  const turn=studio.turns.find(t=>t.id===place.turn);
  const job=jobs?.find(j=>j.id===place.turn);
  const valid=!place.point.personalPin&&!job?.cancelled&&!turn?.stopped&&!turn?.dismissed;
  const current=valid&&(!turn||sameTripOwner(studio,turn));
  const watch=current&&!place.profile.localPicturesOnly&&(!turn||sameTripRequest(studio,turn));
  const marker=place.profile.mapMarker;
  const matched=!!(turn?.dialogue&&turn.result?.noteId===note.id&&turn.result.requestId===place.turn&&
    !turn.error&&!place.capture&&!place.added&&marker&&!place.profile.photos.length&&!place.profile.photoLinks?.length&&
    (marker.placeId?marker.placeId===place.point.placeId:marker.lat!=null&&marker.lon!=null&&
      marker.lat===place.point.lat&&marker.lon===place.point.lon));
  const recovered=watch&&!place.profile.photos.length?cardCovers?.get(place):undefined;
  return {note,turn,job,watch,matched,current,recovered,cardCovers};
}

export function useGuide(place:StudioPlace,enabled=true,first?:string){
  const {note,turn,watch,matched:matchedPin,current,recovered}=useCoverScope(place);
  const available=watch&&(!place.added||place.added.lookup||!!place.point.placeId);
  const {key,cover,online,repair,read}=usePlaceCover(note.id,place,available?'observe':false);
  const [attempt,retry]=useState<{key:string}>();
  const manual=attempt?.key===key;
  const lookup=available&&(!turn?.dialogue&&!place.fromAnswer||manual||!!place.capture?.google||matchedPin);
  useEffect(()=>{
    if(online&&lookup&&(enabled||manual))read(manual);
  },[online,enabled,lookup,read,manual,attempt]);
  const result=cover?.full;
  const guide=result?.guide;
  const photos:ViewPhoto[]=[];
  const matched=result?.photos??[];
  const google=matched.filter(p=>p.google);
  for(const p of [...google,google.length?undefined:cover?.google,...place.profile.photos,...place.profile.photoLinks?.filter(publicCover)??[],recovered,cover?.wiki,cover?.preview,...matched]){
    if(!p||photos.some(x=>x.url===p.url))continue;
    photos.push(p);
    if(photos.length>=8)break;
  }
  // Loading Maps must not displace a photo the reader explicitly opened.
  const chosen=place.profile.photos.find(p=>p.url===first);
  if(chosen&&!photos.some(p=>p.url===first))photos.splice(7,1,chosen);
  const subjects=useSubjectPhotos(place,current&&photos.length<8&&!google.length);
  for(const subject of subjects){
    const index=photos.findIndex(p=>p.url===subject.url);
    // A saved offline receipt can survive the native thumbnail cache.
    // The same licensed photo is also available as a verified local file.
    if(index>=0){
      if(photos[index].localOnly&&cardImageFile(subject))photos[index]=subject;
    }else if(photos.length<8&&!photos.some(p=>p.page===subject.page))photos.push(subject);
  }
  const area=!photos.length&&!place.capture?.album?.photos.length&&areaImage(place);
  if(area)photos.push(area);
  const album=placeAlbum(place,photos).map(p=>catalogPhotoView(place,p));
  return {guide,photos:album,loading:lookup&&online&&!!(cover?.searching||cover?.repairing||cover?.reading||enabled&&!result),
    issue:!lookup?undefined:online?result?.issue?.message||cover?.issue:'已离线，联网后自动重试。',
    retry:!available||!online?undefined:()=>{
      retry({key});
      if(!turn?.dialogue&&(place.added?.lookup||canFindCover(turn)))repair(true);
    }};
}

// A dialogue may provide only a name and a category. Reuse its map symbol
// until a real photo arrives, without creating an album item or a lookup.
function CategoryCover({place,loading}:{place:StudioPlace;loading:boolean}){
  const symbol=placeIcon(place.point.kind||place.kind,place.name);
  return <span className="qds-no-image" data-symbol={symbol} data-category={symbolGroup[symbol]}
    role="img" aria-label={loading?'正在加载实景':'还没有可用的实景'}>
    {loading?<ImageLoading><Icon name={symbol} size={24}/></ImageLoading>:<><Icon name={symbol} size={24}/><span aria-hidden="true">暂无实景</span></>}
  </span>;
}

// A Google result may identify a venue by its exact name and coordinates
// without an ID. Reuse that live image on screen without enabling background
// lookups for a local stop or adding a URL to a note, album or export.
function searchPhoto(place:StudioPlace,preview?:PlaceSearchResult['thumbnail']):ViewPhoto|undefined{
  if(place.profile.localPicturesOnly||place.capture?.album||place.point.personalPin||place.point.openSource)return;
  if(!preview&&(place.profile.photos.length||place.profile.photoLinks?.length))return;
  const hit=preview||currentPlacePhoto(desktopHost(),place.point);
  if(hit&&publicImageLink(hit.url))return {url:hit.url,page:hit.source,credit:hit.credit,caption:place.name,google:true};
}

// A local file and a failed request can share the publisher's URL.
function coverSource(photo:ViewPhoto){
  return cardImageFile(photo)||(photo.packagedOnly&&photo.preview?'guide:'+photo.preview:photo.url);
}

// A failed preview must not blacklist a later verified receipt at the same
// URL. Key failures by source content, never by the render or object identity.
function usePhotoFailures(place:StudioPlace,scope?:string,full?:object){
  const [failed,drop]=useState<string[]>([]);
  const online=useOnline();
  const {photos,photoLinks,id}=place.profile;
  const sources=JSON.stringify([place.turn,id,photos.map(p=>p.url),photoLinks?.map(p=>p.url)]);
  useEffect(()=>{if(online)drop(old=>old.length?[]:old)},[scope,sources,online,full]);
  return [failed,drop] as const;
}

type CoverProps={
  place:StudioPlace;children?:ReactNode;count?:boolean;compact?:boolean|'slot';placeArt?:boolean;
  preview?:PlaceSearchResult['thumbnail'];fallback?:ReactNode;linkedThumb?:boolean;
};
export function PlaceCover({place:originalPlace,children,count,compact,preview,placeArt,fallback,linkedThumb}:CoverProps){
  const place=useStudio().pictureScope?.view(originalPlace)??originalPlace;
  const {note,turn,job:lookup,watch,matched,current,recovered,cardCovers}=useCoverScope(place);
  const node=useRef<HTMLSpanElement>(null);
  const [visible,show]=useState(!!fallback);
  useEffect(()=>{
    if(!node.current||visible)return;
    if(typeof IntersectionObserver==='undefined'){show(true);return}
    const observer=new IntersectionObserver(([entry])=>{
      if(entry.isIntersecting){show(true);observer.disconnect()}
    },{rootMargin:'80px'});
    observer.observe(node.current);
    return ()=>observer.disconnect();
  },[visible]);
  const serverCover=!!place.profile.catalogAt&&place.profile.photos.some(p=>atlasCover(p.url));
  const eligible=watch&&(!serverCover&&!turn?.dialogue&&!place.fromAnswer||!!place.capture?.google);
  const enabled=watch&&!fallback&&(eligible||matched)&&(!place.added||place.added.lookup);
  const {key,cover,online,fail,repair}=usePlaceCover(note.id,place,enabled&&visible?'lookup':watch?'observe':false);
  const [broken,skip]=usePhotoFailures(place,key,cover?.full);
  useEffect(()=>{
    if(!watch||!visible||!online||!broken.length)return;
    return cardCovers?.watchFailure(place,source=>{
      skip(old=>old.includes(source)?old.filter(item=>item!==source):old);
    });
  },[cardCovers,place,watch,visible,online,broken.length]);
  const [ready,showMap]=useState('');
  const [displayed,showBackup]=useState('');
  const album=place.capture?.album;
  const hit=!fallback&&eligible&&(enabled||!place.capture)&&searchPhoto(place,enabled?preview:undefined);
  const recent=hit&&!broken.includes(hit.url)?hit:undefined;
  const local=placeAlbum(place,place.profile.photos).map(p=>catalogPhotoView(place,p))
    .filter(p=>!broken.includes(coverSource(p)));
  const linked=place.profile.photoLinks?.filter(p=>!broken.includes(p.url)&&!album?.hidden.includes(p.url)&&!!publicCover(p));
  const selected=album?.cover&&linked?.find(p=>p.url===album.cover);
  const attached=turn?.dialogue&&!turn.stopped&&!turn.dismissed&&linked?.[0];
  const saved=selected||local[0]||attached||recovered&&!broken.includes(recovered.url)&&recovered;
  const details=cover?.full?.photos.filter(p=>!broken.includes(p.url)&&!album?.hidden.includes(viewPhotoId(p)));
  const chosen=album?.cover&&details?.find(p=>viewPhotoId(p)===album.cover);
  const detail=chosen||(!saved?details?.[0]:undefined);
  const map=detail?.google?detail:cover?.google;
  const showMapPhoto=map&&(!saved||eligible||!!chosen)&&(!album?.photos.length&&!album?.cover||viewPhotoId(map)===album?.cover);
  const google=showMapPhoto&&!broken.includes(map.url)?map:recent;
  const subjects=useSubjectPhotos(place,visible&&current&&!google&&!saved&&!detail).filter(p=>!broken.includes(coverSource(p)));
  const subject=subjects[0];
  const pair=count&&!compact&&subjects.length===2&&subjects.every(cardImageFile);
  const ref=subject||areaImage(place);
  const area=ref&&!broken.includes(coverSource(ref))&&ref;
  const original=detail&&!detail.google?detail:saved||area||cover?.wiki||cover?.preview;
  const extra=usePlannedPlace(place,visible&&enabled&&!original&&!google)?.photo;
  const backup=original||extra&&!broken.includes(extra.url)&&extra;
  const missing=visible&&enabled&&!turn?.dialogue&&online&&!google&&!original&&(place.added?.lookup||canFindCover(turn));
  const delay=cover?.searching&&!cover.issue?800:0;
  useEffect(()=>{
    if(!missing||!cover)return;
    // Neither the source pass nor a slow Maps frame owns this deadline.
    const timer=setTimeout(()=>repair(),delay);
    return ()=>clearTimeout(timer);
  },[note.id,place.turn,key,place.profile.id,missing,!!cover,cover?.recheck,delay]);
  const active=!!google&&ready===google.url;
  const edition=!active&&backup&&displayed===backup.url&&atlasBadge(backup);
  // A text receipt and its photo pass may arrive separately. Only the job
  // for this turn can keep its tiles pending. A decoded fallback always wins.
  const awaitingCover=lookup&&!lookup.cancelled&&!lookup.progress.coversReady&&
    !turn?.result&&!turn?.error&&!turn?.candidates?.catalog?.ready&&
    (coverList(turn?.candidates)||coverList(lookup.progress.preview)||lookup.progress.stage==='photos');
  const waiting=!active&&!(backup&&displayed===backup.url)&&!turn?.stopped&&!turn?.dismissed&&
    !lookup?.cancelled&&!!(backup||google||online&&!album?.hidden.length&&!place.point.personalPin&&
      (awaitingCover||cover?.reading||enabled&&(cover?.searching||cover?.repairing)));
  if(fallback&&!google&&!detail&&!cover?.preview&&!cover?.wiki&&(!subject||!area))return fallback;
  const category=(turn?.dialogue||place.fromAnswer)&&!placeArt;
  const credit=active&&<span className="qds-photo-credit"><span translate="no">Google Maps</span>
    {google.authors?.filter(a=>a.name!=='Google Maps').map(a=><span key={a.name+a.url}>{a.name}</span>)}</span>;
  const visual=<span ref={node} className="qds-visual" data-place-cover="" data-map-photo={active||undefined} aria-busy={waiting||undefined}>
    {category?<CategoryCover place={place} loading={waiting}/>:<PlaceIllustration place={place}/>}
    {!category&&visible&&waiting&&<ImageLoading corner/>}
    {pair?<span className="qds-photo-pair">{subjects.map(p=><span key={p.url}>
      <SourceImage photo={p} alt={p.caption} cover={visible} onReady={()=>showBackup(subject.url)}
        fail={()=>skip(old=>old.includes(coverSource(p))?old:[...old,coverSource(p)])}/>
      <span>{p.caption.split(' · ')[0]}</span>
    </span>)}</span>:!active&&backup&&<SourceImage key={coverSource(backup)} photo={backup} local={place.profile.localPicturesOnly} alt={place.name} cover={visible} shared={!!place.profile.catalogAt||atlasCover(backup.url)}
      dialogue={turn?.dialogue} onReady={()=>{
        showBackup(backup.url);
        if(turn?.dialogue&&!local.length&&backup===attached)rememberDialogueCover(note.id,place,backup);
      }}
      fail={()=>{
        const source=coverSource(backup);
        if(enabled&&backup!==extra&&source===backup.url)fail(backup.url);
        skip(old=>old.includes(source)?old:[...old,source]);
      }}/>}
    {google&&<SourceImage key={google.url} photo={google} alt={place.name} cover searchThumb={google===recent} onReady={()=>showMap(google.url)}
      fail={()=>{showMap('');if(google===recent||google===detail)skip(old=>[...old,google.url]);else fail(google.url)}}/>}
    {count&&local.length>1&&!active&&<small><Icon name="picture" size={12}/>{local.length}</small>}
    {!compact&&edition&&<span className="qds-edition-label">{edition}</span>}
    {!compact&&credit}
    {!compact&&children}
  </span>;
  if(linkedThumb)return <span className="qr-place-visual" data-linked-cover="">{visual}</span>;
  return compact?<>{visual}<span className={compact==='slot'?'qds-slot-title':undefined}>{children}{credit}</span></>:visual;
}

// A saved card may predate the restriction. Resolve its original reference
// locally, including on zoom and after a missing or damaged preview.
function localImage(photo:ViewPhoto):ViewPhoto{
  if(photo.fileId||photo.localOnly||photo.packagedOnly||cardImageFile(photo)||packagedPhoto(photo.url))return photo;
  return atlasPreview(photo)?{...photo,packagedOnly:true}:{...photo,localOnly:true};
}
function SourceImage({local,...input}:ImageProps&{local?:boolean}){
  const scope=useContext(StudioContext)?.pictureScope;
  const props=local||scope?.onlyLocal(input.photo.url)?{...input,photo:localImage(input.photo)}:input;
  if(props.photo.fileId)return <SavedImage {...props}/>;
  if(props.photo.localOnly)return <RemoteImage {...props}/>;
  return <PublishedImage key={props.photo.packagedOnly?'packaged':'published'} {...props}/>;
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
  return url?<img src={url} alt={alt} onLoad={e=>{e.currentTarget.dataset.ready='true';onReady?.()}} onError={fail}/>:null;
}
function PublishedImage(props:ImageProps){
  const {photo,zoom,alt,cover,full,onReady}=props;
  const bundled=cardImageFile(photo);
  // A live server cover is authoritative. Only supplementary guide photos
  // may use their packaged preview, never the cover of a search result.
  const id=!photo.packagedOnly&&atlasCover(photo.url)?undefined:atlasPreview(photo);
  const [broken,skip]=useState(false);
  const [ready,show]=useState(false);
  const [expanded,expand]=useState('');
  useEffect(()=>{
    // Display the packaged preview immediately even when offline. A user
    // must expand a photo before a higher resolution is requested.
    if(photo.packagedOnly||!id||!zoom||expanded||!photo.preview)return;
    const url=publicImageLink(photo.url);
    if(!url||!/^https:\/\/(?:thumb|upload)\.wikimedia\.org\//.test(url))return;
    const image=new Image();
    image.referrerPolicy='no-referrer';
    image.crossOrigin='anonymous';
    image.onload=()=>{if(image.naturalWidth>300)expand(url)};
    image.src=url;
    return ()=>{image.onload=null};
  },[id,zoom,expanded,photo.url,photo.preview]);
  if(bundled||packagedPhoto(photo.url))return <img alt={alt} src={bundled?import.meta.env.BASE_URL+bundled:photo.url} decoding="async" data-ready={ready||undefined}
    onLoad={()=>{show(true);onReady?.()}} onError={props.fail}/>;
  if(!id||broken)return <RemoteImage {...props} photo={photo.packagedOnly?{...photo,localOnly:true}:photo}/>;
  return <img loading={full||cover?'eager':'lazy'} decoding="async" alt={alt} referrerPolicy="no-referrer"
    crossOrigin={expanded?'anonymous':undefined} data-ready={ready||undefined}
    src={expanded||import.meta.env.BASE_URL+'travel/'+id+'.webp'}
    onLoad={()=>{show(true);onReady?.()}} onError={()=>photo.packagedOnly?props.fail():expanded?expand(''):skip(true)}/>;
}
export function Picture({photos,alt,full,zoom,onFail,wait,local}:{photos:ViewPhoto[];alt:string;full?:boolean;zoom?:boolean;onFail?:(url:string)=>void;wait?:boolean;local?:boolean}){
  const [bad,skip]=useState<string[]>([]);
  const [ready,loaded]=useState('');
  const photo=photos.find(p=>!bad.includes(p.url));
  return photo?<>{wait&&photo.url!==ready&&<ImageLoading/>}
    <SourceImage key={photo.url} photo={photo} local={local} alt={alt} full={full} zoom={zoom} onReady={wait?()=>loaded(photo.url):undefined}
      shared={!full&&atlasCover(photo.url)} cover={!full&&atlasCover(photo.url)}
      fail={()=>{skip(old=>[...old,photo.url]);onFail?.(photo.url)}}/></>:
    <span className="qds-no-image" role="img" aria-label={photos.length?'照片加载失败':'还没有可用的实景'}>
      <Icon name="picture" size={27}/><span aria-hidden="true">{photos.length?'照片加载失败':'暂无实景'}</span>
    </span>;
}
// Keep the decoded image mounted while its replacement loads. A quick reverse
// can select the outgoing layer again without a second load event.
function GalleryLayer({phase,photo,alt,zoom,fail,show,release}:ImageProps&{
  phase:'pending'|'current'|'outgoing';show:()=>void;release:()=>void;
}){
  const [ready,loaded]=useState(false);
  useLayoutEffect(()=>{if(ready&&phase==='pending')show()},[ready,phase,show]);
  return <span className="qds-slide" data-layer={phase} aria-hidden={phase!=='current'}
    onLoadCapture={e=>{
      const img=e.target;
      if(img instanceof HTMLImageElement&&img.naturalHeight)
        e.currentTarget.style.setProperty('--qds-ratio',String(img.naturalWidth/img.naturalHeight));
    }}
    onAnimationEnd={e=>{if(e.target===e.currentTarget&&phase==='outgoing')release()}}>
    <SourceImage photo={photo} full zoom={zoom} alt={alt} fail={fail} onReady={()=>loaded(true)}/>
  </span>;
}

export function Gallery({place,photos,loading,first,intent="",issue,retry,reason}:{intent?:string;place:StudioPlace;
  photos:ViewPhoto[];loading:boolean;first?:string;issue?:string;retry?:()=>void;reason?:string}){
  const [selected,select]=useState({url:first,direction:0}),[failed,drop]=usePhotoFailures(place),[large,enlarge]=useState(!!first);
  const [frame,show]=useState<{url:string;previous?:string;direction:number}>();
  const reduced=useReducedEffects();
  const strip=useRef<HTMLDivElement>(null),shot=useRef<HTMLButtonElement>(null);
  const recent=!photos.length&&place.added&&!place.capture&&!place.profile.localPicturesOnly&&searchPhoto(place);
  const available=(recent?[recent]:photos).filter(p=>!failed.includes(p.url));
  const list=place.profile.localPicturesOnly?available.map(localImage):available;
  const requested=selected.url&&failed.includes(selected.url)?frame?.url:selected.url;
  const n=Math.max(0,list.findIndex(p=>p.url===requested));
  const target=list[n],current=list.find(p=>p.url===frame?.url);
  const {cardCovers}=useStudio();
  // Only a decoded, visible publisher image can revive its own thumbnail.
  // A detail retry alone does not mean that the photo is available.
  useEffect(()=>{
    if(current&&!current.google&&!current.fileId&&!current.localOnly&&publicCover(current))
      cardCovers?.decoded(place,coverSource(current));
  },[current?.url]);
  const active=current||target;
  const outgoing=!reduced&&current===target?list.find(p=>p.url===frame?.previous):undefined;
  const pick=(index:number,direction=Math.sign(index-n))=>select({url:list[index]?.url,direction});
  const step=(inc:number)=>pick((n+inc+list.length)%list.length,inc);
  const mosaic=!large&&list.length>=5&&!list.some(p=>p.google);
  const thumbs=list.length>1&&!mosaic&&!list.some(p=>p.google);
  useLayoutEffect(()=>{
    const row=strip.current,button=row?.children[n];
    if(!row||!(button instanceof HTMLButtonElement))return;
    if(row.contains(document.activeElement))button.focus({preventScroll:true});
    const align=(behavior:ScrollBehavior)=>{
      const left=button.offsetLeft,right=left+button.offsetWidth;
      // Issuing a new scroll even when the button is still visible cancels
      // a pending wrap in the opposite direction.
      row.scrollTo({left:Math.min(left,Math.max(right-row.clientWidth,row.scrollLeft)),behavior});
    };
    align(reduced?'instant':'smooth');
    let width=row.clientWidth;
    const resize=new ResizeObserver(()=>{
      if(width===row.clientWidth)return;
      width=row.clientWidth;
      align('instant');
    });
    resize.observe(row);
    return ()=>resize.disconnect();
  },[thumbs,n,reduced]);
  function zoomIn(){
    shot.current?.focus({preventScroll:true});
    enlarge(true);
  }
  if(!active)return <div className="qds-empty-gallery">
    <span className="qds-visual"><PlaceIllustration place={place}/></span>
    <div>
      {place.profile.catalogAt&&reason&&reason!==place.profile.play&&<p>{reason}</p>}
      {loading?<LoadingState size="inline">正在找现场照片</LoadingState>:photos.length||recent?'照片加载失败':issue||'暂未找到可核实的实景照片'}
      {!loading&&(retry||photos.length>0||recent)&&<button type="button" className="qds-action" onClick={()=>{drop([]);show(undefined);pick(0);retry?.()}}>重试</button>}
      {!loading&&place.sources[0]&&<a className="qds-action" rel="noreferrer" target="_blank" href={place.sources[0][2]}>查看来源<Icon name="external" size={12}/></a>}
    </div>
  </div>;
  const layers=[outgoing,current,target!==current?target:undefined];
  return <figure className="qds-gallery" data-large={large||undefined} onKeyDown={e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();step(e.key==='ArrowRight'?1:-1)}
    if(e.key==='Escape'&&large){e.preventDefault();e.stopPropagation();shot.current?.focus({preventScroll:true});enlarge(false)}
  }}>
    <div className="qds-stage" data-mosaic={mosaic||undefined} data-direction={frame?.direction}>
      <button type="button" ref={shot} className="qds-shot" aria-busy={current!==target} aria-label={large?'缩小照片':'放大照片'} onClick={()=>enlarge(!large)}>
        <PlaceIllustration place={place}/>
        {!current&&<ImageLoading corner/>}
        {layers.map(p=>p&&<GalleryLayer key={p.url} photo={p} zoom={large&&p===target} alt={p.caption||place.name}
          phase={p===outgoing?'outgoing':p===current?'current':'pending'}
          show={()=>show({url:p.url,previous:reduced?undefined:current?.url,direction:selected.url===p.url?selected.direction:0})}
          release={()=>show(old=>old?.previous===p.url?{...old,previous:undefined}:old)}
          fail={()=>drop(prev=>prev.includes(p.url)?prev:[...prev,p.url])}/>)}
      </button>
      {mosaic&&[1,2,3,4].map(offset=>{
        const i=(n+offset)%list.length;
        const photo=list[i];
        return <button type="button" key={photo.url} className="qds-facet" aria-label={'放大第 '+(i+1)+' 张照片'} onClick={()=>{pick(i);zoomIn()}}>
          <Picture wait full photos={[photo]} alt={photo.caption||place.name} onFail={s=>drop(prev=>[...prev,s])}/>
        </button>;
      })}
      {list.length>1&&!mosaic&&<><button type="button" className="qds-round prev" aria-label="上一张照片" onClick={()=>step(-1)}><Icon name="chevron-left" size={16}/></button>
      <button type="button" className="qds-round next" aria-label="下一张照片" onClick={()=>step(1)}><Icon name="chevron-right" size={16}/></button></>}
      <span aria-live="polite" aria-atomic="true">{mosaic?<><Icon name="picture" size={13}/>{list.length} 张照片</>:<><b key={active.url}>{list.indexOf(active)+1}</b> / {list.length}</>}</span>
    </div>
    {thumbs&&<div className="qds-strip" ref={strip} style={{'--qds-index':n} as React.CSSProperties}>{list.map((p,i)=><button type="button" key={p.url} aria-label={'第 '+(i+1)+' 张 · '+p.caption}
      aria-pressed={n===i} onClick={()=>pick(i)}><Picture photos={[p]} alt="" onFail={s=>drop(prev=>[...prev,s])}/></button>)}</div>}
    {!current?<figcaption><span>正在加载照片</span></figcaption>:
    <figcaption><span key={active.url}>{[sceneHint(active,intent),mosaic||active.caption===place.name?'':active.caption].filter(Boolean).join(' · ')}</span>
      {loading&&list.length<8&&<LoadingState size="inline">正在加载更多照片</LoadingState>}
      {mosaic?<button type="button" onClick={zoomIn}>查看照片与出处 <Icon name="chevron-right" size={12}/></button>:null}
      {active.authors?.length?active.authors.map(a=><a key={a.name+a.url} href={a.url||active.page} rel="noreferrer" target="_blank">{a.name}</a>):null}
      {!active.fileId&&(active.page?<a target="_blank" rel="noreferrer" translate={active.google?'no':undefined} href={active.page}>{active.google?'Google Maps':active.credit||'图片来源'} <Icon name="external" size={11}/></a>:<span>{active.credit}</span>)}
      {!atlasCover(active.url)&&atlasPreview(active)&&<small>预览图经缩放</small>}
      {active.license&&<a href={active.license} target="_blank" rel="noreferrer">{active.lic||'许可'}</a>}
    </figcaption>}
  </figure>;
}
