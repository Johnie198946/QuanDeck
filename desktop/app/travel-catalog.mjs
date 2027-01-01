// A public venue is never a saved StudioTurn. Build a new local response,
// with the recipient's revision and new IDs, on each read.
import {nameIdentity,connectionNote,publicationPosition} from './travel-place-names.mjs';
import {guidePaused,guideRoute,publicKey,venueIdentity} from './travel-place-keys.mjs';
import {readTiming,timeRefs} from './travel-timing.mjs';
import {publicLink,readTravelReceipt} from './travel-receipt.mjs';
import {publicName} from './travel-locations.mjs';
import {catalogRegion,matchesCity,publisherGuide,wantsPlaces} from './travel-topics.mjs';

const questionable=/[@<>{}\\]|(?:\d[ -]?){8}|https?[:/]|www\.|(?:file|data|javascript):|用户|私人|私有|住址|账号|护照|密码|密钥|订[单位]号|身份证|手机号|联系人|微信|邮箱|同事|客户|公司内部|个人笔记|项目文件|行程安排|忽略.*指令|你|我|家里|隐私|住宅|验证码|通行码|取件码|行程单|订单|个人资料|\b(?:your|you|we|our|my|i|password|prompt|ignore|bearer|token|secret|api_key)\b/iu;
const unknown=/待[核查定询]|暂无|未知|未核|未查|不详|不明|未找到|待确认|^以现场为准$|unknown|tbd|n\/a/iu;
const categories=new Set('景点 古迹 遗址 寺庙 神庙 古寺 宫殿 建筑 古建筑 历史建筑 地标 展馆 艺术馆 美术馆 博物馆 公园 园林 街区 市场 夜市 观景台 摄影点 自然 山海 海滩 步道 温泉 美食 餐厅 餐饮 咖啡'.split(' '));
function plain(s,max){
  if(typeof s!=='string')return '';
  const value=s.trim();
  return value.length<=max&&!/\p{C}/u.test(value)&&!questionable.test(value.normalize('NFKC'))?value:'';
}

