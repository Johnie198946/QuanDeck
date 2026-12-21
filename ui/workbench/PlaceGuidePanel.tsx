import { LoadingDots } from '../../src/components/ui/LoadingDots';
import {Fragment, useContext, useEffect, useState} from 'react';
import {ReceiptNote} from '../../src/components/results/receiptMarkdownSections';
import {placeCheckKey,updateTravelSnapshots,type GuideCheck} from '../../src/data/noteTravelSnapshots';
import {useOnline} from '../../src/components/layout/useOnline';
import {Icon} from '../../src/components/ui/Icon';
import {desktopHost, type PlaceGuide} from '../../src/integration/desktop';
import {readGoogleNoteGuide} from './map/searchGoogleNotePlaces';
import {providerMapUrl,type ReadingPlace} from '../../src/data/maps/readingPlace';
import {PlaceWebEvidence} from './PlaceWebEvidence';
import './place-guide.css';

function webUrl(value?:string) {
  if(!value)return;
  try {
    const url=new URL(value);
    if((url.protocol==='https:' || url.protocol==='http:') && !url.username && !url.password)return url;
  } catch { /* A missing or invalid provider link has no action. */ }
}

function Source({href,children}:{href?:string;children:string}) {
  const url=webUrl(href);
  return url?<a translate={children==='Google Maps'?'no':undefined} href={url.href} target="_blank" rel="noreferrer">{children}<Icon name="external" size={12}/></a>:null;
}

type Photo = PlaceGuide['photos'][number];
function GuidePhoto({photo,title,onError}:{photo:Photo;title:string;onError:()=>void}) {
  const [state,setState]=useState<'loading'|'ready'>('loading');
  const url=webUrl(photo.url);
  if(!url || url.protocol!=='https:' || url.searchParams.has('key'))return null;
  const image=<img src={url.href} alt={title} onLoad={()=>setState('ready')} onError={onError} referrerPolicy="no-referrer"/>;
  const source=webUrl(photo.source);
  return <figure hidden={state!=='ready'}>
    {source?<a href={source.href} target="_blank" rel="noreferrer">{image}</a>:image}
    {(photo.authors?.length || photo.credit) ? <figcaption>{photo.authors?.length?photo.authors.map(({name,url:href,avatar},index)=>
      <Fragment key={index}>{index>0 && ' · '}{webUrl(avatar)?.protocol==='https:' && <img className="qr-guide-avatar" src={avatar} alt="" referrerPolicy="no-referrer" onError={event=>{event.currentTarget.hidden=true;}}/>}{webUrl(href)?<Source href={href}>{name}</Source>:name}</Fragment>):
      webUrl(photo.source)?<Source href={photo.source}>{photo.credit}</Source>:photo.credit}</figcaption> : null}
  </figure>;
}

// Keep one large photo in view; a failed image automatically gives way to the next.
function PlaceGallery({photos,title,onRetry}:{photos:Photo[];title:string;onRetry:()=>void}) {
  const [selected,setSelected]=useState('');
  const [failed,setFailed]=useState<string[]>([]);
  const seen=new Set<string>();
  const available=photos.filter(photo=>{
    const url=webUrl(photo.url);
    if(!url || url.protocol!=='https:' || url.searchParams.has('key') || seen.has(url.href) || failed.includes(url.href))return false;
    seen.add(url.href);
    return true;
  });
  if(!available.length)return <p className="qr-guide-status" role="status">地点照片暂时无法加载。
    <button type="button" onClick={onRetry}>重新加载照片</button></p>;
  const index=Math.max(0,available.findIndex(photo=>photo.url===selected));
  const current=available[index];
  function step(offset:number){setSelected(available[(index+offset+available.length)%available.length].url);}
  return <div className="qr-guide-gallery">
    <GuidePhoto key={current.url} photo={current} title={title} onError={()=>setFailed(previous=>[...previous,webUrl(current.url)!.href])}/>
    {available.length>1 && <div className="qr-guide-photo-nav" aria-label="地点照片">
      <button type="button" aria-label="上一张地点照片" onClick={()=>step(-1)}><Icon name="chevron-left" size={16}/></button>
      <span aria-live="polite">{index+1} / {available.length}</span>
      <button type="button" aria-label="下一张地点照片" onClick={()=>step(1)}><Icon name="chevron-right" size={16}/></button>
    </div>}
  </div>;
}

function hasDetails(guide?:PlaceGuide) {
  return !!guide && !!(guide.photos.length || guide.summary || guide.items.length || guide.address ||
    guide.category || guide.hours?.length || guide.phone || guide.official || guide.rating || guide.access);
}

