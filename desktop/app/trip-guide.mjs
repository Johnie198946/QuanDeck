import {Parser} from 'htmlparser2';
import {createHash,randomUUID} from 'node:crypto';
import {address,createShareReader,shareTarget} from './shared-preview.mjs';
import {readShareDocument,blockedPage,clean} from './share-metadata.mjs';

const skip=/^(?:head|nav|aside|footer|script|style|svg|form|dialog|button|iframe|template|noscript)$/u;
const breaks=/^(?:h[1-6]|p|br|div|li|section|blockquote|tr|figure|figcaption|hr|article|dt|dd|th|td)$/u;
const noise=/(?:^|[\s_-])(?:adverts?|ads?|comments?|recommen(?:d|ded|dations)|related|sidebar|share-buttons|cookie-banner|toolbar|pagination|menu)(?:[\s_-]|$)/iu;
const decorative=/(?:^|[\s/_.-])(?:avatar|favicon|logo|emoji|sprite|spacer|tracker|pixel|qr[-_]?code|loading|placeholder|icon|banner-ad)(?:[\s/_.-]|$)/iu;
const lines=text=>text.split(/\r?\n/u).map(line=>line.replace(/[\s\u0000-\u001f]+/gu,' ').trim()).filter(Boolean).join('\n');

function imageSource(a){
  if([a.width,a.height].some(v=>/^\d+(?:px)?$/u.test(v)&&parseInt(v,10)<70))return;
  if(decorative.test([a.class,a.alt,a.id].join(' ')))return;
  const set=(a['data-srcset']||a.srcset||'').split(',').slice(0,10).map(s=>s.trim().split(/\s+/u)[0]);
  return [a['data-src'],a['data-original'],a['data-lazy-src'],a['data-actualsrc'],a['data-original-src'],set.at(-1),a.src]
    .find(v=>v&&v.length<=4096&&!/^(?:data:|blob:)/iu.test(v)&&!decorative.test(v));
}

// Stream untrusted markup as inert text. Choose one content region, preferring
// a publisher's article body over the main column and the whole document.
function articleContent(html){
  const stack=[],regions=[{rank:0,text:'',images:[]}];
  let hidden=0,heading=0,title='';
  function append(value){
    for(const region of regions)if(region.text.length<55000)region.text+=value;
  }
  const best=[];
  const parser=new Parser({
    onopentag(tag,a){
      const key=[a.id,a.class].join(' ');
      const ignore=hidden||skip.test(tag)||noise.test(key)||a.hidden!==undefined||a['aria-hidden']==='true'||
        /(?:^|;)\s*display\s*:\s*none/iu.test(a.style||'');
      if(ignore){hidden++;stack.push(null);return}
      const rank=a.id==='js_content'||a.itemprop==='articleBody'||/\b(?:article-content|post-content|entry-content|rich_media_content|article-body)\b/iu.test(key)?3:
        tag==='article'?2:tag==='main'||a.role==='main'?1:0;
      const region=rank>regions.at(-1).rank;
      if(region)regions.push({rank,text:'',images:[]});
      const head=tag==='h1'&&!title;
      if(head)heading++;
      stack.push({region,head});
      if(breaks.test(tag))append('\n');
      if(tag==='img'||tag==='source'&&a.srcset){
        const src=imageSource(a);
        if(src)for(const row of regions)if(row.images.length<32&&!row.images.includes(src))row.images.push(src);
      }
    },
    ontext(value){
      if(hidden)return;
      if(heading&&title.length<180)title+=value;
      append(value.replace(/\s+/gu,' '));
    },
    onclosetag(tag){
      const frame=stack.pop();
      if(!frame){if(hidden)hidden--;return}
      if(frame.head)heading--;
      if(breaks.test(tag))append('\n');
      if(frame.region){
        const row=regions.pop();
        const score=row.text.trim().length+row.images.length*30;
        if(score>(best[row.rank]?.score??0))best[row.rank]={...row,score};
      }
    },
  });
  parser.end(html);
  const section=best[3]||best[2]||best[1]||regions[0];
  return {title:lines(title).slice(0,180),text:lines(section.text),images:section.images};
}

