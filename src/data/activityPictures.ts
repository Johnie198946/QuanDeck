import type {StudioPlace,TravelPhotoRef,TravelProfile} from './travelStudio';
import type {TripItem} from './tripPlan';
import {visiblePlacePhotos} from './maps/placeMedia';
import {areaKind} from './maps/areaReference';

const retail=/商场|购物|商城|购物中心|商店街|百货|ショッピング|mall|department store/i;
const building=/外观|店外|店铺门口|店面入口|正门|外立面|商场入口|玻璃入口|入口与通道|楼层导览|フロアガイド|外観|facade|main entrance/i;
const browse=/街道|摊位|店铺|服饰|卖场|陈列|日杂|楼层|商铺|书店|文具|购物|商店街|衣料|雑貨|洋服|shopping/i;

const eatery=/^(?:餐饮|餐厅|食堂|咖啡|餐馆|料理|面馆|拉面|喫茶|レストラン|restaurant|cafe|café)/i;
function originalTitle(p:TravelPhotoRef){
  if(!/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/i.test(p.page))return '';
  try{return decodeURIComponent(p.page.split('/').pop()||'').normalize('NFKC').replace(/_/g,' ')}catch{return ''}
}
// Old cached responses can predate the subject checks in the album reader.
// Exclude contradictory file titles before every view, preserving history.
export function reviewedAlbum(profile:TravelProfile,kind:string){
  const reject=eatery.test(kind)?/\b(county|freeway|interstate|water tower|state route|highway)\b|郡境|高速道路|給水塔/i:
    retail.test(kind)?/\bcleaning (on|of|the|at)\b|清掃作業/i:
    /駅|车站|車站|station/i.test(kind)?/旧駅舎|旧站房|代行バス|バス代行|former station building|rail replacement bus/i:undefined;
  if(!reject)return profile;
  const photos=profile.photos.filter(p=>!reject.test(originalTitle(p)));
  return photos.length===profile.photos.length?profile:{...profile,photos};
}
const dish=/拉面|定食|汤面|蛋包饭|蛋糕|三明治|咖喱|意大利面|汉堡|甜品|冰淇淋|会席|ラーメン|うどん|蕎麦|カレー|ramen|noodles|sandwich/i;
const inside=/内景|内观|店内|桌椅|堂食|用餐区|座位|客席|柜台|餐桌|席位|interior/i;
function mealRank(photo:TravelPhotoRef){
  const title=photo.caption+' '+originalTitle(photo);
  return dish.test(title)?3:inside.test(title)?2:/外观|入口|门面|外観/.test(title)?0:1;
}

// The same property may serve three distinct stops in a row. A label such
// as "bathhouse" in its name does not identify a bathing room or a lounge.
function stayPictures(place:StudioPlace,title:string){
  const soak=/泡汤|入浴|温泉浴|日归温泉|泡温泉|泡澡/.test(title);
  const check=/入住|退房|寄存行李|行李寄存|办理寄存/.test(title);
  const rest=/休息|取暖|暖身/.test(title)&&/温泉|浴场|浴場|旅馆|酒店|住宿|旅館|民宿|ホテル|onsen|hotel/i.test(place.kind+place.name);
  if(!soak&&!check&&!rest)return;
  const rank=(p:TravelPhotoRef)=>{
    const c=p.caption||'';
    if(/更衣|脱衣|淋浴|洗い場|シャワー|卫浴|厕所|洗手间|洗面|客房浴室/.test(c))return 0;
    const lounge=/休息(?:区|处|厅|室|空间|所)|休憩|休み処|休み所|ラウンジ|lounge/i.test(c);
    const reception=/前台|前臺|大堂|大厅|接待处|受付|ロビー|フロント|reception|lobby/i.test(c);
    const access=building.test(c)||/入口|门口|玄关|玄関/.test(c);
    if(soak){
      if(access||lounge||/楼梯|通道|走廊|案内|脱鞋|储物|更衣|階段/.test(c))return 0;
      return /浴池|浴槽|湯船|浴室|大浴場|大浴场|露天風呂|露天风吕|露天温泉|内湯|温泉池|open.air bath/i.test(c)?3:0;
    }
    if(rest&&!check)return lounge?3:reception?2:0;
    if(/浴室|浴池|風呂|浴場入口|浴场入口|大浴场|大浴場|餐厅|料理|早餐|晚餐/.test(c))return 0;
    if(reception)return 4;
    if(access)return 3;
    return /入住/.test(title)&&/客房|和室|洋室|guest room/i.test(c)?1:0;
  };
  return place.profile.photos.map(photo=>({photo,score:rank(photo)}))
    .filter(p=>p.score>0).sort((a,b)=>b.score-a.score).map(p=>p.photo);
}

