import {amapPoint,mapLink,mapLineStyle} from './trip-map-link.mjs';

const safe=(value,n=130)=>{
  if(typeof value!=='string')return;
  const normalized=value.normalize('NFKC').replace(/[\s\p{C}]+/gu,' ').trim();
  if(normalized&&!/[<>]|(?:https?|javascript|file|data):|www\.|忽略.{0,6}指令|ignore (?:all|previous) instructions|(?:password|token|secret)\s*[:=]/iu.test(normalized))
    return normalized.slice(0,n);
};
const fold=v=>safe(v,260)?.toLowerCase().replace(/[\s・·]/g,'');
const rating=v=>Number(v)>0&&Number(v)<=5?+v:undefined;
const dateTime=/(?<from>(?:[01]?\d|2[0-3]):[0-5]\d)\s*(?:\((?<day>(?:星期|周|週|礼拜|禮拜)[一二三四五六日天]|[月火水木金土日](?:曜日)?|明天|后天|次日)\)\s*)?[-–—至]\s*(?<to>(?:[01]?\d|2[0-3]):[0-5]\d)/;
const duration=/(?:\d+\s*(?:小时|小時|分钟|hours?|hrs?|mins?|minutes?|分|時間)\s*)+/i;
const cost=/(?:(?:JP|HK|US|SG|CA|AU)?[¥￥$€£₩₹]|(?:JPY|CNY|HKD|USD|EUR)\s*)\s*[\d,]+(?:\.\d+)?(?:\s*起)?|[\d,]+(?:\.\d+)?\s*(?:元|円|日元|港元)(?:起)?/i;
const list=a=>Array.isArray(a)?a:[];
const stopName=point=>safe(point?.label)||'';
const serviceTime=s=>typeof s==='string'&&/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(s)?s:undefined;

function station(row){
  const name=safe(row?.name);
  if(name)return {name,time:serviceTime(row.time),platform:safe(row.platform,32)};
}
function stepInfo(row){
  const info=list(row.info).map(s=>safe(s)).filter(Boolean);
  if(info[1]?.startsWith(info[0]+' '))info.shift();
  const service=info.filter((s,i)=>!i||!info[i-1].startsWith(s+' ')).join(' · ')||safe(row.description);
  const mode=/新干线|新幹線|高铁|高鐵|shinkansen/i.test(row.style?.vehicle||'')?'rail':
    ['walking','bus','rail','ferry','driving','bicycling','motorcycling'].includes(row.mode)?row.mode:'transit';
  const number=typeof row.number==='string'&&/^\d{1,6}[A-Z]{0,3}$/i.test(row.number)&&
    /^https:\/\/timetable\.jr-odekake\.net\/train-timetable\/\d+\?date=\d{8}$/.test(row.source)?row.number:undefined;
  const serviceCode=mode==='rail'?info.find(s=>/^(?:[\p{L}ー-]+(?:\s+[\p{L}ー-]+){0,2})\s+\d{1,4}\s*号?$/u.test(s)):
    mode==='bus'?info[0]?.match(/^([A-Z]?\d{1,4}[A-Z]?)(?=\s|路|$)/i)?.[1]:undefined;
  return {mode,style:mapLineStyle(mode,row.style),service,...serviceCode&&{serviceCode},from:station(row.from),to:station(row.to),duration:safe(row.duration,75),count:safe(row.count,32),
    stops:list(row.stops).slice(0,100).map(station).filter(Boolean),...number&&{number,source:row.source}};
}

