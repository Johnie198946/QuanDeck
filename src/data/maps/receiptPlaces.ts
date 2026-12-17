import {isStay,readStay,stayTopic,type StayInfo} from './stayInfo';
import type {GoogleNotePoint} from '../noteMap';
import {markdownFileReferences} from '../projectFilePath';
import {noteMarkdownSections} from './noteMarkdownSections';
import {linkedPlace} from './readingPlace';

export interface ReceiptPlace {
  category?:'attraction'|'restaurant'|'cafe'|'hotel'|'shopping'|'station'; area?:string;
  name:string; stay?:StayInfo; description?:string; address?:string; placeId?:string; sourceUrl?:string; photoUrl?:string; lat?:number; lon?:number;
}
export interface ReceiptPlaces {kind:'places';title?:string;places:ReceiptPlace[]}

const stringField=(value:unknown,limit:number)=>typeof value==='string'&&value.trim().length<=limit?value.trim()||undefined:undefined;
const venue=/(?:博物馆|美术馆|纪念馆|清真寺|教堂|神社|海滩|海滨|沙滩|公园|广场|花园|乐园|大厦|市场|市集|码头|瀑布|古镇|古城|神宫|宫殿|城堡|海洋馆|动物园|观景台|大社|坂|城|寺|桥|宫|湖|岛|塔)$|\b(?:museum|mosque|palace|beach|park|garden|cathedral|temple|gallery|castle|plaza|square|market|shrine|falls|island|tower|bridge|promenade|souk)\b/iu;
const travel=/推荐去|建议去|去哪(?:里|儿)?(?:玩|合适|好)|值得去|去哪里|吃什么|去哪吃|美食|餐厅|咖啡|景点|游玩点?|打卡点|景区|地标|游览|好玩|观光|旅行|旅游|attractions?|sightseeing|places to visit|landmarks?/iu;
const exclude=/^(?:第.{1,5}天|Day\s*\d|推荐理由|开放时间|注意事项|交通|路线|行程|地点|名称|费用|门票|来源|总结|小贴士|预算|备注|拍摄建议|拍摄技巧|推荐时间|最佳时间|购票|导航|建议|结论|tips?\b|prices?\b|[\d:：]+点)|(?:小贴士|注意事项|参考价格|出行建议|行程建议|路线推荐|一日游|半日游|之旅|小结|itinerary|excursion)$/iu;

function webUrl(value:unknown,photo=false) {
  const text=stringField(value,2400);
  if(!text)return;
  try {
    const url=new URL(text);
    if(!(photo?url.protocol==='https:':['http:','https:'].includes(url.protocol))||url.username||url.password||[...url.searchParams.keys()].some(k=>/^(key|access_token|auth|token|secret|password|session|signature|x-amz-.*)$/i.test(k)))return;
    return url.href;
  }catch{return;}
}
export function readReceiptPlaces(input:unknown):ReceiptPlaces|undefined {
  if(!input||typeof input!=='object'||!('places' in input)||!Array.isArray(input.places)||input.places.length>80)return;
  const places:ReceiptPlace[]=[],seen=new Set<string>();
  for(const raw of input.places) {
    if(!raw||typeof raw!=='object')continue;
    const name=stringField(raw.name,150);
    if(!name)continue;
    const point:ReceiptPlace={name};
    if(['attraction','restaurant','cafe','hotel','shopping','station'].includes(raw.category))point.category=raw.category;
    const area=stringField(raw.area,64);
    if(area)point.area=area;
    const stay=readStay(raw.stay);
    if(stay)point.stay=stay;
    const description=stringField(raw.description,1200),address=stringField(raw.address,420),id=stringField(raw.placeId,256);
    if(description)point.description=description;
    if(address)point.address=address;
    if(id&&/^[\w-]+$/.test(id))point.placeId=id;
    const longitude=raw.lon??raw.lng;
    if(typeof raw.lat==='number'&&typeof longitude==='number'&&Number.isFinite(raw.lat)&&Number.isFinite(longitude)&&Math.abs(raw.lat)<=90&&Math.abs(longitude)<=180 && (raw.lat!==0 || longitude!==0)){point.lat=raw.lat;point.lon=longitude;}
    const source=webUrl(raw.sourceUrl),photo=webUrl(raw.photoUrl,true);
    if(source)point.sourceUrl=source;
    if(photo)point.photoUrl=photo;
    const key=point.placeId||[name.toLocaleLowerCase(),address,point.lat,point.lon].join('|');
    if(!seen.has(key)){places.push(point);seen.add(key);}
  }
  const title='title' in input?stringField(input.title,180):undefined;
  return places.length?{kind:'places',...(title&&{title}),places}:undefined;
}
export function receiptPlacePoint(place:ReceiptPlace,region?:string):GoogleNotePoint {
  const map=place.sourceUrl&&linkedPlace(place.sourceUrl);
  return {...(map||{}),label:place.name,...(place.category&&{kind:place.category}),...(isStay(place)&&{kind:'hotel'}),
    ...(place.placeId&&{placeId:place.placeId}),...(place.lat!==undefined&&place.lon!==undefined&&{lat:place.lat,lon:place.lon}),
    ...(place.address?{address:place.address}:region&&!map&&!place.placeId&&place.lat===undefined&&{address:region}),
    ...(place.photoUrl&&{receiptPhotos:[place.photoUrl]})};
}
const bare=(text:string)=>text.replace(/!\[[^\]]*\]\([^)]*\)/gu,'').replace(/\[([^\]]+)\]\([^)]*\)/gu,'$1').replace(/(?:\*\*|__)/gu,'').trim();

