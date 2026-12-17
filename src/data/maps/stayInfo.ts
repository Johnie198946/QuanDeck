import type {ReceiptPlace,ReceiptPlaces} from './receiptPlaces';
import type {GoogleNotePoint,GoogleNoteRoute} from '../noteMap';

export type StayPhoto = {url:string;kind:'room'|'bath'|'meal'|'property';caption?:string;sourceUrl?:string};
export interface StayInfo {
  room?:string;
  spring?:'natural'|'none'|'unknown';
  bath?:string;
  roomBath?:string;
  meals?:string;
  access?:string;
  amenities?:string[];
  price?:string;
  checkedAt?:string;
  bookingUrl?:string;
  photos?:StayPhoto[];
}

export const stayTopic=/酒店|宾馆|賓館|民宿|旅[館馆]|客[棧栈]|客房|房型|住宿|[溫温]泉|住哪|住在|入住|[訂订]房|[查找看]房[间間]|房[间間]情[况況]|住店|旅宿|青旅|和洋室|ホテル|リゾート|\b(?:hotels?|ryokans?|inns?|resorts?|accommodation|lodging|guesthouses?)\b/iu;
export const stayAdvice='本轮如在推荐、比较或扩大住宿选择，默认提供 3–5 家不同旅馆。沿用已知入住及退房日、人数、预算和交通偏好。先比较客房设计、窗景、温泉和餐食，再说取舍。符合硬性条件的不足 3 家，说明缺口并把需放宽条件的备选单列，不能虚构、重复凑数或擅自改条件。指定数量或只问一家、问路、核实单项时遵循用户本轮范围。区分公共浴场与客房浴池、天然温泉与普通热水，尽量给出实拍和可核对的地址、设施及官网来源。';

export function stayTaskAdvice(request:string) {
  return stayTopic.test(request) && /找|推荐|选择|挑选|比较|比价|筛选|看看|有哪些|哪家|住哪|住在|哪里住|recommend|compare|find|where to stay/iu.test(request)
    ? stayAdvice : '';
}

export const stayContract=[
  stayAdvice,
  '请把本轮推荐放入一张 places 卡。发送前按旅馆名称与地址复核数量和卡片是否一致，补齐能核实的遗漏。',
  '每家填 name（官网名称）、address（完整地址）、sourceUrl（对应旅馆的公开资料页），尽量给官网地图或对应地点核对过的 lat、lon 或 placeId，不能用城市或车站坐标。每个地点对象内增加 stay 字段，例如 {"room":"房型、面积、床型、装修与窗景","spring":"unknown","bath":"公共浴池类型与水源","roomBath":"房内浴池适用房型与水源，不确定写明待核实","meals":"具体方案所含早晚餐、地点及另付项","access":"交通、步行或接送","amenities":["桑拿、停车、无障碍、洗衣等已核实设施，注明费用"],"price":"币种、人数、房型、计价单位及含税口径","checkedAt":"YYYY-MM-DD","bookingUrl":"该旅馆官网查房链接","photos":[{"url":"同一家旅馆实景图的 HTTPS 直链","kind":"room","caption":"对应房型及景观","sourceUrl":"图片出处"}]}。',
  '照片优先客房，尽量补充温泉、餐食、外观，kind 分别用 room/bath/meal/property。只用可公开引用的真实照片，保留出处，不使用其他旅馆或生成图。spring 仅在有明确来源时标 natural（天然温泉）或 none（明确非温泉），其余 unknown。大浴场、露天浴池、房内浴池都不能单独证明天然温泉。不要把某房型私汤或特定套餐含餐推广到全店。未查到的字段留空，客房报价写查验日期，不当作已预订。'
].join('\n');

