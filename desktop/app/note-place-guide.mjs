import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {promisify} from 'node:util';
import {publicKnowledgeUrl,readPublicKnowledgeSource} from './knowledge-source.mjs';

const runBrowser=promisify(execFile);
const wiki='https://zh.wikipedia.org';
const text=value=>typeof value==='string'?value.trim():'';
const web=value=>{try{const u=new URL(value);return ['https:','http:'].includes(u.protocol) && !u.username && !u.password?u.href:undefined;}catch{return undefined;}};
const article=(site,title)=>site+'/wiki/'+encodeURIComponent(title.replaceAll(' ','_'));
const wikiParams={action:'query',format:'json',formatversion:'2'};
function api(site, params) {
  const url=new URL('/w/api.php',site);
  url.search=new URLSearchParams({...wikiParams,...params}).toString();
  return url;
}

function titles(label) {
  const names=[label];
  // Imported itineraries sometimes append a Romanized name to a local name.
  const local=label.match(/^([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}・ー]+)\s+[A-Za-z]/u)?.[1];
  if(local)names.push(local);
  // Common imported labels include the official name followed by its translation,
  // or a comma-delimited city from a directions link.
  const latin=label.match(/^([A-Za-z][A-Za-z.’' -]+[A-Za-z])\s+[\p{Script=Han}]/u)?.[1];
  if(latin && latin.trim().split(/\s+/).length>=2)names.push(latin.trim());
  const venue=label.split(/[,，]/)[0].trim();
  if(venue!==label && venue.length>2)names.push(venue);
  return [...new Set(names)];
}

async function wikiPage(get,place,site=wiki) {
  const names=titles(place.label);
  const data=await get(api(site,{titles:names.join('|'),redirects:'1',converttitles:'1',variant:'zh-cn',
    prop:'extracts|pageimages|pageprops|coordinates',explaintext:'1',exchars:'5000',pithumbsize:'780',pilicense:'free'}));
  const page=data.query?.pages?.find(p=>{
    if (p.missing || !p.extract || 'disambiguation' in (p.pageprops??{}))return false;
    const parts=place.label.split(/[,，]/).map(v=>v.trim()).filter(Boolean);
    const c=p.coordinates?.[0];
    if(parts.length>1 && !Number.isFinite(place.lat)) {
      // An unqualified article (including a redirect) must identify the requested city.
      const content=(p.title+' '+p.extract).toLowerCase();
      if(!parts.slice(1).some(part=>content.includes(part.toLowerCase())))return false;
    }
    return !c || !Number.isFinite(place.lat) || !Number.isFinite(place.lon) ||
      Math.hypot(c.lat-place.lat,(c.lon-place.lon)*Math.cos(place.lat*Math.PI/180))<0.25;
  });
  return page?{...page,site}:undefined;
}

const trimWiki=s=>s.replace(/<!--[^]*?-->/g,'').replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g,'$1').replace(/''+/g,'').trim();
async function travelListing(get,id,language) {
  const guide='https://'+language+'.wikivoyage.org';
  if(!/^Q\d+$/.test(id))return;
  // Match the listing's own Wikidata entity, not mentions of a nearby attraction.
  const data=await get(api(guide,{generator:'search',gsrsearch:'insource:"'+id+'"',gsrlimit:'2',prop:'revisions',rvprop:'content',rvslots:'main'}));
  for(const page of data.query?.pages??[]) {
    const markup=page.revisions?.[0]?.slots?.main?.content??'';
    for(const block of markup.matchAll(/\{\{(?:see|do|eat|sleep|buy|drink|listing)\s*\|([^]*?)\}\}/gi)){
      const fields=Object.fromEntries(Array.from(block[1].matchAll(/(?:^|\|)\s*(\w+)\s*=\s*([^]*?)(?=\|\s*\w+\s*=|$)/g),m=>[m[1].toLowerCase(),trimWiki(m[2])]));
      if(fields.wikidata!==id)continue;
      const plain=key=>fields[key] && !/[{}<>]/.test(fields[key])?fields[key].slice(0,850):undefined;
      return {text:plain('content'),access:plain('directions'),url:web(fields.url),source:article(guide,page.title),image:plain('image')};
    }
  }
}

async function placeMetadata(get,id) {
  if(!/^Q\d+$/.test(id))return;
  const params=new URLSearchParams({action:'wbgetentities',ids:id,props:'claims|descriptions',languages:'zh-cn|zh|en',format:'json'});
  const result=await get('https://www.wikidata.org/w/api.php?'+params);
  const entity=result.entities?.[id];
  function claim(property) {
    const entries=(entity?.claims?.[property]??[]).filter(row=>row.rank!=='deprecated');
    return (entries.find(row=>row.rank==='preferred')??entries[0])?.mainsnak?.datavalue?.value;
  }
  const description=entity?.descriptions?.['zh-cn']?.value??entity?.descriptions?.zh?.value;
  return {website:web(claim('P856')),point:claim('P625'),description};
}

// Only photos explicitly tagged as depicting this Wikidata entity belong in its gallery.
async function depictedPhotos(get,id) {
  if(!/^Q\d+$/.test(id))return [];
  const response=await get(api('https://commons.wikimedia.org',{generator:'search',gsrnamespace:'6',gsrlimit:'6',
    gsrsearch:'haswbstatement:P180='+id+' filetype:bitmap',prop:'imageinfo',iiprop:'url|mime|extmetadata',
    iiurlwidth:'960',iiextmetadatafilter:'Artist|LicenseShortName'}));
  return (response.query?.pages ?? []).sort((a,b)=>a.index-b.index).flatMap(page=>{
    const file=page.imageinfo?.[0];
    if(!/^image\/(jpeg|png|webp)$/.test(file?.mime) ||
      !/^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\//.test(file.thumburl) ||
      !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(file.descriptionurl))return [];
    const license=file.extmetadata?.LicenseShortName?.value;
    const artist=file.extmetadata?.Artist?.value?.replace(/<[^>]*>/g,'').replaceAll('&amp;','&').trim();
    if(!license || !artist)return [];
    return [{url:file.thumburl,source:file.descriptionurl,credit:artist+' · '+license}];
  });
}

function sameLocation(point,place) {
  if(!Number.isFinite(place.lat) || !Number.isFinite(place.lon))return true;
  return point && Math.hypot(point.latitude-place.lat,(point.longitude-place.lon)*Math.cos(place.lat*Math.PI/180))<0.08;
}

function wikiContent(page) {
  const intro=page.extract.split(/\n={2,}/)[0].trim();
  const sentences=intro.match(/[^。！？\n]+(?:[。！？]|$)/g)?.map(s=>s.trim()).filter(Boolean)??[];
  const relevant=sentences.slice(1).filter(s=>/景观|景觀|游览|遊覽|名所|可以|参拜|參拜|登山|步道|参观|參觀|展览|红叶|紅葉|赏|觀景|绘马|繪馬|滑雪|温泉|温室/.test(s));
  const sections=[...page.extract.matchAll(/(?:^|\n)(={2,})\s*([^=\n]+?)\s*\1\s*\n([^]*?)(?=\n={2,}|$)/g)]
    .filter(m=>/交通|参观|參觀|景点|景點|登山|看点|看點|游览|遊覽|活动|活動|境内|境內|设施|設施/.test(m[2]));
  return {summary:(sentences[0]??intro).slice(0,450),items:[...relevant.slice(0,3).map(value=>({text:value})),
    ...sections.slice(0,2).map(m=>({heading:m[2],text:m[3].trim().slice(0,360)}))].filter(v=>v.text)};
}

// Used by both the map pin and its detail card, including in the isolated browser frame.
export function matchGooglePlace(place, candidates) {
  const words = value => (value || '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const parts = place.label.split(/[,，]/);
  const label = words(place.label);
  const anchor = words(parts[0]);
  const aliases = parts.map((_, i) => words(parts.slice(0, i + 1).join(',')).join(' '));
  const filler = new Set(('a an and at by de in of on the hotel hotels inn resort suites spa club grand royal city centre center ' +
    'central new old park palace international airport station restaurant').split(' '));
  const distinctive = new Set(anchor.filter(word => word.length > 1 && !filler.has(word) && /\p{L}/u.test(word)));
  // Bilingual stop headings sometimes append the local name after the official one.
  if (/\p{Script=Han}/u.test(parts[0]) && /\p{Script=Latin}/u.test(parts[0])) {
    const latin=anchor.filter(word=>/\p{Script=Latin}/u.test(word));
    if (latin.filter(word=>word.length>1 && !filler.has(word)).length>=2) aliases.push(latin.join(' '));
  }
  const address = words(place.address);
  const known = Number.isFinite(place.lat) && Number.isFinite(place.lon);
  function distance(candidate) {
    if (!Number.isFinite(candidate.location?.latitude) || !Number.isFinite(candidate.location?.longitude)) return Infinity;
    const longitude = (candidate.location.longitude - place.lon + 540) % 360 - 180;
    return 111320 * Math.hypot(candidate.location.latitude - place.lat, longitude * Math.cos(place.lat * Math.PI / 180));
  }
  const matches = candidates.filter(candidate => {
    const name = words(candidate.displayName?.text);
    if (!name.length) return false;
    const metres = known ? distance(candidate) : undefined;
    if (aliases.includes(name.join(' '))) {
      // A generic label followed by its city is not a distinctive business name.
      return (parts.length === 1 || distinctive.size > 0) && (!known || metres < 550);
    }
    // Changing qualifiers after a distinctive name is common when venues rebrand.
    // Require the whole old name prefix and only qualifiers already present in the saved label.
    if (distinctive.size < 2 || name.length <= anchor.length ||
        !anchor.every((word, index) => word === name[index]) ||
        !name.slice(anchor.length).every(word => label.includes(word))) return false;
    if (known) return metres <= 120;
    // A city or street alone can also describe a competing establishment.
    return address.length >= 4 && address.some(word => /\d/.test(word)) &&
      address.join(' ') === words(candidate.formattedAddress).join(' ');
  });
  return matches.length === 1 ? matches[0] : undefined;
}

// This function also runs inside the trusted loopback document used by browser-restricted Maps keys.
export async function googlePlaceGuide(place, request, matchPlace = matchGooglePlace) {
  const fields = ['id', 'displayName', 'location', 'formattedAddress', 'primaryTypeDisplayName', 'websiteUri',
    'googleMapsUri', 'internationalPhoneNumber', 'regularOpeningHours.weekdayDescriptions', 'editorialSummary',
    'rating', 'userRatingCount', 'photos', 'attributions'];
  const base = 'https://places.googleapis.com/v1/';
  const link = raw => {
    if (!raw) return;
    try {
      const url = new URL(raw.startsWith('//') ? 'https:' + raw : raw);
      if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href;
    } catch { /* Optional URLs can be absent or malformed. */ }
  };
  let record;
  if (place.placeId) {
    record = await request(base + 'places/' + encodeURIComponent(place.placeId) + '?languageCode=zh-CN', fields.join(','));
  } else {
    const hasCoordinates = Number.isFinite(place.lat) && Number.isFinite(place.lon);
    const body = {
      textQuery: place.address?.toLowerCase().includes(place.label.toLowerCase()) ? place.address : [place.label, place.address].filter(Boolean).join(' '),
      languageCode: /\p{Script=Han}/u.test(place.label) ? 'zh-CN' : 'en',
      pageSize: 3,
    };
    if (hasCoordinates) body.locationBias = {circle: {center: {latitude: place.lat, longitude: place.lon}, radius: 1000}};
    const results = await request(base + 'places:searchText', fields.map(f => 'places.' + f).join(','), body);
    record = matchPlace(place, results.places ?? []);
  }
  if (!record?.displayName?.text) return;
  const map = link(record.googleMapsUri);
  // Place Photos returns up to ten references per place. Resolve them independently:
  // an expired reference does not invalidate the other pictures or the place details.
  const references = new Map();
  for (const photo of record.photos ?? []) {
    if (/^places\/[\w-]+\/photos\/[\w-]+$/.test(photo?.name)) references.set(photo.name, photo);
    if (references.size === 10) break;
  }
  const mediaPhotos = await Promise.all(Array.from(references.values(), async photo => {
    const media = await request(base + photo.name + '/media?maxWidthPx=1200&skipHttpRedirect=true', 'photoUri').catch(() => undefined);
    const url = link(media?.photoUri);
    if (!url || !/^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(url)) return;
    const authors = (photo.authorAttributions ?? []).filter(a => a.displayName).map(a => ({
      name: a.displayName, url: link(a.uri), avatar: link(a.photoUri),
    }));
    return {url, authors, credit: authors.map(a => a.name).join('、') || 'Google Maps', source: link(photo.googleMapsUri) ?? map};
  }));
  const photos = mediaPhotos.filter(Boolean);
  return {
    title: record.displayName.text, lat: record.location?.latitude, lon: record.location?.longitude,
    category: record.primaryTypeDisplayName?.text, address: record.formattedAddress ?? place.address,
    summary: record.editorialSummary?.text, summaryProvider: 'Google Maps', summarySource: map,
    photos, ...(references.size && !photos.length && {photosUnavailable:true}), items: [], attributions: (record.attributions ?? []).filter(a => a.provider).map(a => ({name: a.provider, url: link(a.providerUri)})),
    hours: record.regularOpeningHours?.weekdayDescriptions, phone: record.internationalPhoneNumber,
    official: link(record.websiteUri), map, rating: record.rating, reviews: record.userRatingCount,
  };
}

export function createPlaceGuide(fetcher,getKey=async()=>undefined) {
  const cache=new Map();
  async function load(place) {
    const get=async(url,options={})=>{
      const headers=options.headers ?? {'User-Agent':'QuanDeck (https://github.com/Johnie198946/QuanDeck)',Accept:'application/json'};
      const r=await fetcher(url,{...options,headers,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8000)});
      if(!r.ok)throw Error('资料源暂时不可用');
      return r.json();
    };
    async function fetchGoogle() {
      if (place.wikiOnly) return;
      const key = await getKey();
      if (!key) return;
      return googlePlaceGuide(place, (url, mask, body) => get(url, {
        method: body ? 'POST' : 'GET',
        headers: {'Content-Type':'application/json', 'X-Goog-Api-Key':key, 'X-Goog-FieldMask':mask},
        body: JSON.stringify(body),
      }));
    }
    if (place.placeId) {
      const google = await fetchGoogle().catch(() => undefined);
      if (google) return google;
    }
    let page=await wikiPage(get,place).catch(()=>undefined) ??
      (/^[a-z]/i.test(place.label)?await wikiPage(get,place,'https://en.wikipedia.org').catch(()=>undefined):undefined);
    const id=page?.pageprops?.wikibase_item;
    const metadata=await placeMetadata(get,id).catch(()=>undefined);
    const c=page?.coordinates?.[0];
    const point=c?{latitude:c.lat,longitude:c.lon}:metadata?.point;
    if(page && !sameLocation(point,place))page=undefined;
    if (!page) {
      const google = !place.placeId && await fetchGoogle().catch(() => undefined);
      if (google) return google;
      throw Error('暂未找到与这个地点匹配的攻略。');
    }
    const [zhListing,enListing,depicted]=await Promise.all([
      travelListing(get,id,'zh').catch(()=>undefined),travelListing(get,id,'en').catch(()=>undefined),
      depictedPhotos(get,id).catch(()=>[]),
    ]);
    const listing=zhListing?.text?zhListing:enListing??zhListing;
    const source=article(page.site,page.title);
    const content=wikiContent(page);
    const img=page?.thumbnail?.source;
    const photos=[page?.pageimage && /^https:\/\/(?:thumb|upload)\.wikimedia\.org\//.test(img)?{url:img,credit:'图片署名与许可',source:article(new URL(img).pathname.startsWith('/wikipedia/commons/')?'https://commons.wikimedia.org':page.site,'File:'+page.pageimage)}:undefined].filter(Boolean);
    if(listing?.image && listing.image!==page?.pageimage) {
      const files=await get(api('https://commons.wikimedia.org',{titles:'File:'+listing.image,prop:'imageinfo',iiprop:'url',iiurlwidth:'480'})).catch(()=>undefined);
      const photo=files?.query?.pages?.[0]?.imageinfo?.[0];
      if(photo && /^https:\/\/(?:thumb|upload)\.wikimedia\.org\//.test(photo.thumburl))photos.push({url:photo.thumburl,credit:'Wikimedia Commons · 图片署名与许可',source:article('https://commons.wikimedia.org','File:'+listing.image)});
    }
    const photoSources=new Set(photos.map(photo=>photo.source));
    photos.push(...depicted.filter(photo=>!photoSources.has(photo.source)));
    const items=(content?.items??[]).map(item=>({...item,source,provider:'维基百科'}));
    if(listing?.text)items.push({text:listing.text,source:listing.source,provider:'Wikivoyage'});
    return {title:page.title,lat:point?.latitude,lon:point?.longitude,category:metadata?.description,address:place.address,
      summary:content.summary,summarySource:source,summaryProvider:'维基百科',items,photos,official:metadata?.website??listing?.url,
      access:listing?.access,accessSource:listing?.source};
  }
  return async input=>{
    const label=text(input?.label);
    if(!label || label.length>240 || label.includes('|'))throw Error('地点名称无效。');
    const place={label,wikiOnly:input.wikiOnly===true,address:text(input.address).slice(0,350),placeId:/^[\w-]{1,256}$/.test(input.placeId??'')?input.placeId:undefined,
      lat:Number.isFinite(input.lat)?input.lat:undefined,lon:Number.isFinite(input.lon)?input.lon:undefined};
    const k=JSON.stringify(place),old=cache.get(k);
    if(old && old.until>Date.now())return old.promise;
    if(cache.size>=64)cache.delete(cache.keys().next().value);
    const promise=load(place);
    cache.set(k,{promise,until:Date.now()+600000});
    try {
      const result = await promise;
      // Share in-flight requests, then keep only the encyclopedia results for reopening.
      if (result.summaryProvider === 'Google Maps' && cache.get(k)?.promise === promise) cache.delete(k);
      return result;
    } catch(e){if(cache.get(k)?.promise===promise)cache.delete(k);throw e;}
  };
}

// Search each place in a real browser. Read the destination pages separately
// through the bounded public-source reader; a search snippet is never a fact.
async function searchPlacePages(binary, query) {
  const url=new URL('https://www.bing.com/search');
  url.searchParams.set('q',query);
  const program=[
    'const task=await taskSpace("QuanDeck place research " + '+JSON.stringify(randomUUID())+');',
    'try {',
    'const page=task.page("p1");',
    'await page.goto('+JSON.stringify(url.href)+',{timeout:12000});',
    'await page.waitForFunction(() => document.querySelector("#b_results h2 a"),undefined,{timeout:6000}).catch(()=>{});',
    'const links=await page.evaluate(() => Array.from(document.querySelectorAll("#b_results h2 a"),a=>a.href).slice(0,8));',
    'console.log("QUANDECK_WEB_PLACES "+JSON.stringify(links));',
    '} finally {await task.finish({keep:[]});}',
  ].join('\n');
  const {stdout,stderr}=await runBrowser(binary,['nodejs','-e',program],{timeout:22000,maxBuffer:256*1024,windowsHide:true});
  const prefix='QUANDECK_WEB_PLACES ';
  const row=[stdout,stderr].join('\n').split(/\r?\n/).find(line=>line.trim().startsWith(prefix));
  if(!row)throw Error('浏览器未返回地点资料。');
  return JSON.parse(row.trim().slice(prefix.length));
}

function placePageUrl(value) {
  try {
    let target=new URL(value);
    if (target.hostname==='www.bing.com' && target.pathname.startsWith('/ck/')) {
      const encoded=target.searchParams.get('u');
      if(!encoded?.startsWith('a1'))return;
      target=new URL(Buffer.from(encoded.slice(2),'base64url').toString('utf8'));
    }
    if (target.protocol!=='https:' || /(^|\.)(google\.(com|co\.jp)|bing\.com|maps\.app\.goo\.gl)$/i.test(target.hostname))return;
    target.hash='';
    return publicKnowledgeUrl(target.href).href;
  } catch { return; }
}

const normalizePlace=value=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
const placeFactPatterns=[
  ['experience', /露天|温泉|源泉|貸切|貸し切り|客室風呂|大浴場|展望|名物|庭園|展示|open.air bath|hot spring|private bath|onsen/iu],
  ['access', /徒歩|送迎|駐車場|最寄り|バス停|車で|shuttle|parking|minutes?.{0,16}(walk|station)|公交/iu],
  ['hours', /営業時間|開館時間|定休日|休館日|チェックイン|チェックアウト|check.in|check.out|opening hours/iu],
  ['booking', /予約制|要予約|日帰り|夕食|朝食|入場料|利用料金|reservation required|breakfast|dinner|admission/iu],
];

export function placePageFacts(place, page) {
  const names=place.label.split(/[（(]/u).map(normalizePlace).filter(name=>name.length>=3);
  const fullName=normalizePlace(place.label);
  if(fullName.length>=3)names.push(fullName);
  const title=normalizePlace(page.title);
  const body=normalizePlace(page.text);
  // An unrelated list that only mentions the name is not reliable identity evidence.
  if(!names.some(name=>title.includes(name))) {
    const area=normalizePlace(place.address ?? '').match(/[\p{L}]{3,12}(?:市|町|温泉|県)/u)?.[0];
    if (!area || !body.includes(area) || !names.some(name=>body.includes(name)))return [];
  }
  const lines=page.text.split(/\n+|(?<=[。！？])\s*/u).map(line=>line.trim()).filter(line=>line.length>=12 && line.length<=200);
  return placeFactPatterns.flatMap(([kind,pattern])=>{
    const matching=lines.filter(line=>pattern.test(line) && !/不正アクセス|セキュリティ|プライバシー|ログイン|個人情報|security incident|privacy policy/iu.test(line));
    const detail=kind==='experience'?/露天|源泉|貸切|客室風呂|大浴場|private bath|open.air bath/iu:
      kind==='hours'?/\d{1,2}\s*[:：]\s*\d{2}|定休日|休館日/u:undefined;
    const line=(detail && matching.find(candidate=>detail.test(candidate))) || matching[0];
    if(!line)return [];
    const highlight=line.length<=36?line:line.match(pattern)[0];
    return [{kind,text:line,highlight,title:page.title,url:page.url}];
  });
}

export function createPlaceResearch(findBrowser,{search=searchPlacePages,read=readPublicKnowledgeSource}={}) {
  const existing=new Map();
  const queues=[Promise.resolve(),Promise.resolve()];
  let lane=0;
  return input=>{
    const label=typeof input?.label==='string'?input.label.trim():'';
    if(!label || label.length>240)throw Error('地点名称无效。');
    const address=typeof input.address==='string'?input.address.slice(0,350):'';
    const official=placePageUrl(input.official);
    const key=JSON.stringify([label,address,official]);
    const cached=existing.get(key);
    if(cached && cached.expires>Date.now())return cached.request;
    const index=lane++%queues.length;
    const request=queues[index].then(async()=>{
      const browser=await findBrowser();
      if(!browser)throw Error('未找到 Ego Lite，暂时无法查验地点。');
      // The map match and original place name keep a failed map lookup useful.
      const links=await search(browser,[label,address].filter(Boolean).join(' ')).catch(error=>{
        if(!official)throw error;
        return [];
      });
      const pages=[...new Set([official,...(Array.isArray(links)?links.slice(0,8).map(placePageUrl):[])].filter(Boolean))].slice(0,5);
      const evidence=new Map();
      for(const group of [pages.slice(0,3),pages.slice(3)]) {
        const results=await Promise.all(group.map(link=>read(link).catch(()=>undefined)));
        for(const page of results) {
          if(!page || !placePageUrl(page.url))continue;
          for(const fact of placePageFacts({label,address},page)) {
            if(!evidence.has(fact.kind) && ![...evidence.values()].some(item=>item.text===fact.text))evidence.set(fact.kind,fact);
          }
        }
        if(evidence.size>=3)break;
      }
      return [...evidence.values()];
    });
    queues[index]=request.then(()=>{},()=>{});
    if(existing.size>=80)existing.delete(existing.keys().next().value);
    existing.set(key,{request,expires:Date.now()+600000});
    void request.then(result=>{if(!result.length && existing.get(key)?.request===request)existing.delete(key);},()=>{
      if(existing.get(key)?.request===request)existing.delete(key);
    });
    return request;
  };
}