// The AMap website shows a road fee inside the driving summary and a
// ticket inside the transit summary. Neither number is a taxi quote.
function amapCard(card,mode,stops){
  if(card.selected&&card.selected!==mode)return;
  const destination=stops.at(-1)?.label;
  const eta=safe(card.text?.normalize('NFKC').match(duration)?.[0],48);
  if(!eta)return;
  const details=card.sheet;
  const same=!details?.destination||!destination||fold(details.destination)===fold(destination);
  const sheet=same?details:undefined;
  const raw=list(sheet?.steps);
  const lines=list(card.lines);
  const rides=raw.filter(step=>step.mode!=='walking');
  const matching=rides.length===lines.length&&rides.every((step,i)=>fold(step.info?.[0])===fold(lines[i].info?.[0]));
  const transit=mode==='transit';
  const summary=safe(card.length,160)||'';
  const price=safe(summary.match(cost)?.[0],35);
  const distance=summary.match(/[\d.]+\s*(?:公里|千米|米)/)?.[0];
  const steps=(matching&&raw.length?raw:lines).slice(0,30).map(step=>{
    const normalized=stepInfo(step);
    const driving=normalized.mode==='driving';
    const serviceCode=normalized.mode==='rail'?safe(step.info?.[0]?.match(/^\d+号线/)?.[0]):
      normalized.mode==='bus'?safe(step.info?.[0]?.match(/^[A-Z]?\d+[A-Z]?路/i)?.[0]):undefined;
    return {...normalized,...serviceCode&&{serviceCode},distance:safe(step.distance,30),first:serviceTime(step.first),last:serviceTime(step.last),
      interval:driving?undefined:safe(step.interval,44)};
  });
  const via=transit?lines.map(s=>safe(s.info?.[0])).filter(Boolean).join(' → '):safe(card.via,165)?.replace(/^途经[：:]\s*/u,'');
  const geometry=card.shape;
  if(!transit)steps.push({mode,style:mapLineStyle(mode,{icon:card.icon}),
    service:({driving:'驾车',walking:'步行',motorcycling:'摩托车',bicycling:'骑行'})[mode],duration:eta,distance,stops:[],
    instructions:list(geometry?.instructions?.length?geometry.instructions:sheet?.instructions).slice(0,100).map(s=>safe(s)).filter(Boolean)});
  const parts=transit?list(geometry?.parts):[{mode,points:geometry?.drive}];
  if(parts.length===steps.length&&parts.every((part,i)=>part?.mode===steps[i].mode)){
    const paths=parts.map(part=>{
      const points=list(part.points),path=[];
      if(points.length>501)return [];
      for(const pair of points){
        if(!Array.isArray(pair)||pair.length!==2||!pair.every(Number.isFinite))return [];
        const p=amapPoint(pair.join(','));
        if(!p?.approximate)return [];
        path.push([p.lon,p.lat]);
      }
      return path;
    });
    const near=(p,s)=>p&&s&&Math.hypot(p[0]-s.lon,p[1]-s.lat)<.015;
    const first=paths.find(path=>path.length)?.[0],last=paths.findLast(path=>path.length)?.at(-1);
    // A site may substitute device location while leaving the URL intact.
    if(first&&last&&stops[0]?.gcj&&stops.at(-1)?.gcj&&(!near(first,stops[0])||!near(last,stops.at(-1))))return;
    for(const [i,path] of paths.entries()){
      if(path.length<2)continue;
      const step=steps[i];
      step.coordinates=path;
      if(step.from)Object.assign(step.from,{lon:path[0][0],lat:path[0][1]});
      if(step.to)Object.assign(step.to,{lon:path.at(-1)[0],lat:path.at(-1)[1]});
    }
  }
  return {mode,eta,via,distance,steps,walking:safe(card.walking,40),tag:safe(card.tag,20),
    ...transit&&price&&{fare:price},...mode==='driving'&&price&&{tolls:price}};
}
function routeCard(card,mode){
  const text=String(card.selected||card.text||'').normalize('NFKC');
  const summary=text.match(dateTime)?.groups;
  const times=card.expanded?.heading?.normalize('NFKC').match(dateTime)?.groups;
  // Do not attach a detail sheet that still belongs to the previous selection.
  const expanded=(!summary||times&&times.from===summary.from&&times.to===summary.to&&
    (!times.day||!summary.day||times.day===summary.day))?card.expanded:undefined;
  const details=expanded?.detail?.normalize('NFKC')||'';
  const eta=safe(text.match(duration)?.[0]||details.match(duration)?.[0],48);
  if(!eta)return;
  const lines=text.split('\n').map(l=>safe(l)).filter(Boolean);
  const priceLine=details.split('\n').find(l=>/(?:单程票价|单程费用|fare|費用|费用|价格|運賃)/i.test(l)&&cost.test(l));
  const fare=safe((priceLine||text).match(cost)?.[0],42);
  const steps=list(expanded?.steps).slice(0,30).map(stepInfo);
  const rides=steps.filter(x=>x.mode!=='walking'&&x.service);
  const via=rides.map(s=>s.service.split(' · ')[0]).join(' → ')||
    lines.find(l=>/^(?:途经|via|经由)/i.test(l))||lines.find(l=>!duration.test(l)&&!dateTime.test(l)&&!cost.test(l)&&!/^详细信息/.test(l)&&/\p{L}/u.test(l));
  const date=details.match(/(\d{1,2}月\d{1,2}日(?:周.)?)/)?.[1]||summary?.day||(expanded&&times?.day);
  const frequency=safe(text.match(/每\s*\d+\s*分钟|every \d+ min(?:utes?)?/i)?.[0]);
  return {mode,eta,departure:summary?.from||times?.from,arrival:summary?.to||times?.to,date,via,frequency,fare,
    fareBasis:priceLine&&/成人/.test(priceLine)?'成人单程':undefined,
    distance:safe(text.match(/[\d.]+\s*(?:公里|千米|km|mi|米)\b/i)?.[0]),steps};
}

