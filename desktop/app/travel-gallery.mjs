import {readPhotoPage,readPublicStoryImage} from './knowledge-source.mjs';
import {publicLink} from './travel-receipt.mjs';
import {commonsPictures,safePhoto,sameGallerySubject} from './travel-evidence.mjs';
import {createHash} from 'node:crypto';

const plain = s=>String(s??'').replace(/<[^>]*>/g,' ').replace(/&amp;|&#38;/gi,'&').replace(/&quot;/g,'"').replace(/\s+/g,' ').trim();
const normalize=s=>plain(s).normalize('NFKC').toLowerCase().replace(/[\s・()'‘’"｜|_\-.、（）]/g,'');
const reject= /(?:NDL-DC|Utagawa|painting|lithograph|engraving|ship_tablet|woodcut|woodblock|古図|版画|絵図|図面|logo|avatar|favicon|icon|spacer|banner|button|sns[-_]|\/qr|qrcode|sprite|badge|\/ad[s_/]|map[-._]|noimage|placeholder|loading|captcha|poster\.gif|\.svg|\.pdf|\.gif|ロゴ|地図|地图|二維碼|二维码|线路图|パンフレット|時刻表|アクセスマップ|バナー)/i;
function absolute(url,base){
  try{return url && publicLink(new URL(plain(url),base).href)}catch{return ''}
}
function photoKey(src) {
  const u = new URL(src);
  return u.hostname+u.pathname.replace(/\/thumb\/(.+?)\/\d+px-[^/]+$/,'/$1')
    .replace(/(?:__\d{2,5}_\d{2,5}|[-_](?:small|large|thumb|medium|sp|pc|\d+x\d+))(?=\.\w+$)/i,'');
}
const attrs = tag=>Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/g)]
  .map(m=>[m[1].toLowerCase(),plain(m[2]||m[3]||m[4])]));
