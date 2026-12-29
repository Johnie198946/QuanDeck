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

// Only the native process knows its own task spaces. Resume is explicit,
// scoped to the original URL and never grants access to other browser tabs.
export function mapBrowser(findBrowser,run=command){
  const waiting=new Map();
  return async(input,action)=>{
    if(input.provider!=='amap'||!action)return openMapLink(input,findBrowser,run);
    const id=createHash('sha256').update(input.url).digest('hex');
    for(const [key,row] of waiting)if(row.until<Date.now())waiting.delete(key);
    const prior=waiting.get(id);
    if(action==='verify'&&prior)return {partial:true,verification:'waiting'};
    if(action==='resume'&&!prior)return {partial:true};
    if(!prior&&waiting.size>=8)throw Error('请先完成已打开的高德验证。');
    const name=prior?.name||'QuanDeck AMap '+randomUUID();
    const result=await openMapLink(input,findBrowser,run,{name,action});
    if(result?.verification==='waiting')waiting.set(id,{name,until:Date.now()+15*60000});
    else waiting.delete(id);
    return result;
  };
}

export async function openMapLink(input,findBrowser,run=command,handoff){
  const binary=await findBrowser();
  if(!binary)throw Error('未找到 Ego Lite，可打开原链接或稍后重试。');
  await run(binary,['skill'],'',6000);
  const name=handoff?.name||'QuanDeck Maps '+randomUUID();
  let handedOff=false;
  try{
    const output=await run(binary,['nodejs'],mapBrowserScript(name,input,false,handoff?.action),58000);
    const line=output.split(/\r?\n/).map(s=>s.trim()).find(l=>l.startsWith('QD_MAP_DATA '));
    if(!line)throw Error('地图没有返回可识别的内容。');
    const data=JSON.parse(line.slice('QD_MAP_DATA '.length));
    handedOff=handoff?.action==='verify'&&data.verification==='waiting';
    return data;
  }finally{
    // A separate round closes only the pages owned by this exact request.
    if(!handedOff)await run(binary,['nodejs'],'const task=await useTaskSpace('+JSON.stringify(name)+');await task.finish({keep:[]});',8000).catch(()=>{});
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
  async function read(input,action){
    if(!action&&input.provider==='amap'&&input.kind!=='short'){
      const result=await amap?.(input).catch(()=>undefined);
      if(result)return remember(result,undefined,undefined,input);
    }
    const [page,details]=await Promise.allSettled([browse(input,action),
      input.provider==='google'&&input.kind==='place'&&!input.search?google?.(input.place):undefined]);
    let data=page.status==='fulfilled'?page.value:{};
    const final=mapLink(data?.final);
    if(input.provider==='amap'&&input.kind!=='short'&&data?.final&&
       (!final||final.provider!=='amap'||final.kind!==input.kind||data.partial))
      data={partial:!!data.partial};
    if(input.provider==='amap'&&input.kind==='route'&&final?.kind==='route'&&input.stops.some(s=>s.gcj)){
      const moved=final.mode!==input.mode||input.stops.length!==final.stops.length||input.stops.some((s,i)=>{
        const other=final.stops[i];
        return s.gcj&&(!other?.gcj||Math.hypot(s.lat-other.lat,s.lon-other.lon)>.0001);
      });
      if(moved)data={moved:true};
    }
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
    if(input.provider==='amap'&&!data?.name&&!data?.cards?.length){
      result.verification=data?.verification==='waiting'?'waiting':'available';
      result.notice=(data?.partial?'高德网页需要登录或验证。':'高德暂未返回详情。')+'已保留链接信息，可在设置中配置高德地图 Web 服务后重试。';
      if(result.verification==='waiting')result.notice='请在 Ego Lite 中用高德地图扫码，完成验证后点「我已验证，继续读取」。';
      if(action&&page.status==='rejected')result.notice='无法连接本次验证页面。请确认 Ego Lite 已启动并重试。';
      if(data?.moved)result.notice='高德网页改变了路线或起终点，未采用这批方案。已保留分享链接中的位置。';
    }
    if(catalog&&result.kind==='place'&&!data?.name&&!guide&&result.verification!=='waiting'){
      const old=await sharedVenue(input.kind==='short'?final:input,catalog()).catch(()=>undefined);
      if(old){
        result.fields={name:old.name,category:old.category,intro:old.category,coordinates:old.lat+', '+old.lon};
        if(old.provider==='amap')result.verifiedPoi=old.id;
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
    read:(raw,action)=>{
      const input=mapLink(raw);
      if(!input)throw Error('请粘贴公开的 Google 地图或高德链接。');
      if(action!==undefined&&(input.provider!=='amap'||input.kind==='short'||!['verify','resume'].includes(action)))
        throw Error('请重新打开需要验证的高德分享链接。');
      return run((action||'read')+':'+input.url,()=>read(input,action));
    },
    gallery:key=>run('photos:'+key,()=>gallery(key)),
  };
}