export function photoAddress(value,provider){
  if(typeof value!=='string'||value.length>2048)return;
  try{
    const u=new URL(value,'https://www.google.com');
    if(u.protocol!=='https:'||u.username||u.password||u.port||[...u.searchParams.keys()].some(k=>/token|sig|pass|key|auth|session/i.test(k)))return;
    if(provider==='google'){
      if(!/^lh\d+\.googleusercontent\.com$/i.test(u.hostname)||!/^\/(?:p|gps-cs-s|gps-proxy|grass-cs|places|geougc-cs|ggpht|d|proxy)\/[\w-]{8,}/.test(u.pathname))return;
    }else if(!/^(?:[\w-]+\.)*(?:amap\.com|autonavi\.com|gaode\.com)$/i.test(u.hostname)||
        /qrcode|avatar|login|\/assets\/|logo/i.test(u.pathname))return;
    return u.href;
  }catch{return}
}

export function photoCandidates(rows,provider,name,source){
  const seen=new Map(),label=provider==='amap'?'高德地图':'Google Maps';
  for(const row of list(rows)){
    const url=photoAddress(row?.url,provider);
    if(!url)continue;
    const key=provider==='amap'?url.replace(/[?&](?:w|h|width|height|size|quality)=[\dx]+/gi,''):url.replace(/=(?:w|s|h)\d+[^?]*$/u,'');
    if(seen.has(key)&&(!row.credit||seen.get(key).credit!==label))continue;
    const credit=safe(row.credit,95);
    const title=credit===label?'':credit;
    const business=row.business||title&&fold(title)===fold(name);
    seen.set(key,{url,source,credit:[label,business?'商家':'',title].filter(Boolean).join(' · ')});
    if(seen.size===60)break;
  }
  return [...seen.values()];
}

function nearbyPlaces(rows,provider){
  const seen=new Set();
  return list(rows).slice(0,20).flatMap(row=>{
    const name=safe(row?.name);
    if(!name||seen.has(name))return [];
    seen.add(name);
    const href=mapLink(row.url);
    const url=href?.kind==='place'&&href.provider===provider?href.url:undefined;
    return [{name,rating:rating(row.rating),url,image:photoAddress(row.image,provider)}];
  });
}

