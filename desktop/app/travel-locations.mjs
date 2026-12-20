// Public names only. Never upload a note, the author's address, map-provider
// coordinates, a user query, or free-form activity text to the geocoder.
import {directoryStops} from './travel-directory.mjs';
import {setTimeout as delay} from 'node:timers/promises';
const normalize=s=>String(s||'').normalize('NFKC').toLowerCase()
  .replace(/[\s･・,._-]/g,'').replace(/三(?=橋|兄)/g,'3').replace(/橋\(兄\)/g,'兄');
const station=s=>normalize(s).replace(/^(?:jr|鉄道)/,'').replace(/(?:車站|车站|駅|站|station)$/,'');
export const publicName=s=>typeof s==='string'&&s.length>=2&&s.length<=64&&!/[\n@#?&:{}<>/\\]|(?:\d[- ]?){7}|^家$|住处|酒店附近|附近住宿|我的|住所|自宅|未定|待定|预留|候选|待确认|待查|未知|自选|未选择|自行选择|TBD|address|my home/i.test(s);
const prefecture=description=>String(description??'').match(/(?:東京都|北海道|京都府|大阪府|[\p{Script=Han}]{2,3}県)/u)?.[0];
const stationKind=/(?:车站|火车站|铁路车站|駅|鉄道駅|railway station|train station)$/i;
const regionKey=s=>normalize(s).replace(/岛/g,'島').replace(/县/g,'県').replace(/东/g,'東').replace(/见/g,'見').replace(/宫/g,'宮').replace(/鱼/g,'魚').replace(/泽/g,'沢');
// A bath, a car park and a bath of the same name in the same
// prefecture can all have identical labels. The city is a public
// administrative name from the place's region field, never a street address.
export const publicCity=area=>{
  const part=regionKey(String(area||'').split(/\s|[、,·]/)[0]).replace(/^日本/,'');
  return part.match(/^(?:東京都|北海道|京都府|大阪府|[\p{Script=Han}]{1,3}県)?([\p{Script=Han}ヶ]{1,7}市)$/u)?.[1];
};
export const bathType=kind=>/日归温泉|日帰り温泉|日间温泉|日帰り入浴|公共浴场|公共浴場|銭湯|泡汤|温浴设施|温泉浴场|温泉浴場|public bath/i.test(kind||'');
const publicStation=/^(?:JR[・ ]?)?[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー・ヶ]{1,24}駅$/u;
// The first day can arrive in the user's language before it has a source
// list. Accept only a bare station on a rail leg, never a free-form term.
// Validate both sides of normalization so an accidental place match cannot
// substitute an address for the short station name.
function draftStation(label,japanStation,places){
  if(!publicName(label)||/酒店|旅馆|旅館|公司|商场|醫院|医院|小区|学校|大厦|住所|住家|我家|家里|家附近|附近|集合|周边|接驳|民宿|员工|临时|指定|待选|住址|联系人|办公|宿舍|网站|快递|加油|巴士|汽车|公交|地铁|地下鉄|公车|客运|车库|停车|停留|候车|[东南西北]口|入口|地址|自宅|勤務先|乗換|ホテル|バス/u.test(label))return false;
  if(!publicStation.test(label)&&!/^(?:JR[・ ]?)?[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー・ヶ]{1,16}站$/u.test(label))return false;
  const native=japanStation(label,places)+'駅';
  return publicName(native)&&publicStation.test(native)&&native===japanStation(label,[])+'駅';
}
const airportName=/(?:空港|机场|機場)(?:第?[一二三四五六七八九十\d０-９]*[A-Z]?(?:ターミナル|航站楼|航站樓))?$/i;
const terminalName=s=>normalize(s).replace(/(?:机场|機場)/g,'空港')
  .replace(/(?:旅客)?(?:ターミナル|航站楼|航站樓)/g,'ターミナル').replace(/第(?=\d)/g,'');
const terminalKey=s=>terminalName(s).match(/^(.{1,28}空港)(\d{1,2}[a-z]?)ターミナル$/)?.[0];
// Only try tightly formed, public Japanese station exits and hotel brands.
// Keep the two halves intact. "Station;West exit" is distinct from the station.
const exitParts=name=>String(name).normalize('NFKC').match(/^([\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ーヶ]{1,16}駅)\s*([\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]{1,10}口)$/u);
const innName=name=>normalize(name).replace(/^([\p{Script=Han}\p{Script=Katakana}ー]{1,16})inn(?=[\p{Script=Han}\p{Script=Katakana}ー]{2,20}$)/u,'$1イン');
// Onsen names often include the whole resort before the actual inn. Only
// search the second name when the issuer identifies a specific accommodation.
const lodgingStem=(name,kind)=>/酒店|住宿|旅馆|温泉旅館|旅館|hotel|ryokan|inn/i.test(kind||'')?
  String(name).normalize('NFKC').match(/^[\p{Script=Han}\p{Script=Katakana}ー・]{1,14}温泉(?:郷)?[\s・　]*(?:の)?([\p{Script=Han}\p{Script=Katakana}ーぁ-ん]{3,22})$/u)?.[1]:'';
const hotelBranch=s=>normalize(s).match(/^(.{1,25}(?:ホテル|旅館|hotel))[〈《「(【]([^〉》」)】]{2,24})[〉》」)】]/);
const viewpoint=/(?:ビュー(?:ポイント|スポット)|撮影スポット|展望台|撮影地点|観景台|观景点|拍摄点|摄影点|viewpoint)(?:\s*[-(]?\s*[A-H](?:地点|点|機位|机位|ポイント)?\)?)?$/i;
const trailEntry=/(?:ビューポイント|遊歩道|登山道|歩道|步道|观景点)(?:入口|入り口|登り口|起点)$/i;
// Alphabetic trail markers are not interchangeable. A search for the
// whole overlook frequently returns a precise but different platform.
const marker=label=>{
  const v=String(label||'').normalize('NFKC').toUpperCase();
  const found=v.match(/(?:^|[^A-Z])([A-H])\s*(?:ポイント|地点|机位|点位|点|展望台|观景(?:点|台)|拍摄点)/)||
    v.match(/(?:ビュー(?:ポイント|スポット)|展望台|观景台|观景点|摄影点|拍摄点|机位|VIEWPOINT)\s*[-(]?\s*([A-H])(?![A-Z])/);
  return found?.[1];
};
// A camera platform, the subject itself and a similarly named bridge
// elsewhere on the same railway are three different map features.
function subjectNumber(name){
  const s=String(name||'').normalize('NFKC');
  const n=s.match(/第\s*(\d{1,2}|[一二三四五六七八九十])(?=[^\d]{0,18}(?:橋|桥|隧道|トンネル|滝|瀑布))/)?.[1];
  return !n?0:Number(n)||'〇一二三四五六七八九十'.indexOf(n);
}
const fitsView=(q,matched)=>(!q.view||q.view===marker(matched))&&
  (!subjectNumber(q.name)||subjectNumber(q.name)===subjectNumber(matched));
const cache=new Map();
let serial=Promise.resolve();
let last=0;
async function photon(term,rail,signal){
  const url=new URL('https://photon.komoot.io/api/');
  url.search=new URLSearchParams({q:term,lang:'default',limit:'8'});
  if(rail)for(const tag of ['railway:station','railway:halt'])url.searchParams.append('osm_tag',tag);
  const cached=cache.get(url.href);
  if(cached&&Date.now()-cached.time<900000)return cached.data;
  const task=serial.then(async()=>{
    signal.throwIfAborted();
    const remaining=1040+last-Date.now();
    if(remaining>0)await delay(remaining,undefined,{signal});
    last=Date.now();
    const res=await fetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(4800)]),
      headers:{'User-Agent':'QuanDeck (https://github.com/Johnie198946/QuanDeck)'}});
    if(!res.ok){await res.body?.cancel();if(res.status===429)last+=60000;return []}
    const chunks=[];let n=0;
    for await(const chunk of res.body){n+=chunk.length;if(n>120000)throw Error('地点数据过大');chunks.push(chunk)}
    const rows=JSON.parse(Buffer.concat(chunks).toString('utf8'))?.features;
    const data=Array.isArray(rows)?rows.slice(0,8):[];
    if(cache.size>=160)cache.delete(cache.keys().next().value);
    cache.set(url.href,{data,time:Date.now()});
    return data;
  });
  serial=task.catch(()=>{});
  return task;
}