function legacyPlace(nameRaw:string,description:string,block:string,explicit:boolean):ReceiptPlace|undefined {
  const name=bare(nameRaw);
  if(name.length<2||name.length>100||exclude.test(name)||/[。!?！？；;→]|https?:|[\[\]<>]/u.test(name))return;
  const refs=markdownFileReferences(block),photo=refs.find(ref=>ref.image&&webUrl(ref.address,true));
  if(!explicit&&!venue.test(name)&&!/(?:酒店|旅[馆館]|民宿|hotel|ryokan)$/iu.test(name)&&!photo?.label.toLocaleLowerCase().includes(name.toLocaleLowerCase()))return;
  const source=refs.find(ref=>!ref.image&&webUrl(ref.address));
  const point:ReceiptPlace={name,description:bare(description).slice(0,400)||undefined,sourceUrl:source?.address,photoUrl:photo?.address};
  return point;
}

/** Project named sights from prior replies. Never convert an unordered recommendation list into a route. */
export function legacyReceiptPlaces(body:string,context=''):ReceiptPlaces|undefined {
  if(body.length>180_000)return;
  const text=[...noteMarkdownSections(body)].filter(s=>s.kind==='text').map(s=>s.text).join('\n');
  const lodging=stayTopic.test(context+'\n'+text);
  const sightseeing=travel.test(context+'\n'+text);
  if(!sightseeing && !lodging)return;
  const lines=text.split(/\r?\n/u), places:ReceiptPlace[]=[];
  const marker=/^\s*(?:#{1,6}\s+|[-+*]\s+|\d{1,2}[.)、]\s*)/u;
  for(let i=0;i<lines.length&&places.length<80;i++) {
    const line=lines[i].trim();
    if(line.includes('|')&&/^\s*\|?\s*:?-{3,}:?\s*\|/u.test(lines[i+1]??'')) {
      const cells=(v:string)=>v.replace(/^\s*\||\|\s*$/gu,'').split(/(?<!\\)\|/u).map(s=>s.trim());
      const columns=cells(line),name=columns.findIndex(c=>/^(?:景点|游玩点|打卡点|地标|地点(?:名称)?|酒店(?:名称)?|旅馆(?:名称)?|住宿(?:名称)?|旅館|民宿|hotel|ryokan|attraction|place|sight)$/iu.test(c));
      const info=columns.findIndex(c=>/玩法|特色|看点|亮点|推荐理由|简介|description|highlights?/iu.test(c));
      let j=i+2;
      for(;j<lines.length&&lines[j].includes('|');j++){
        if(name<0||places.length>=80)continue;
        const cols=cells(lines[j]),p=legacyPlace(cols[name]??'',cols[info]??'',lines[j],true);
        if(p){
          if(/酒店|旅馆|住宿|旅館|民宿|hotel|ryokan/iu.test(columns[name])) {
            const field=(name:RegExp)=>bare(cols[columns.findIndex(c=>name.test(c))]??'');
            p.stay=readStay({room:field(/房型|客房|房间|room/iu),bath:field(/浴|温泉|湯|onsen|bath/iu),
              meals:field(/餐|膳|食事|meal/iu),price:field(/价|费用|价格|price/iu),access:field(/交通|接送|access/iu),spring:'unknown'});
          }
          places.push(p);
        }
      }
      i=j-1;continue;
    }
    if(!marker.test(line)){
      // Named landmarks in a compact recommendation can predate structured cards.
      // Retain only explicit names, never infer coordinates or a visit order.
      if(sightseeing&&/推荐|建议|首选|优先|值得去/u.test(line)){
        for(const [,list] of line.matchAll(/\*\*([^*]{2,120})\*\*/gu)){
          for(const name of list.replace(/^.*?(?:优先选?|推荐|首选|建议)+(?:去)?\s*/u,'').split(/[、＋+和与]/u)){
            if(places.length<80&&/^[\p{L}\p{N}・ ]{2,24}$/u.test(name)&&venue.test(name))
              places.push({name:name.trim(),category:'attraction'});
          }
        }
      }
      continue;
    }
    let end=i+1;
    while(end<lines.length&&!marker.test(lines[end])&&!lines[end].trimStart().startsWith('|'))end++;
    const content=line.replace(marker,'').replace(/^\d{1,2}[.)、]\s*/u,'').trim();
    // The entire unbroken string is eligible only if it names a venue. Explicitly
    // formatted names also cover local names such as "The View at The Palm".
    const bold=/^\*\*([^*]+)\*\*\s*(?:[：:｜|—–-]\s*)?(.*)$/u.exec(content);
    const parts=content.split(/\s*(?:[｜|：]|:\s+|\s[—–-]\s)\s*/u);
    const label=bold?.[1]??parts[0],tail=bold?.[2]??parts.slice(1).join(' · ');
    const next=lines.slice(i+1,end).find(l=>l.trim()&&!/^[!\[|]/u.test(l.trim()));
    const cluster=/^([^：:，。]{1,14})[：:]\s*(.{2,160})$/u.exec(bare(content));
    if(sightseeing&&cluster&&/[＋+]/u.test(cluster[2])){
      const names=cluster[2].split(/\s*[＋+、]\s*/u);
      if(names.length>1&&names.every(name=>/^[\p{L}\p{N}・ ]{2,30}$/u.test(name)&&venue.test(name))){
        for(const name of names){
          if(places.length>=80)break;
          const existing=places.find(p=>p.name===name);
          if(existing){existing.area??=cluster[1].trim();continue;}
          places.push({name,area:cluster[1].trim(),category:'attraction'});
        }
        continue;
      }
    }
    const explicit=!!(tail||bold)&&/^(?:\d{1,2}[.)、]|[-+*]\s|#{1,6}\s+\d{1,2}[.)、])/u.test(line)&&!/[。；，,]/u.test(label);
    const p=legacyPlace(label,tail||next||'',lines.slice(i,end).join('\n'),explicit);
    const same=p&&places.find(row=>row.name===p.name&&!row.sourceUrl&&!row.description&&row.category==='attraction');
    if(same){Object.assign(same,p);continue;}
    if(p && (sightseeing || isStay({name:p.name}) && !/^(?:住宿|推荐酒店|酒店|旅[馆館]|温泉酒店|选择酒店|酒店推荐|住宿建议|推荐旅[馆館])$/u.test(p.name)))places.push(p);
  }
  return readReceiptPlaces({places});
}
