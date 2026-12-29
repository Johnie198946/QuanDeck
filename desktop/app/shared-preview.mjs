import {createHash} from 'node:crypto';
import {waitForAddress,getTextPage,isPublicAddress,publicKnowledgeUrl} from './knowledge-source.mjs';
import {imageType} from './note-question-images.mjs';
import {clean,blockedPage,readShareDocument} from './share-metadata.mjs';
import {redNoteId,decodeShareImage} from './share-browser.mjs';
export {shareMetadata} from './share-metadata.mjs';

// Known platforms keep their page/CDN restrictions. Generic links use the
// knowledge reader's public URL policy. Check and pin DNS on each HTTP hop.
const platforms=[
  {name:'微信',mobile:true,pages:['mp.weixin.qq.com','channels.weixin.qq.com'],images:['qpic.cn','qlogo.cn','weixin.qq.com']},
  {name:'小红书',pages:['xhslink.com','xhslink.cn','xiaohongshu.com','rednote.com'],images:['xhscdn.com','xiaohongshu.com','xhsimg.com']},
  {name:'抖音',mobile:true,pages:['douyin.com','iesdouyin.com'],images:['douyinpic.com','douyinstatic.com','byteimg.com','bytedance.com','pstatp.com','douyincdn.com']},
];
const cdnOrigin={'微信':'https://mp.weixin.qq.com','小红书':'https://www.xiaohongshu.com','抖音':'https://www.iesdouyin.com'};
const maxImage=5*1024*1024;
function domain(host,names){return names.some(name=>host===name||host.endsWith('.'+name));}
function platformFor(host){return platforms.find(p=>domain(host,p.pages))}
export function address(value,platform,image){
  if(!platform.pages)return publicKnowledgeUrl(value,{agentReference:true});
  const url=new URL(value);
  // RedNote puts its default red logo before the actual post in og:image.
  if(image&&platform.name==='小红书'&&(/^(?:picasso-static|sns-avatar|fe-static|ci-avatar)\./iu.test(url.hostname)||
     /^\/(?:fe-platform|avatar|static|logo)\//iu.test(url.pathname)))throw Error('跳过站点标识。');
  if(image&&url.protocol==='http:')url.protocol='https:';
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.href.length>4096||
     !domain(url.hostname,image?platform.images:platform.pages))throw Error('仅预览受支持的公开分享链接。');
  url.hash='';return url;
}

export function shareThumbnail(nativeImage,bytes,BrowserWindow,maxSide=640){
  const mime=imageType(bytes);
  if(mime==='image/webp'||mime==='image/gif')return decodeShareImage(BrowserWindow,bytes,mime);
  const picture=nativeImage.createFromBuffer(bytes);
  if(picture.isEmpty())return;
  const {width,height}=picture.getSize();
  if(width<48||height<48||width*height>40000000)return;
  const resize=side=>Math.max(width,height)>side?picture.resize(width>height?{width:side}:{height:side}):picture;
  const output=resize(maxSide).toJPEG(84);
  return maxSide>640&&output.length>420000?resize(980).toJPEG(76):output;
}

export function shareTarget(raw){
  if(typeof raw!=='string'||raw.length>4096)throw Error('分享地址过长。');
  const {hostname}=new URL(raw);
  const platform=platformFor(hostname)??{name:hostname.replace(/^www\./iu,'')};
  return {url:address(raw,platform,false),platform};
}

export function createShareReader({resolve=waitForAddress,fetchPage=getTextPage,readRedNote,compress=bytes=>bytes}={}){

  async function load(url,platform,image,signal){
    const seen=new Set();
    for(let i=0;i<=5;i++){
      signal.throwIfAborted();
      if(seen.has(url.href))break;
      seen.add(url.href);
      const addresses=await resolve(url.hostname,signal);
      if(!addresses.length||addresses.some(row=>!isPublicAddress(row.address)))throw Error('无法读取公开来源。');
      if(!image&&readRedNote&&redNoteId(url)){
        const timeout=AbortSignal.any([signal,AbortSignal.timeout(6500)]);
        const note=await readRedNote(url,timeout).catch(()=>undefined);
        if(note?.covers?.length)return {url,platform,info:note};
      }
      const pageLimit=platform.name==='微信'?768*1024:2*1024*1024;
      const response=await fetchPage(url,addresses,signal,image,image?maxImage:pageLimit,!image,
        {mobile:platform.mobile,origin:cdnOrigin[platform.name]});
      if(!response.redirect)return {url,platform,response};
      const next=new URL(response.redirect,url);
      if(!image&&!platform.pages)platform=platformFor(next.hostname)??platform;
      url=address(next.href,platform,image);
      if(!image&&/^\/(?:login|404|captcha|mp\/wappoc_appmsgcaptcha)(?:\/|$)/iu.test(url.pathname))throw Error('公开页面不可用。');
    }
    throw Error('页面跳转过多。');
  }
  async function thumbnail(bytes){
    if(!bytes?.length||bytes.length>maxImage||!imageType(bytes))return;
    const output=await compress(bytes);
    const type=output?.length&&output.length<=420000&&imageType(output);
    if(type)return 'data:'+type+';base64,'+output.toString('base64');
  }
  return {load,thumbnail};
}

export function createSharedPreview(options={}){
  const {load,thumbnail}=createShareReader(options);
  const {read=()=>{},write=()=>{}}=options;
  const active=new Map(),cache=new Map();
  async function card(url,platform,hint){
    const signal=AbortSignal.timeout(15500);
    let info={},image,base=url;
    async function document(target){
      const page=await load(target,platform,false,signal);
      base=page.url;platform=page.platform;
      if(page.info)return page.info;
      if(page.response.bytes){
        image=await thumbnail(page.response.bytes);
        return {title:decodeURIComponent(base.pathname.split('/').pop()||'图片').slice(0,180)};
      }
      return readShareDocument(page.response.text,platform.name,base);
    }
    const inline=typeof hint?.cover==='string'&&hint.cover.length<2800000&&/^data:image\/(?:jpeg|png|webp|gif);base64,/iu.test(hint.cover);
    if(inline){
      try{image=await thumbnail(Buffer.from(hint.cover.split(',')[1],'base64'))}catch{/* Try the remote poster below. */}
    }
    try{
      if(!image||!clean(hint?.title))info=await document(url);
      const video=platform.name==='抖音'&&base.pathname.match(/^\/(video|note)\/(\d{15,22})\/?$/u);
      if(video&&!info.blocked&&!info.covers?.length){
        const mobile=new URL('https://www.iesdouyin.com/share/'+(video[1]==='note'?'slides':'video')+'/'+video[2]+'/');
        const other=await document(mobile);
        if(other.covers?.length)info=other;
      }
    }catch{/* The original share title and image may still be available. */}
    const sources=[...info.covers??[],inline?undefined:hint?.cover];
    const tried=new Set();
    for(const source of sources){
      if(image||tried.size>=6)break;
      if(!source||typeof source!=='string')continue;
      try{
        let bytes;
        if(source.length<2800000&&/^data:image\/(?:jpeg|png|webp|gif);base64,/iu.test(source)){
          bytes=Buffer.from(source.split(',')[1],'base64');
        }else{
          if(source.length>4096||signal.aborted)continue;
          const target=address(new URL(source,base).href,platform,true);
          if(tried.has(target.href))continue;
          tried.add(target.href);
          const attempt=AbortSignal.any([signal,AbortSignal.timeout(4000)]);
          bytes=(await load(target,platform,true,attempt)).response.bytes;
        }
        image=await thumbnail(bytes);
      }catch{/* Try the next declared CDN or article image. */}
    }
    const source=clean(info.source||hint?.source).slice(0,80);
    return {platform:platform.name,...source&&{source},title:info.title||clean(hint?.title).slice(0,180),
      description:info.description||'',image};
  }
  return async function sharedPreview(raw,hint){
    const {url,platform}=shareTarget(raw);
    const key=createHash('sha256').update(url.href).digest('hex');
    const saved=cache.get(key)??read(key);
    // Older builds occasionally saved login and site logos as posters.
    const legacyLogo=platform.name==='小红书'&&saved?.version!==2;
    const prior=!legacyLogo&&saved?.card&&!blockedPage(saved.card.title,platform.name)?saved:undefined;
    if(prior?.expires>Date.now()&&(prior.card.image||!hint?.cover&&!hint?.title))return prior.card;
    const running=active.get(key);
    if(running)return running;
    if(active.size>=12)return prior?.card??{platform:platform.name};
    const work=card(url,platform,hint).then(next=>{
      const value={platform:next.platform,source:next.source||prior?.card?.source,title:next.title||prior?.card?.title||'',
        description:next.description||prior?.card?.description||'',image:next.image||prior?.card?.image};
      const stored={version:2,expires:Date.now()+(next.image?86400000:90000),card:value};
      if(cache.size>=60)cache.delete(cache.keys().next().value);
      cache.set(key,stored);
      if(value.image||value.title)try{write(key,stored);}catch{/* Memory-only previews still work. */}
      return value;
    }).finally(()=>active.delete(key));
    active.set(key,work);return work;
  };
}