// Keep Google's address, business facts and attribution when adding matched travel material.
function supplement(google:PlaceGuide|undefined,wiki:PlaceGuide):PlaceGuide {
  if(!google)return wiki;
  return {...google,photos:[...google.photos,...wiki.photos],category:google.category||wiki.category,
    summary:google.summary||wiki.summary,summaryProvider:google.summary?google.summaryProvider:wiki.summaryProvider,
    summarySource:google.summary?google.summarySource:wiki.summarySource,official:google.official||wiki.official,
    access:wiki.access,accessSource:wiki.accessSource,items:wiki.items};
}

function guideIssue(error:unknown) {
  const reason=error instanceof Error?error.message:'';
  if(/加载地图|解锁|无法读取已保存的 Google 地图密钥/.test(reason))return {message:'请在设置的地图服务中授权 QuanDeck 访问地图密钥。'};
  if(/未启用 Places API/.test(reason))return {message:'当前地图密钥未启用 Places API (New)。'};
  if(/未授权查询地点详情/.test(reason))return {message:'Google 未授权查询地点详情，请检查地图密钥的网站及 API 限制。'};
  if(/额度已用完/.test(reason))return {message:'Google 地点详情查询额度已用完，请稍后重试。'};
  if(/403|拒绝查询|配额/.test(reason))return {message:'Google 地点服务拒绝了请求，请检查地图服务权限或配额。'};
  if(/没有这个地点的详情记录/.test(reason))return {message:'Google Maps 暂未提供这个地点的详情。',unmatched:true};
  if(/匹配|未找到/.test(reason))return {message:'Google Maps 暂未匹配到这个地点。',unmatched:true};
  if(/超时/.test(reason))return {message:'Google 地点详情请求超时。'};
  return {message:'Google 地点详情暂时无法加载。'};
}

const pendingGuides=new Map<string,Promise<GuideCheck>>();

export function loadGuide(place:ReadingPlace,noteId:string|undefined,coverOnly=false,source:'auto'|'public'|'google'='auto') {
  const key=placeCheckKey(place), identity=JSON.stringify([noteId,key,place.matchNames,place.openSource,coverOnly,source]);
  const active=pendingGuides.get(identity);
  if(active)return active;
  const work=(async()=>{
    const host=desktopHost();
    const {label,placeId,address,lat,lon,matchNames}=place;
    const point={label,placeId,address,lat,lon,matchNames};
    let guide:PlaceGuide|undefined;
    let issue:GuideCheck['issue'];
    const google=async()=>{
      if(!host?.googleNoteMapFrame||source==='public')return;
      try {return await readGoogleNoteGuide(route=>host.googleNoteMapFrame!(route),point,AbortSignal.timeout(16000),coverOnly);}
      catch(error){issue=guideIssue(error)}
    };
    if(coverOnly&&source!=='google'&&host?.notePlaceGuide&&place.openSource&&!place.placeId&&!place.personalPin&&
        Number.isFinite(lat)&&Number.isFinite(lon)){
      // Old saved landmarks often have an independent geotag but no photo.
      // Give its public lead a head start. Neither a slow map provider nor a
      // slow encyclopedia should delay a successful match from the other one.
      const wiki=host.notePlaceGuide({label,lat,lon,wikiOnly:true,coverOnly:true}).catch(()=>undefined);
      if(source==='public'||!host.googleNoteMapFrame)guide=await wiki;
      else{
        let timer:number|undefined;
        guide=await Promise.race([wiki,new Promise<undefined>(resolve=>{timer=window.setTimeout(resolve,900)})]);
        window.clearTimeout(timer);
        if(!guide?.photos.length){
          const maps=google();
          guide=await Promise.race([wiki,maps]);
          if(!guide?.photos.length){
            const [lead,matched]=await Promise.all([wiki,maps]);
            guide=lead?.photos.length?lead:matched;
          }
        }
      }
    }else{
      guide=await google();
    }
    if(!coverOnly && host?.notePlaceGuide && !(guide?.summary && guide.photos.length>=3)) {
      const wiki=await host.notePlaceGuide({...point,lat:guide?.lat??lat,lon:guide?.lon??lon,wikiOnly:!!host.googleNoteMapFrame}).catch(()=>undefined);
      if(wiki)guide=supplement(guide,wiki);
    }
    if(!guide && !issue)issue=guideIssue(undefined);
    if(!coverOnly && noteId && host?.compareKnowledge){
      try {
        await updateTravelSnapshots(noteId,snapshots=>{
          const guides=snapshots.guides??={};
          if(!hasDetails(guide) && guides[key]?.guide){
            guide=guides[key].guide;
            issue??={message:'未查到更新，已保留原资料。'};
          }
          // Do not store temporary Google photo links or credentials in the note.
          const safe=guide && {...guide,photos:guide.photos.filter(p=>p.source?.startsWith('https://commons.wikimedia.org/') && !webUrl(p.url)?.searchParams.has('key'))};
          guides[key]={guide:safe,issue};
        });
      } catch {issue={message:'地点资料保存失败。'};}
    }
    return {guide,issue};
  })().finally(()=>pendingGuides.delete(identity));
  pendingGuides.set(identity,work);
  return work;
}

