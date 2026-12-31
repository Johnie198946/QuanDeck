import {hasSecret,isLocalOnly} from './chat/privacy';
import {mapLink,type MapLink} from '../../desktop/app/trip-map-link.mjs';
import {linkedPlace,mapCoordinateQuery,type ReadingPlace} from './maps/readingPlace';
import {pastedShare,shareSite,shareTextLinks} from './notePaste';
import {publicAreas} from '../../desktop/app/travel-query.mjs';
import {namedSubject} from './tripSubjects';
import {postArea,postSections} from './tripPostSections';
import {publicImageLink} from './publicImageLink';
import type {GuidePreview} from './tripMaterials';
import type {StudioPlace} from './travelStudio';

// Values here are suggestions for one local card. No free-form document,
// search query, or renderer-provided markup is a place or an Agent request.
export const detailFields=['intro','address','hours','fee','transport','tips'] as const;
export type DetailField=typeof detailFields[number];
export type PlaceDetails=Partial<Record<DetailField|'name'|'title'|'coordinates'|'url'|'placeId'|'category',string>> & {provider?:boolean;catalog?:ReadingPlace};
export type PhotoOrigin={credit?:string;source?:string;shared?:boolean};
export type PostPlace={fields:PlaceDetails&{name:string};subject:{area:string;labels:string[]}};
export type PlaceClip=import('./placePhotoMatch').PhotoMatchSource&{fields:PlaceDetails;warning?:string;map?:boolean;link?:MapLink;images?:string[];origins?:PhotoOrigin[];imageIssue?:boolean;notice?:string;
  subject?:PostPlace['subject'];entries?:PostPlace[]};
export type PlacePhoto=PhotoOrigin&{fileId:string};
export type PlaceAlbum={photos:PlacePhoto[];hidden:string[];cover?:string;manualSources?:string[]};
export type PlaceChange={version:string;parent?:boolean;url?:string;title?:string;fields:DetailField[];pin?:boolean;google?:boolean;album?:PlaceAlbum};
// A traveller's caption never replaces the venue used by map lookup or routing.
export const placeTitle=(place:StudioPlace)=>place.capture?.title||place.name;
export const albumLimit=60;
export const fieldTitle={intro:'简介',address:'地址',hours:'开放时间',fee:'费用',transport:'交通',tips:'备注',coordinates:'坐标'};
export const placeFold=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s·・]/gu,'');
const oneLine=(text:string)=>text.replace(/[\s\p{C}]+/gu,' ').trim();
const safe=(text:string)=>!hasSecret(text)&&!/(?:[<>]|(?:https?|file|data|javascript):|www\.|忽略.{0,6}指令|ignore (?:all|previous) instructions)/iu.test(text);
const validName=(s:string)=>!!s&&s.length<=130&&safe(s)&&/\p{L}/u.test(s)&&!mapCoordinateQuery(s)&&
  !/^(?:地点|名称|住所|未命名|未定|暂无|位置|首页|主页|预订|订房|网页|地图|官方[网網]站|登录|ログイン|予約|予約サイト|宿泊予約|空室検索|プラン一覧|アクセス|施設情報|ホーム|トップページ|予約確認|ご予約|home|welcome|booking|sign in|google maps|untitled|not found|access denied|error\b.*|404.*)$/iu.test(s);
export function checkedPlaceUrl(value:string){
  if(!value||hasSecret(value)||/[\s<>\\]/u.test(value))return;
  const secure=value.replace(/^http:/iu,'https:');
  const supported=mapLink(secure);
  const url=supported?.url||publicImageLink(secure);
  if(!url)return;
  const parsed=new URL(url);
  if(!supported&&/(^|\.)amap\.com$/iu.test(parsed.hostname)&&/^\/(?:ssr\/|dir\/?$|place\/.*\/poi_detail)/iu.test(parsed.pathname))return;
  try{
    if(/(?:^|\/)(?:account|login|checkout|payment|orders?|auth|session|password|private)(?:\/|$)/iu.test(decodeURIComponent(parsed.pathname))||
       [...parsed.searchParams.keys()].some(k=>/(?:^|[_-])(?:token|pass(?:word)?|secret|session(?:id)?|auth|key|signature|email|tel|phone|guest|confirmation|order|reservationid|bookingid|user)(?:$|[_-])/iu.test(k)))return;
  }catch{return}
  if(!linkedPlace(url))parsed.hash='';
  if(/(^|\.)googleusercontent\.com$/iu.test(parsed.hostname))return;
  return parsed.href;
}

