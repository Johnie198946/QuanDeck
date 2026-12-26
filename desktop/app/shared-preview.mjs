import {createHash} from 'node:crypto';
import {waitForAddress,getTextPage,isPublicAddress,decodeText,publicKnowledgeUrl} from './knowledge-source.mjs';
import {imageType} from './note-question-images.mjs';

// Known platforms keep their page/CDN restrictions. Other public articles use
// the knowledge reader’s URL policy. Check and pin DNS again at every hop.
const platforms=[
  {name:'微信',pages:['mp.weixin.qq.com','channels.weixin.qq.com'],images:['qpic.cn','qlogo.cn','weixin.qq.com']},
  {name:'小红书',pages:['xhslink.com','xiaohongshu.com','rednote.com'],images:['xhscdn.com','xiaohongshu.com','xhsimg.com']},
  {name:'抖音',pages:['douyin.com','iesdouyin.com'],images:['douyinpic.com','douyinstatic.com','byteimg.com','bytedance.com','pstatp.com','douyincdn.com']},
];
function domain(host,names){return names.some(name=>host===name||host.endsWith('.'+name));}
function address(value,platform,image){
  if(!platform.pages)return publicKnowledgeUrl(value,{agentReference:true});
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.href.length>4096||
     !domain(url.hostname,image?platform.images:platform.pages))throw Error('仅预览受支持的公开分享链接。');
  url.hash='';return url;
}
const clean=text=>decodeText(String(text??'').replace(/\\u002[fF]/gu,'/').replace(/\\\//gu,'/').replace(/\\x26/gu,'&'))
  .replace(/<[^>]{0,256}>/gu,' ').replace(/\s+/gu,' ').trim();

export function shareMetadata(html){
  const tags=new Map();
  for(const match of html.matchAll(/<meta\b[^>]{1,8192}>/giu)){
    const attrs={};
    for(const pair of match[0].matchAll(/\b(property|name|content)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/giu))
      attrs[pair[1].toLowerCase()]=pair[2]??pair[3]??pair[4];
    const key=(attrs.property||attrs.name||'').toLowerCase();
    if(key && attrs.content&&!tags.has(key))tags.set(key,clean(attrs.content));
  }
  const title=tags.get('og:title')||tags.get('twitter:title')||clean(html.match(/\b(?:msg_title|var title)\s*=\s*['"]([^'"\n]{1,512})/u)?.[1])||
    clean(html.match(/<title\b[^>]*>([^<]{1,512})<\/title>/iu)?.[1]);
  const description=tags.get('og:description')||tags.get('description')||tags.get('twitter:description')||
    clean(html.match(/\bmsg_desc\s*=\s*['"]([^'"\n]{1,1000})/u)?.[1]);
  const cover=tags.get('og:image:secure_url')||tags.get('og:image')||tags.get('twitter:image')||
    clean(html.match(/\b(?:msg_cdn_url|cdn_url|msg_cover)\s*=\s*['"]([^'"\n]{1,2048})/u)?.[1])||
    clean(html.match(/<img\b[^>]{0,1024}\bdata-src=['"]([^'"]{1,2048})/iu)?.[1]);
  const author=tags.get('author')||tags.get('article:author')||tags.get('twitter:creator')||
    clean(html.match(/\b(?:nickname|msg_author)\s*=\s*['"]([^'"\n]{1,150})/u)?.[1]);
  const source=(author&&!/^https?:/iu.test(author)?author:tags.get('og:site_name')||tags.get('application-name'))?.slice(0,80);
  const blocked=/^(?:安全验证|验证中心|环境异常|访问受限|登录|请登录|当前环境异常|访问过于频繁|验证码)/u.test(title);
  return blocked?{}:{title:title.slice(0,180),description:description.slice(0,480),cover,...source&&{source}};
}

export function createSharedPreview({resolve=waitForAddress,fetchPage=getTextPage,read=()=>{},write=()=>{},compress=bytes=>bytes}={}){
  const active=new Map(),cache=new Map();
  async function load(url,platform,image,signal){
    for(let i=0;i<=4;i++){
      signal.throwIfAborted();
      const addresses=await resolve(url.hostname,signal);
      if(!addresses.length||addresses.some(row=>!isPublicAddress(row.address)))throw Error('无法读取公开来源。');
      const response=await fetchPage(url,addresses,signal,image,image?3*1024*1024:1024*1024,!image);
      if(!response.redirect)return {url,response};
      url=address(new URL(response.redirect,url).href,platform,image);
    }
    throw Error('页面跳转过多。');
  }
  async function card(url,platform,hint){
    const signal=AbortSignal.timeout(6500);
    let info={},image,base=url;
    try{
      const page=await load(url,platform,false,signal);
      info=shareMetadata(page.response.text);base=page.url;
    }catch{/* The original share title and image may still be available. */}
    for(const source of [info.cover,hint?.cover]){
      if(!source||image||typeof source!=='string')continue;
      try{
        let bytes;
        if(source.length<2800000 && /^data:image\/(?:jpeg|png|webp|gif);base64,/iu.test(source))bytes=Buffer.from(source.split(',')[1],'base64');
        else{
          const target=address(new URL(source,base).href,platform,true);
          bytes=(await load(target,platform,true,signal)).response.bytes;
        }
        if(bytes?.length&&bytes.length<=3*1024*1024&&imageType(bytes)){
          const output=await compress(bytes);
          const type=output?.length && output.length<=420000 && imageType(output);
          if(type)image='data:'+type+';base64,'+output.toString('base64');
        }
      }catch{/* An inaccessible cover must never hide the post or link. */}
    }
    return {platform:platform.name,...info.source&&{source:info.source},title:info.title||clean(hint?.title).slice(0,180),description:info.description||'',image};
  }
  return async function sharedPreview(raw,hint){
    if(typeof raw!=='string'||raw.length>4096)throw Error('分享地址过长。');
    const {hostname}=new URL(raw);
    const platform=platforms.find(p=>domain(hostname,p.pages))??{name:hostname.replace(/^www\./iu,'')};
    const url=address(raw,platform,false);
    const key=createHash('sha256').update(url.href).digest('hex');
    const prior=cache.get(key)??read(key);
    if(prior?.expires>Date.now() && (prior.card?.image||!hint?.cover))return prior.card;
    const running=active.get(key);
    if(running)return running;
    if(active.size>=12)return prior?.card??{platform:platform.name};
    const work=card(url,platform,hint).then(next=>{
      const value={platform:next.platform,source:next.source||prior?.card?.source,title:next.title||prior?.card?.title||'',
        description:next.description||prior?.card?.description||'',image:next.image||prior?.card?.image};
      const stored={expires:Date.now()+(value.image?86400000:180000),card:value};
      if(cache.size>=60)cache.delete(cache.keys().next().value);
      cache.set(key,stored);
      if(value.image||value.title)try{write(key,stored);}catch{/* Memory-only previews still work. */}
      return value;
    }).finally(()=>active.delete(key));
    active.set(key,work);return work;
  };
}
