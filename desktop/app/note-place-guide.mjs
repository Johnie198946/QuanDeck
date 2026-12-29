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

// Use the same narrow equivalence as the album reader. A restaurant or
// hotel branch suffix must never be discarded to obtain a brand photo.
export const galleryName=name=>name.toLowerCase().replaceAll('_',' ').replace(
  /^(wat\s+.+?)\s+(?:ratchawararam|ratchaworawihan|ratchawaramahawihan)(?:\s+ratchawaramahawihan)?$/,'$1');

async function wikiPage(get,place,site=wiki) {
  const names=titles(place.label);
  const data=await get(api(site,{titles:names.join('|'),redirects:'1',converttitles:'1',variant:'zh-cn',
    prop:'extracts|pageimages|pageprops|coordinates',explaintext:'1',exchars:'5000',pithumbsize:'780',pilicense:'free'}));
  const page=data.query?.pages?.find(p=>{
    if (p.missing || !p.extract || 'disambiguation' in (p.pageprops??{}))return false;
    // A specific branch can redirect to the brand, with photos of unrelated stores.
    if(data.query?.redirects?.some(r=>r.to===p.title&&r.from!==r.to&&r.from?.includes(r.to))){
      const c=p.coordinates?.[0];
      if(!c || !Number.isFinite(place.lat) || !Number.isFinite(place.lon) ||
        galleryName(place.label)!==galleryName(p.title) || !p.extract.toLowerCase().startsWith(place.label.toLowerCase()) ||
        Math.hypot(c.lat-place.lat,(c.lon-place.lon)*Math.cos(place.lat*Math.PI/180))>.005)return false;
    }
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
export async function depictedPhotos(get,id,include) {
  if(!/^Q\d+$/.test(id))return [];
  const response=await get(api('https://commons.wikimedia.org',{generator:'search',gsrnamespace:'6',gsrlimit:'8',
    gsrsearch:'haswbstatement:P180='+id+' filetype:bitmap',prop:'imageinfo',iiprop:'url|mime|extmetadata',
    iiurlwidth:'960',iiextmetadatafilter:include?'Artist|LicenseShortName|Categories|ObjectName|ImageDescription':'Artist|LicenseShortName'}));
  return (response.query?.pages ?? []).sort((a,b)=>a.index-b.index).flatMap(page=>{
    if(include&&!include(page))return [];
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
  const words = value => (value || '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? [];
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
  for(const alt of place.matchNames??[]){
    const full=words(alt);
    if(full.some(w=>w.length>1&&!filler.has(w)))aliases.push(full.join(' '));
  }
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
    // Some recommendations append "Hotel City" to the property's actual
    // name. Only accept that suffix when Google confirms both the lodging
    // type and that exact locality. Never drop a branch or a neighbourhood.
    const hotelName=name[0]==='the'?name.slice(1):name;
    const requested=anchor[0]==='the'?anchor.slice(1):anchor;
    if (/^(?:hotel|lodging|resort_hotel|extended_stay_hotel)$/.test(candidate.primaryType) &&
        (!known || metres < 550) && name.length >= 2 && hotelName.length < requested.length &&
        hotelName.every((word,i)=>requested[i]===word) &&
        hotelName.some(word=>word.length>=4 && !filler.has(word) && /[a-z]/.test(word))) {
      const suffix=requested.slice(hotelName.length);
      if(suffix[0]==='hotel' && !hotelName.includes('hotel'))suffix.shift();
      const city=suffix.join(' ');
      if(city && anchor.includes('hotel') && candidate.addressComponents?.some(part=>
          part.types?.some(type=>['locality','administrative_area_level_1'].includes(type)) &&
          words(part.longText).join(' ')===city))return true;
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
export async function googlePlaceGuide(place, request, matchPlace = matchGooglePlace, coverOnly=false, checkCover) {
  const fields = coverOnly ? ['id','displayName','location','formattedAddress','googleMapsUri','photos','attributions'] :
    ['id', 'displayName', 'location', 'formattedAddress', 'primaryTypeDisplayName', 'websiteUri',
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
    if (/\bhotel\s+\w/i.test(place.label)) fields.push('primaryType','addressComponents');
    const hasCoordinates = Number.isFinite(place.lat) && Number.isFinite(place.lon);
    const language = name => /\p{Script=Thai}/u.test(name)?'th':/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name)?'ja':
      /\p{Script=Han}/u.test(name) ? 'zh-CN' : 'en';
    const search = async label => {
      const address = place.address?.replace(place.label,()=>label);
      const body = {
        textQuery: address?.toLowerCase().includes(label.toLowerCase()) ? address : [label,address].filter(Boolean).join(' '),
        languageCode: language(label), pageSize: 3,
      };
      if (hasCoordinates) body.locationBias = {circle: {center: {latitude: place.lat, longitude: place.lon}, radius: 1000}};
      const results = await request(base + 'places:searchText', fields.map(f => 'places.' + f).join(','), body);
      return results.places ?? [];
    };
    const results = await search(place.label);
    record = matchPlace(place, results);
    // A translated name can miss the local listing. Keep the original match
    // and distance checks, and never resolve an ambiguous branch by retrying.
    if (!record && !results.some(candidate => matchPlace(place,[candidate]))) {
      const alias = place.matchNames?.find(name => language(name)!==language(place.label));
      if (alias) record = matchPlace(place,await search(alias));
    }
  }
  if (!record?.displayName?.text||place.placeId&&record.id&&record.id!==place.placeId) return;
  const map = link(record.googleMapsUri);
  // Place Photos returns up to ten references per place. Resolve them independently:
  // an expired reference does not invalidate the other pictures or the place details.
  const references = new Map();
  for (const photo of record.photos ?? []) {
    if (/^places\/[\w-]+\/photos\/[\w-]+$/.test(photo?.name)) references.set(photo.name, photo);
    if (references.size === (coverOnly ? 3 : 10)) break;
  }
  async function resolvePhoto(photo){
    const media = await request(base + photo.name + '/media?maxWidthPx='+(coverOnly?600:1200)+'&skipHttpRedirect=true', 'photoUri').catch(error => {
      if (coverOnly && /未授权|未启用|额度已用完/.test(error?.message)) throw error;
    });
    const url = link(media?.photoUri);
    if (!url || !/^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(url)) return;
    const authors = (photo.authorAttributions ?? []).filter(a => a.displayName).map(a => ({
      name: a.displayName, url: link(a.uri), avatar: link(a.photoUri),
    }));
    return {url, authors, credit: authors.map(a => a.name).join('、') || 'Google Maps', source: link(photo.googleMapsUri) ?? map};
  }
  let photos=[];
  if(coverOnly){
    // A valid media URL may still return an error, a tiny placeholder or
    // unreadable bytes. Resolve the next reference only on a real failure.
    for(const ref of references.values()){
      const photo=await resolvePhoto(ref);
      if(photo&&(!checkCover||await checkCover(photo.url))){photos.push(photo);break}
    }
  }else photos=(await Promise.all(Array.from(references.values(),resolvePhoto))).filter(Boolean);
  return {
    title: record.displayName.text, lat: record.location?.latitude, lon: record.location?.longitude,
    ...record.id&&{providerId:record.id},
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
    const primary=place.coverOnly&&/^[a-z]/i.test(place.label)?'https://en.wikipedia.org':wiki;
    let page=await wikiPage(get,place,primary).catch(()=>undefined) ??
      (!place.coverOnly&&/^[a-z]/i.test(place.label)?await wikiPage(get,place,'https://en.wikipedia.org').catch(()=>undefined):undefined);
    if(place.coverOnly){
      const c=page?.coordinates?.[0],img=page?.thumbnail?.source;
      if(!c||!/\.(?:jpe?g|webp|png)$/i.test(page.pageimage)||/logo|flag|icon|diagram|render|(?:^|[_\s-])map\b|示意图|标志/i.test(page.pageimage)||
        !/^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\//.test(img)||
        !Number.isFinite(place.lat)||!Number.isFinite(place.lon)||
        Math.hypot(c.lat-place.lat,(c.lon-place.lon)*Math.cos(place.lat*Math.PI/180))>.005)
        throw Error('暂未找到与这个地点匹配的实景。');
      return {title:page.title,items:[],photos:[{url:img,credit:'Wikimedia Commons · 图片署名与许可',
        source:article('https://commons.wikimedia.org','File:'+page.pageimage)}]};
    }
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
    const place={label,wikiOnly:input.wikiOnly===true,coverOnly:input.coverOnly===true&&input.wikiOnly===true,address:text(input.address).slice(0,350),placeId:/^[\w-]{1,256}$/.test(input.placeId??'')?input.placeId:undefined,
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