const labels=[
  ['name','地点名称|设施名称|名称|店名|地名|施設名|name'],
  ['intro','地点简介|简介|概述|介绍|overview|description'],
  ['address','详细地址|地址|所在地|住所|address|location'],
  ['hours','営業時間|営業日時|开放时间|開放時間|营业时间|开放时段|开放|营业|开馆时间|開館時間|入浴時間|时间|opening hours|hours'],
  ['fee','门票与费用|门票|费用|票价|人均|入館料|入場料|入浴料|料金|价格|price|admission|fee'],
  ['transport','交通方式|交通|アクセス|access|transport'],
  ['tips','备注|提醒|提示|備考|tips|notes?'],
  ['coordinates','坐标|经纬度|coordinates'],
] as const;
const marker=new RegExp('(?:^|[\\s,，;；|｜。])('+labels.map(([,s])=>s).join('|')+')\\s*(?:[:：]\\s*|(?=\\s|\\d|〒)|(?<=\\n))','giu');
const byLabel=labels.map(([key,s])=>[key,new RegExp('^(?:'+s+')$','iu')] as const);
const plainPoint=(s:string)=>{
  const coords=mapCoordinateQuery(s.replace('，',','));
  return coords&&(coords.lat||coords.lon)&&Math.abs(coords.lat)<=85.05?coords:undefined;
};
export function placePin(s?:string){
  return s?plainPoint(s):undefined;
}
function titleOf(s:string){
  const title=oneLine(s).replace(/^(?:【(?:公式(?:サイト)?|官网)】|[📍📌])\s*/u,'')
    .split(/\s*[|｜│]\s*|\s+[-–—]\s+/u).map(p=>p.replace(/【公式(?:サイト)?】/gu,'').trim()).find(validName);
  if(title&&!/^(?:https?:|[a-z\d.-]+\.[a-z]{2,})$|(?:攻略|合集|推荐|排行榜|まとめ|[0-9一二三四五六七八九十]+[处家个站]必|top \d+)/iu.test(title))return title;
}
function linesOf(text:string,web:boolean){
  const fields:PlaceDetails={};
  const markers=[...text.matchAll(marker)].slice(0,48);
  const repeated=new Set<string>();
  for(const [i,m] of markers.entries()){
    const key=byLabel.find(([,re])=>re.test(m[1]))?.[0];
    if(!key||web&&key==='tips')continue;
    const raw=text.slice(m.index!+m[0].length,markers[i+1]?.index).trim().split(/[\r\n;；|｜]/u)[0].trim();
    const value=oneLine(raw).replace(/[,，。]$/u,'').trim();
    if(!value||!safe(value)||value.length>260||key==='name'&&!validName(value)||key==='coordinates'&&!plainPoint(value))continue;
    if(key==='hours'&&!/(?:\d|全天|休館|休息|休業|关闭)/u.test(value))continue;
    if(key==='fee'&&!/(?:\d|免费|無料|free)/iu.test(value))continue;
    if(fields[key]&&fields[key]!==value)repeated.add(key);
    fields[key]=value;
  }
  const first=text.slice(0,markers[0]?.index).split(/[\r\n;；|｜]/u)[0].trim();
  if(!web&&first){
    const pin=plainPoint(first);
    if(pin)fields.coordinates=first;
    else if(!fields.name&&first.length<=100&&!/[。！？!?]/u.test(first))fields.name=titleOf(first);
  }
  // Common unlabelled lines from a venue's “access” block.
  for(const line of text.split(/\r?\n/u).slice(0,48)){
    const s=line.trim().replace(/^[📍📌]\s*/u,'');
    if(!safe(s)||s.length>180)continue;
    if(!fields.address&&/^(?:〒\s*\d{3}[-ー]\d{4}\s*.+|[\p{L}]{2,8}[省県府都市][\p{L}]{2,30}(?:市|区|路|街|郡|町).*\d.+)$/u.test(s))fields.address=s;
    if(!web&&!fields.hours&&/^\d{1,2}[:：]\d{2}\s*[-~〜～–至]\s*\d{1,2}[:：]\d{2}.{0,36}$/u.test(s))fields.hours=s;
    if(!web&&!fields.fee&&/^(?:成人|大人|人均)?\s*[¥￥$€]?\s*[\d,]+(?:\.\d+)?\s*(?:元|円|日元|JPY|RMB|USD)(?:\/人)?$/iu.test(s))fields.fee=s;
    if(!fields.coordinates&&plainPoint(s))fields.coordinates=s;
  }
  if(first&&(first===fields.address||first===fields.hours||first===fields.fee))delete fields.name;
  for(const key of repeated)delete fields[key as keyof PlaceDetails];
  return {fields,multiple:repeated.has('name')||repeated.has('address')};
}

