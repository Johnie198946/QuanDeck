import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir,readFile,readdir,rename,stat,unlink,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {readPhotoPage} from './knowledge-source.mjs';
import {imageType} from './note-question-images.mjs';
import {gallery} from './travel-evidence.mjs';
import {gatherGalleries,travelPicture,pictureCandidates,checkCandidates,separateAlbums} from './travel-gallery.mjs';
import {subjectPhotos} from './travel-albums.mjs';
import {publicLink} from './travel-receipt.mjs';

// Save small decoded previews only. The durable note keeps attribution and
// HTTPS links, so moving it does not require copying an Electron cache.
const folder=dir=>path.join(dir,'card-previews');
const keyFor=url=>createHash('sha256').update(url).digest('hex')+'.jpg';
const dataURI=bytes=>'data:image/jpeg;base64,'+bytes.toString('base64');
const max=470000;
export async function readCardThumbnail(dir,url){
  if(!dir||!publicLink(url))return;
  try{
    const file=path.join(folder(dir),keyFor(url));
    const meta=await stat(file);
    if(meta.size>max||meta.size<1500||Date.now()-meta.mtimeMs>30*86400000)return;
    const bytes=await readFile(file);
    if(bytes[0]===255&&bytes[1]===216)return dataURI(bytes);
  }catch{/* Uncached photos use the existing pinned public reader. */}
}
async function trim(dir){
  const files=(await readdir(dir)).filter(f=>/^[a-f0-9]{64}\.jpg$/.test(f));
  const all=await Promise.all(files.map(async f=>({f,stat:await stat(path.join(dir,f)).catch(()=>undefined)})));
  const oldest=Date.now()-30*86400000;
  let size=0;
  for(const item of all.filter(x=>x.stat).sort((a,b)=>b.stat.mtimeMs-a.stat.mtimeMs)){
    size+=item.stat.size;
    if(size>64*1024*1024||item.stat.mtimeMs<oldest)await unlink(path.join(dir,item.f)).catch(()=>{});
  }
}
async function remember(dir,url,data){
  if(!dir||data.length>max)return;
  const root=folder(dir);
  await mkdir(root,{recursive:true,mode:0o700});
  const tmp=path.join(root,randomUUID()+'.tmp');
  try{
    await writeFile(tmp,data,{flag:'wx',mode:0o600});
    await rename(tmp,path.join(root,keyFor(url)));
  }finally{await unlink(tmp).catch(()=>{})}
}
const string=(v,max=70)=>typeof v==='string'?v.trim().slice(0,max):'';
const list=x=>Array.isArray(x)?x:[];
const web=u=>typeof u==='string'&&u.length<=2048&&u.startsWith('https:')?publicLink(u):'';
export function photoSubjects(items){
  const seen=new Set();
  const places=[],profiles=[],sources=[];
  for(const item of list(items).slice(0,16)){
    const name=string(item?.subject||item?.name||item);
    if(!name||seen.has(name)||places.length>=6)continue;
    seen.add(name);
    const id='s'+places.length;
    const page=web(item.page),local=string(item.local)||name;
    const photos=list(item.photos).slice(0,4).flatMap(p=>{
      const url=web(p?.url||p),origin=web(p?.page)||page;
      return url&&origin?[{url,page:origin,caption:string(p.caption,130)||name,credit:string(p.credit,90),license:web(p.license),lic:string(p.lic,52)}]:[];
    });
    if(page)sources.push([id,name,page]);
    places.push([id,name,string(item.area),string(item.kind,24),'',page?id:'',local,'','', '',page]);
    profiles.push({id,aliases:[name,local,...list(item.aliases).slice(0,3).map(x=>string(x)).filter(Boolean)],albums:list(item.pages).map(web).filter(Boolean).slice(0,2),photos});
  }
  return {places,profiles,sources};
}

