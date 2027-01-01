import {useEffect,useState,type ReactNode} from 'react';
import {atlasGuideKey,atlasPreview,guideForPlace,type AtlasGuide,type GuidePage} from '../../../src/data/atlasGuide';
import {useTripPlaces} from '../useTripPlaces';
import {bundledCardPhotos,cardPhotoSubject,guideSourceMatches,photoSubjectPlace,reviewedAtlasPhoto} from '../../../src/data/tripBundledPhotos';
import {protectedCover} from '../../../src/data/tripCardCovers';
import {packagedPhoto,subjectPhoto} from '../map/placeSearchPhotos';
import {readBundledPhoto} from './readBundledPhoto';
import {publicCover} from '../../../src/data/placePreview';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {visitMapUrl} from '../../../src/data/maps/readingPlace';
import {mapLabels,mapNotes,visitGuideRequest,type PackagedPortrait} from '../../../src/data/tripPublicationGuides';
import {Icon} from '../../../src/components/ui/Icon';
import './visit-guide.css';

// Existing offline pages remain available if a supplement cannot be read.
const pages=import.meta.glob<GuidePage>('../../../src/data/atlasGuides/*.json',{import:'default'});
const opened=new Map<string,GuidePage>();
export async function readGuidePage(bucket:string){
  const cached=opened.get(bucket);
  if(cached)return cached;
  const read=pages['../../../src/data/atlasGuides/'+bucket+'.json'];
  if(!read)return;
  const page=await read();
  opened.set(bucket,page);
  return page;
}
function useGuidePage(bucket?:string){
  const [,show]=useState<GuidePage>();
  useEffect(()=>{
    if(!bucket)return;
    const cached=opened.get(bucket);
    if(cached){show(cached);return}
    let live=true;
    void readGuidePage(bucket).then(page=>{
      if(live&&page)show(page);
    },()=>{/* The original place and its sources are still usable. */});
    return ()=>{live=false};
  },[bucket]);
  return bucket?opened.get(bucket):undefined;
}

export function useVisitGuide(place:StudioPlace){
  return guideForPlace(place,useGuidePage(atlasGuideKey(place)?.[0]));
}

// Name-only replies may use a licensed photograph for the exact subject.
// The offline photo confers no guide, address, catalog date or map pin.
export function useSubjectPhotos(original:StudioPlace,enabled:boolean){
  const allowed=enabled&&!protectedCover(original);
  const place=allowed?photoSubjectPlace(original):original;
  const local=allowed?bundledCardPhotos(place):[];
  const subject=allowed&&!local.length?cardPhotoSubject(place):undefined;
  const page=useGuidePage(subject?.bucket);
  if(!subject)return local;
  const photo=subjectImage(place,subject,page);
  return photo?[photo]:[];
}

function subjectImage(place:StudioPlace,subject:NonNullable<ReturnType<typeof cardPhotoSubject>>,page?:GuidePage){
  if(!subject.bucket){
    const photo=subjectPhoto(subject.name,place);
    if(photo&&packagedPhoto(photo.url))return {url:photo.url,caption:photo.caption,credit:photo.credit,page:photo.source,license:photo.licenseUrl,lic:photo.license};
    return;
  }
  if(!page)return;
  const rows=Object.values(page).filter(g=>g.name===subject.name&&g.region===subject.region&&
    guideSourceMatches(place,g.source));
  const photo=rows.length===1&&rows[0].photos.find(p=>p.preview&&atlasPreview(p)&&p.credit&&p.license&&publicCover(p));
  if(photo)return {...photo,packagedOnly:true};
}

// Resolve from the same static imports as the card. No arbitrary path,
// user photo, temporary search preview or remote image may enter this path.
export async function readSubjectPortrait(original:StudioPlace):Promise<PackagedPortrait|undefined>{
  if(protectedCover(original))return;
  const place=photoSubjectPlace(original);
  let shot=reviewedAtlasPhoto(place);
  if(!shot){
    const subject=cardPhotoSubject(place);
    if(!subject)return;
    const page=subject.bucket?await readGuidePage(subject.bucket):undefined;
    if(subject.bucket&&!place.point.openSource&&
      !Object.values(page??{}).some(g=>g.name===subject.name&&g.region===subject.region&&g.source===place.sources[0]?.[2]))return;
    shot=subjectImage(place,subject,page);
  }
  if(!shot)return;
  const id=atlasPreview(shot);
  const bundled=id?import.meta.env.BASE_URL+'travel/'+id+'.webp':packagedPhoto(shot.url)?shot.url:'';
  if(!bundled)return;
  // A Vite URL only works in this build. Keep the canonical credit page
  // as its public identity, so a portable file never exposes an asset path.
  const photo={...shot,url:id?shot.url:shot.page,localOnly:true as const};
  return {photo,read:signal=>readBundledPhoto(bundled,signal)};
}

