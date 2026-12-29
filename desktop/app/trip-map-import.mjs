import {execFile} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {mapLink} from './trip-map-link.mjs';
import {mapBrowserScript} from './trip-map-browser.mjs';
import {photoAddress,readMapResult} from './trip-map-results.mjs';
import {imageType} from './note-question-images.mjs';
import {googlePlaceGuide} from './note-place-guide.mjs';
import {merchantSite} from './trip-map-merchant.mjs';
import {attachMapTracks} from './trip-map-rail.mjs';
import {mapVenue,sharedVenue} from './trip-map-venue.mjs';

function command(binary,args,script,timeout){
  return new Promise((resolve,reject)=>{
    const child=execFile(binary,args,{windowsHide:true,timeout,maxBuffer:2*1024*1024},(error,stdout,stderr)=>{
      if(error)reject(Error('Ego Lite 暂时无法读取地图。'));
      else resolve(stdout+'\n'+stderr);
    });
    child.stdin?.on('error',()=>{});
    child.stdin?.end(script);
  });
}

export async function openMapLink(input,findBrowser,run=command){
  const binary=await findBrowser();
  if(!binary)throw Error('未找到 Ego Lite，可打开原链接或稍后重试。');
  await run(binary,['skill'],'',6000);
  const name='QuanDeck Maps '+randomUUID();
  try{
    const output=await run(binary,['nodejs'],mapBrowserScript(name,input),58000);
    const line=output.split(/\r?\n/).map(s=>s.trim()).find(l=>l.startsWith('QD_MAP_DATA '));
    if(!line)throw Error('地图没有返回可识别的内容。');
    return JSON.parse(line.slice('QD_MAP_DATA '.length));
  }finally{
    // A separate round closes only the pages owned by this exact request.
    await run(binary,['nodejs'],'const task=await useTaskSpace('+JSON.stringify(name)+');await task.finish({keep:[]});',8000).catch(()=>{});
  }
}

export async function googleDetails(place,readKey,fetcher){
  if(!place?.label&&!place?.placeId)return;
  const key=await readKey();
  if(!key)return;
  const signal=AbortSignal.timeout(12500);
  return googlePlaceGuide(place,async(url,mask,body)=>{
    const r=await fetcher(url,{method:body?'POST':'GET',credentials:'omit',redirect:'error',signal,
      headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':mask},
      body:body?JSON.stringify(body):undefined});
    if(!r.ok)throw Error('未能查到地点详情。');
    return r.json();
  });
}

async function readPhoto(url,provider,fetcher,compress,signal){
  if(!photoAddress(url,provider))return;
  const response=await fetcher(url,{credentials:'omit',redirect:'error',signal,referrerPolicy:'no-referrer'});
  const max=6*1024*1024;
  if(!response.ok||Number(response.headers.get('content-length'))>max||
    !/^image\/(?:jpeg|png|webp|gif)\b/i.test(response.headers.get('content-type')||''))return;
  const reader=response.body?.getReader();
  if(!reader)return;
  const chunks=[];
  let total=0;
  try{
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>max)return;
      chunks.push(value);
    }
  }finally{await reader.cancel().catch(()=>{})}
  const bytes=Buffer.concat(chunks);
  return photoBytes(bytes,compress);
}
async function photoBytes(bytes,compress){
  if(!bytes?.length||!imageType(bytes))return;
  const picture=await compress(bytes);
  const type=picture?.length&&picture.length<=420000&&imageType(picture);
  if(type)return {data:'data:'+type+';base64,'+picture.toString('base64'),hash:createHash('sha256').update(picture).digest('hex')};
}