function shopType(kind){
  if(/商场|商場|百货|百貨|デパート|department store/i.test(kind))return 'department_store';
  if(/咖啡|カフェ|喫茶|café|cafe/i.test(kind))return 'cafe';
}
// Some geocoders return just one namesake hundreds of kilometres away.
// For restaurants an exact spelling is insufficient. Match the local
// government area from the card and require an appropriate business type.
const diningKind=kind=>/餐饮|餐厅|餐馆|饮食|午餐|晚餐|早餐|食堂|料理|饮品|饮料店|レストラン|飲食店|restaurant|eatery/i.test(kind||'');
function localMatch(p,key,kind,area){
  const state=prefecture(regionKey(p.state)),reported=prefecture(area);
  if(state&&reported&&state!==reported&&!area.includes(state))return false;
  if(!diningKind(kind)||/住宿|温泉|车站|酒店|旅馆|旅館|商场|商店街|市场|市场街|旅舍|旅店|ホテル/.test(kind))return true;
  if(!['restaurant','fast_food','cafe','food_court','pub','bar','bakery','ice_cream','confectionery'].includes(p.osm_value))return false;
  if(normalize(p.name)!==key)return false;
  if(!area)return false;
  return [p.city,p.county,p.district,p.locality,p.suburb].some(v=>v&&normalize(v).length>=2&&area.includes(regionKey(v)))||
    !/[市町村区]/.test(area)&&!!state&&area.includes(state);
}
export function selectPublicPoint(features,{name,area,japan,rail=false,kind,view}){
  const shop=japan&&!rail&&shopType(kind);
  const bath=japan&&!rail&&bathType(kind);
  const city=japan&&!rail&&publicCity(area);
  const key=rail?station(name):normalize(name),region=regionKey(area);
  const terminal=!rail&&terminalKey(name),branch=!rail&&hotelBranch(name);
  const exit=japan&&!rail&&!/旅馆|旅館|酒店|住宿|ホテル|hotel|inn/i.test(kind)&&exitParts(name);
  const inn=japan&&!rail&&innName(name)!==key;
  const lodging=japan&&!rail&&lodgingStem(name,kind);
  const spot=viewpoint.test(name),entry=trailEntry.test(name);
  const short=spot?normalize(name.replace(viewpoint,'').replace(/^第[一二三四五六七八九十0-9]+/,'').replace(/橋梁$/,'')):'';
  const candidates=[];
  for(const row of features){
    const p=row?.properties,xy=row?.geometry?.coordinates;
    if(!p?.name||!Array.isArray(xy)||xy.length!==2||!xy.every(Number.isFinite)||Math.abs(xy[0])>180||Math.abs(xy[1])>85||(!xy[0]&&!xy[1]))continue;
    if(japan&&p.countrycode?.toUpperCase()!=='JP')continue;
    if(rail&&!['station','halt'].includes(p.osm_value))continue;
    if(!rail&&/^(?:parking|parking_entrance|parking_space)$/.test(p.osm_value)&&!/停車場|停车场|駐車場|parking/i.test(name+' '+kind))continue;
    if(japan&&!rail&&!localMatch(p,key,kind,region))continue;
    if(city&&p.city&&/市$/.test(p.city)&&city!==regionKey(p.city))continue;
    if(bath){
      if(!['public_bath','hot_spring','bathhouse','spa','thermal_bath'].includes(p.osm_value))continue;
      if(city&&regionKey(p.city)!==city)continue;
      if(p.state&&prefecture(region)&&!region.includes(regionKey(p.state)))continue;
      if(!p.name.split(/[;；]/).some(label=>normalize(label)===key))continue;
    }
    if(shop&&(p.osm_value!==shop||normalize(p.name)!==key))continue;
    if(terminal){
      const facility=terminalKey(p.name)||(/空港$/.test(p.locality)&&/^第?\d{1,2}(?:旅客)?ターミナル$/.test(normalize(p.name))&&terminalKey(p.locality+p.name));
      if(p.osm_value!=='terminal'||facility!==terminal)continue;
    }
    if(exit&&(!['footway','entrance','subway_entrance','pedestrian'].includes(p.osm_value)||
       normalize(p.name).replace(/[;；]/g,'')!==key))continue;
    if(inn&&(!['hotel','guest_house','hostel','ryokan'].includes(p.osm_value)||innName(p.name)!==innName(name)))continue;
    if(branch&&(!['hotel','guest_house','hostel','ryokan'].includes(p.osm_value)||
        ![key,branch[1]+branch[2],branch[0]].includes(normalize(p.name))))continue;
    if(!rail&&airportName.test(name)&&!['airport','aerodrome','terminal'].includes(p.osm_value))continue;
    const label=rail?station(p.name):normalize(p.name);
    const same=[p.state,p.city,p.county,p.district].some(v=>v&&normalize(v).length>=2&&region.includes(normalize(v)));
    if((inn||shop||lodging)&&area&&!same)continue;
    if(lodging){
      // A shared bath/inn can be tagged by its bath building. Require the
      // complete compound name and both administrative divisions, never a
      // generic bath name or a nearby branch with only the same suffix.
      const bath=p.osm_value==='public_bath'&&label===key&&/温泉/.test(kind)&&p.city&&p.state&&
        region.includes(regionKey(p.city))&&region.includes(regionKey(p.state));
      if(!bath&&!['hotel','guest_house','hostel','ryokan','resort'].includes(p.osm_value))continue;
      if(p.city&&p.state&&prefecture(region)&&!region.includes(regionKey(p.state)))continue;
      if(![key,normalize(lodging)].includes(label))continue;
      if(label!==key&&(!p.city||!region.includes(regionKey(p.city))))continue;
    }
    if(shop&&p.state&&prefecture(region)&&!region.includes(regionKey(p.state)))continue;
    const match=label===key||terminal||branch||exit||inn||lodging||bath?4:!rail&&key.length>=4&&label.includes(key)?3:
      !rail&&same&&label.length>=5&&key.endsWith(label)?2:
      spot&&same&&p.osm_value==='viewpoint'&&(short.length>=3&&label.includes(short)||
        short.length>=2&&normalize(p.name.replace(viewpoint,''))===normalize(name.replace(viewpoint,'')))?1:0;
    if(!match)continue;
    if(entry&&(!same||label!==key||!['entrance','trailhead','path','guidepost'].includes(p.osm_value)))continue;
    if(spot&&(p.osm_value!=='viewpoint'||!fitsView({name,view:view||marker(name)},p.name)))continue;
    if(p.osm_type&&!['N','W','R'].includes(p.osm_type))continue;
    if(!Number.isSafeInteger(+p.osm_id)||+p.osm_id<1)continue;
    const type=({N:'node',W:'way',R:'relation'})[p.osm_type];
    if(!type)continue;
    const state=japan&&rail?prefecture(p.state):undefined;
    candidates.push({score:match*3+(same?2:0),xy,...(state&&{region:state}),reference:'https://www.openstreetmap.org/'+type+'/'+p.osm_id,matched:p.name});
  }
  candidates.sort((a,b)=>b.score-a.score);
  const best=candidates[0];
  if(!best)return;
  // Several entrances to the same station are fine. Distant namesakes are not.
  if(candidates.some(q=>q.score===best.score&&Math.hypot(q.xy[0]-best.xy[0],q.xy[1]-best.xy[1])>(rail ? .004 : .012)))return;
  const {score,...point}=best;
  return point;
}


