const wiki='https://zh.wikipedia.org';
const text=value=>typeof value==='string'?value.trim():'';
const web=value=>{try{const u=new URL(value);return ['https:','http:'].includes(u.protocol) && !u.username && !u.password?u.href:undefined;}catch{return undefined;}};
const article=(site,title)=>site+'/wiki/'+encodeURIComponent(title.replaceAll(' ','_'));
const normalize=value=>text(value).toLocaleLowerCase().replace(/[\s\p{P}]/gu,'');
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
  return names;
}

async function wikiPage(get,place,site=wiki) {
  const names=titles(place.label);
  const data=await get(api(site,{titles:names.join('|'),redirects:'1',converttitles:'1',variant:'zh-cn',
    prop:'extracts|pageimages|pageprops|coordinates',explaintext:'1',exchars:'5000',pithumbsize:'780',pilicense:'free'}));
  const page=data.query?.pages?.find(p=>{
    if (p.missing || !p.extract || 'disambiguation' in (p.pageprops??{}))return false;
    const c=p.coordinates?.[0];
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

async function googleDetails(get,place,key) {
  if(!key)return;
  const fields='displayName,formattedAddress,primaryTypeDisplayName,websiteUri,googleMapsUri,regularOpeningHours.weekdayDescriptions,editorialSummary,rating,userRatingCount,location,photos';
  let p;
  if(place.placeId) {
    p=await get('https://places.googleapis.com/v1/places/'+encodeURIComponent(place.placeId)+'?languageCode=zh-CN',
      {headers:{'X-Goog-Api-Key':key,'X-Goog-FieldMask':fields}});
  } else {
    const exact=titles(place.label).map(normalize);
    const response=await get('https://places.googleapis.com/v1/places:searchText',{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':fields.split(',').map(f=>'places.'+f).join(',')},
      body:JSON.stringify({textQuery:[place.label,place.address].filter(Boolean).join(' '),languageCode:'zh-CN',pageSize:3})});
    const matches=(response.places??[]).filter(item=>exact.includes(normalize(item.displayName?.text)) &&
      (!Number.isFinite(place.lat) || !Number.isFinite(place.lon) || (item.location && Math.hypot(item.location.latitude-place.lat,item.location.longitude-place.lon)<0.1)));
    if(matches.length!==1)return;
    p=matches[0];
  }
  if(!p.displayName?.text)return;
  let photo;
  const item=p.photos?.[0];
  if(/^places\/[\w-]+\/photos\/[\w-]+$/.test(item?.name)) {
    const r=await get('https://places.googleapis.com/v1/'+item.name+'/media?maxWidthPx=860&skipHttpRedirect=true',{headers:{'X-Goog-Api-Key':key}}).catch(()=>undefined);
    if(r?.photoUri && /^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(r.photoUri))photo={url:r.photoUri,credit:item.authorAttributions?.map(a=>a.displayName).filter(Boolean).join('、')||'Google Maps',source:web(item.authorAttributions?.[0]?.uri)??web(p.googleMapsUri)};
  }
  return {title:p.displayName.text,point:p.location,address:p.formattedAddress,category:p.primaryTypeDisplayName?.text,official:web(p.websiteUri),map:web(p.googleMapsUri),
    summary:p.editorialSummary?.text,hours:p.regularOpeningHours?.weekdayDescriptions,rating:p.rating,reviews:p.userRatingCount,photo};
}

export function createPlaceGuide(fetcher,getKey=async()=>undefined) {
  const cache=new Map();
  async function load(place) {
    const get=async(url,options={})=>{
      const r=await fetcher(url,{...options,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8000)});
      if(!r.ok)throw Error('资料源暂时不可用');
      return r.json();
    };
    let page=await wikiPage(get,place).catch(()=>undefined) ??
      (/^[a-z]/i.test(place.label)?await wikiPage(get,place,'https://en.wikipedia.org').catch(()=>undefined):undefined);
    const id=page?.pageprops?.wikibase_item;
    const metadata=await placeMetadata(get,id).catch(()=>undefined);
    const c=page?.coordinates?.[0];
    const point=c?{latitude:c.lat,longitude:c.lon}:metadata?.point;
    if(page && !sameLocation(point,place))page=undefined;
    const [google,zhListing,enListing]=await Promise.all([
      (place.placeId || !page)?getKey().then(key=>googleDetails(get,place,key)).catch(()=>undefined):undefined,
      page && travelListing(get,id,'zh').catch(()=>undefined),page && travelListing(get,id,'en').catch(()=>undefined)]);
    const listing=zhListing?.text?zhListing:enListing??zhListing;
    if(!page && !google)throw Error('暂未找到与这个地点匹配的攻略。');
    const source=page?article(page.site,page.title):undefined;
    const content=page?wikiContent(page):undefined;
    const img=page?.thumbnail?.source;
    const photos=[google?.photo,page?.pageimage && /^https:\/\/(?:thumb|upload)\.wikimedia\.org\//.test(img)?{url:img,credit:'Wikimedia Commons · 图片署名与许可',source:article('https://commons.wikimedia.org','File:'+page.pageimage)}:undefined].filter(Boolean);
    if(listing?.image && listing.image!==page?.pageimage) {
      const files=await get(api('https://commons.wikimedia.org',{titles:'File:'+listing.image,prop:'imageinfo',iiprop:'url',iiurlwidth:'480'})).catch(()=>undefined);
      const photo=files?.query?.pages?.[0]?.imageinfo?.[0];
      if(photo && /^https:\/\/(?:thumb|upload)\.wikimedia\.org\//.test(photo.thumburl))photos.push({url:photo.thumburl,credit:'Wikimedia Commons · 图片署名与许可',source:article('https://commons.wikimedia.org','File:'+listing.image)});
    }
    const items=(content?.items??[]).map(item=>({...item,source,provider:'维基百科'}));
    if(listing?.text)items.push({text:listing.text,source:listing.source,provider:'Wikivoyage'});
    const location=google?.point ?? (page ? point : undefined);
    return {title:google?.title??page.title,lat:location?.latitude,lon:location?.longitude,category:google?.category??(page?metadata?.description:undefined),address:google?.address??place.address,
      summary:google?.summary??content?.summary,summarySource:google?.summary?google.map:source,summaryProvider:google?.summary?'Google Maps':'维基百科',
      items,photos,hours:google?.hours,official:google?.official??(page?metadata?.website:undefined)??listing?.url,
      access:listing?.access,accessSource:listing?.source,rating:google?.rating,reviews:google?.reviews,map:google?.map};
  }
  return async input=>{
    const label=text(input?.label);
    if(!label || label.length>240 || label.includes('|'))throw Error('地点名称无效。');
    const place={label,address:text(input.address).slice(0,350),placeId:/^[\w-]{1,256}$/.test(input.placeId??'')?input.placeId:undefined,
      lat:Number.isFinite(input.lat)?input.lat:undefined,lon:Number.isFinite(input.lon)?input.lon:undefined};
    const k=JSON.stringify(place),old=cache.get(k);
    if(old && old.until>Date.now())return old.promise;
    if(cache.size>=64)cache.delete(cache.keys().next().value);
    const promise=load(place);
    cache.set(k,{promise,until:Date.now()+600000});
    try{return await promise;}catch(e){if(cache.get(k)?.promise===promise)cache.delete(k);throw e;}
  };
}