// Fastest CDN is not a relevance signal. Rank before issuing any loads and
// reject scans, train liveries on station cards and diagrams at the boundary.
export function rankPhotos(items,place) {
 const kind=place[3]||'';
 const station=/駅$|车站|車站|站$|station$|車站|train station/i.test([kind,place[1],place[6]].join(' ')) || /车站|車站|station/i.test(kind);
 const meal=/餐|美食|食物|料理|菜品|饮食|食事|food|meal|dining|restaurant/i.test(kind);
 const inn=/住宿|民宿|旅馆|旅館|酒店|hotel|hostel|lodge/i.test(kind);
 const building=/facade|façade|exterior|entrance|building|concourse|station hall|中央口|外観|駅舎|大厅|检票|外观|改札|入口|站房|站台|外景|门口|ホーム|station central|central gate/i;
 const scored=items.flatMap((photo,i)=>{
   let file=String(photo.url||'').split('?')[0]+' '+(photo.page?.includes('/wiki/File:')?photo.page:'');
   try{file=decodeURIComponent(file)}catch{}
   file=file.replace(/[_-]+/g,' ');
   const text=file+' '+(photo.caption||'');
   if(/(?:\b(?:scan(?:ned)?|menu|brochure|recipes?|diagram|document|manuscript|booklet|signboard|flyer|billboard|chart|engraving|advertisement|timetable|poster|maps?|svg|pdf)\b|調理法|食譜|食谱|做法|作り方|菜单|菜單|メニュー|レシピ|示意图|案内図|路線図|价格表|領収書|收据|チラシ|印刷物|古絵葉書|平面図|間取り|構内図|菜单图|手稿|書影|绘画)/i.test(text))return [];
   const train=/\b(?:train|EMU|locomotive|DMU|rolling stock|livery|carriage|shinkansen|express|railcar)\b|\b(?:JR|JNR) (?:west |east )?[a-z]?\d{2,4}|\d{2,4}系|列车|列車|電車|車両|动车|新幹線|特急/i;
   if(station&&train.test(text))return [];
   if((meal||inn)&&/floor plan|room plan|business card|領収|signage|工作人員|工作人员|招聘|傳單|图标|招牌|リーフレット/i.test(text))return [];
   let score=photo.score||0;
   if(station&&building.test(text))score+=8;
   if(meal&&/dish|platter|lunch|dinner|breakfast|food|料理|盛り|定食|朝食|午餐|鍋|晚餐|餐点|実物|上桌|招牌菜/i.test(text))score+=5;
   if(inn&&/room|interior|客室|客房|房间|露天風呂/i.test(text))score+=6;
   if(inn&&building.test(text))score+=4;
   return [{photo,score,i}];
 });
 return scored.sort((a,b)=>b.score-a.score||a.i-b.i).map(x=>x.photo);
}

export async function cardImages(items,{signal,nativeImage,cacheDir,progress=()=>{},lookup=gallery,collect=gatherGalleries,download=travelPicture,probe,direct=false}){
  const shape=photoSubjects(items);
  const requested=shape.places.map(p=>p[1]);
  if(!requested.length)return;
  const packets=new Map();
  const hashes=new Map();
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(23400)]);
  async function picture(url,limit){
    const cached=await readCardThumbnail(cacheDir,url);
    const source=cached||await download(url,limit);
    limit.throwIfAborted();
    const img=nativeImage.createFromDataURL(source);
    const {width,height}=img.getSize();
    if(width<220||height<135||width*height>48000000||width/height>4.8||height/width>3.2)return;
    const thumbnail=Math.max(width,height)>960?img.resize(width>=height?{width:960}:{height:960}):img;
    const bytes=thumbnail.toJPEG(82);
    if(bytes.length<1800)return;
    packets.set(url,cached?undefined:bytes);
    hashes.set(url,createHash('sha256').update(bytes).digest('hex'));
    return bytes;
  }
  const wiki=direct?[]:await lookup(shape.places,AbortSignal.any([timeout,AbortSignal.timeout(4500)])).catch(()=>[]);
  signal.throwIfAborted();
  const albums=direct?[]:await collect(shape,wiki,timeout,progress,{picture,perPlace:requested.length>2?4:6,rank:rankPhotos}).catch(()=>[]);
  signal.throwIfAborted();
  for(const [i,profile] of shape.profiles.entries()){
    const found=albums.find(a=>a.id===profile.id);
    const accepted=found?.photos||[];
    const fallback=subjectPhotos([...(found?.candidates||[]),...profile.photos],shape.places[i],profile.aliases);
    profile.candidates=accepted.length?[]:rankPhotos(pictureCandidates(fallback),shape.places[i]).slice(0,4);
    profile.photos=accepted;
  }
  // Only originating renderer image decodes can approve display-only links.
  // Nothing here broadens network access for the main process.
  if(probe)await checkCandidates(shape.profiles,probe,new Map());
  signal.throwIfAborted();
  separateAlbums(shape);
  const pictures=[],seen=new Set();
  // Take one representative angle per subject before filling the strip.
  for(let i=0;i<4;i++) for(const [index,place] of shape.places.entries()){
    const p=shape.profiles[index].photos[i];
    const hash=hashes.get(p?.url)||p?.url;
    if(!p||!hash||seen.has(hash)||pictures.length>=6)continue;
    seen.add(hash);
    pictures.push({...p,subject:requested[index],...!hashes.has(p.url)&&{display:true}});
    const bytes=packets.get(p.url);
    if(bytes)await remember(cacheDir,p.url,bytes).catch(()=>{});
  }
  if(cacheDir&&pictures.length)await trim(folder(cacheDir)).catch(()=>{});
  return {pictures,requested};
}