// An article may mention an entire region. A generic thumbnail only belongs to
// this point when the page itself is about it. On lists require matching alt text.
export function pagePhotos({html,page},place) {
  if(!html || !publicLink(page)) return [];
  const names=[place[6],place[1]].map(normalize).filter(k=>k.length>=2);
  const relevant=t=>names.some(n=>normalize(t).includes(n));
  const clean=html.replace(/<!--[\s\S]*?-->|<(script|style|nav|aside|footer|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
  const title=plain(clean.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  const heading=plain(clean.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]);
  if(/access denied|sign in|just a moment|用户登录|ログイン|captcha/i.test(title))return [];
  const direct=relevant(heading)||relevant(title);
  const main=clean.match(/<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/i)?.[2]||clean;
  const out=[];
  function offer(raw,caption,score){
    const url=absolute(raw,page);
    if(!url||reject.test(url+' '+caption))return;
    out.push({url,caption:plain(caption).slice(0,90)||place[1],page,credit:new URL(page).hostname,score});
  }
  if(direct)for(const [tag] of clean.matchAll(/<meta\b[^>]{1,3600}>/gi)){
    const attr=attrs(tag);
    if(/^(?:og:image(?::secure_url)?|twitter:image)$/i.test(attr.property||attr.name))offer(attr.content,place[1],3);
  }
  for(const [tag] of main.matchAll(/<img\b[^>]{1,4800}>/gi)){
    const a=attrs(tag),alt=a.alt||a.title||'';
    if(parseInt(a.width)<200||parseInt(a.height)<135||reject.test(a.class))continue;
    const matched=relevant(alt);
    if(!matched&&(!direct||/他の|周辺|related|recommend|foot|header|sidebar|pickup|广告|関連/i.test(tag)))continue;
    const src=a['data-src']||a['data-original']||a['data-lazy-src']||a.src;
    if(!matched && alt && alt.length>8 && !/本堂|楼門|客室|外観|館内|風呂|境内|料理|雪景|ホーム|改札|ゲレンデ|部屋|露天|眺望|眺め|庭園|鳥居|観音|view|suite|entrance|room|interior|exterior/i.test(alt))continue;
    offer(src,alt,matched?4:1);
  }
  return out.sort((a,b)=>b.score-a.score).slice(0,24);
}
const cap = 8;
async function pool(work,n,signal,fn) {
  let index=0;
  await Promise.all(Array.from({length:Math.min(work.length,n)},async()=>{
    while(index<work.length&&!signal.aborted){
      const item=work[index++];
      try{await fn(item)}catch{/* A blocked page is not evidence. Continue with its peers. */}
    }
  }));
}
// Same two fixed Wikimedia media origins as the map guide. No redirects, keys,
// cookies or arbitrary destinations. All other websites use the pinned reader.
async function commonsPreview(url,signal){
  const src=safePhoto(url);
  if(!src||!/\.(?:jpe?g|png|webp)$/i.test(new URL(src).pathname))throw Error('非图库文件。');
  const res=await fetch(src,{redirect:'error',credentials:'omit',headers:{'User-Agent':'QuanDeck (https://github.com/Johnie198946/QuanDeck)'},
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(8500)]):AbortSignal.timeout(8500)});
  const type=res.headers.get('content-type')?.split(';')[0];
  if(!res.ok||!/^image\/(?:jpeg|png|webp)$/.test(type)){await res.body?.cancel();throw Error('公开照片不可用。')}
  const chunks=[];let size=0;
  for await (const chunk of res.body){
    size+=chunk.length;
    if(size>7*1024*1024)throw Error('照片过大。');
    chunks.push(chunk);
  }
  return 'data:'+type+';base64,'+Buffer.concat(chunks).toString('base64');
}
const memory = new Map();
let bytesHeld=0;
export async function travelPicture(value,signal) {
  const url=publicLink(value);
  if(!url||reject.test(url))throw Error('未找到可公开阅读的照片。');
  const prior=memory.get(url);
  if(prior && prior.expires>Date.now())return prior.data;
  const data=safePhoto(url) ? await commonsPreview(url,signal) :
    await readPublicStoryImage(url,6*1024*1024,{signal,agentReference:true});
  if(data.length<4000)throw Error('照片过小。');
  bytesHeld+=data.length-(memory.get(url)?.data?.length||0);
  memory.set(url,{expires:Date.now()+600000,data});
  while(bytesHeld>40*1024*1024){
    const k=memory.keys().next().value;
    bytesHeld-=memory.get(k).data.length;memory.delete(k);
  }
  return data;
}
export function pictureCandidates(photos,known=[]) {
  const used=new Set(known.map(p=>publicLink(p.url)).filter(Boolean).map(photoKey));
  return photos.filter(p=>{
    const url=publicLink(p.url),page=publicLink(p.page);
    if(!url||!page||page===url||reject.test(url)||/\.html?(?:$|\?)/i.test(url))return false;
    // Google Places links expire. Use them in the live place guide only.
    if(/(?:^|\.)googleusercontent\.com$/.test(new URL(url).hostname))return false;
    const key=photoKey(url);
    if(used.has(key))return false;
    used.add(key);return true;
  }).slice(0,10);
}
// A successful fetch by the public reader is enough. Other public links can
// only count after the originating window actually renders a full-size image.
// Each batch has one private return port. The window can only answer by index.
export function displayCheck(channel,post,signal,wait=28500) {
  return new Promise(resolve=>{
    const {port1,port2}=channel;
    const finish=flags=>{
      clearTimeout(timer);
      signal.removeEventListener('abort',cancel);
      port1.removeAllListeners();
      port1.close();
      resolve(flags);
    };
    const cancel=()=>finish(undefined);
    const timer=setTimeout(cancel,wait);
    if(signal.aborted){port2.close();cancel();return}
    signal.addEventListener('abort',cancel,{once:true});
    port1.once('close',cancel);
    port1.once('message',({data})=>finish(data));
    port1.start();
    try{post(port2)}catch{port2.close();cancel()}
  });
}