// An arrival and a departure can share a building, but the opposite concourse
// or another carrier's ticket gates would be a misleading wayfinding cue.
export function activityPhotos(place:StudioPlace,title:string){
  if(/^(?:同址)?机动时间$|^换乘缓冲$/u.test(title))return [];
  const pictures=place.profile.photos;
  const terminal=/机场|空港|航站|航空|ターミナル/.test(place.kind+place.name);
  const arrival=terminal&&/入境|抵达|提取行李|下机|到达厅/.test(title);
  const departure=terminal&&/值机|出境|候机|登机|托运行李/.test(title);
  const meal=!arrival&&!departure&&/(?:午餐|晚餐|早午饭|午饭|晚饭|用餐|吃饭|品尝|下午茶|喝咖啡|早餐|早饭)/.test(title);
  if(!arrival&&!departure&&(!meal||/^(?:办理)?(?:入住|退房)/.test(title))){
    const shots=stayPictures(place,title);
    if(shots)return shots;
  }
  const shopping=/购物|逛街|买手信|买伴手礼/.test(title);
  const dining=/餐厅|餐食|餐饮|料理|美食|食堂|午餐|晚餐|用餐|菜单|料理|咖啡|点心|轻食|早餐|朝食|夕食|食事|cafe|café|restaurant|dining|lunch|dinner|breakfast|レストラン|グルメ|カフェ/i;
  const use=/早餐|早饭/.test(title)?/朝食|早餐|早餐厅/:
    /入住|寄存|退房/.test(title)?/大堂|入口|外观|前台|玄关/:
    arrival?/到达|入境|到着|arrival/i:departure?/出发|值机|出発|departure/i:undefined;
  const safe=pictures.filter(p=>{
    const caption=p.caption||'';
    if(meal&&!eatery.test(place.kind)&&!dining.test(caption)&&!dish.test(caption))return false;
    if(shopping&&(dining.test(caption)||/\b(?:coffee|café|cafe|restaurant)\b/i.test(originalTitle(p))))return false;
    if(arrival&&/出发|出発|候机|值机|登机|departure/i.test(caption))return false;
    if(departure&&/入境|提取行李|到着|arrival/i.test(caption))return false;
    if((departure||arrival)&&/检票口|改札|月台|站台|乗り場/.test(caption))return false;
    return true;
  });
  if(meal)return safe.sort((a,b)=>mealRank(b)-mealRank(a));
  if(shopping){
    // A shop inside a mall is not its entrance. Prefer an establishing
    // photograph on arrival and an actual retail floor for the second visit.
    const later=/下午|傍晚|晚上|晚间|继续|第二次/.test(title);
    const ranked=(p:TravelPhotoRef)=>{
      if(building.test(p.caption)||/入口|正门/.test(p.caption))return later?2:4;
      if(browse.test(p.caption)||/\b(?:books|kiosk|store|gifts|souvenir|shop)\b|書店|雑貨/i.test(originalTitle(p)))return later?4:3;
      return 0;
    };
    return safe.sort((a,b)=>ranked(b)-ranked(a));
  }
  if(!use)return safe;
  return safe.sort((a,b)=>Number(use.test(b.caption))-Number(use.test(a.caption)));
}