// Unlike a travel gallery, a writing reference must come from a specific page.
// Do not borrow the first result from a generic stock-photo search.
export function publishedPhoto(html,page,suggested){
  const tags=html.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/ig,'');
  const urls=[];
  for(const [tag] of tags.matchAll(/<(?:img|meta|link)\b[^>]{1,5200}>/gi)){
    const attr=Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(['"])(.*?)\2/g)].map(m=>[m[1].toLowerCase(),m[3].replaceAll('&amp;','&')]));
    const main=/^(?:og:image(?::secure_url)?|twitter:image(?::src)?|image_src)$/i.test(attr.property||attr.name||attr.rel);
    if(!main&&!/^<img/i.test(tag))continue;
    const src=main?attr.content||attr.href:attr['data-src']||attr.src;
    if(!src)continue;
    try{
      const url=web(new URL(src,page).href);
      if(!url||/(?:logo|avatar|favicon|spacer|\.svg\b|[\/_-]icon[\/._-])/i.test(url))continue;
      const key=s=>{const u=new URL(s);return u.origin+u.pathname};
      if(suggested&&key(url)===key(suggested))return suggested;
      if(main)urls.push(url);
    }catch{/* invalid source page entry */}
  }
  const origin=new URL(page);
  if(/^(?:www\.)?(?:unsplash\.com|pexels\.com|pixabay\.com)$/.test(origin.hostname)&&
      /\/(?:photo|photos|images)\//.test(origin.pathname)&&!origin.pathname.includes('/s/'))return urls[0];
}

// Pexels exposes a public, stable ID on both the photo page and image.
// Resolve only the exact asset, never an arbitrary page or a search result.
export function pexelsPhoto(page,provided){
  if(!web(page))return;
  const u=new URL(page);
  if(u.origin!=='https://www.pexels.com')return;
  const id=u.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?photo\/(?:[\p{L}\d-]+-)?([1-9]\d{3,10})\/?$/u)?.[1];
  if(!id)return;
  if(provided){
    if(!web(provided))return;
    const asset=new URL(provided);
    if(asset.origin!=='https://images.pexels.com'||!asset.pathname.startsWith('/photos/'+id+'/'))return;
  }
  return 'https://images.pexels.com/photos/'+id+'/pexels-photo-'+id+'.jpeg?auto=compress&cs=tinysrgb&w=1080';
}

const atlasMedia=/^https:\/\/www\.t-react\.com\/quandeck\/v1\/travel\/media\/([a-f0-9]{64})\.(jpg|webp|png)$/;
// One host serves the gallery, map and export. Four concurrent requests
// can still exceed the public reader's 25 requests/s on a fast connection.
// Admit a short first row immediately, then leave headroom for other reads.
export function mediaReadDelay(now=()=>performance.now()){
  const step=55,burst=6;
  let next=0;
  return ()=>{
    const start=now();
    next=Math.max(start,next)+step;
    return Math.ceil(Math.max(0,next-start-burst*step));
  };
}
const reserveMedia=mediaReadDelay();

export function fixedPicture(src){
 if(!web(src))return;
 if(atlasMedia.test(src))return src;
 const u=new URL(src);
 const id=u.pathname.match(/^\/photos\/([1-9]\d{3,10})\/pexels-photo-\1\.jpeg$/)?.[1];
 if(u.origin==='https://images.pexels.com'&&id)return pexelsPhoto('https://www.pexels.com/photo/'+id+'/');
 if(u.origin==='https://images.unsplash.com'&&/^\/photo-\d{10,16}-[\da-f]{8,24}$/i.test(u.pathname))
   return u.origin+u.pathname+'?w=1080&fit=max&fm=jpg&q=82';
}
async function readFixed(src,signal,html=false){
  const atlas=atlasMedia.exec(src);
  if(atlas){
    signal?.throwIfAborted();
    const wait=reserveMedia();
    if(wait)await delay(wait,undefined,{signal});
  }
  const res=await fetch(src,{redirect:'error',credentials:'omit',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(11000)]):AbortSignal.timeout(11000)});
  const type=res.headers.get('content-type')?.split(';')[0]?.toLowerCase();
  if(!res.ok||!(html?type==='text/html':/^image\/(png|jpeg|webp)$/.test(type))){
    await res.body?.cancel();
    if(atlas&&[401,403,404,410,429].includes(res.status))throw Error('QD_ATLAS_MEDIA_BLOCKED '+res.status);
    throw Error('公开图片暂不可用。');
  }
  const data=[];let size=0;
  for await(const chunk of res.body){
    size+=chunk.length;
    if(size>(html?2:6)*1024*1024)throw Error('图片或页面太大。');
    data.push(chunk);
  }
  const bytes=Buffer.concat(data);
  if(html)return bytes.toString('utf-8');
  if(atlas&&createHash('sha256').update(bytes).digest('hex')!==atlas[1])throw Error('QD_ATLAS_MEDIA_BLOCKED digest');
  if(imageType(bytes)!==type)throw Error('照片格式无法识别。');
  return 'data:'+type+';base64,'+bytes.toString('base64');
}
export function loadReferencePicture(url,signal,read){
  const fixed=fixedPicture(url);
  return fixed?readFixed(fixed,signal):travelPicture(url,signal,read);
}
async function referencePage(page,signal){
  const u=new URL(page);
  if(u.origin==='https://unsplash.com'&&/^\/(?:[\w-]+\/)?photos\/[A-Za-z0-9_-]{9,190}\/?$/.test(u.pathname)){
    const src=u.origin+u.pathname;
    return {page:src,html:await readFixed(src,signal,true)};
  }
  return readPhotoPage(page,signal);
}