// No lookup for a personal pin, a manually changed address or an ordinary
// note. The native reader requires a reviewed name/region/source digest.
export function VisitSupplement({place}:{place:StudioPlace}){
  const request=visitGuideRequest(place);
  const {guide}=useTripPlaces(request?.question||'',request?.area,'guide',request?.center);
  if(!guide)return null;
  const {location,gallery}=guide;
  const osm=location?.source.startsWith('https://www.openstreetmap.org/');
  const wiki=guide.references.some(([,url])=>/\.wiki(?:pedia|voyage)\.org\//.test(url));
  return <section className="qds-atlas-guide" aria-label="吃住与出行攻略">
    <h3>{place.kind==='露营地'?'营地补给与活动':'当地吃喝与游玩'}</h3>
    <p>{guide.food}</p><p>{guide.activity}</p>
    <dl className="qds-atlas-guide-facts">
      <div><dt>怎么去</dt><dd>{guide.transit}</dd></div>
      {location&&<div><dt>{mapLabels[location.scope]}</dt><dd>{location.label}
        {mapNotes[location.scope]}
      </dd></div>}
      <div><dt>住哪里</dt><dd>{guide.stay}</dd></div>
      <div><dt>注意事项</dt><dd>{guide.caution}</dd></div>
    </dl>
    {(location||gallery)&&<div className="qds-atlas-guide-refs">
      {location&&<a href={visitMapUrl(location,place.region)} target="_blank" rel="noreferrer">在地图查看{mapLabels[location.scope]} <Icon name="external" size={11}/></a>}
      {gallery&&<a href={gallery[1]} target="_blank" rel="noreferrer">{gallery[0]} <Icon name="external" size={11}/></a>}
      {osm&&<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors · ODbL</a>}
    </div>}
    <details className="qds-sources"><summary>攻略来源 · {new Date(guide.checked*1000).toLocaleDateString('zh-CN')} 核对</summary>
      {location&&<a href={location.source} target="_blank" rel="noreferrer">位置出处 · {location.system} · 经度 {location.xy[0]}，纬度 {location.xy[1]} ↗</a>}
      {guide.references.map(([label,url])=><a key={url} href={url} target="_blank" rel="noreferrer">{label} ↗</a>)}
      {wiki&&<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">维基百科与维基导游贡献者 · 摘编自公开资料 · CC BY-SA 4.0 ↗</a>}
    </details>
  </section>;
}

export function VisitGuide({guide,children,onFacts}:{guide:AtlasGuide;children?:ReactNode;onFacts:()=>void}){
  if(!guide.reason||!guide.stops?.length)return children;
  return <section className="qds-atlas-guide" aria-label="游览攻略">
    <div className="qds-atlas-guide-title">
      <h3>推荐理由</h3>
      {guide.duration&&<span><Icon name="clock" size={14}/>建议留出 {guide.duration}</span>}
      <button className="qds-text" type="button" onClick={onFacts}>费用与时间 <Icon name="chevron-down" size={13}/></button>
    </div>
    <p>{guide.reason}</p>
    {children}
    <h3>怎么玩</h3>
    <ol>{guide.stops.map(([title,body],i)=><li key={i+title}>
      <span aria-hidden="true">{i+1}</span>
      <div><b>{title}</b><p>{body}</p></div>
    </li>)}</ol>
    {guide.choice&&<p className="qds-atlas-guide-choice"><b>怎么取舍</b>{guide.choice}</p>}
  </section>;
}

export function GuideReferences({guide}:{guide:AtlasGuide}){
  return <div className="qds-atlas-guide-refs">
    <span>攻略资料 · {guide.checked}</span>
    {guide.references.some(([,url])=>url.includes('.wikipedia.org/w/index.php?oldid='))&&
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">背景资料据维基百科贡献者改写 · CC BY-SA 4.0 <Icon name="external" size={11}/></a>}
    {guide.references.map(([label,url])=><a key={url} href={url} rel="noreferrer" target="_blank">{label} <Icon name="external" size={11}/></a>)}
  </div>;
}