export function readMapResult(input,raw={},guide){
  const final=mapLink(raw.final);
  if(raw.final&&(!final||final.provider!==input.provider))throw Error('地图跳转到了无法核对的页面。');
  const link=input.kind==='short'?final:input;
  if(!link||link.kind==='short')throw Error('短链接没有展开，请在地图中复制完整链接。');
  const {provider,url}=link;
  const base={provider,url,checkedAt:new Date().toISOString()};
  if(link.kind==='route'||final?.kind==='route'){
    const route=link.kind==='route'?link:final;
    const fallback=final?.kind==='route'?final:undefined;
    const stops=route.stops.map((stop,i)=>{
      const match=fallback?.stops.length===route.stops.length&&fallback.stops[i];
      return {...match,...stop,label:stopName(stop)||safe(raw.inputs?.[i])||''};
    });
    const mode=route.mode||fallback?.mode||'driving';
    const options=list(raw.cards).slice(0,8).map(card=>provider==='amap'&&card.web?
      amapCard(card,mode,stops):routeCard(card,mode)).filter(Boolean);
    if(stops.length<2||stops.some(s=>!s.label))throw Error('链接缺少起点或终点，请复制一条完整路线。');
    return {...base,kind:'route',stops,mode,options,nearby:provider==='google'?nearbyPlaces(raw.nearby,provider):[],
      heading:provider==='google'?safe(raw.heading):undefined,notice:options.length?undefined:'地图未返回具体方案。'};
  }
  // A nearby suggestion can land directly on the exact place sheet.
  // Only a real sheet matching the requested name may skip the chooser.
  const single=raw.name&&fold(raw.name)===fold(stopName(link.place));
  if(provider==='google'&&(Array.isArray(raw.candidates)||!single&&(link.search||final?.search))){
    // A feed is a set of alternatives. Its viewport is never a POI.
    const seen=new Set();
    const rows=Array.isArray(raw.candidates)?raw.candidates:final?.kind==='place'&&!final.search&&raw.name?
      [{name:raw.name,url:final.url,category:raw.category,rating:raw.rating,image:raw.images?.[0]?.url}]:[];
    const candidates=rows.slice(0,24).flatMap(row=>{
      const candidate=mapLink(row?.url);
      const name=safe(row?.name,96);
      if(!name||candidate?.kind!=='place'||candidate.search||candidate.provider!==provider||
          !new URL(candidate.url).pathname.startsWith('/maps/place/')||candidate.place.lat==null)return [];
      const key=JSON.stringify([candidate.place.lat,candidate.place.lon,fold(name)]);
      if(seen.has(key))return [];
      seen.add(key);
      return [{name,url:candidate.url,category:safe(row.category,46),rating:rating(row.rating),
        sponsored:row.sponsored===true,image:photoAddress(row.image,provider)}];
    });
    return {...base,kind:'place',fields:{name:stopName(link.place)},candidates,photos:[]};
  }
  const point=link.place;
  const match=final?.kind==='place'?final.place:undefined;
  const same=(a,b)=>!a||!b||fold(a)===fold(b);
  const near=p=>p?.lat==null||point.lat==null||Math.hypot(point.lat-p.lat,point.lon-p.lon)<.0018;
  const original=stopName(point);
  if(provider==='amap'&&point.poi&&raw.final&&raw.name&&point.poi!==match?.poi||
    !near(match)||!same(original,raw.name)&&!point.placeId&&!(point.lat!=null&&match?.lat!=null&&near(match)))raw={};
  if(!near(guide)||!same(original,guide?.title)&&!point.placeId&&!(point.lat!=null&&guide?.lat!=null&&near(guide)))guide=undefined;
  const sheetName=safe(raw.name)||safe(guide?.title);
  const name=sheetName&&original.endsWith(sheetName)&&/[省县市区都道府県]$/u.test(original.slice(0,-sheetName.length))?original:sheetName||original;
  const category=safe(raw.category||guide?.category,54);
  const score=rating(raw.rating||guide?.rating);
  const address=safe(raw.address||guide?.address||point.address,255);
  const purpose=/貸切(?:湯|風呂)|家族湯/.test(name)?'可供家人或同行者单独使用的温泉浴池':undefined;
  const amenities=[...new Set(list(raw.features).map(s=>safe(s,55)).filter(Boolean))].slice(0,6).join('、');
  const summary=purpose?[category,purpose].filter(Boolean).join('，'):category;
  const intro=safe(raw.description||guide?.summary,490)||[summary,amenities,score&&((provider==='google'?'Google Maps':'高德地图')+' 评分 '+score+' 分'),
    !amenities&&address&&'位于 '+address].filter(Boolean).join('。').slice(0,490);
  const pin=point.lat!=null?point:raw.name&&match?.lat!=null?match:guide;
  const hours=safe(guide?.hours?.join(' · ')||raw.hours,260);
  const photos=photoCandidates([...list(raw.images),...list(guide?.photos)],provider,name,url);
  const fields={name,category,address,intro,hours,transport:safe(raw.transport,260),fee:safe(raw.fee),placeId:point.placeId||match?.placeId,
    ...Number.isFinite(pin?.lat)&&Number.isFinite(pin.lon)&&{coordinates:pin.lat+', '+pin.lon}};
  const notice=provider==='google'&&raw.missingCover&&!photos.length?'地图封面暂未加载，已保留地点资料。':
    raw.partial?(provider==='google'?'地图只提供了部分资料，已保留原链接。':'已保留链接中的地点信息。'):
    !raw.name&&!guide?'地图暂未返回详情，已保留链接中的信息。':undefined;
  return {...base,kind:'place',fields,notice,photos};
}
