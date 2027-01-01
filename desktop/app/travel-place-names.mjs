// The graph has two different edges: verified spellings can identify one
// place. A walking route or boarding point can only suggest another stop.
import {areaOf,publicAreas,stopName,destinationArea,normalizeScope,catalogVenues} from './travel-query.mjs';
import guideLinks from './travel-guide-links.json' with {type:'json'};

// The main building closed after May 6, 2026 for reconstruction.
// The street shops continue to trade. Recheck https://fujiidaimaru.co.jp/
// before lifting this notice. A new snapshot alone cannot prove reopening.
export function mapClosure(card,source,lon,lat){
  // The old department store, not Kyoto's main branch or the satellite
  // shop. Only the known 2026-12-29 snapshot is evidence for an old
  // receipt that retained the abbreviated brand instead of the full name.
  // https://www.nikkei.com/article/DGXZQOUF31BCF0R30C26A7000000/
  if(source==='https://www.openstreetmap.org/node/1969966006'&&lon===135.6762952&&lat===34.9620238&&
    card.kind==='百货商店'&&/^日本·京都市?$/u.test(card.region)&&
    (card.name==='高島屋洛西店'&&card.local===card.name||
      card.name==='高島屋'&&card.local===card.name&&card.profile?.catalogAt==='2026-12-29T21:22:51.000Z'))
    return '高岛屋洛西店已于 2026 年 8 月 3 日闭店。';
  return source==='https://www.openstreetmap.org/way/205749231'&&card.name==='藤井大丸'&&
    card.local==='藤井大丸'&&card.kind==='百货商店'&&/^日本·京都市?$/u.test(card.region)&&
    lon===135.7666203&&lat===35.0032669
    ?'本馆自 2026 年 5 月起因重建暂停营业，请先核对复业公告。':'';
}

// Only the exact old publication can be affected. Undefined keeps the input.
// Null withholds an offshore pin. Never infer a route from a photo or silently
// substitute a different provider's location (e.g. OSM node 11465792412).
export function publicationPosition(card,source,lon,lat){
  if(lon===110.38916667&&lat===20.07916667&&card.name==='海口假日海滩'&&card.region==='中国·海南·海口'&&
    source==='https://zh.wikipedia.org/wiki/'+encodeURIComponent('假日海滩'))return null;
  // The cited article itself specifies 34°28′0.44″N 135°49′34.14″E
  // (verified 2027-01-01). The old decimal latitude was 3 minutes south.
  if(lon===135.82615&&lat===34.41678889&&card.name==='明日香石舞台古坟'&&card.region==='日本·奈良'&&
    card.local==='Ishibutai Kofun'&&(card.kind===undefined||card.kind==='遗址')&&
    source==='https://zh.wikipedia.org/wiki/'+encodeURIComponent('石舞台古墳'))return [lon,34.46678889];
}

// OSM's pin and the Osaka branch page agree on Shinsaibashi. The old
// address fields identify Umeda. Do not substitute another source's address
// or hide a corrected snapshot. https://shop.pokemon.co.jp/ja/shop/pokemoncafe-osaka/
export function branchAddressWarning(name,source,lon,lat,address){
  return name==='ポケモンカフェ オーサカDX'&&source==='https://www.openstreetmap.org/node/7012998620'&&
    lon===135.5007617&&lat===34.6731251&&/^大阪市北区梅田3 ?1$/u.test(address)
    ?'地图地址与门店信息有冲突，请按店名核对入口。':'';
}

// The tea caddy shop and the café have separate addresses. Never move a
// saved pin between them. https://www.kaikado.jp/information/
export function misplacedCafe(card,source,lon,lat){
  return card.name==='開化堂'&&card.kind==='咖啡'&&/^日本·京都市?$/u.test(card.region)&&source==='https://www.openstreetmap.org/node/5123253922'&&
    lon===135.7676239&&lat===34.9930405;
}
export const cafePhoto={
  page:'https://www.kaikado-cafe.jp/',url:'https://www.kaikado-cafe.jp/images/header_img01.jpg',
  credit:'Kaikado Café',caption:'開化堂カフェ'
};