export function PlaceGuidePanel({place,onEdit}:{place:ReadingPlace;onEdit?:(el:HTMLElement)=>void}) {
  const note=useContext(ReceiptNote);
  const noteId=note?.id;
  const [stored]=useState(()=>note?.travelSnapshots?.guides?.[placeCheckKey(place)]);
  const [guide,setGuide]=useState<PlaceGuide|undefined>(stored?.guide);
  const [state,setState]=useState<'loading'|'ready'|'error'>(stored?'ready':'loading');
  const [retry,setRetry]=useState(0);
  const [issue,setIssue]=useState<GuideCheck['issue']>(stored?.issue);
  const online=useOnline();
  const {label,address:savedAddress}=place;
  useEffect(()=>{
    if(!online || (stored && !retry))return;
    let active=true;
    setState('loading');
    setIssue(undefined);
    void loadGuide(place,noteId).then(result=>{
      if(!active)return;
      setGuide(result.guide);
      setIssue(result.issue);
      setState(result.guide?'ready':'error');
    },error=>{if(active){setIssue(guideIssue(error));setState('error');}});
    return ()=>{active=false;};
  },[noteId,retry,stored,online]);

  const title=guide?.title||label;
  const photos:Photo[]=[...(guide?.photos ?? []),...(place.photo?[place.photo]:[]),
    ...(place.receiptPhotos ?? []).map(url=>({url,credit:''}))];
  const address=guide?.address||savedAddress;
  const mapUrl=guide?.map||providerMapUrl('google',place);
  const displayedIssue=issue && !(issue.unmatched && hasDetails(guide))?issue:undefined;
  const message=!online?'当前离线，显示已有地点信息。':
    displayedIssue?displayedIssue.message:
    state==='loading'?'正在加载地点详情…':
    state==='error'?'地点详情暂时无法加载。':
    !hasDetails(guide)?'暂未找到更多地点资料。':'';
  return <section className="qr-guide" aria-label="地点玩法攻略">
    <header className="qr-guide-head"><h2>{title}</h2>
      {(guide?.category || guide?.rating || address) && <div className="qr-guide-meta">
        {guide?.category && <span>{guide.category}</span>}
        {guide?.rating!=null && <span><Icon name="star" size={13}/>{guide.rating}{guide.reviews!=null && '（'+guide.reviews+' 条评价）'}</span>}
        {address && <span><Icon name="pin" size={13}/>{address}</span>}
      </div>}
      <div className="qr-guide-links"><Source href={guide?.official}>地点官网</Source><Source href={mapUrl}>{guide?.map?'Google Maps':'在 Google 地图查看'}</Source>
        {guide?.attributions?.map((provider,i)=><span key={i}>{webUrl(provider.url)?<Source href={provider.url}>{provider.name}</Source>:provider.name}</span>)}
        {online && !message && <button type="button" onClick={()=>setRetry(n=>n+1)}>更新地点资料</button>}
        {onEdit && <button type="button" onClick={e=>onEdit(e.currentTarget)}>编辑地点</button>}</div>
    </header>
    {(photos.length>0 || guide?.photosUnavailable) && <PlaceGallery key={retry} photos={photos} title={title} onRetry={()=>setRetry(n=>n+1)}/>}
    {message && <p className="qr-guide-status" role="status">{state==='loading' && !displayedIssue && <LoadingDots/>}{message} {online && (displayedIssue || state!=='loading') &&
      <button type="button" onClick={()=>setRetry(n=>n+1)}>重新查找</button>}</p>}
    <PlaceWebEvidence point={place}/>
    {guide?.summary && <section className="qr-guide-section"><h3>概览</h3><p>{guide.summary}</p><small><Source href={guide.summarySource}>{guide.summaryProvider}</Source></small></section>}
    {!!guide?.items.length && <section className="qr-guide-section"><h3>怎么玩</h3><ul>{guide.items.map((item,i)=>
      <li key={i}>{item.heading && <strong>{item.heading}</strong>}<p>{item.text}</p><small><Source href={item.source}>{item.provider}</Source></small></li>)}</ul></section>}
    {(guide?.phone || !!guide?.hours?.length || guide?.access) && <section className="qr-guide-section"><h3>到访信息</h3>
      {guide.phone && <p>联系电话　{guide.phone}</p>}
      {!!guide.hours?.length && <details><summary>开放时间</summary>{guide.hours.map(day=><p key={day}>{day}</p>)}</details>}
      {guide.access && <div><strong>抵达方式</strong><p>{guide.access}</p><small><Source href={guide.accessSource}>Wikivoyage</Source></small></div>}
    </section>}
  </section>;
}