export async function workPhotos(input,{nativeImage,signal,cacheDir,readCardMedia,progress,
 readPage=referencePage,load=loadReferencePicture,hashes=new Set()}){
  const stop=AbortSignal.any([signal,AbortSignal.timeout(22000)]);
  const seen=hashes,pages=new Set(),images=[];
  await Promise.all(list(input).slice(0,6).map(async (a,i)=>{
    const page=web(a?.page),provided=web(a?.url);
    if(!page||pages.has(page))return;
    pages.add(page);
    try{
      const pair=pexelsPhoto(page,provided);
      const source=pair?{page,html:''}:await readPage(page,stop);
      const found=pair||publishedPhoto(source.html,source.page,provided);
      if(!found)return;
      const url=fixedPicture(found)||found;
      const license=pair?'https://www.pexels.com/license/':a.license;
      const credit=typeof a.credit==='string'?a.credit.replace(/[；;]\s*(?:原页|原图|尺寸|许可|免费|授权|可免费).*/u,'').trim():undefined;
      const clean=readCardMedia({pictures:[{url,page:source.page,subject:a.title||a.caption,caption:a.caption,credit,license,lic:pair?'Pexels 许可':a.lic}]})?.pictures[0];
      if(!clean)return;
      stop.throwIfAborted();
      const img=nativeImage.createFromDataURL(await readCardThumbnail(cacheDir,url)||await load(url,stop));
      stop.throwIfAborted();
      const {width,height}=img.getSize();
      if(width<360||height<210||width*height>48000000||width/height>4.8||height/width>3.2)return;
      const thumb=Math.max(width,height)>1080?img.resize(width>=height?{width:1080}:{height:1080}):img;
      const bytes=thumb.toJPEG(84),hash=createHash('sha256').update(bytes).digest('hex');
      if(bytes.length<3500||seen.has(hash))return;
      seen.add(hash);
      await remember(cacheDir,url,bytes).catch(()=>{});
      images.push([i,clean]);progress?.(images.length);
    }catch{signal.throwIfAborted()}
  }));
  signal.throwIfAborted();
  if(images.length&&cacheDir)await trim(folder(cacheDir)).catch(()=>{});
  return images.sort(([a],[b])=>a-b).map(([,p])=>p);
}