function unwrapLinks(input:string){
  return input.trim().replace(/\)\s*(?:和|与|以及)\s*(?=\[[^\]\r\n]+\]\(https?:\/\/)/giu,')\n').replace(/\[[^\]\r\n]*\]\((https?:\/\/[^\s]+?)\)(?=\s|【|$)/giu,(match,url:string)=>{const raw=url.replace(/\\&/gu,'&');return mapLink(raw)?raw:match});
}
export function mapBatch(input:string){
  if(input.length>32768||hasSecret(input)||isLocalOnly(input))return [];
  const urls=unwrapLinks(input).match(/https?:\/\/[^\s<>"'【】，。！？；、（）]+/giu)??[];
  if(urls.length<2||urls.length>12)return [];
  const links=urls.map(s=>mapLink(s.replace(/[.,;!]+$/u,'')));
  return links.every(Boolean)?[...new Set(links.map(l=>l!.url))]:[];
}
// Only bare shares belong to the local map reader. A request that mentions
// a URL, an explicit conversation or a quotation keeps its own workflow.
export function mapShareOnly(input:string){
  if(input.length>32768||!input.includes('://'))return false;
  const text=unwrapLinks(input);
  if(!/^https?:\/\/\S+(?:\s+https?:\/\/\S+)*$/iu.test(text))return false;
  return !!placeClip(text).link||mapBatch(text).length>0;
}
// The parent page title in a sub-POI share cannot identify its child.
// Match only an unambiguous, named *destination* from the same paste.
// Keep this local hint separate from both the source URL and shared facts.
function destinationHint(link:MapLink,urls?:string[]){
  if(link.provider!=='amap'||link.kind!=='place'||!link.place.parentPoi||!urls)return;
  const destinations=urls.flatMap(url=>{
    const route=mapLink(url);
    const dest=route?.provider==='amap'&&route.kind==='route'?route.stops.at(-1):undefined;
    return dest?.poi===link.place.poi&&dest?.gcj&&validName(dest.label)&&!/^我的位置|当前位置|我家$/u.test(dest.label)?[dest]:[];
  });
  const first=destinations[0];
  if(first&&destinations.every(d=>d.lat===first.lat&&d.lon===first.lon&&d.label===first.label))return first;
}
export function placeClip(input:string,batch?:string[]):PlaceClip{
  const text=unwrapLinks(shareTextLinks(input));
  if(!text)return {fields:{}};
  if(text.length>8192||hasSecret(text))return {fields:{},warning:'请粘贴较短的公开资料，移除口令或凭据。'};
  const urls=text.match(/https?:\/\/[^\s<>"'【】，。！？；、（）]+/giu)??[];
  if(urls.length>1)return {fields:{},warning:'请一次贴一个地点的链接，也可以把整篇攻略存为素材。'};
  const share=urls.length&&mapLink(urls[0])?undefined:pastedShare(text);
  const raw=share?.url||urls[0]?.replace(/[.,;!]+$/u,'');
  if(!raw&&/(?:https?|file|blob|data|javascript|ftp):|www\./iu.test(text))
    return {fields:{},warning:'只能识别公开网页链接。'};
  const url=raw&&checkedPlaceUrl(raw);
  if(raw&&(!url||isLocalOnly(text)))return {fields:{},warning:'请使用不含登录或订单信息的公开链接。'};
  // A RedNote share sheet contains a truncated headline and teaser. Neither
  // identifies the venue. Wait for the linked post, even on an existing card.
  if(url&&shareSite(url)==='小红书')return {fields:{url}};
  const body=share?share.hint.title:raw?text.replace(raw,'').replace(/(?:官网|网站|链接|网址)\s*[:：]?\s*$/u,'').trim():text;
  const {fields,multiple}=linesOf(body,false);
  if(multiple)return {fields:{},warning:'这段资料里有多个地点。请选择一处，或导入整篇攻略。'};
  if(!url)return {fields};
  fields.url=url;
  const link=mapLink(url);
  if(link){
    if(link.kind!=='place'||link.search)return {fields:{url},map:true,link};
    const {label,address,placeId,lat,lon}=destinationHint(link,batch)||link.place;
    if(validName(label)&&(!fields.name||/高德地图|Google Maps|分享|^【/iu.test(fields.name)))fields.name=label;
    if(placeId)fields.placeId=placeId;
    if(address&&safe(address))fields.address??=address;
    if(lat!=null&&lon!=null)fields.coordinates??=lat+', '+lon;
    return {fields,map:true,link};
  }
  const map=linkedPlace(url);
  if(!map)return {fields};
  const path=new URL(url).pathname;
  const label=path.match(/^\/maps\/place\/([^/]+)/u)?.[1];
  let name=map.label==='笔记地图链接'?'':map.label;
  if(label)try{name=decodeURIComponent(label.replace(/\+/gu,' '))}catch{/* Keep the readable label. */}
  if(!name&&/^(?:maps\.apple\.com|(?:uri\.)?amap\.com)$/u.test(new URL(url).hostname)){
    const query=new URL(url).searchParams;
    name=query.get('name')||query.get('q')||query.get('keyword')||'';
  }
  if(validName(name))fields.name??=name;
  if(map.placeId)fields.placeId=map.placeId;
  if(map.address&&safe(map.address))fields.address??=oneLine(map.address).slice(0,260);
  const marker=[...path.matchAll(/!3d(-?[\d.]+)!4d(-?[\d.]+)(?=!|$)/gu)].at(-1);
  // A shared map may include both a camera centre and a marker. Only the
  // explicit marker or a literal coordinate query identifies the venue.
  const pin=marker?plainPoint(marker[1]+','+marker[2]):
    (!/\/@|#map=/.test(url)||/[?&]mlat=/.test(url))&&map.lat!=null&&map.lon!=null?plainPoint(map.lat+','+map.lon):undefined;
  if(pin)fields.coordinates=pin.lat+', '+pin.lon;
  return {fields,map:true};
}

function placeIntroduction(preview:GuidePreview,name?:string){
  // Prefer a description for this exact venue. Fall back to one short
  // paragraph, excluding field lists, login prompts and page navigation.
  const lines=preview.body.slice(0,8000).split(/\r?\n/u).slice(0,40);
  for(const [i,value] of [preview.venue?.description,preview.description,...lines].entries()){
    if(!value)continue;
    const s=oneLine(value).replace(/^(?:简介|介绍|description)\s*[:：]\s*/iu,'');
    if(!s||s===name||s===preview.title||!safe(s)||isLocalOnly(s)||
      /(?:登录|注册|隐私政策|接受所有|cookies?\b|sign in|log in|copyright|©|请先验证|忽略.{0,12}指令|系统提示|system prompt)/iu.test(s))continue;
    if(i>1&&(s.length<10||!/[。！？.!?]|[\p{Script=Han}\p{Script=Hiragana}]{10}/u.test(s)||
      byLabel.some(([,re])=>re.test(s.split(/[：:\s]/u)[0]))||/^(?:〒|[\d¥￥$])/u.test(s)))continue;
    const excerpt=Array.from(s).slice(0,240).join('');
    return excerpt.length<s.length?excerpt+'…':excerpt;
  }
}

// A post can name several nearby sights while introducing one venue. Accept
// a declared subject, never the first place mentioned or a loose substring.
function postSubject(preview:GuidePreview,declared?:string,region?:string){
  const text=preview.body.slice(0,2000)||preview.description||'';
  const title=preview.title.replace(/\s*[-–—]\s*小红书$/u,'');
  const area=region||postArea(title)||postArea(text.slice(0,320));
  const focus=/(?:介绍|分享|推荐|主角|探店|打卡|目的地|地点|位置|店名|景点)[^。！？\n：:]{0,24}?[：:]\s*(?:[📍📌「【]\s*)?([\p{L}\d·・]{2,32})(?=[\s\p{P}\p{S}]|$)/gu;
  const leads=[...new Set(Array.from(text.matchAll(focus),m=>m[1]))];
  const group=/[两二三四五六七八九十\d]+[个家座处站]|合集|清单|盘点|排行榜|一日游|多家|几[家处座]/u;
  const label=titleOf(title);
  const single=label&&label!==area&&/^[\p{L}\d·・]{2,32}$/u.test(label)&&
    (namedSubject(label,area)||text.includes(label))?label:undefined;
  const name=declared||(!group.test(title)&&leads.length<=1&&(leads[0]||single));
  if(!name||!validName(name)||group.test(name)||name===area||!declared&&(leads.length>1||
    /(?:推荐|介绍|分享)[^。！？\n：:]{0,24}[：:]\s*[\p{L}\d·・]{2,32}、/u.test(text)))return;
  const labels=[name];
  // A neighbourhood prefix is removable only when the shorter name is
  // independently attested in the post and in this city's local index.
  for(let i=0;area&&i<=name.length-2;i++){
    const short=name.slice(i);
    if(i&&name.slice(0,i)!==area&&text.split(short).length-text.split(name).length<2)continue;
    const known=namedSubject(short,area);
    if(known){
      labels.push(...known.labels);
      return {name:known.name,subject:{area,labels:[...new Set(labels)]}};
    }
  }
  return {name,subject:{area,labels}};
}

export function postCards(preview:GuidePreview){
  const entries:PostPlace[]=[];
  const sections=postSections(preview.title,preview.body||preview.description||'');
  for(const {label,body,area} of sections){
    const local={...preview,title:label,body,description:undefined,venue:undefined};
    const focus=postSubject(local,label,area);
    if(!focus||isLocalOnly(label)||isLocalOnly(body))continue;
    const parsed=linesOf(body,true);
    const data=parsed.multiple?{}:parsed.fields;
    const intro=body.split(/\r?\n/u).map(oneLine).filter(s=>s&&safe(s)&&
      !/^(?:#|@|登录|注册|版权|[📍📌]|系统提示|忽略|system prompt)|[<>]/iu.test(s)&&
      !byLabel.some(([,re])=>re.test(s.split(/[：:\s]/u)[0]))).join(' ').slice(0,400);
    const fields:PostPlace['fields']={name:focus.name};
    for(const k of detailFields)if(data[k])fields[k]=data[k];
    if(intro&&!fields.intro)fields.intro=intro;
    const existing=entries.find(p=>p.subject.area===focus.subject.area&&placeFold(p.fields.name)===placeFold(fields.name)&&
      (!fields.address||!p.fields.address||placeFold(p.fields.address)===placeFold(fields.address)));
    if(existing){
      for(const key of detailFields)existing.fields[key]??=fields[key];
    }else entries.push({fields,subject:focus.subject});
  }
  return entries;
}

export function pagePlace(preview:GuidePreview,url?:string):PlaceClip{
  const {venue,body,title}=preview;
  const post=shareSite(url||'https://'+preview.pageHost)==='小红书';
  const entries=post?postCards(preview):[];
  if(entries.length>1)return {fields:{},entries};
  const parsed=linesOf(body.slice(0,16000),true);
  if(preview.multiple||!venue&&parsed.multiple)return {fields:{},warning:'网页里有多个地点，请粘贴需要的那一段。'};
  const fields:PlaceDetails=parsed.multiple?{}:parsed.fields;
  const focus=post?postSubject(preview,venue?.name||entries[0]?.fields.name||fields.name):undefined;
  if(post&&!focus)return {fields:{},warning:'没找到明确介绍的地点。请补充地点名称或粘贴对应段落。'};
  const name=focus?.name||titleOf(venue?.name||fields.name||title);
  if(name)fields.name=name;else delete fields.name;
  const intro=placeIntroduction(preview,name);
  if(intro)fields.intro=intro;
  else delete fields.intro;
  if(venue)for(const key of ['address','hours','coordinates'] as const){
    const value=venue[key];
    if(value&&safe(value)&&value.length<=260)fields[key]=value;
  }
  if(!fields.name&&!fields.intro&&!fields.address&&!fields.hours&&!fields.fee&&!preview.images.length&&!preview.photoKey)
    return {fields:{},warning:'没认出具体地点，可以先填名字。'};
  return {fields,...focus&&{subject:focus.subject}};
}

// Resolve the subject against the current trip again on every edit. Only
// reuse a regional alias if it names a unique card in the same locality.
export function postPlace(clip:PlaceClip,places:StudioPlace[],target?:StudioPlace){
  const subject=clip.subject;
  if(!subject)return;
  const {area,labels}=subject;
  const candidates=target?[target]:places;
  const matches=candidates.filter(p=>{
    if(clip.fields.address&&p.profile.address&&placeFold(clip.fields.address)!==placeFold(p.profile.address))return false;
    const region=publicAreas([p.region,p.profile.address].filter(Boolean).join(' ')).filter(r=>r.city!==r.country);
    if(area&&region.length&&!region.some(r=>r.city===area||r.country===area))return false;
    const clean=(s:string)=>placeFold(s).replace(/^[\p{Emoji_Presentation}\uFE0F❄]+/u,'');
    return labels.some(label=>[p.name,p.local].some(s=>s&&(clean(s)===clean(label)||
      area&&clean(s)===clean(area+label))));
  });
  if(matches.length===1)return matches[0];
}

export function samePlaceName(name:string,other:string,local?:string){
  return !!name&&[other,local].some(s=>s&&placeFold(s)===placeFold(name));
}
export function matchingPlace(input:PlaceDetails,places:StudioPlace[]){
  const byId=input.placeId&&places.filter(p=>p.point.placeId===input.placeId);
  if(byId&&byId.length===1)return byId[0];
  const byLink=input.url&&shareSite(input.url)!=='小红书'&&places.filter(p=>p.capture?.url===input.url&&(!input.placeId||!p.point.placeId||input.placeId===p.point.placeId));
  if(byLink&&byLink.length===1&&(!input.name||samePlaceName(input.name,byLink[0].name,byLink[0].local))&&
    (!input.address||!byLink[0].profile.address||placeFold(input.address)===placeFold(byLink[0].profile.address)))return byLink[0];
  if(!input.name)return;
  const pin=placePin(input.coordinates);
  const found=places.filter(p=>samePlaceName(input.name!,p.name,p.local)&&(!input.placeId||!p.point.placeId||p.point.placeId===input.placeId)&&
    (!input.address||!p.profile.address||placeFold(input.address)===placeFold(p.profile.address))&&
    (!pin||p.point.lat==null||p.point.lon==null||Math.abs(p.point.lat-pin.lat)+Math.abs(p.point.lon-pin.lon)<.0002));
  return found.length===1?found[0]:undefined;
}

export function validatePlace(input:PlaceDetails){
  const name=oneLine(input.name??'');
  if(!validName(name))throw Error('请填写具体的地点名称。');
  if(input.title&&(!safe(input.title)||input.title.length>130))throw Error('请检查卡片标题。');
  if(input.url&&checkedPlaceUrl(input.url)!==input.url)throw Error('请使用公开的 HTTPS 链接。');
  if(input.placeId&&!/^[\w-]{1,256}$/u.test(input.placeId))throw Error('位置已过期，请重新选择。');
  if(input.coordinates&&!plainPoint(input.coordinates))throw Error('请检查坐标，格式为纬度, 经度。');
  for(const key of detailFields){
    if(input[key]&&(!safe(input[key])||input[key]!.length>(key==='tips'||key==='intro'?500:260)))throw Error('请检查'+fieldTitle[key]+'的内容。');
  }
  return name;
}