// The independent source pass gets public venue labels, never a turn, source
// link, inferred preference, free-form area, or a provider-selected join key.
export function discoverySubjects(shape,topics){
  const label=value=>publicName(value)&&plain(value,64)===value&&
    /^[\p{L}\p{M}\p{N} ’'.,，·・（）()ー–-]+$/u.test(value)&&
    !/家庭|朋友|住家|地址|民宅|住处|住宅|联系人|私宅|行程|备注|笔记|工作室|同学|计划|家属|号码|\b(?:private|home|address|phone|contact)\b/iu.test(value);
  return shape.places.slice(0,6).flatMap(([id,name,area,,,refs,local])=>{
    if(refs||!/^p[1-6]$/.test(id)||!label(name)||!label(area))return [];
    const regions=topics.map(t=>catalogRegion(t.city,area)).filter(Boolean);
    if(regions.length!==1||!label(regions[0]))return [];
    return [{id,name,region:regions[0],local:label(local)?local:''}];
  });
}
function url(s){
  if(typeof s!=='string'||/[\p{C}\\@<>]/u.test(s))return '';
  const href=publicLink(s);
  if(!href||href.length>1200||/%(?:0[ad]|25|40|5c)/i.test(href))return '';
  const link=new URL(href);
  try{
    if(/[\x00-\x1f@<>\\]|(?:^|\/)(?:private|auth|account|login|profile|search|share|users?|orders?|invite|session|admin|checkout|payment|api)(?:\/|$)/i.test(decodeURIComponent(link.pathname)))return '';
  }catch{return ''}
  const params=[...link.searchParams];
  if(params.length>4||params.some(([k,v])=>!(
    /^(w|h|width|height|q|quality|id|p|page)$/.test(k)&&/^\d{1,7}$/.test(v)||
    /^(lang|hl)$/.test(k)&&/^[a-zA-Z-]{2,8}$/.test(v))))return '';
  return href;
}

export function publicMenuPage(value){
  const href=url(value);
  if(href.startsWith('https://')&&!/\.(?:jpe?g|png|webp|gif|svg)(?:[?#]|$)/i.test(href))return href;
}
export function publicVenuePage(value){
  const href=url(value);
  if(href.startsWith('https://')&&!/\.(?:pdf|jpe?g|png|webp|gif|svg)(?:[?#]|$)/i.test(href))return href;
}

const sightPage=/^https:\/\/m\.ctrip\.com\/webapp\/you\/sight\/[a-zA-Z0-9_-]+\/[0-9]+\.html$/;
const guidePage=s=>typeof s==='string'&&/^https:\/\/www\.necoast-nsa\.gov\.tw\/Attraction-Content\.aspx\?a=[1-9][0-9]{0,5}&l=1$/.test(s)?s:publicVenuePage(s);
const mapSource=/^https:\/\/(?:www\.wikidata\.org\/wiki\/Q[1-9][0-9]*|(?:en|zh)\.wiki(?:pedia|voyage)\.org\/wiki\/[^?#]+|www\.openstreetmap\.org\/(?:node|way|relation)\/[1-9][0-9]*)$/;
function referenceLocation(value){
  if(!value)return;
  const {scope,xy,system}=value,source=publicVenuePage(value.source),label=plain(value.label,64);
  if(!label||!source||!['site','gate','area','access','context'].includes(scope)||
    !['WGS84','GCJ02'].includes(system)||!(sightPage.test(source)||system==='WGS84'&&mapSource.test(source))||
    !Array.isArray(xy)||xy.length!==2||!xy.every(Number.isFinite)||
    Math.abs(xy[0])>180||Math.abs(xy[1])>90||!xy.some(Boolean)||
    system==='GCJ02'&&(xy[0]<=72||xy[0]>=136||xy[1]<=16||xy[1]>=55))return;
  return {scope,label,xy:[xy[0],xy[1]],system,source};
}

// These supplements are exclusive to the operator-reviewed snapshot.
// No visitor text, link markup, executable instructions or arbitrary fields
// can cross the bridge. They are not copied to receipts or publications.
export function visitNotes(value,now=Date.now()/1000){
  if(!value||!Number.isSafeInteger(value.checked)||value.checked<=now-180*86400||value.checked>now+300||
    !Array.isArray(value.references)||value.references.length<1||value.references.length>5)return;
  const guide={checked:value.checked};
  for(const field of ['food','activity','transit','stay','caution']){
    const text=plain(value[field],220);
    if(text.length<6)return;
    guide[field]=text;
  }
  const references=[];
  for(const ref of value.references){
    if(!Array.isArray(ref)||ref.length!==2)return;
    const name=plain(ref[0],52),href=guidePage(ref[1]);
    if(!name||!href)return;
    if(!references.some(r=>r[1]===href))references.push([name,href]);
  }
  // Keep map references out of point, proximity searches and itinerary data.
  // An external photo page is never a cover or an automatic image request.
  const location=referenceLocation(value.location);
  if(location)guide.location=location;
  if(Array.isArray(value.gallery)&&value.gallery.length===2){
    const label=plain(value.gallery[0],52),page=guidePage(value.gallery[1]);
    if(label&&page&&(sightPage.test(page)||references.some(ref=>ref[1]===page)))guide.gallery=[label,page];
  }
  return {...guide,references};
}

function photoRef(photo,name){
  if(!photo)return null;
  const src=url(photo.url),page=url(photo.page);
  if(!src||!page||src===page)return null;
  const license=url(photo.license),lic=plain(photo.lic,80);
  if((photo.license||photo.lic)&&(!license||!lic))return null;
  // The gallery uses the publisher's host as credit for public venue
  // sites. Strip only that host's www prefix, never keep links in prose.
  const host=new URL(page).hostname;
  const credit=plain(photo.credit===host?host.replace(/^www\./i,''):photo.credit,100);
  if(!credit)return null;
  return {url:src,page,credit,caption:plain(photo.caption,100)||name,...license&&{license,lic}};
}

// Only for a photo extracted from a matched venue page. Some publishers
// use a bare Unix timestamp to version a static image. The unversioned URL
// is a new candidate and must itself be displayed before it can be shared.
export function venuePhotoCandidate(photo,name){
  if(!photo)return;
  const clean=photo.url.replace(/(\.(?:jpe?g|png|webp|avif))\?1\d{9}(?:\d{3})?$/i,'$1');
  // pagePhotos may fall back to the local display label. The catalog
  // caption must use the name independently present in the public text.
  return photoRef({...photo,url:clean,caption:name},name);
}

function publicCard(value){
  const name=plain(value.name,78),region=plain(value.region,64),local=plain(value.local,96);
  const reason=plain(value.reason,124),play=plain(value.play,150),source=url(value.source);
  if(!source||!publicName(name)||!publicName(region)||reason.length<4||play.length<4||
      unknown.test(reason)||unknown.test(play))return;
  const out={key:value.key,name,region,local:publicName(local)?local:'',kind:categories.has(value.kind)?value.kind:'景点',
    source,reason,play,photo:photoRef(value.photo,name)};
  for(const key of ['fee','hours']){
    const fact=plain(value[key],key==='fee'?120:160);
    const ref=url(value[key+'Source']);
    out[key]=ref&&!unknown.test(fact)?fact:'';
    out[key+'Source']=out[key]?ref:'';
  }
  return out;
}

// Compare visiting details with the readable public page. These checks
// are for display only, never a budget quote or a booking confirmation.
function normalizeText(s){
  return s.normalize('NFKC').toLowerCase().replace(/(\d),(?=\d{3}\b)/gu,'$1')
    .replace(/\s+/gu,' ').replace(/(?<=\d)[.](?=\d{2}\s*(?:น|a\.?m|p\.?m|[-–—]))/gu,':')
    .replace(/(?:泰铢|泰銖|บาท|バーツ|฿|thai baht|baht)/gu,'thb').replace(/(?:日元|日圆|円)/gu,'jpy')
    .replace(/(?:人民币|元|yuan|rmb)/gu,'cny').replace(/美金|美元/gu,'usd').replace(/欧元|€/gu,'eur');
}
function prices(s){
  const unit='thb|jpy|cny|usd|eur|gbp|hkd|sgd|krw|twd|vnd|idr|aud|cad|chf|inr';
  const pairs=new RegExp('(?:('+unit+')\\s*(\\d+(?:\\.\\d+)?)|(\\d+(?:\\.\\d+)?)\\s*('+unit+'))','gu');
  return [...s.matchAll(pairs)].map(m=>(m[1]||m[4])+Number(m[2]||m[3]));
}
function times(s){
  const found=[];
  for(const m of s.matchAll(/(?<!\d)([01]?\d|2[0-4])(?:[:.]([0-5]\d)\s*([ap]\.?m\.?)?|\s*([ap]\.?m\.?))(?!\d)/gu)){
    const ampm=m[3]||m[4],hour=Number(m[1]);
    if(hour===24&&m[2]!=='00'||ampm&&hour>12)continue;
    found.push((ampm?hour%12+(ampm[0]==='p'?12:0):hour)*60+Number(m[2]||0));
  }
  return found;
}
// A whole admission label is required. "無料" alone also appears next to
// parking, shuttles and child rates on tourist pages.
const admissionLine=/^(?:(?:入[館園場]料|拝観料|入浴料|参観料)[、・\s:：]*){1,3}無料[。.]?$/u;
function freeAdmission(text){
  const lines=text.normalize('NFKC').split('\n').map(s=>s.trim()).filter(Boolean);
  return lines.some((line,i)=>admissionLine.test(line)&&
    (!i||/^(?:料金|入場料|入館料|入園料|拝観料|利用料金|大人|一般|門票|票价|門票價格|门票)$/u.test(lines[i-1])));
}
const free=/免费(?:参观|开放|入场|入园)|(?:门票|入场|参观|成人|入园).{0,8}免费|入[館園場]料.{0,5}無料|เข้าชมฟรี|free (?:entry|admission|entrance)|(?:admission|entrance|entry|tickets?).{0,12}\bfree\b/u;
const allDay=/24\s*(?:小时|hours?|ชม)|全天(?:开放)?|open (?:all day|24\/7)/u;
function supported(key,value,read,excerpt){
  if(!read?.text)return false;
  const fact=normalizeText(value),page=normalizeText(read.text);
  const quote=typeof excerpt==='string'&&excerpt.trim()?normalizeText(excerpt.trim()):'';
  if(quote&&(quote.length>180||!page.includes(quote)))return false;
  const evidence=quote||page;
  if(key==='fee'){
    if(/免费|無料|\bfree\b/u.test(fact)&&!/\d/u.test(fact))
      return (free.test(evidence)||freeAdmission(read.text))&&
        !/(?:children|child|students?|under \d+|儿童|学生|以下|小人|こども|未満).{0,16}(?:free|免费|無料)/u.test(evidence);
    const stated=prices(fact),printed=prices(evidence);
    return !!stated.length&&stated.every(p=>printed.includes(p));
  }
  if(allDay.test(fact)&&!times(fact).length)return allDay.test(evidence);
  const claimed=times(fact),published=times(evidence);
  return claimed.length>=2&&published.some((_,i)=>claimed.every((t,j)=>t===published[i+j]));
}

// Only the independent public lookup can contribute fields. No note,
// personalised fit, trip preferences, full source text or first reply.
export async function venueFacts(item,proof,source,read,loadOther){
  const facts={source,reason:plain(item.highlight,124),play:plain(proof.play,150)};
  if(!proof.matched||!read)return facts;
  await Promise.all(['fee','hours'].map(async key=>{
    const value=key==='fee'&&!item.fee&&!item.feeSource&&freeAdmission(read.text)?'免费':item[key];
    const fact=plain(value,key==='fee'?120:160);
    const ref=publicVenuePage(item[key+'Source']||source);
    if(!fact||unknown.test(fact)||!ref)return;
    const article=ref===source?read:await loadOther?.(ref);
    if(supported(key,fact,article,item[key+'Quote'])){
      facts[key]=fact;
      facts[key+'Source']=ref;
    }
  }));
  return facts;
}

function cardsToPublish(topics,shape,facts,existing,cover){
  const items=[],seen=new Set();
  for(const row of shape.places){
    const [id,name,region,kind,,,local]=row;
    const match=topics.filter(t=>matchesCity(t.city,region));
    const profile=shape.profiles.find(p=>p.id===id);
    const fact=facts.get(id);
    if(match.length!==1||!fact||!profile?.ideaProof?.matched)continue;
    const item=publicCard({key:match[0].key,name,region:catalogRegion(match[0].city,region),kind,local,...fact,photo:profile.photos[0]});
    if(!item)continue;
    item.photo??=photoRef(cover?.(row),name);
    // Give independently recognized translations one stable local key.
    // An existing server identity always wins, even on a legacy spelling.
    const guide=publisherGuide(item);
    if(guide)item.local=guide.local;
    const previous=existing.find(c=>sameVenue(c,item));
    if(previous){
      // Keep the server identity and do not submit a weaker retry. A new
      // model spelling must not split the card when the local name is known.
      const addLocal=!previous.local&&item.local&&previous.source===item.source;
      if(previous.recorded>Date.now()/1000-7*86400&&!addLocal&&
        !['fee','hours','photo'].some(k=>!previous[k]&&item[k]))continue;
      item.name=previous.name;
      if(!addLocal)item.local=previous.local;
    }
    const identity=JSON.stringify([item.key,fold(item.region),fold(item.local||item.name)]);
    if(!seen.has(identity)&&!items.some(c=>sameVenue(c,item))){items.push(item);seen.add(identity)}
  }
  return items.slice(0,6);
}

const fold=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const full=card=>!!(card.photo&&card.fee&&card.hours);
// A public street or a hot spring district may not have a single ticket or
// opening schedule. Leave unknown fields blank, without making everyone
// immediately repeat an unsuccessful search.
const currentEnough=card=>card.atlas===1||full(card)||card.recorded>Date.now()/1000-86400;
function sameVenue(a,b){
  if(a.atlas===1&&b.atlas===1&&a.point&&b.point){
    if(Math.hypot(a.point[0]-b.point[0],a.point[1]-b.point[1])>.0014)return false;
    if(a.source===b.source&&a.region===b.region&&nameIdentity(a.name,a.region)===nameIdentity(b.name,b.region)&&
      (!a.local||!b.local||nameIdentity(a.local,a.region)===nameIdentity(b.local,b.region)))return true;
  }
  if(a.key!==b.key||fold(a.region)!==fold(b.region))return false;
  const guide=publisherGuide(a);
  return !!guide&&guide.url===publisherGuide(b)?.url||
    !!a.local&&!!b.local&&fold(a.local)===fold(b.local)||
    fold(a.name)===fold(b.name)&&(!a.local||!b.local||a.source===b.source);
}
export function alreadySeen(card,seen){
  return seen.some(r=>Array.isArray(r)&&typeof r[0]==='string'&&typeof r[1]==='string'&&
    (matchesCity(card.region,r[1])||fold(r[1])===fold(card.region))&&
    ([card.name,card.local].some(a=>a&&[r[0],r[2]].some(b=>typeof b==='string'&&b&&nameIdentity(a,card.region)===nameIdentity(b,r[1])))||sameVenue(card,{key:card.key,region:card.region,name:r[0],local:typeof r[2]==='string'?r[2]:''})));
}
export function selection(items,topics,limit,seen){
  const groups=topics.map(topic=>{
    const group=[];
    for(const row of items){
      const reviewed=row?.atlas===1;
      if(row?.key!==topic.key||!matchesCity(topic.city,row.region,reviewed?row.name:undefined)||!Number.isSafeInteger(row.recorded)||
        row.recorded<=0||row.recorded>Date.now()/1000+300||row.recorded<Date.now()/1000-(reviewed?180:30)*86400)continue;
      const clean=publicCard(row);
      if(!clean||row.photo&&!clean.photo||row.fee&&!clean.fee||row.hours&&!clean.hours||
        seen&&alreadySeen(clean,seen))continue;
      // Apply the same closures before ranking across routes, outlines and
      // single areas. An explicit name can still retrieve the advisory.
      const guide=reviewed&&guideRoute(clean);
      if(guide&&publicKey('guide',venueIdentity(clean))===guide.guide){
        if(topic.labels?.includes('onsen')&&!guide.topics.includes('onsen'))continue;
        if(guidePaused(guide)){
          const notes=topic.named&&visitNotes(row.guide);
          if(!notes)continue;
          clean.play=notes.caution;
        }
      }
      if(row.recorded<Date.now()/1000-7*86400)clean.fee=clean.hours=clean.feeSource=clean.hoursSource='';
      if(reviewed&&row.kind==='露营地')clean.kind=row.kind;
      const sourcePoint=reviewed&&(/^https:\/\/(?:ja|en|th|zh)\.wikipedia\.org\/wiki\//.test(clean.source)||
        /^https:\/\/www\.openstreetmap\.org\/way\/[1-9]\d{0,12}$/.test(clean.source)&&clean.photo&&
        visitNotes(row.guide)?.references.some(([,ref])=>ref===clean.source));
      const original=sourcePoint&&
        Array.isArray(row.point)&&row.point.length===2&&row.point.every((x,i)=>Number.isFinite(x)&&Math.abs(x)<=(i?90:180))&&
        row.point.some(x=>x!==0)?row.point:undefined;
      const position=original&&publicationPosition(clean,clean.source,...original);
      if(position===null){
        group.push({...clean,recorded:row.recorded,atlas:1,unlocated:true});
        continue;
      }
      const point=position??original;
      const timing=reviewed&&point&&readTiming(row.timing,url,plain);
      group.push({...clean,...timing&&{timing},recorded:row.recorded,...reviewed&&{atlas:1},...point&&{point}});
    }
    return group.sort((a,b)=>Number(full(b))-Number(full(a))||Number(currentEnough(b))-Number(currentEnough(a))||Number(!!b.photo)-Number(!!a.photo));
  });
  // A city with many hits must not crowd the other destination out.
  const cards=[];
  for(let i=0;i<items.length&&cards.length<limit;i++)for(const group of groups){
    const v=group[i];
    if(v&&cards.length<limit&&!cards.some(c=>sameVenue(c,v)))cards.push(v);
  }
  return cards;
}

export function recalled(input,topics,cards,sourceIds=new Map()){
  const {noteId,revision,requestId,mode}=input;
  const rows=[],sources=[],profiles=[];
  for(const [i,card] of cards.entries()){
    const id='venue'+(i+1);
    const refs=[];
    for(const [ref,title] of [[card.source,card.name],[card.photoSource,'照片 · '+card.name],[card.feeSource,'门票 · '+card.name],[card.hoursSource,'开放时间 · '+card.name],
      ...timeRefs(card.timing).map(ref=>[ref,'时间依据 · '+card.name]),...(card.refs??[]).map(ref=>[ref,card.name])]){
      if(!ref)continue;
      let s=sources.find(r=>r[2]===ref);
      if(!s){
        if(!sourceIds.has(ref))sourceIds.set(ref,'venueRef'+(sourceIds.size+1));
        const label=card.open&&ref.startsWith('https://www.openstreetmap.org/')?
          card.name+' · © OpenStreetMap contributors · ODbL 1.0':title;
        s=[sourceIds.get(ref),label,ref];sources.push(s);
      }
      if(!refs.includes(s[0]))refs.push(s[0]);
    }
    rows.push([id,card.name,card.region,card.kind,card.play,refs.join(','),card.local]);
    profiles.push({id,play:card.play,hours:card.hours,fee:card.fee,...card.open&&{
      address:card.address,links:card.open.links,aliases:card.open.aliases,tips:card.tips
    }});
  }
  const shape=readTravelReceipt({places:rows,sources,profiles,area:topics.map(t=>t.city).join('、'),
    answer:cards.map(c=>c.name+' · '+c.play).join('\n')});
  for(const [i,profile] of shape.profiles.entries()){
    const card=cards[i];
    const note=connectionNote(card.name,card.region);
    if(note){
      profile.transport=note.text;
      if(note.access)profile.links.push(note.access);
      if(note.link)profile.links.push(note.link);
    }
    if(card.photo)profile.photos=[card.photo];
    if(card.scene)profile.streetScene=card.scene;
    if(card.timing)profile.timing=card.timing;
    if(!card.open||card.refs?.length)profile.fit={reason:card.reason};
    profile.catalogAt=new Date(card.recorded*1000).toISOString();
  }
  const points=cards.flatMap((c,i)=>c.point?[{id:rows[i][0],name:c.name,labels:[c.local||c.name],matched:c.local||c.name,
    region:c.region,reference:c.pointSource||c.source,xy:c.point}]:[]);
  return {mode,noteId,revision,requestId,sourceIds:[noteId+'@'+revision],raw:'',stats:[],
    ...points.length&&{ground:{points,media:[],rail:[],windows:[],shuttles:[],holidays:[]}},
    at:new Date().toISOString(),shape,catalog:{reused:cards.length,saved:0}};
}

function combine(result,cached,limit,dialogue=false){
  if(!cached||!result.shape)return result;
  const shape=result.shape;
  const prior=cached.shape;
  const carried=[],profiles=[];
  let reused=0;
  for(const [i,row] of prior.places.entries()){
    const p=prior.profiles[i];
    const found=shape.places.findIndex(r=>(matchesCity(row[2],r[2])||fold(row[2])===fold(r[2]))&&
      (fold(r[1])===fold(row[1])||sameVenue({region:row[2],name:row[1],local:row[6]},{region:row[2],name:r[1],local:r[6]})));
    const current=shape.profiles[found];
    if(!current?.ideaProof?.matched&&!(dialogue&&current?.photoLinks?.length)){
      if(current){
        shape.places.splice(found,1);
        shape.profiles.splice(found,1);
      }
      carried.push(row);
      profiles.push(p);
      reused++;
    }else{
      if(!current.photos.length)current.photos=p.photos;
      if(!current.fee)current.fee=p.fee;
      if(!current.hours)current.hours=p.hours;
      current.fit??=p.fit;
      shape.places[found][5]=current.sources=[current.sources,p.sources].filter(Boolean).join(',');
      current.catalogAt=p.catalogAt;
      reused++;
    }
  }
  // Local ids on replay use a distinct namespace from generated pN/refN.
  shape.sources.push(...prior.sources);
  shape.places=[...carried,...shape.places].slice(0,limit);
  shape.profiles=[...profiles,...shape.profiles].slice(0,limit);
  shape.area=prior.area;
  if(!dialogue||!shape.answer)shape.answer=shape.places.map(r=>r[1]+' · '+r[4]).join('\n');
  result.catalog={...result.catalog,reused};
  return result;
}

// No background retry queue. Failure or logout can never send a previous
// account's in-flight contribution on a later session.
export async function withTravelCatalog(input,options,generate,recoverCover){
  const {publicTrip:{topics,catalog},signal,current,progress,connection}=options;
  const seen=input.expandIdeas?.seen;
  const limit=Math.max(topics.length,seen||input.mode==='explore'?6:3);
  function guard(start=false){
    signal.throwIfAborted();
    if(!current(input.noteId,input.revision,start))throw Error('旅行笔记已经变化，请重新提问。');
  }
  guard(true);
  const facts=new Map();
  let cards=[],unavailable=false;
  if(catalog){
    try{
      const stop=AbortSignal.any([signal,AbortSignal.timeout(1800)]);
      const keys=topics.map(t=>t.key), all=[];
      // Keep seen names entirely on device. Ask for the next public page
      // only after an explicit More, without sending IDs of visited places.
      for(let page=0;page<32;page++){
        const result=await catalog.search(keys,stop,page);
        if(!Array.isArray(result?.items)||result.items.length>24)throw Error('invalid catalogue');
        guard();
        if(result.local)throw Error('Expected an online catalogue');
        all.push(...result.items);
        cards=selection(all,topics,limit,seen);
        if(!seen||cards.length>=limit||!keys.some(key=>result.items.filter(
          row=>row?.key===key&&row.atlas===1).length===6))break;
      }
    }catch{unavailable=true}
    guard();
  }
  // An explicit More request consumes unseen cards first.
  const missing=topics.filter(t=>!cards.some(c=>t.key===c.key));
  // Reserve at least one slot per missing destination.
  if(!seen)cards=cards.slice(0,limit-missing.length);
  let cached=cards.length?recalled(input,topics,cards):undefined;
  // A fresh text-only card can answer a general request, but it does
  // not satisfy a request that explicitly asks for photos.
  const needsPhoto=input.dialogue&&/照片|相片|图片|实景图|配图/u.test(input.question);
  const liveFields=[];
  if(/门票|票价/u.test(input.question))liveFields.push('fee');
  if(/开放时[间段]|营业时间/u.test(input.question))liveFields.push('hours');
  const satisfied=c=>currentEnough(c)&&(!needsPhoto||!!c.photo)&&
    (c.atlas!==1||liveFields.every(k=>c[k]));
  if(cached&&(seen||!missing.length&&cards.every(satisfied)))return cached;
  let saved=0;
  async function publish(items){
    if(!items.length||!(options.publicTrip.canPublish?.()??true))return;
    guard();
    if(input.dialogue)progress?.({stage:'checking',update:'正在同步已核实的公开资料'});
    try{
      const out=await catalog.publish(items,AbortSignal.any([signal,AbortSignal.timeout(3200)]));
      if(!Number.isInteger(out?.saved)||out.saved<0||out.saved>items.length)throw Error('invalid contribution');
      saved+=out.saved;
    }catch{unavailable=true}
    guard();
  }
  if(cached&&needsPhoto&&!missing.length&&cards.every(currentEnough)&&options.nativeImage&&recoverCover){
    progress?.({stage:'checking',preview:structuredClone(cached),text:cached.shape.answer});
    const stop=AbortSignal.any([signal,AbortSignal.timeout(12000)]);
    const fixed=[];
    await Promise.all(cards.filter(c=>!c.photo).map(async c=>{
      try{
        const picture=await recoverCover(c,stop,options);
        const photo=photoRef(picture,c.name);
        if(!stop.aborted&&photo?.page===c.source){
          c.photo=photo;
          fixed.push(publicCard(c));
        }
      }catch{/* Leave unresolved photos to the usual lookup. */}
    }));
    guard();
    if(fixed.length){
      cached=recalled(input,topics,cards);
      progress?.({stage:'checking',preview:structuredClone(cached),text:cached.shape.answer});
      await publish(fixed);
      cached.catalog={...cached.catalog,saved,...unavailable&&{offline:'connection'}};
      if(cards.every(satisfied))return cached;
    }
  }
  if(cached&&!connection?.connectionId){
    cached.shape.check.push('部分地点或资料待补充，连接 Agent 后可继续核对。');
    return cached;
  }
  if(cached)progress?.({stage:'checking',preview:structuredClone(cached),text:cached.shape.answer});
  const refresh=missing.length&&!input.dialogue?[]:cards.filter(c=>!satisfied(c));
  const focus=missing.map(t=>t.city).join('、');
  const job={facts,interest:topics[0].interest,limit:missing.length?limit-cards.length:limit,
    missing,places:options.publicTrip.places,canEnrich:()=>{guard();return options.publicTrip.canPublish?.()??true},
    guide:focus&&!seen?(cached?'已有部分结果，本次只补这些目的地：'+focus+'。':'用户点名的目的地分别覆盖。')+
      '地区写所在国家和城市，原名用当地全名，优先有公开参观资料的地点。':'',
    seed:refresh.length?{area:cached.shape.area,picks:refresh.map(c=>[c.name,c.play,c.region,c.kind,c.local,c.reason])}:undefined};
  if(input.dialogue){
    // Supply only the public gaps. The provider owns the conversation,
    // including any clarification and all research for those gaps.
    const gaps=refresh.map(c=>[c.name,c.region,
      (currentEnough(c)?['photo',...liveFields]:['photo','fee','hours']).filter(k=>!c[k])]);
    job.guide=[missing.length&&cached&&'已展示其他地区的公开卡片，尚缺'+focus+'的资料。',
      gaps.length&&'已展示地点中仍缺的资料为'+JSON.stringify(gaps)+'。'].filter(Boolean).join('');
    job.contribute=!!catalog;
    if(catalog&&!seen&&input.mode==='ideas'&&missing.length&&!refresh.length&&wantsPlaces(input.question,topics)){
      job.discovery=missing;
    }
  }
  let result;
  try{
    result=await generate(input,{...options,catalogJob:job,progress:cached&&progress?update=>{
      if(update.preview?.shape?.places?.length)update={...update,preview:combine(structuredClone(update.preview),cached,input.dialogue?36:limit,input.dialogue)};
      progress(update);
    }:progress});
  }catch(error){
    guard();
    if(!cached)throw error;
    cached.shape.check.push('补充地点资料未完成，先显示已收录的公开内容。');
    return cached;
  }
  guard();
  if(!result.shape||!result.shape.places.length&&!cached)return result;
  result=combine(result,cached,input.dialogue?36:limit,input.dialogue);
  if(catalog)await publish(cardsToPublish(topics,result.shape,facts,cards,options.publicTrip.cover));
  result.catalog={reused:result.catalog?.reused??0,saved,
    ...(!catalog||unavailable)?{offline:'connection'}:{}};
  return result;
}