export function guideDocument(page,place=false){
  const {url,platform:{name},response}=page;
  if(response?.bytes)throw Error('请粘贴攻略网页链接。');
  const plain=response?.type?.startsWith('text/plain');
  const info=page.info??(plain?{}:readShareDocument(response.text,name,url,true));
  if(info.blocked)throw Error('此页面需要登录或验证。');
  const social=name==='小红书'||name==='抖音';
  const article=plain?{text:lines(response.text),images:[]}:social?{images:[]}:articleContent(response.text);
  // Some tourism sites reserve H1 for their own name. Prefer a page title
  // segment only when a separate heading on this page confirms it.
  const heading=place&&info.title&&article.title&&article.title!==info.title&&
    [...response.text.matchAll(/<h[23]\b[^>]*>([\s\S]{1,480}?)<\/h[23]>/giu)].slice(0,12)
      .map(m=>clean(m[1]).replace(/\s+/gu,' ').trim())
      .find(h=>h.length>=2&&h.length<=130&&h===info.title.split(/\s*[|｜│]\s*|\s+[-–—]\s+/u)[0].replace(/\s+/gu,' ').trim());
  const title=(info.heading||heading||article.title||info.title||'').trim().slice(0,180);
  let body=lines(info.body||article.text||'');
  if(body===title||body.startsWith(title+'\n'))body=body.slice(title.length).trim();
  const summary=!body&&!!info.description;
  if(summary)body=info.description;
  if(blockedPage(title,name)||!title&&blockedPage(body,name))throw Error('此页面需要登录或验证。');
  const images=info.gallery?.length?info.gallery:social?info.covers:
    [...article.images,...info.declared??[]];
  return {title:title||body.split('\n')[0].slice(0,70)||url.hostname,body:body.slice(0,50000),summary,
    partial:body.length>50000||images.length>(name==='小红书'?18:12),images,
    ...place&&info.description&&{description:info.description.slice(0,480)}};
}

