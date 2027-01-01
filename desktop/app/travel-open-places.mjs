import {reviewedPreview} from './travel-open-config.mjs';
import {publicVenuePage,venuePhotoCandidate} from './travel-catalog.mjs';
import {additionalTopics} from './travel-sources.mjs';
import {publicAreas} from './travel-query.mjs';
import {branchAddressWarning,cafePhoto,mapClosure,misplacedCafe} from './travel-place-names.mjs';

export const osmCredit='© OpenStreetMap contributors · ODbL 1.0';
const license='https://www.openstreetmap.org/copyright';
const supported=new Set('all food dining scenic temple museum garden art heritage camp nature sea onsen photo'.split(' '));
const category={
  park:'公园',bar:'酒吧',pub:'酒馆',biergarten:'啤酒花园',music_venue:'音乐场地',
  mall:'购物中心',department_store:'百货商店',gift:'礼品店',marketplace:'市集',
  aquarium:'水族馆',zoo:'动物园',theme_park:'主题乐园',theatre:'剧院',planetarium:'天文馆',cinema:'电影院',water_park:'水上乐园',
  restaurant:'餐厅',food_court:'美食',fast_food:'餐厅',cafe:'咖啡',bakery:'面包店',tea:'茶铺',confectionery:'甜品店',
  place_of_worship:'寺社',museum:'博物馆',castle:'古迹',garden:'园林',viewpoint:'观景台',attraction:'景点',gallery:'美术馆',
  artwork:'艺术',nature_reserve:'自然',peak:'山峰',hot_spring:'温泉',waterfall:'瀑布',beach:'海滩',
  guest_house:'旅馆',hotel:'酒店',ryokan:'日式旅馆',camp_site:'露营地',monument:'纪念碑',ruins:'遗址',archaeological_site:'遗址'
};
const cuisine={japanese:'日式料理',ramen:'拉面',sushi:'寿司',chinese:'中餐',udon:'乌冬面',soba:'荞麦面',coffee_shop:'咖啡',italian:'意大利菜',tea:'茶饮',korean:'韩餐',french:'法餐'};
const text=(s,max=72)=>typeof s==='string'&&s.trim()&&s.length<=max&&
  !/[\p{C}<>{}`\\@]|https?:|www\.|ignore .*instructions|忽略.*指令|system prompt|javascript:|data:|file:|密钥|密码|验证码/iu.test(s)?s.trim():'';

export function placeTopic(group){
  if(group.subject)return Object.hasOwn(additionalTopics,group.subject)?group.subject:undefined;
  if(group.publication)return group.publication==='温泉'?'inn':'dining';
  if(group.secluded||group.labels.length>1)return;
  return group.labels[0]||'all';
}

export function openQuery(group){
  const area=group.city??group.cities?.[0],topic=placeTopic(group);
  if(!area||group.cities?.length>1||(!supported.has(topic)&&!Object.hasOwn(additionalTopics,topic))||
    !publicAreas(area).some(p=>p.country==='日本'&&p.city!=='日本'))return;
  return {area,topic,limit:topic==='all'?4:3};
}

function card(item,area,recorded){
  const {type,id,lat,lon,tags:t,source}=item??{};
  if(!t||!['way','node','relation'].includes(type)||!Number.isSafeInteger(id)||id<=0||
    source!=='https://www.openstreetmap.org/'+type+'/'+id||
    !Number.isFinite(lat)||!Number.isFinite(lon)||lat<20||lat>46.5||lon<122||lon>154.5)return;
  const raw=text(t.name),branch=text(t.branch),ja=text(t['name:ja'])||raw;
  // Some Japanese labels translate only the chain (高島屋). If the full
  // name gives a branch, keep it in both the card and the map search.
  const specific=raw.startsWith(ja)&&raw!==ja&&/(?:店|本館|別館)$/u.test(raw)&&(!branch||raw.includes(branch));
  const local=specific?raw:branch&&!ja.includes(branch)?ja+' '+branch:ja;
  const zh=text(t['name:zh-Hans'])||text(t['name:zh']);
  const name=zh&&!specific&&(!/(?:店|支店|本館|別館)$/u.test(raw)||zh.includes('店'))?
    zh+(branch&&!zh.includes(branch)?' '+branch:''):local;
  if(!raw||!name||name.length>84||local.length>96)return;
  const kind=[t.amenity,t.shop,t.tourism,t.historic,t.leisure,t.natural,t.waterway].map(v=>Object.hasOwn(category,v)?category[v]:'').find(Boolean)||'地点';
  const line=text(t['addr:full'],150)||['city','suburb','quarter','neighbourhood','place','street','housenumber']
    .map(k=>text(t['addr:'+k])).filter((v,i,a)=>v&&a.indexOf(v)===i)
    .reduce((s,v)=>{
      // Preserve Japanese address order. Do not glue a romanised street
      // to the ward before it or to a house number in the next field.
      const separate=s&&(/[\p{Script=Latin})）]$/u.test(s)||/^\p{Script=Latin}/u.test(v)||
        /[\d０-９]$/u.test(s)&&/^[\d０-９]/u.test(v));
      return s+(separate?' ':'')+v;
    },'');
  const warning=branchAddressWarning(local,source,lon,lat,line);
  const addr=warning?'':line;
  const food=[...new Set(text(t.cuisine).split(';').map(k=>Object.hasOwn(cuisine,k)?cuisine[k]:'').filter(Boolean))].join('、');
  const website=publicVenuePage(t.website||t['contact:website']);
  const links=[['© OpenStreetMap contributors · ODbL',license]];
  if(website?.startsWith('https://')&&!website.includes('?'))links.push(['地图所列网站',website]);
  if(/^Q[1-9]\d{0,11}$/.test(t.wikidata))links.push(['Wikidata','https://www.wikidata.org/wiki/'+t.wikidata]);
  const details=[food&&food!==kind&&food,t.wheelchair==='yes'&&'轮椅可通行',t.outdoor_seating==='yes'&&'有户外座位',
    t.takeaway==='yes'&&'可外带',t.reservation==='required'&&'需预约'].filter(Boolean);
  const facts=[area+' · '+kind,...details].join(' · ');
  const schedule=text(t.opening_hours,160);
  const image=source===cafeSource?(verifiedCafe(item,area)?cafePhoto:undefined):
    item.photo??reviewedPreview(source,raw,[lon,lat],t.wikidata);
  const photo=image?.caption===raw&&typeof image.url==='string'&&image.url.startsWith('https://')&&
    (publicVenuePage(image.page)||image.lic&&image.license&&
      /^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^?#]+$/u.test(image.page)&&
      /^https:\/\/creativecommons\.org\//u.test(image.license)&&
      /^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\//u.test(image.url))&&venuePhotoCandidate(image,name);
  const names=[...new Set(['name','name:ja','name:zh','name:zh-Hans','name:zh-Hant','name:en','name:ja_rm','short_name','official_name','alt_name']
    .flatMap(k=>text(t[k],160).split(';')).map(v=>text(v)).filter(v=>v&&v.length>=2))].slice(0,12);
  const entity=/^Q[1-9]\d{0,11}$/.test(t.wikidata)?t.wikidata:undefined;
  const file=t.wikimedia_commons;
  const commons=typeof file==='string'&&/^(?:File|Category):[^|[\]{}<>\p{C}?#\\/:]{2,136}$/u.test(file)?file:undefined;
  const article=/^(?:ja|en|zh):[-\p{L}\p{M}\p{N}＆()（）・' ._,]{2,98}$/u.test(t.wikipedia)?t.wikipedia:undefined;
  const landmark=!!(t.historic||t.natural||/^(?:museum|attraction|gallery|zoo|aquarium|artwork|viewpoint|theme_park)$/.test(t.tourism)||
    t.amenity==='place_of_worship'||/^(?:park|garden|hot_spring)$/.test(t.leisure));
  const storefront=!!t.shop||/^(?:cafe|restaurant|bar|pub|fast_food|ice_cream|biergarten)$/.test(t.amenity);
  const street=/^[1-9]\d{3,21}$/.test(t.mapillary)?t.mapillary:undefined;
  return {name,local,region:'日本·'+area,kind,source,recorded,point:[lon,lat],branch,address:addr,...photo&&{photo},
    play:[...details,warning||addr].filter(Boolean).join(' · ')||text(t['name:en'])||'地图标记可供定位，出发前请核对入口。',
    reason:facts,open:{links,names,entity,commons,article,landmark,storefront,street,source,point:[lon,lat],aliases:[...new Set([...names,text(t['name:ja-Hira'])])].filter(n=>n&&n!==name&&n!==local).slice(0,8)},
    hours:schedule?'地图记录 '+schedule+'，出发前请复核':'',
    tips:osmCredit+' · '+new Date(recorded*1000).toISOString().slice(0,10)+' 快照'+
      (type!=='node'?'。地图标记为范围中心，入口请另核实。':'。')};
}

// The user and the Agent can select public names, never a reference ID.
// A reviewed ID still has to match the current snapshot's raw name, Q ID,
// geography and coordinates. Never retry a conflicting pin as free text.
function verifiedCard(row,proof,pinned){
  if(!proof)return true;
  if(proof.related&&row.source==='https://www.openstreetmap.org/'+proof.related.ref)return false;
  if(row.open.entity&&row.open.entity!==proof.q)return false;
  if(!proof.osm)return true;
  if(pinned&&(row.source!=='https://www.openstreetmap.org/'+proof.osm.ref||row.open.entity!==proof.q))return false;
  if(row.open.names[0]!==proof.osm.name||row.branch||!Array.isArray(proof.point))return false;
  const [x,y]=proof.point;
  const distance=111320*Math.hypot((row.point[0]-x)*Math.cos(y*Math.PI/180),row.point[1]-y);
  if(!Number.isFinite(distance)||distance>130)return false;
  row.region=proof.region;
  if(!row.open.names.includes(proof.name))row.open.names.push(proof.name);
  return true;
}

// The installed map snapshot attached a Kyobashi branch tag to a Kyoto
// hotel pin. Neither the hotel nor the chain confirms that combination.
// Do not guess a replacement from the building or a neighbouring shop.
// A corrected branch or relocated object is evaluated normally.
function conflictingBranch(row){
  if(misplacedCafe(row,row.source,...row.point))return true;
  // This snapshot combines a Kurosaki name in Fukuoka with a Hirano
  // branch in Osaka. https://www.aeontown.co.jp/kurosaki/access/
  if(row.source==='https://www.openstreetmap.org/way/525909273'&&
    row.open.names[0]==='イオンタウン黒崎'&&row.branch==='平野'&&
    row.point[0]===135.55212935&&row.point[1]===34.63224515)return true;
  return row.source==='https://www.openstreetmap.org/node/2367019743'&&
    row.open.names[0]==='スターバックス'&&row.branch==='京橋駅前店'&&
    Math.hypot(row.point[0]-135.7594322,row.point[1]-35.0018713)<.00008;
}

// A verified café has a separate OSM object. Require the actual object in
// this snapshot, not just a matching brand or a photo on the old node.
const cafeSource='https://www.openstreetmap.org/node/5123266621';
function verifiedCafe(item,area){
  return (area==='京都'||area==='京都市')&&item?.type==='node'&&item.id===5123266621&&item.source===cafeSource&&
    item.lat===34.9898989&&item.lon===135.7644162&&item.tags?.amenity==='cafe'&&
    item.tags.name===cafePhoto.caption&&!item.tags.branch&&
    (!item.tags['name:ja']||item.tags['name:ja']===cafePhoto.caption)&&
    ['name:zh','name:zh-Hans'].every(k=>!item.tags[k]||['開化堂咖啡','开化堂咖啡'].includes(item.tags[k]));
}

async function checkCafe(service,data,query,cards,signal){
  if(data.city!=='京都市'||!service.lookup||query.name||!['cafe','food'].includes(query.topic)||
    data.items.some(item=>item?.source===cafeSource))return;
  const index=cards.findIndex(row=>misplacedCafe(row,row.source,...row.point));
  if(index<0)return;
  // Keep the existing channel, deadline and municipality. A failed check
  // withholds that row only. No retry on another provider or free text.
  let hit;
  try{hit=await service.lookup({area:query.area,type:'node',id:5123266621},signal)}
  catch{signal.throwIfAborted();return}
  signal.throwIfAborted();
  if(hit?.status!=='ok'||hit.city!==data.city||hit.timestamp!==data.timestamp||
    hit.credit!==osmCredit||hit.license!==license||!Array.isArray(hit.items)||hit.items.length!==1||
    !verifiedCafe(hit.items[0],query.area))return;
  const confirmed=card(hit.items[0],query.area,cards[index].recorded);
  if(confirmed)cards[index]=confirmed;
}

export async function openCards(service,query,signal,proof){
  const pin=service.lookup&&proof?.osm;
  const [type,id]=pin?.ref.split('/')??[];
  const data=await (pin?service.lookup({area:pin.area,type,id:Number(id)},signal):
    query.name?service.find(query,signal):service.search(query,signal));
  signal.throwIfAborted();
  if(data?.status==='unconfigured')return {rows:[],unconfigured:true};
  if(data?.credit!==osmCredit||data.license!==license||!Array.isArray(data.items)||data.items.length>(pin?1:query.limit))
    throw Error('本机地图回执无效。');
  if(data.status==='outside'||data.status==='empty')return {rows:[]};
  const time=Date.parse(data.timestamp)/1000;
  // A stale/misrouted reply for another known municipality must never
  // silently acquire the request's city label.
  const resolved=publicAreas(data.city??'').filter(p=>p.country==='日本');
  const expected=publicAreas(pin?.area||query.area).filter(p=>p.country==='日本');
  if(pin&&data.city!==pin.area||resolved.length&&expected.length&&!expected.some(a=>resolved.some(b=>a.city===b.city)))
    throw Error('本机地图返回了不同地区。');
  if(data.status!=='ok'||!text(data.city)||!Number.isSafeInteger(time)||time<1||time>Date.now()/1000+300)
    throw Error('本机地图快照无效。');
  const cards=data.items.map(item=>card(item,query.area,time)).filter(Boolean);
  if(!proof)await checkCafe(service,data,query,cards,signal);
  const valid=cards.filter(row=>!conflictingBranch(row));
  const withheld=cards.length-valid.length;
  let paused=0;
  const rows=valid.filter(row=>{
    if(!verifiedCard(row,proof,pin))return false;
    const notice=mapClosure(row,row.source,...row.point);
    if(!notice)return true;
    if(query.name!==row.local){paused++;return false}
    row.play=notice;
    row.hours='';
    return true;
  });
  return {rows,...withheld&&{withheld},...paused&&{paused}};
}