// Only the main process owns the short-lived CDN URLs. The renderer
// presents the opaque gallery ticket, never an arbitrary fetch target.
export function createMapImporter({browse,google,amap,fetcher,compress,profileDir,merchant,rememberVenue,catalog}){
  const active=new Map(),galleries=new Map();
  function remember(result,source,guide,input){
    if(result.kind!=='place')return result;
    const {photos,venue,...preview}=result;
    const facts=venue||mapVenue(result,source,guide);
    if(facts)rememberVenue?.(facts,[result.url,input?.url].filter(Boolean));
    const site=merchant&&photos.length<12&&result.provider==='google'&&source?.name===result.fields.name&&merchantSite(source.website)?.href;
    if(!photos.length&&!site)return preview;
    for(const [key,entry] of galleries)if(entry.until<Date.now())galleries.delete(key);
    if(galleries.size>=12)galleries.delete(galleries.keys().next().value);
    const photoKey=randomUUID();
    galleries.set(photoKey,{photos,site,name:result.fields.name,provider:result.provider,until:Date.now()+120000});
    return {...preview,photoKey,photoCount:photos.length};
  }
  async function read(input){
    if(input.provider==='amap'&&input.kind!=='short'){
      const result=await amap?.(input).catch(()=>undefined);
      if(result)return remember(result,undefined,undefined,input);
    }
    const [page,details]=await Promise.allSettled([browse(input),
      input.provider==='google'&&input.kind==='place'&&!input.search?google?.(input.place):undefined]);
    const data=page.status==='fulfilled'?page.value:{};
    const final=mapLink(data?.final);
    if(input.kind==='short'&&(!final||final.provider!==input.provider||final.kind==='short'))
      throw Error('未能展开地图短链接。请在 Ego Lite 中打开后复制完整链接。');
    if(input.kind==='short'&&input.provider==='amap'){
      const result=await amap?.(final).catch(()=>undefined);
      if(result)return remember(result,undefined,undefined,input);
    }
    const guide=details.status==='fulfilled'&&details.value||
      (input.provider==='google'&&input.kind==='short'&&final?.kind==='place'?await google?.(final.place).catch(()=>undefined):undefined);
    const result=readMapResult(input,data,guide);
    if(result.candidates)return result;
    if(result.kind==='route'&&result.options.length)await attachMapTracks(result,profileDir).catch(()=>{});
    if(page.status==='rejected'&&!guide)result.notice='未能通过 Ego Lite 打开地图，已保留链接内的信息。';
    if(input.provider==='amap'&&data?.partial&&!data.name&&!data.cards?.length)
      result.notice='高德网页要求登录，仅保留链接信息。可在设置中配置高德地图 Web 服务后重试。';
    if(catalog&&result.kind==='place'&&!data?.name&&!guide){
      const old=await sharedVenue(input.kind==='short'?final:input,catalog()).catch(()=>undefined);
      if(old){
        result.fields={name:old.name,category:old.category,intro:old.category,coordinates:old.lat+', '+old.lon};
        result.notice='暂时无法读取原页面，已使用共享地点库中的公开位置和类别。';
      }
    }
    return remember(result,data,guide,input);
  }
  async function gallery(key){
    const entry=galleries.get(key);
    galleries.delete(key);
    if(!entry||entry.until<Date.now())throw Error('相册已过期，请重新解析。');
    const {photos,provider}=entry;
    const deadline=AbortSignal.timeout(35000);
    const loaded=[];
    const supplemental=entry.site?merchant.photos(entry.site,entry.name,AbortSignal.timeout(8500)).catch(()=>[]):Promise.resolve([]);
    let i=0;
    async function next(){
      while(i<photos.length&&!deadline.aborted){
        const index=i++,{url,source,credit}=photos[index];
        if(photos[index].merchant){
          try{
            const bytes=await merchant.image(photos[index],AbortSignal.any([deadline,AbortSignal.timeout(6500)]));
            const photo=await photoBytes(bytes,compress);
            if(photo)loaded[index]={...photo,source,credit};
          }catch{/* The map gallery is independent of the merchant website. */}
          continue;
        }
        const variants=provider==='google'&&/=(?:s|w|h)\d+[a-z\d-]*$/i.test(url)?
          [url.replace(/=(?:s|w|h)\d+[a-z\d-]*$/i,'=w1440-h1440-k-no'),url]:[url];
        for(const src of new Set(variants)){
          try{
            const signal=AbortSignal.any([deadline,AbortSignal.timeout(6200)]);
            const photo=await readPhoto(src,provider,fetcher,compress,signal);
            if(photo){loaded[index]={...photo,source,credit};break}
          }catch{/* Try the actual visible size if the larger copy is unavailable. */}
        }
      }
    }
    await Promise.all(Array.from({length:Math.min(4,photos.length)},next));
    const extras=await supplemental;
    photos.push(...extras.slice(0,60-photos.length));
    if(extras.length)await Promise.all(Array.from({length:Math.min(3,extras.length)},next));
    const unique=new Map();
    for(const item of loaded)if(item&&!unique.has(item.hash))unique.set(item.hash,item);
    const items=[...unique.values()];
    return {images:items.map(p=>p.data),origins:items.map(({source,credit})=>({source,credit})),imageIssue:loaded.filter(Boolean).length<photos.length};
  }
  function run(id,load){
    if(active.has(id))return active.get(id);
    if(active.size>=5)throw Error('正在读取其他地图，请稍后重试。');
    const promise=load().finally(()=>active.delete(id));
    active.set(id,promise);return promise;
  }
  return {
    read:raw=>{
      const input=mapLink(raw);
      if(!input)throw Error('请粘贴公开的 Google 地图或高德链接。');
      return run(input.url,()=>read(input));
    },
    gallery:key=>run('photos:'+key,()=>gallery(key)),
  };
}