// Read a single public venue, never the publisher, a review author, a
// neighbouring attraction, or the first item of a multi-property list.
function venueData(html){
  const venues=new Map(),images=new Set();
  const text=value=>clean(value).slice(0,260);
  const list=value=>Array.isArray(value)?value.slice(0,32):[value];
  const types=/^(?:LocalBusiness|Place|Restaurant|CafeOrCoffeeShop|FoodEstablishment|BarOrPub|Hotel|Hostel|Resort|LodgingBusiness|BedAndBreakfast|TouristAttraction|Museum|Park|LandmarksOrHistoricalBuildings|Store|DaySpa|SportsActivityLocation|Zoo|Aquarium)$/iu;
  let scanned=0;
  for(const [,tag,body] of html.matchAll(/(<script\b[^>]{0,2048}>)([\s\S]*?)<\/script\s*>/giu)){
    if(!/application\/ld\+json/iu.test(tag)||body.length>300000)continue;
    if(++scanned>24)break;
    let data;
    try{data=JSON.parse(body)}catch{continue}
    for(const root of list(data)){
      for(const item of [root,...list(root?.['@graph']),...list(root?.mainEntity)]){
        if(!list(item?.['@type']).some(t=>typeof t==='string'&&types.test(t.replace(/^https?:\/\/schema.org\//iu,''))))continue;
        const name=text(item.name);
        if(!name||name.length>130)continue;
        for(const value of list(item.image)){
          const source=typeof value==='string'?value:value?.contentUrl??value?.url;
          if(typeof source==='string'&&source.length<4096&&!decorative.test(source)&&images.size<12)images.add(source);
        }
        const a=item.address;
        const address=typeof a==='string'?text(a):[a?.addressRegion,a?.addressLocality,a?.streetAddress].map(text).filter(Boolean).join(' ');
        const hours=list(item.openingHours).map(text).filter(Boolean);
        if(!hours.length)for(const row of list(item.openingHoursSpecification)){
          const opens=text(row?.opens),closes=text(row?.closes);
          if(!/^\d\d?:\d\d$/.test(opens)||!/^\d\d?:\d\d$/.test(closes)||row.validFrom||row.validThrough)continue;
          const days=list(row.dayOfWeek).map(v=>text(v).split('/').at(-1)).filter(Boolean);
          hours.push([...days,opens+'–'+closes].join(' '));
        }
        const coordinates=[item.geo?.latitude,item.geo?.longitude];
        const pin=coordinates.every(v=>(typeof v==='number'||typeof v==='string')&&/^-?\d{1,3}(?:\.\d+)?$/.test(v))&&
          Math.abs(+coordinates[0])<=85&&Math.abs(+coordinates[1])<=180&&coordinates.some(v=>+v!==0);
        const description=typeof item.description==='string'?clean(item.description).slice(0,480):'';
        const declaresMenu=list(item.hasMenu??item.menu).some(v=>
          typeof v==='string'?/^(?:https:\/\/|\/[^/])\S{1,2048}$/i.test(v):v?.['@type']==='Menu');
        const venue={name,address:address.slice(0,260),hours:hours.join(' · ').slice(0,240),
          ...declaresMenu&&{declaresMenu:true},
          ...description&&{description},
          ...pin&&{coordinates:coordinates.join(', ')}};
        venues.set(JSON.stringify([name,address,venue.coordinates]),venue);
        if(venues.size>1)return {multiple:true};
      }
    }
  }
  return {venue:venues.values().next().value,images:[...images]};
}

export function createTripGuideReader(options={}){
  const {load,thumbnail}=createShareReader(options);
  const active=new Map(),galleries=new Map(),sources=new Map();
  // A short-lived, window-bound source for visual matching. Never accept
  // renderer-supplied pixels, file paths, candidate text or map imagery.
  function remember(result,article,owner){
    if(!result.images.length||owner==null)return result;
    const matchKey=randomUUID();
    const photoIds=result.images.map(data=>createHash('sha256').update(Buffer.from(data.split(',')[1],'base64')).digest('hex'));
    if(sources.size>=6)sources.delete(sources.keys().next().value);
    sources.set(matchKey,{owner,preview:{title:article.title,body:article.body,description:article.description,images:result.images,photoIds}});
    setTimeout(()=>sources.delete(matchKey),15*60*1000).unref();
    return {...result,photoIds,matchKey};
  }
  async function read(url,platform,place,owner){
    const signal=AbortSignal.timeout(16000);
    const page=await load(url,platform,false,signal);
    if(place&&page.response?.bytes){
      const photo=await thumbnail(page.response.bytes);
      if(!photo)throw Error('图片不可用。');
      return {title:'',body:'',summary:false,partial:false,images:[photo]};
    }
    const guide=guideDocument(page,place);
    const data=place&&page.response?.text&&!page.response.type?.startsWith('text/plain')?venueData(page.response.text):{};
    const candidates=new Map();
    for(const src of [...data.images??[],...guide.images]){
      try{
        const target=address(new URL(src,page.url).href,page.platform,true);
        if(place&&(/(^|\.)googleusercontent\.com$/iu.test(target.hostname)||decorative.test(target.pathname)))continue;
        candidates.set(target.href,target);
      }catch{/* Only validated HTTPS image sources are eligible. */}
      if(candidates.size>=(page.platform.name==='小红书'?18:16))break;
    }
    const urls=[...candidates.values()];
    if(place){
      // Return text immediately. The renderer can ask for this exact set
      // of checked candidates without receiving or supplying any CDN URLs.
      if(!guide.body&&!data.venue&&!urls.length&&guide.title===page.url.hostname)throw Error('未读到公开地点。');
      const preview={...guide,...data,pageHost:page.url.hostname,body:guide.body.slice(0,16000),images:[]};
      if(urls.length&&(!data.multiple||page.platform.name==='小红书')){
        for(const [key,entry] of galleries)if(entry.until<=Date.now())galleries.delete(key);
        if(galleries.size>=12)galleries.delete(galleries.keys().next().value);
        preview.photoKey=randomUUID();
        const post=page.platform.name==='小红书';
        galleries.set(preview.photoKey,{owner,urls:urls.slice(0,post?18:8),platform:page.platform,
          ...post&&{article:preview},until:Date.now()+60000});
      }
      return preview;
    }
    const result=await imagesFor(guide,urls,page.platform,signal);
    return page.platform.name==='小红书'?remember(result,guide,owner):result;
  }
  async function imagesFor(guide,urls,platform,signal){
    const results=[];
    let next=0;
    async function worker(){
      while(next<urls.length&&!signal.aborted){
        const i=next++;
        try{
          const attempt=AbortSignal.any([signal,AbortSignal.timeout(3800)]);
          const {response}=await load(urls[i],platform,true,attempt);
          results[i]=await thumbnail(response.bytes);
        }catch{/* A missing image must not discard a readable article. */}
      }
    }
    await Promise.all(Array.from({length:Math.min(urls.length,3)},worker));
    const images=[...new Set(results.filter(Boolean))].slice(0,platform.name==='小红书'?18:12);
    if(!guide.body&&!images.length)throw Error('未读到公开图文。');
    return {...guide,images,partial:guide.partial||urls.length>results.filter(Boolean).length};
  }
  const reader=async (raw,mode,owner)=>{
    if(mode==='place-images'){
      const key='gallery:'+owner+':'+raw;
      if(active.has(key))return active.get(key);
      const entry=galleries.get(raw);
      if(!entry||entry.owner!==owner||entry.until<=Date.now()||active.size>=6)throw Error('请重新读取图片。');
      galleries.delete(raw);
      const guide={title:'',body:'',summary:false,partial:false};
      const job=imagesFor(guide,entry.urls,entry.platform,AbortSignal.timeout(12000))
        .then(result=>entry.article?remember(result,entry.article,owner):result).finally(()=>active.delete(key));
      active.set(key,job);
      return job;
    }
    if(mode!==undefined&&mode!=='place')throw Error('未知资料类型。');
    const {url,platform}=shareTarget(raw);
    const key=(mode==='place'?'place:':'guide:')+owner+':'+url.href;
    if(active.has(key))return active.get(key);
    if(active.size>=3)throw Error('请稍后重试。');
    const job=read(url,platform,mode==='place',owner).finally(()=>active.delete(key));
    active.set(key,job);
    return job;
  };
  reader.source=(owner,key)=>{
    const source=sources.get(key);
    if(!source||source.owner!==owner)throw Error('原图预览已失效，请重新读取后再配图。');
    return source.preview;
  };
  reader.release=owner=>{
    for(const cache of [sources,galleries])for(const [id,value] of cache)if(value.owner===owner)cache.delete(id);
  };
  return reader;
}