// Some Japanese branches are indexed by chain name alone. Only derive
// alternate searches from the public name itself. The address and area
// stay local and can veto (but never supply) a search word.
const nearby=(a,b)=>Math.hypot((a[0]-b[0])*Math.cos(b[1]*Math.PI/180),a[1]-b[1])*111320;
// A Japanese bus terminal can use the first part of the city's name.
// Only associate that shorter operator label with an actual bus station
// in the same city, corroborated by the named railway station nearby.
const busName=/^([\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ヶー]{2,18}?)バスターミナル$/u;
const namedBusStop=/^([\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ヶー]{2,18})バス停$/u;
// Pin only a public stop of the same name in the same city. Nearby directional
// platforms share one area marker, never a promise of a specific boarding bay.
export function busArea(features,name,city){
  const label=namedBusStop.exec(name)?.[1];
  if(!city||!label)return;
  const candidates=features.flatMap(r=>{
    const p=r?.properties,xy=r?.geometry?.coordinates;
    if(p?.osm_key!=='highway'||p.osm_value!=='bus_stop'||p.osm_type!=='N'||!Number.isSafeInteger(p.osm_id)||p.osm_id<=0||
       p.countrycode?.toUpperCase()!=='JP'||regionKey(p.city)!==city||normalize(p.name)!==normalize(label)||
       !Array.isArray(xy)||xy.length!==2||!xy.every(Number.isFinite)||xy[0]<122||xy[0]>154||xy[1]<20||xy[1]>46)return [];
    return [{xy,matched:p.name,reference:'https://www.openstreetmap.org/node/'+p.osm_id,region:city,busArea:true}];
  });
  if(!candidates.length||candidates.some(a=>candidates.some(b=>nearby(a.xy,b.xy)>280)))return;
  const score=p=>candidates.reduce((sum,b)=>sum+nearby(p.xy,b.xy),0);
  return candidates.sort((a,b)=>score(a)-score(b)||a.reference.localeCompare(b.reference))[0];
}
function matchBus(features,q,anchors){
  const city=busName.exec(q.name)?.[1];
  if(!city)return;
  const hits=features.filter(({properties:p})=>{
    if(p?.osm_value!=='bus_station')return false;
    if(normalize(p.name)===normalize(q.name))return true;
    const part=busName.exec(p.name)?.[1];
    return part&&city.startsWith(part)&&p.city===city+'市';
  });
  const matches=[];
  for(const row of hits){
    const hit=selectPublicPoint([row],{...q,name:row.properties.name,area:row.properties.city});
    if(!hit)continue;
    const stations=anchors.filter(p=>p.reference&&p.xy&&p.name===city.replace(/駅前$/,'')+'駅');
    if(stations.length!==1||nearby(stations[0].xy,hit.xy)>500)continue;
    matches.push(hit);
  }
  if(matches.length===1)return matches[0];
}
function localStore(q){
  if(!q.japan||!q.id||q.rail||!q.kind||!q.area)return;
  const name=q.name.normalize('NFKC').trim();
  const area=regionKey(q.area);
  const visitor=name.match(/^([\p{Script=Han}ヶ]{2,10}(?:町|村|市|区))?(?:観光|旅游|観光交流|観光案内)(?:会館|館|舘|センター|案内所|所)[\s・]*([ぁ-んァ-ヶー]{4,22})$/u);
  if(visitor&&(!visitor[1]||area.includes(visitor[1]))){
    return {category:'visitor',district:visitor[1],query:visitor[2]};
  }
  if((shopType(q.kind)==='department_store'||/购物|購物|商店|购物中心/.test(q.kind))&&/^[\p{Script=Han}\p{Script=Katakana}ー]{4,18}$/u.test(name)){
    // A district can precede a brand on its official sign and follow it
    // on the map. The district must also appear in the local address.
    for(let i=Math.min(8,name.length-2);i>=2;i--){
      const district=name.slice(0,i);
      if(!/^(?:\d|[一二三四五六七八九十]+丁目)/.test(area.split(district)[1]||''))continue;
      return {category:'department_store',district,query:name.slice(i)+district+'店'};
    }
  }
  if(/旅馆|旅館|酒店|住宿|ホテル|hotel|inn/i.test(q.kind)){
    const m=name.match(/^([\p{Script=Han}\p{Script=Katakana}ー]{2,12}(?:INN|ホテル|イン))\s*([\p{Script=Han}\p{Script=Katakana}ー]{1,12}駅)\s*([\p{Script=Han}\p{Script=Katakana}ー]{2,12}?)([東西南北]?口)$/iu);
    if(m)return {category:'hotel',brand:m[1],station:m[2],branch:m[3]+m[4],query:m[1]+' '+m[3]};
  }
  if(shopType(q.kind)==='cafe'){
    const m=name.match(/^([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{2,18}店)\s+([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{4,24}店)$/u);
    if(!m)return;
    for(let i=Math.min(8,m[2].length-2);i>=2;i--){
      const city=m[2].slice(0,i);
      if(area.includes(city+'市'))return {category:'cafe',brand:m[1],branch:m[2],query:m[1]+' '+city};
    }
  }
}

function storeCandidate(feature,q,rule,points){
  const p=feature?.properties;
  if(!p?.name)return;
  const area=regionKey(q.area);
  if(rule.category==='visitor'){
    if(normalize(p.name)!==normalize(rule.query)||!['office','information','tourism','community_centre','visitor_centre'].includes(p.osm_value))return;
    if(!p.state||!p.city||!area.includes(regionKey(p.city))||!area.includes(regionKey(p.state)))return;
    if(rule.district&&regionKey(rule.district)!==regionKey(p.city))return;
    return selectPublicPoint([feature],{name:p.name,japan:true,area:q.area});
  }
  if(p.osm_value!==rule.category)return;
  const districts=[p.state,p.city,p.district].filter(n=>n&&/(?:県|都|市|区|府|道)$/.test(n)).map(regionKey);
  if(!districts.length||!districts.every(v=>area.includes(v))||
     !districts.some(v=>/[市区]$/.test(v)))return;
  const key=normalize(p.name);
  if(rule.category==='department_store'){
    if(key!==normalize(rule.query)||!normalize(p.locality).startsWith(rule.district))return;
  }else if(key!==normalize(rule.brand))return;
  const point=selectPublicPoint([feature],{name:p.name,japan:true,area:q.area});
  if(!point)return;
  if(rule.station){
    const origin=points.find(a=>a.name===rule.station&&a.reference);
    const meters=origin?.xy&&nearby(origin.xy,point.xy);
    if(!Number.isFinite(meters)||meters>1200)return;
  }
  return point;
}

async function confirmStores(jobs,points,read,signal){
  const ids=new Map();
  for(const {options} of jobs)for(const p of options){
    const id=p.reference.match(/\/(node|way|relation)\/(\d+)$/);
    if(id)ids.set(id[1]+'/'+id[2],id[1]+'('+id[2]+');');
  }
  if(!ids.size||ids.size>12||signal.aborted||!read)return;
  // Only bounded numeric OSM ids leave the client. A brand-only label,
  // nearest result or stale record is never enough to identify a branch.
  const query='[out:json][timeout:4][maxsize:8388608];('+[...ids.values()].sort().join('')+');out tags 12;';
  let rows;
  for(const host of ['overpass-api.de','overpass.private.coffee']){
    if(signal.aborted)return;
    const url=new URL('https://'+host+'/api/interpreter');
    url.searchParams.set('data',query);
    try{
      const data=await read(url.href,AbortSignal.any([signal,AbortSignal.timeout(4100)]));
      if(!data?.remark&&Array.isArray(data?.elements)){
        rows=data.elements;
        break;
      }
    }catch{ /* Keep the itinerary on service failure. */ }
  }
  if(!rows||signal.aborted||rows.length!==ids.size||
    new Set(rows.map(v=>v?.type+'/'+v?.id)).size!==ids.size||
    !rows.every(v=>ids.has(v?.type+'/'+v?.id)))return;
  for(const {q,rule,options} of jobs){
    const matches=options.filter(p=>{
      const record=rows.find(r=>p.reference.endsWith('/'+r.type+'/'+r.id));
      const tags=record?.tags;
      if(!tags||tags.disused==='yes'||tags.abandoned==='yes'||tags.end_date)return false;
      if((rule.category==='hotel'?tags.tourism:tags.amenity)!==rule.category)return false;
      if(![tags.name,tags.brand,tags['name:ja']].some(v=>normalize(v)===normalize(rule.brand)))return false;
      return normalize(tags.branch)===normalize(rule.branch)||!!rule.station&&normalize(tags.branch)===normalize(rule.station+rule.branch);
    });
    if(matches.length===1)points.push({...matches[0],name:q.name,id:q.id,labels:q.labels,matched:matches[0].matched+' '+rule.branch});
  }
}

// An arrival station, a terminal and a nearby hotel are distinct destinations.
// The fallback only uses a rounded public landmark with a fixed building tag.
// No user text, address, travel date or model-supplied coordinates leave here.
function nearbyAnchor(q,events,points){
  const terminal=terminalKey(q.name);
  if(terminal)return points.find(p=>/駅$/.test(p.name)&&terminalKey(station(p.name))===terminal);
  if(!hotelBranch(q.name))return;
  for(const e of events){
    if(e[2]!=='walk'||!e[8])continue;
    const other=q.labels.includes(e[4])?e[5]:q.labels.includes(e[5])?e[4]:'';
    if(!/(?:駅|神社|寺|公園|博物館|美術館|城|駅前広場)$/.test(other))continue;
    const p=points.find(v=>v.labels.includes(other));
    if(p)return p;
  }
}
function chooseBuilding(q,anchor,rows){
  const terminal=terminalKey(q.name),branch=hotelBranch(q.name);
  const hits=[];
  for(const row of rows){
    if(!['node','way','relation'].includes(row?.type)||!Number.isSafeInteger(row.id)||row.id<=0)continue;
    const t=row.tags,c=row.type==='node'?row:row.center;
    if(!t||!Number.isFinite(c?.lon)||!Number.isFinite(c.lat)||t.disused==='yes'||t.abandoned==='yes')continue;
    const meters=Math.hypot((c.lon-anchor.xy[0])*Math.cos(c.lat*Math.PI/180),c.lat-anchor.xy[1])*111320;
    if(Math.abs(c.lat)>85||Math.abs(c.lon)>180||meters>(terminal?900:1200))continue;
    if(terminal){
      if(t.aeroway!=='terminal'||![t.full_name,t.name,t['name:ja']].some(s=>terminalKey(s)===terminal))continue;
    }else{
      if(!branch||t.tourism!=='hotel'||!t.branch||normalize(t.branch)!==branch[2]||
         ![t.name,t.brand,t['name:ja']].some(s=>normalize(s)===branch[1]))continue;
    }
    hits.push({name:q.name,id:q.id,labels:q.labels,xy:[c.lon,c.lat],
      matched:terminal?q.name:branch[1]+' '+branch[2],reference:'https://www.openstreetmap.org/'+row.type+'/'+row.id});
  }
  // Never let row order resolve a conflict between same-name branches.
  if(hits.length===1)return hits[0];
}
async function addBuildings(work,events,points,signal,read){
  const jobs=[],clauses=new Set();
  for(const q of work){
    if(q.rail||points.some(p=>p.name===q.name))continue;
    const anchor=nearbyAnchor(q,events,points);
    if(!anchor||!/^https:\/\/(?:www\.openstreetmap\.org\/(?:node|way|relation)\/\d+$|(?:[a-z]{2}\.wikipedia|www\.wikidata)\.org\/wiki\/)/.test(anchor.reference))continue;
    const [x,y]=anchor.xy||[];
    if(!Number.isFinite(x)||!Number.isFinite(y)||x<122||x>154||y<24||y>46)continue;
    const tag=terminalKey(q.name)?'[aeroway=terminal]':'[tourism=hotel][branch]';
    clauses.add('nwr'+tag+'(around:2000,'+y.toFixed(2)+','+x.toFixed(2)+');');
    jobs.push({q,anchor});
    if(jobs.length>=4)break;
  }
  if(!jobs.length||signal.aborted)return;
  let data;
  const bounded=AbortSignal.any([signal,AbortSignal.timeout(6500)]);
  for(const host of ['overpass.private.coffee','overpass-api.de']){
    if(bounded.aborted)return;
    const url=new URL('https://'+host+'/api/interpreter');
    url.searchParams.set('data','[out:json][timeout:4][maxsize:8388608];('+[...clauses].sort().join('')+');out center 96;');
    try{
      const result=await read(url.href,AbortSignal.any([bounded,AbortSignal.timeout(3600)]));
      if(Array.isArray(result?.elements)&&!result.remark){data=result;break}
    }catch{ /* An unavailable mirror can also return an HTML error with HTTP 200. */ }
  }
  if(signal.aborted||!data||data.elements.length>=96)return;
  for(const {q,anchor} of jobs){
    const p=chooseBuilding(q,anchor,data.elements);
    if(p)points.push(p);
  }
}

export async function publicStops(shape,media,japan,japanStation,signal,lookup=photon,readData,previous=[],readDirectory){
  const queue=new Map(),points=[];
  const areas=[shape.area,...shape.profiles.map(p=>p.address)].join(' ');
  const add=(label,rail,id,area,kind)=>{
    if(!publicName(label))return;
    const name=rail&&japan?japanStation(label,shape.places)+'駅':label;
    if(!publicName(name))return;
    const key=(rail?'rail:':'poi:')+(rail?station(name):normalize(name));
    const old=queue.get(key);
    if(old){if(!old.labels.includes(label))old.labels.push(label);return}
    queue.set(key,{id,name,labels:[label],rail,japan,area:area||areas,kind});
  };
  for(const [id,title,region,kind,,sources,local] of shape.places){
    if(!sources)continue;
    const name=local||title,rail=/駅$/.test(name)||stationKind.test(kind);
    add(name,rail,id,region+' '+(shape.profiles.find(p=>p.id===id)?.address||''),kind);
  }
  const events=[...shape.days.flatMap(d=>d.events),...(shape.legs||[])];
  for(const e of events){
    for(const name of e.slice(4,6)){
      // Transfer stations often have no card of their own. Only a short,
      // public station name on an actual rail leg can use this path.
      if(!e[8]){
        if(japan&&e[2]==='train'&&draftStation(name,japanStation,shape.places))add(name,true);
        continue;
      }
      if(japan&&e[2]==='bus'&&namedBusStop.test(name)&&publicCity(shape.area)&&
          shape.sources?.some(row=>String(e[8]).split(',').includes(row[0])&&/^https:\/\//.test(row[2]))){
        add(name,false,undefined,shape.area,'busArea');
      }
      else if(japan&&e[2]==='bus'&&busName.test(name))add(name,false);
      else if(japan&&exitParts(name)&&['bus','walk','car','train'].includes(e[2]))add(name,false);
      else if(airportName.test(name))add(name,false);
      else if(e[2]==='train'||/駅$|火车站$|railway station$/i.test(name)||japan&&/站$/.test(name)&&!/巴士站|公交站|汽车站|大巴站/.test(name))add(name,true);
    }
  }
  for(const q of queue.values()){
    if(!q.id||!viewpoint.test(q.name))continue;
    const scheduled=events.filter(e=>e[7]===q.id).map(e=>marker(e[3])).filter(Boolean);
    const description=shape.places.find(p=>p[0]===q.id)?.[4];
    const marked=[marker(q.name),...scheduled].filter(Boolean);
    q.view=marked.length?new Set(marked).size===1?marked[0]:'multiple':marker(description);
  }
  // A timing-only review keeps existing place IDs. Do not destroy a resolved
  // stop when the next lookup is throttled or the ticket office page is slow.
  // Station-only interchanges are appended after cards. They must not
  // disappear on the first full 24-place itinerary. Bound their own pool.
  const all=[...queue.values()];
  const work=[...all.slice(0,24),...all.slice(24).filter(q=>q.rail&&!q.id&&japan&&publicStation.test(q.name)).slice(0,8)].filter(q=>{
    const found=previous.find(p=>(q.kind!=='busArea'||p.busArea&&p.region===publicCity(q.area))&&p.id===q.id&&p.name===q.name&&fitsView(q,p.matched)&&p.reference&&p.xy?.length===2&&
      q.labels.every(label=>p.labels.includes(label)));
    if(!found)return true;
    points.push({...found,labels:q.labels});
    return false;
  });
  // Resolve station names in parallel with the rate-limited POI queue. These
  // are also the transfer pins when the geocoder is unavailable.
  const resolved=new Map(),ambiguous=new Set();
  const matches=readData&&japan?publicEntities(work.filter(q=>!media.some(p=>p.id===q.id&&p.xy&&p.precise)),
    readData,signal,ambiguous).then(hits=>{for(const [name,pt] of hits)resolved.set(name,pt)}).catch(()=>{}):undefined;
  for(const q of work){
    if(signal.aborted)break;
    const {name,id,labels,rail}=q;
    if(q.kind==='busArea'){
      const city=publicCity(q.area),label=namedBusStop.exec(name)?.[1];
      if(city&&label&&publicName(label)){
        const list=await lookup(city+' '+label,false,signal).catch(()=>[]);
        const pin=busArea(list,name,city);
        if(pin)points.push({name,labels,...pin});
      }
      continue;
    }
    const hit=id&&media.find(p=>p.id===id&&p.xy&&p.precise&&fitsView(q,p.matched));
    if(hit){points.push({name,id,labels,xy:hit.xy,reference:hit.geo||hit.reference,matched:hit.matched});continue}
    if(rail&&matches)await matches;
    if(rail&&ambiguous.has(name))continue;
    if(resolved.has(name)){points.push({name,id,labels,...resolved.get(name)});continue}
    const words=[name];
    const city=!rail&&japan&&(bathType(q.kind)||diningKind(q.kind))&&publicCity(q.area);
    if(city)words.unshift(city+' '+name);
    const branch=!rail&&hotelBranch(name);
    if(branch)words.push(branch[1]+branch[2]);
    if(!rail&&japan){
      const short=lodgingStem(name,q.kind);
      if(short)words.push(short);
      const exit=exitParts(name);
      if(exit)words.unshift(exit[1]+' '+exit[2]);
      if(innName(name)!==normalize(name))words.unshift(innName(name));
      if(terminalKey(name))words.unshift(terminalKey(name).replace(/空港(\d{1,2})ターミナル$/,'空港 第$1旅客ターミナル'));
    }
    if(viewpoint.test(name)){
      // Ask for a trail viewpoint, never for the landmark itself.
      const feature=name.replace(viewpoint,'').replace(/^第[一二三四五六七八九十0-9]+/,'').replace(/橋梁$/,'');
      if(q.view&&q.view!=='multiple')words.push(name.replace(viewpoint,'ビューポイント'+q.view+'ポイント'));
      words.push(name.replace(viewpoint,'ビューポイント'),name.replace(viewpoint,'ビュースポット'));
      if(feature.length>=3&&feature.length<name.length-4&&!subjectNumber(name))words.push(feature+'ビューポイント');
      words.push(name.replace(viewpoint,''));
    }
    if(!rail&&!terminalKey(name)&&!branch&&/[ァ-ヶー]{3}/.test(name))words.push(name.slice(name.search(/[ァ-ヶー]{3}/)));
    for(const word of new Set(words)){
      if(signal.aborted||!publicName(word))continue;
      const list=await lookup(word,rail,signal).catch(()=>[]);
      if(japan&&!rail&&busName.test(name)){q.busRows=list;break}
      const found=selectPublicPoint(list,q);
      if(found){points.push({name,id,labels,...found});break}
    }
  }
  if(matches){
    await matches;
    for(const {name,id,labels} of work){
      if(resolved.has(name)&&!points.some(p=>p.name===name))points.push({name,id,labels,...resolved.get(name)});
    }
  }
  for(const q of work){
    if(!q.busRows)continue;
    const hit=matchBus(q.busRows,q,points);
    if(hit)points.push({name:q.name,id:q.id,labels:q.labels,...hit});
  }
  const candidates=[];
  const pending=work.filter(q=>!points.some(p=>p.name===q.name))
    .map(q=>({q,rule:localStore(q)})).filter(({rule})=>rule&&publicName(rule.query)).slice(0,5);
  for(const {q,rule} of pending){
    if(signal.aborted)break;
    const hits=await lookup(rule.query,false,signal).catch(()=>[]);
    const options=hits.map(hit=>storeCandidate(hit,q,rule,points)).filter(Boolean);
    if(!options.length)continue;
    if(['department_store','visitor'].includes(rule.category)){
      if(options.length===1)points.push({...options[0],name:q.name,id:q.id,labels:q.labels});
    }else candidates.push({q,rule,options});
  }
  if(japan&&readData&&!signal.aborted)await confirmStores(candidates,points,readData,signal);
  if(japan&&readDirectory&&!signal.aborted)await directoryStops(shape,work,points,readDirectory,signal).catch(()=>{});
  if(japan&&readData&&!signal.aborted)await addBuildings(work,events,points,signal,readData).catch(()=>{});
  return points;
}

// For stations require exact native labels. For sourced streets and sights,
// an official alternate name is allowed only with matching city or prefecture
// and type. A nearby district, brand or business is not a substitute.
const sightKind=/(坂|温泉|公園|城|庭園|神社|美術館|水族館|動物園)$/;
function sameDistrict(area,description){
  const location=regionKey(description).replace(/^日本の?/,'');
  const parts=location.match(/東京都|北海道|大阪府|京都府|[\p{Script=Han}]{2,3}県|[\p{Script=Han}]{2,5}(?:市|郡|町|村)/gu);
  return parts?.some(d=>regionKey(area).includes(d));
}
async function publicEntities(queue,read,signal,ambiguous){
  const choices=new Map(),hits=new Map();
  const endpoint=params=>'https://www.wikidata.org/w/api.php?'+new URLSearchParams({format:'json',...params});
  const bounded=AbortSignal.any([signal,AbortSignal.timeout(7300)]);
  const valid=queue.filter(q=>q.rail?
    publicStation.test(q.name)||/^[\p{Script=Han}\p{Script=Katakana}ー]{1,15}空港第[1-9]ターミナル駅$/u.test(q.name):
    q.id&&sightKind.test(q.name)&&/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{2,28}$/u.test(q.name));
  valid.sort((a,b)=>Number(b.rail)-Number(a.rail));
  for(const {name,area,rail} of valid.slice(0,10)){
    if(bounded.aborted)break;
    const rows=await read(endpoint({action:'wbsearchentities',search:name,language:'ja',uselang:'ja',limit:'8'}),bounded).catch(()=>null);
    const matches=(rows?.search||[]).filter(r=>{
      if(!r.label||!/^Q\d{1,11}$/.test(r.id)||/廃駅|廃止|旧称|通称|閉館/.test(r.description))return false;
      if(rail){
        const current=/駅/.test(r.description||'')&&!/かつて|あった|営業終了|移転前|廃線/.test(r.description);
        // Another operator may have its own identically named station
        // hundreds of metres away, listed with an operator in parentheses.
        return current&&(r.label===name||r.label.normalize('NFKC').replace(/\s+\(/,'(').startsWith(name+'('));
      }
      const alias=r.match?.type==='alias'&&r.match.language==='ja'&&r.match.text===name;
      const kind=name.match(sightKind)[1];
      return (r.label===name||alias)&&r.label.endsWith(kind)&&r.description?.includes(kind);
    });
    const same=matches.filter(r=>sameDistrict(area,r.description));
    const options=rail&&!same.length?matches:same;
    if(rail&&options.length>1){ambiguous.add(name);continue}
    if(options.length===1&&(!rail||options[0].label===name))choices.set(name,options[0]);
  }
  if(choices.size&&!signal.aborted){
    const data=await read(endpoint({action:'wbgetentities',ids:[...choices.values()].map(r=>r.id).join('|'),props:'claims|labels|aliases',languages:'ja'}),signal);
    for(const [name,{id,label,description}] of choices){
      const entity=data.entities?.[id],claims=entity?.claims;
      if(label!==name&&!entity?.aliases?.ja?.some(v=>v.value===name))continue;
      if(entity?.labels?.ja?.value!==label||!claims||claims.P576?.length||claims.P3999?.length)continue;
      const records=prop=>(claims[prop]||[]).filter(p=>p.rank!=='deprecated').map(p=>p.mainsnak?.datavalue?.value);
      if(!records('P17').some(v=>v?.id==='Q17'))continue;
      const coords=records('P625').filter(v=>v?.globe?.endsWith('/Q2'));
      const c=coords[0];
      if(coords.length!==1||!Number.isFinite(c.longitude)||!Number.isFinite(c.latitude)||
          c.longitude<122||c.longitude>154||c.latitude<24||c.latitude>46)continue;
      hits.set(name,{xy:[c.longitude,c.latitude],region:prefecture(description),reference:'https://www.wikidata.org/wiki/'+id,matched:label});
    }
  }
  return hits;
}