// A railway photo is evidence of the named service or of the arrival
// station. A different train at the same airport is neither.
function arrivalPictures(place:StudioPlace,item:TripItem){
  const name=item.title.normalize('NFKC');
  const express=/skyliner|スカイライナー/i;
  const keisei=/京成|skyliner|スカイライナー/i.test(name+item.journey?.to);
  const number=name.match(/(?:^|[^A-Z0-9])([0-9]{2,5}[A-Z])\b/i)?.[1];
  const rank=(p:TravelPhotoRef)=>{
    const text=(p.caption+' '+originalTitle(p)).normalize('NFKC');
    if(keisei&&/(?:^|[^a-z])JR(?:[^a-z]|$)|成田エクスプレス|成田特快/i.test(text))return 0;
    if(express.test(name)&&express.test(text)&&!/案内|通道|分岔|乗り場|方向|时刻/.test(text))return 3;
    if(number&&text.match(/\b[0-9]{2,5}[A-Z]\b/gi)?.includes(number))return 3;
    if(/系|列车|列車|动车|車両|特急|[0-9]号站台|新幹線|站台|ホーム|月台|改建前|鉄道車両|train|liner/i.test(text))return 0;
    if(keisei&&!/京成|keisei/i.test(text))return 0;
    return /站房|站牌|站舍|站名|检票口|駅舎|駅名|改札|entrance|駅.*外观|駅.*入口/i.test(text)?2:0;
  };
  return place.profile.photos.map(photo=>({photo,score:rank(photo)}))
    .filter(v=>v.score>0).sort((a,b)=>b.score-a.score).map(v=>v.photo);
}

// Private albums and regional photographs are view-only. Restrict them
// to a visit with the same name, not a meal, transfer or separate pin.
export function linkedVisitCover(place:StudioPlace|undefined,item:TripItem){
  if(!place||item.journey?.mode!=='visit'||item.journey.placeKey!==place.key||
    item.confirmedBooking||item.title!==place.name)return false;
  const pin=item.map?.from;
  if(pin?.personalPin&&(!place.point.personalPin||pin.lat!==place.point.lat||pin.lon!==place.point.lon))return false;
  const album=place.capture?.album;
  return !!album?.photos.length||(!place.profile.photos.length&&areaKind(place.point.kind));
}

// An arrival image describes the exact destination. Do not guess from
// a nearby venue, a transit station, a previous stop or a changed address.
export function tripPhotos(place:StudioPlace|undefined,item:TripItem){
  const j=item.journey;
  if(!place||!j||j.placeKey!==place.key)return [];
  return visiblePlacePhotos(place,journeyPhotos(place,item,j));
}

function journeyPhotos(place:StudioPlace,item:TripItem,j:NonNullable<TripItem['journey']>){
  if(j.mode==='visit')return activityPhotos(place,item.title);
  if(!j.to||j.to===j.from||![place.local,place.name,place.point.label].includes(j.to))return [];
  if(j.mode==='train')return arrivalPictures(place,item);
  if(['bus','car','bike'].includes(j.mode)){
    // Never present a platform, path or another vehicle as this ride.
    return place.profile.photos.filter(p=>building.test(p.caption)&&
      !/车厢|列车|車両|巴士|站台|月台|车内|公交车|人行横道|地下道|步行入口|改建前|旧駅舎|train|coach|bus\b/i.test(p.caption));
  }
  if(j.mode!=='walk')return [];
  const street=/商店街|步行街|商圈|街区/.test(place.kind);
  const path=/台阶|步道|人行|入口|入场口|玄关|進入口|入り口|石段|階段|entrance|trailhead|stair/i;
  return place.profile.photos.filter(p=>(building.test(p.caption)||path.test(p.caption))&&
    !/客房|店内|浴室|菜单|餐厅|售票|出发厅|到达厅|改札|检票口|ホーム|站台|月台|柜台|改建前/.test(p.caption)&&
    (!retail.test(place.kind)||building.test(p.caption)||street&&path.test(p.caption)))
    .sort((a,b)=>Number(/人行横道|步行入口|横断歩道/.test(b.caption))-Number(/人行横道|步行入口|横断歩道/.test(a.caption)));
}
export function venueOrder(p:StudioPlace){
  if(!retail.test(p.kind))return p.profile.photos;
  const ranked=activityPhotos(p,'购物');
  return [...ranked,...p.profile.photos.filter(f=>!ranked.includes(f))];
}