const short=(value:unknown,max=300)=>typeof value==='string' && value.trim().length<=max ? value.trim() || undefined : undefined;
function secureURL(value:unknown){
  const text=short(value,2400);
  if(!text)return;
  try{
    const url=new URL(text);
    if(url.protocol!=='https:' || url.username || url.password || [...url.searchParams.keys()].some(key=>/^(?:key|api[-_]?key|access_token|token|signature|x-amz-signature)$/i.test(key)))return;
    return url.href;
  }catch{return;}
}
export function readStay(value:unknown):StayInfo|undefined {
  if(!value || typeof value!=='object' || Array.isArray(value))return;
  const raw=value as Record<string,unknown>;
  const stay:StayInfo={};
  for(const key of ['room','bath','roomBath','meals','access','price'] as const){
    const text=short(raw[key]);
    if(text)stay[key]=text;
  }
  if(raw.spring==='natural'||raw.spring==='unknown'||raw.spring==='none')stay.spring=raw.spring;
  const date=short(raw.checkedAt,10);
  if(date && /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date)stay.checkedAt=date;
  const booking=secureURL(raw.bookingUrl);
  if(booking)stay.bookingUrl=booking;
  if(Array.isArray(raw.amenities)){
    const items=[...new Set(raw.amenities.map(item=>short(item,60)).filter((v):v is string=>!!v))].slice(0,12);
    if(items.length)stay.amenities=items;
  }
  if(Array.isArray(raw.photos)){
    const seen=new Set<string>(),photos:StayPhoto[]=[];
    for(const image of raw.photos){
      const url=secureURL(image?.url);
      if(!url || seen.has(url))continue;
      seen.add(url);
      const kind=['room','bath','meal'].includes(image.kind)?image.kind:'property';
      const caption=short(image.caption,120),sourceUrl=secureURL(image.sourceUrl);
      photos.push({url,kind,...(caption&&{caption}),...(sourceUrl&&{sourceUrl})});
      if(photos.length===12)break;
    }
    if(photos.length)stay.photos=photos.sort((a,b)=>Number(b.kind==='room')-Number(a.kind==='room'));
  }
  return Object.keys(stay).length?stay:undefined;
}

const nonLodging=/(?:车站|駅|站|机场|公园|博物馆|交通|餐厅|餐馆|咖啡|码头|神社|景区|商场|巴士|温泉街|温泉乡|公交|车站口|地铁口|station|airport|museum|restaurant|café|cafe|park)$/iu;
const accommodation=/(?:旅[馆館]|酒店|客[棧栈]|宾馆|賓館|民宿|旅宿|客房|度假村|青旅|酒店式公寓|ホテル|リゾート|温泉宿|\b(?:hotels?|ryokans?|inns?|resorts?|lodging|guesthouses?|hostels?)\b)/iu;
export function isStay(place:ReceiptPlace) {
  if(place.stay)return true;
  if(nonLodging.test(place.name))return false;
  if(place.category)return place.category==='hotel';
  return accommodation.test(place.name) ||
    /(?:旅[馆館]|酒店|民宿|和洋室|客房|房型|入住|hotel|ryokan)/iu.test(place.description||'');
}
export function isStayList(card:ReceiptPlaces) {
  if(!card.places.length)return false;
  if(card.places.every(isStay))return true;
  return !!card.title && /住宿|旅[馆館]|酒店|民宿|\b(?:hotels?|ryokans?|stays?)\b/iu.test(card.title) &&
    !/路线|交通|景点|沿途|周边餐|周边游/.test(card.title) && !card.places.some(place=>nonLodging.test(place.name));
}
export function stayPhotos(place:ReceiptPlace) {
  const photos=[...place.stay?.photos??[]];
  if(place.photoUrl && !photos.some(p=>p.url===place.photoUrl))photos.push({kind:'property',url:place.photoUrl,sourceUrl:place.sourceUrl});
  return photos;
}
export function stayMap(points:GoogleNotePoint[]):GoogleNoteRoute {
  const stops=points.map(p=>({...p,kind:'hotel'}));
  return {from:stops[0],stops,legs:[],mode:'walking',showSequence:true};
}