export async function checkCandidates(profiles,probe,unavailable) {
  if(!probe)return;
  const jobs=profiles.flatMap(p=>(p.candidates||[]).map(c=>({p,c})));
  if(!jobs.length)return;
  // No region, notes, tokens or captions cross this port. A disconnected UI
  // leaves candidates unverified for the existing final display check.
  const flags=await probe(jobs.map(({c})=>[c.url,c.page])).catch(()=>undefined);
  if(!Array.isArray(flags)||flags.length!==jobs.length)return;
  for(const p of profiles)delete p.candidates;
  jobs.forEach(({p,c},i)=>{
    if(flags[i]===true){
      if(p.photos.length<8)p.photos.push(c);
    }else if(flags[i]===false){
      if(!unavailable.has(p.id))unavailable.set(p.id,[]);
      unavailable.get(p.id).push(c);
    }else (p.candidates??=[]).push(c);
  });
}

export async function gatherGalleries(shape,media=[],signal,progress=()=>{},
  {page=readPhotoPage,picture=travelPicture,commons=commonsPictures}={}) {
  const found=shape.places.slice(0,24).map(p=>{
    const [id,,,,,,,,,url,origin]=p;
    const profile=shape.profiles.find(x=>x.id===id);
    const ids=new Set(profile?.sources?.split(','));
    const sites=[...new Set([origin,...(profile?.albums||[]),...(profile?.photos||[]).map(t=>t.page),...shape.sources.filter(s=>ids.has(s[0])).map(s=>s[2])].filter(u=>u&&!/\.pdf\b|\.csv\b|\/maps\/|timetables\.jreast\.co\.jp/.test(u)))].slice(0,4);
    const wiki=media.find(v=>v.id===id&&v.precise&&sameGallerySubject(p[6]||p[1],v.matched,p[2]));
    const candidates=[...profile?.photos||[]];
    if(url&&origin)candidates.push({url,page:origin,caption:p[1]});
    if(wiki?.image&&wiki.credit)candidates.unshift({url:wiki.image,page:wiki.credit.page,caption:p[1],
      credit:wiki.credit.author,license:wiki.credit.license,lic:wiki.credit.lic});
    return {id,p,sites,wiki,candidates,photos:[],keys:new Set(),hashes:new Set()};
  });
  const reads=new Map();
  const pages=[...new Set(found.flatMap(x=>x.sites))].slice(0,40);
  const guard=AbortSignal.any([signal,AbortSignal.timeout(10500)]);
  await Promise.all([
    pool(pages,6,guard,async url=>reads.set(url,await page(url,guard))),
    commons(found.map(x=>x.wiki).filter(Boolean),guard).then(all=>{
      for(const x of found)x.extra=all.get(x.id)
    }).catch(()=>{})
  ]);
  for(const x of found){
    for(const url of x.sites)if(reads.has(url))x.candidates.push(...pagePhotos(reads.get(url),x.p));
    x.candidates.push(...x.extra||[]);
    x.candidates=x.candidates.filter(c=>{
      if(!publicLink(c.url)||!publicLink(c.page)||reject.test(c.url)||/(?:^|\.)googleusercontent\.com$/.test(new URL(c.url).hostname))return false;
      const k=photoKey(c.url);
      if(x.keys.has(k))return false;
      x.keys.add(k);return true;
    }).slice(0,14);
  }
  // Interleave places so one large gallery cannot use the entire request budget.
  let count=0;
  const jobs=Array.from({length:14},(_,i)=>found.filter(x=>x.candidates[i]).map(x=>[x,x.candidates[i]])).flat().slice(0,128);
  await pool(jobs,6,signal,async([x,c])=>{
    if(x.photos.length>=cap)return;
    const data=await picture(c.url,AbortSignal.any([signal,AbortSignal.timeout(5400)]));
    if(!data||signal.aborted||x.photos.length>=cap)return;
    const hash=createHash('sha256').update(data).digest('hex');
    if(x.hashes.has(hash))return;
    x.hashes.add(hash);
    x.photos.push(c);
    progress(++count);
  });
  return found.map(x=>({id:x.id,photos:x.photos.sort((a,b)=>x.candidates.indexOf(a)-x.candidates.indexOf(b))
    .map(({url,page,credit,caption,license,lic})=>({url,page,credit:credit||new URL(page).hostname,caption:caption||x.p[1],license,lic}))}));
}