const forms=new Map(('閣阁 禪禅 瀨濑 瀬濑 釋释 賀贺 歴历 歷历 滿满 満满 邊边 辺边 萬万 參参 営营 貓猫 岡冈 兒儿 児儿 飯饭 場场 溫温 寧宁 産产 鐵铁 鉄铁 館馆 園园 樂乐 櫻樱 桜樱 島岛 觀观 観观 來来 東东 龍龙 竜龙 會会 見见 區区 門门 關关 関关 內内 驛駅 廣广 広广 廳厅 舗铺 舖铺 濱滨 浜滨 灣湾 橋桥 穂穗 巖岩 澤泽 沢泽 遊游 覧览 覽览 嵐岚 藝艺 國国 畫画 臺台 雲云 湯汤 長长 貴贵 壽寿 階阶 豐丰 豊丰 藍蓝 發发 稲稻 遺遗 積积 縣县 県县 術术 鎮镇 廟庙 燈灯 條条 銀银').split(' ').map(pair=>[...pair]));
// Display filters can share glyph variants without applying stop aliases
// or treating the resulting text as proof that two places are identical.
export const placeCharacters=value=>value.replace(/\p{Script=Han}/gu,v=>forms.get(v)||v);
export function foldedName(value){
  return typeof value==='string'?placeCharacters(stopName(value).normalize('NFKC').replace(/[・·\s._'’\-‐‑–]/gu,'')
    .replace(/[ōūāīē]/gu,v=>v.normalize('NFD')[0])):'';
}

const slope3={area:'京都',name:'三年坂',native:'産寧坂',forms:['三宁坂','三寧坂','三年阪','产宁坂','産寧坂','三年坂','Sannei-zaka','Sannen-zaka','Three-year Slope','さんねいざか','さんねんざか']};
const slope2={area:'京都',name:'二年坂',native:'二寧坂',forms:['二宁坂','二寧坂','二年阪','二年坂','Ninen-zaka','Two-year Slope','にねんざか']};
const spring={area:'富山',name:'大牧温泉',native:'大牧温泉',forms:['大牧温泉','大牧溫泉','Omaki Onsen','Oomaki Onsen','Ohmaki Onsen','大牧温泉观光旅馆','大牧温泉観光旅館','おおまきおんせん']};
const pier={area:'富山',name:'小牧港',native:'小牧港',forms:['庄川峡游览小牧港','庄川峡游览船小牧港','庄川游览船小牧港','庄川峡遊覧船 小牧港','庄川遊覧船のりば','庄川遊覧船乗り場','庄川峡遊覧船乗り場','小牧港乘船处','小牧港码头','小牧港','Komaki Port']};
const walk={area:'京都',name:'三年坂与二年坂',forms:['三年二坂','二年三坂','二三年坂','三年坂二年坂','二年坂三年坂','二年坂和三年坂','三年坂和二年坂','二年坂与三年坂','三年坂与二年坂','三年坂、二年坂','二年坂、三年坂']};
const boat={area:'富山',name:'庄川峡游览船',forms:['庄川峡游览船','庄川峡游船','庄川遊覧船','庄川峡遊覧船','庄川峡游览船大牧温泉线']};
// The public OSM names alternate between the temple and its familiar
// name. The separate pavilions (金閣 and 銀閣) are not aliases of the site.
const kinkaku={area:'京都',name:'金阁寺',native:'金閣寺',forms:['金阁寺','金閣寺','鹿苑寺','Kinkaku-ji','きんかくじ']};
const ginkaku={area:'京都',name:'银阁寺',native:'銀閣寺',forms:['银阁寺','銀閣寺','慈照寺','Ginkaku-ji','Ginkaku-ji temple','ぎんかくじ']};
const names=[slope3,slope2,spring,pier,walk,boat,kinkaku,ginkaku];
const known=new Map(names.flatMap(place=>place.forms.map(form=>[foldedName(form),place])));
const guideAreas=new Set(guideLinks.flatMap(r=>r.region.split('·').slice(1)));
// "弘前温泉" is an area and an interest, not a one-character spelling
// correction for a particular hotel. Only strip a complete public label.
export function guideAreaRequest(line){
  const match=line.normalize('NFKC').trim().replace(/^(?:请|帮我)?(?:推荐一下|推荐|查一下|找一下|找|查|搜|看看)/u,'')
    .replace(/[?!。]+$/u,'').match(/^(.+?)(?:的|周边的?|附近的?|一带的?|周围的?|有哪些|有什么)?(?:玩法|攻略|怎么玩|怎么游|景点|景點|好玩的地方|好玩|哪里好玩|周边|周围|附近|温泉|溫泉|泡汤|泡湯|美食|美术馆|博物馆|住宿|旅[館馆]|酒店|民宿|温泉旅[馆館]|温泉酒店|温泉住宿|住哪(?:家|里)?)(?:推荐|攻略|有哪些)?$/u);
  const city=match&&guideAreaLabel(match[1]);
  return !!city&&guideAreas.has(city);
}
export function guideAreaLabel(value){
  const label=normalizeScope(value);
  return destinationArea(label)?.city||destinationArea(label.replace(/^(?:日本·?)?(?:秋田|青森)·?(?=.{2})/u,''))?.city&&areaOf(label);
}
const targets=new Map([[walk,[slope3,slope2]],[boat,[pier,spring]],[spring,[spring,pier]],[pier,[pier,spring]]]);
export function placeName(name,region=''){
  const key=foldedName(name);
  const part=key.replace(/^日本/u,'');
  const place=known.get(key)||names.find(p=>{
    if(!part.startsWith(p.area))return false;
    const suffix=part.slice(p.area.length);
    if(p.area==='富山'&&suffix.startsWith('市'))return false;
    return known.get(suffix.replace(/^(?:府|市|县)?(?:的|の)?/u,''))===p;
  });
  if(!place)return;
  if(!region)return place;
  const areas=publicAreas(region);
  if(areas.some(p=>p.country!=='日本'||p.city!=='日本'&&p.city!==place.area))return;
  if(place.area==='富山'&&/富山市/.test(region))return;
  if(areaOf(region)===place.area||place.area==='富山'&&/^(?:日本·)?(?:砺波|南砺)市?$/.test(region))return place;
}

// Name variants may narrow a candidate set. Identity also requires region,
// compatible branches and corroboration checked by the caller.
export function nameIdentity(name,region){
  return placeName(name,region)?.name||foldedName(name);
}

export function mappedStops(name,region){
  const p=placeName(name,region);
  return p?(targets.get(p)||[p]):[];
}

export function nameNotice(group,cards){
  if(!group?.primary||!cards.length)return '';
  const note=connectionNote(cards[0].name,cards[0].region);
  const missing=note&&group.named?.includes(group.primary)&&
    !cards.some(c=>nameIdentity(group.primary,c.region)===nameIdentity(c.name,c.region));
  const correction=group.approximate?'按相近地名找到了「'+group.primary+'」，请核对是否为你想找的地点。':
    missing?'暂未找到「'+group.primary+'」的独立定位。下方展示关联地点。':'';
  const conflict=group.named?.length===1&&cards.length>1?
    '同名地点有多个定位，已分别显示。导航前请核对地址和入口。':'';
  return correction+conflict+(note?.text||'');
}

export function connectionNote(name,region){
  const p=placeName(name,region);
  if(p===slope3||p===slope2)return {text:'三年坂（産寧坂）和二年坂（二寧坂）相接，可步行串游。',alias:p.native};
  if(p===spring||p===pier)return {text:'前往大牧温泉，从庄川峡游览船小牧港上船，到大牧港下船。小牧港乘船处在富山県砺波市庄川町小牧73番地5，请另核对往返船班。',
    access:['小牧港 · 乘船处与交通','https://shogawa-yuran.co.jp/access/'],
    link:['庄川峡游览船 · 航线及班次','https://shogawa-yuran.co.jp/timetable/']};
}

// Previously saved favourites keep their original keys. Only a new, unique
// cloud / map comparison with both public pins can establish a cross-link.
export function pinnedAlias(a,b){
  const source=/^https:\/\/www\.openstreetmap\.org\/(?:way|node|relation)\/[1-9]\d*$/;
  if(!a.source||!b.source||source.test(a.source)===source.test(b.source)||
    ![a.x,a.y,b.x,b.y].every(Number.isFinite)||!areaOf(a.region)||areaOf(a.region)!==areaOf(b.region))return false;
  if(!publicAreas(a.region).every(r=>r.country==='日本')||!publicAreas(b.region).every(r=>r.country==='日本'))return false;
  if(Math.hypot((a.x-b.x)*Math.cos(a.y*Math.PI/180),a.y-b.y)*111320>130)return false;
  if([a,b].some(r=>[r.kind,r.name,r.local].some(v=>/餐饮|餐厅|酒店|商店|咖啡|本店|分店|支店|别馆|別館|旅馆|商场|店$|branch/iu.test(v))))return false;
  const left=placeName(a.name,a.region),right=placeName(b.name,b.region);
  if(left&&right&&left!==right)return false;
  const labels=r=>[r.name,r.local].map(n=>nameIdentity(n,r.region)).filter(n=>n.length>=3);
  const names=labels(a);
  return labels(b).some(n=>names.includes(n));
}

// Only a whole public stop or a short explicit lookup, never prose, saved
// preferences, an exclusion or an instruction containing a private address.
export function requestedSpelling(q,allowRouteTitle=false){
  if(typeof q!=='string'||q.length>100||!allowRouteTitle&&q.includes('路线')||
    /[\r\n@]|https?:|不要(?!联网)|不想|排除|不去|避开|除了|只记|记录|下次|附近|周边|以外|行程|[0-9]{7}/u.test(q))return;
  return q.normalize('NFKC').trim()
    .replace(/^(?:(?:只|仅)(?:查询|搜索|使用|查|搜|用|在)?本机(?:地图)?|只查\s*OpenStreetMap|只查云库|禁止联网|断网|离线(?:查|模式)?)[,，\s]*/iu,'')
    .replace(/[,，]\s*(?:(?:只|仅)(?:查询|搜索|使用|查|搜|用|在)?本机(?:地图)?|只查\s*OpenStreetMap|只查云库|禁止联网|离线(?:使用|模式)?|断网|不要联网)[。!！]?$/iu,'')
    .replace(/^(?:请|我想|帮我|想)?(?:推荐一下|推荐|介绍一下|介绍|查一下|搜一下|找一下|看看|查查|查询|搜索|想去|了解|游览|去|查|搜|找)/u,'')
    .replace(/[?？。!！,，]+$/u,'').replace(/(?:的照片|的实景|的景点|怎么样|值得去吗|好玩吗)$/u,'').trim();
}

export function namedRequest(q,area=''){
  const word=requestedSpelling(q);
  if(!word)return;
  const target=placeName(word);
  if(!target)return;
  const scope=areaOf(area);
  if(scope&&scope!=='日本'&&scope!==target.area&&areaOf(word)!==target.area)return;
  if(target.area==='富山'&&/富山市/.test(area))return;
  return target;
}

// At most one edit (including a transposition). Never use this for merging,
// address matching, or eliminating a user's selection.
export function nearSpelling(a,b){
  if(a===b||Math.abs(a.length-b.length)>1||a[0]!==b[0]||Math.min(a.length,b.length)<(/[\u3400-\u9fff]/u.test(a)?4:6))return false;
  if(/\d/u.test(a+b)||/分店|支店|本店|别馆|別館|店$|branch|station|酒店|旅馆|机场|港$|站$/iu.test(a)||
    /分店|支店|本店|别馆|別館|店$|branch|station|酒店|旅馆|机场|港$|站$/iu.test(b))return false;
  let n=1;
  while(n<a.length&&a[n]===b[n])n++;
  if(a.length!==b.length)return a.length>b.length?a.slice(n+1)===b.slice(n):a.slice(n)===b.slice(n+1);
  return a.slice(n+1)===b.slice(n+1)||a[n]===b[n+1]&&a[n+1]===b[n]&&a.slice(n+2)===b.slice(n+2);
}

export const publicLabel=/^[-\p{L}\p{M}\p{N} .・ー&＆'’()（）]{2,96}$/u;

// Both the UI router and native menu use this in-memory, public-only index.
// Loading it does not start a provider, grant a lookup, or persist a draft.
export function createNameIndex(load){
  let lexicon;
  const exactIndex=new Map(),nearIndex=new Map();
  function subjects(){
    if(lexicon)return lexicon;
    lexicon=load().map(([name,region,,...aliases])=>{
      const forms=[name,...aliases];
      return {name,region,area:region.split('·').at(-1),forms,keys:forms.map(foldedName)};
    });
    // Standalone guides have no album. They share name resolution with
    // photographed places, never the photo or a point of a similarly named inn.
    for(const {forms,region} of guideLinks){
      const area=areaOf(region);
      lexicon.push({name:forms[0],region,area,forms,keys:forms.map(foldedName)});
    }
    for(const row of lexicon)for(const term of new Set(row.keys)){
      if(!exactIndex.has(term))exactIndex.set(term,[]);
      exactIndex.get(term).push(row);
      const bucket=term[0]+'|'+term.length;
      if(!nearIndex.has(bucket))nearIndex.set(bucket,new Set());
      nearIndex.get(bucket).add(row);
    }
    return lexicon;
  }

  function resolveName(value,region='',approximate=true){
    const mapped=mappedStops(value,region);
    if(mapped.length)return {items:mapped};
    if(typeof value!=='string'||value.length>96||/本人|私人|个人|我家|订单|住址|密码|下次|排除|附近|周边|分店|支店|餐厅|电话|不要|不想|查找|推荐|\d{7}/u.test(value))return;
    // Commas and Japanese title marks can be part of an indexed name.
    // Only an exact spelling can use them, never a fuzzy or raw local query.
    const literal=publicLabel.test(value);
    if(!literal&&!publicLabel.test(value.replace(/[,，「」!！+＋]/gu,'')))return;
    const term=foldedName(value);
    if(term.length<2||term.length>70)return;
    const area=areaOf(region);
    const scope=publicAreas(region);
    subjects();
    const matches=row=>(!area||row.area===area||row.region.split('·').includes(area))&&
      (!region||scope.length&&scope.every(a=>a.country===row.region.split('·')[0]));
    const exact=(exactIndex.get(term)??[]).filter(matches);
    if(exact.length)return exact.length===1?{items:exact}:undefined;
    if(!literal||!approximate||term.length<4||guideAreaRequest(value)||/酒店|旅館|旅馆|民宿|温泉宿/u.test(value))return;
    const nearby=new Set();
    for(const n of [term.length-1,term.length,term.length+1])
      for(const row of nearIndex.get(term[0]+'|'+n)??[])nearby.add(row);
    const close=[...nearby].filter(row=>matches(row)&&row.keys.some(key=>nearSpelling(term,key)));
    // A complete city + category is not a misspelling of one landmark.
    // Exact names such as 奈良公园 were resolved above. Keep 大阪公园
    // available for the park menu even when the user prohibits networking.
    if(close.length===1&&!catalogVenues(value,region)?.types)return {items:close,approximate:true};
  }

  // The reviewed subject/alias index is shared by both providers. Do not use
  // an approximate candidate for identity, even if there is just one.
  function providerName(value,region){
    const known=placeName(value,region);
    if(known)return known.name;
    const term=foldedName(value);
    subjects();
    if(!exactIndex.has(term))return term;
    const exact=resolveName(value,region,false);
    return exact?.items.length===1?foldedName(exact.items[0].name):term;
  }

  // An exact public alias or one unique correction can narrow this turn's
  // menu. Ambiguous spellings never expand into a city-wide query here.
  function directLookup(question,region){
    const mapped=namedRequest(question,region);
    if(mapped)return {area:mapped.area,items:mappedStops(mapped.name,mapped.area),primary:mapped.name};
    const word=requestedSpelling(question,true);
    if(!word||word.length>96)return;
    if(/^(?:景点|景区|美食|景點|餐廳|咖啡店|温泉|酒吧|购物中心)$/u.test(word))return;
    // An embedded place word can be misleading (小石川后乐园 in Tokyo).
    // Check the entire reviewed spelling in the supplied scope first.
    const full=resolveName(word,region,false);
    const stop=full?.items[0];
    if(stop?.region?.startsWith('日本·')&&areaOf(stop.region)===stop.area)
      return {...full,area:stop.area,primary:stop.name};
    if(guideAreaRequest(word))return;
    // No approximate match for a route request or a route title.
    if(word.includes('路线'))return;
    if(/[、,和与及]/u.test(word)){
      const parts=word.split(/(?:、|,|和|与|及)/u).map(v=>v.trim());
      if(parts.length>=2&&parts.length<=4&&parts.every(Boolean)){
        const labels=parts.map(value=>directLookup(value,region));
        if(labels.every(p=>p&&!p.approximate&&p.area===labels[0].area)){
          const items=[...new Set(labels.flatMap(p=>p.items))];
          if(items.length<=4)return {area:labels[0].area,items,primary:labels[0].primary};
        }
      }
    }
    if(!publicLabel.test(word))return;
    const city=areaOf(word)||areaOf(region);
    // Match the full name first (京都铁道博物馆). Remove only a verified
    // leading area before looking up 京都的清水寺. Never strip a branch.
    const qualified=word.replace(/^日本/u,'');
    const rest=city&&qualified.startsWith(city)&&qualified.slice(city.length).replace(/^(?:市|府|県|县)?(?:的|の)?/u,'');
    const exact=resolveName(word,city,false);
    const match=exact||rest&&resolveName(rest,city,false)||resolveName(word,city)||rest&&resolveName(rest,city);
    const target=match?.items?.[0];
    if(!target||!target.region?.startsWith('日本·')||areaOf(target.region)!==target.area)return;
    return {...match,area:target.area,primary:target.name};
  }

  function namedIntent(q){
    if(typeof q!=='string'||q.length>100||
      !/(?:推荐|看看|搜一下|找一下|查一下|介绍|想去|游览|值得去吗|好玩吗|的照片|的实景|怎么样|^(?:请|帮我)?(?:搜索|查|搜|找))/u.test(q))return false;
    return !!directLookup(q);
  }
  return {directLookup,resolveName,providerName,namedIntent};
}
