import {decodeText} from './knowledge-source.mjs';

export const clean=value=>typeof value!=='string'?'':decodeText(value.slice(0,8192)
  .replace(/\\(?:u002f|\/)/giu,'/').replace(/\\(?:x26|u0026)/giu,'&').replace(/\\u003d/giu,'='))
  .replace(/<[^>]{0,256}>/gu,' ').replace(/[\u0000-\u001f\s]+/gu,' ').trim();

function attributes(tag){
  const attrs=Object.create(null);
  for(const pair of tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gu)){
    attrs[pair[1].toLowerCase()]=pair[2]??pair[3]??pair[4];
  }
  return attrs;
}

// Read only the item represented by this page. A video also has music covers,
// avatars and suggested posts, which must never be used as its poster.
function videoPost(state,id){
  const entries=Object.values(state?.loaderData??{}).slice(0,16);
  for(const entry of entries){
    const list=entry?.videoInfoRes?.item_list??entry?.noteInfoRes?.item_list;
    const post=Array.isArray(list)?list.find(item=>item&&(!id||!item.aweme_id||String(item.aweme_id)===id)):
      entry?.aweme?.detail??entry?.awemeDetail;
    if(!post||id&&post.aweme_id&&String(post.aweme_id)!==id)continue;
    const video=post.video;
    const urls=(img)=>[img?.url_list,img?.urlList].find(Array.isArray)?.slice(0,5)??[];
    return {title:post.desc||post.title,source:post.author?.nickname,body:post.desc,heading:post.title,
      gallery:Array.isArray(post.images)?post.images.slice(0,18).map(img=>urls(img)[0]):[],
      covers:[...urls(post.images?.[0]),...urls(video?.cover),...urls(video?.origin_cover),...urls(video?.originCover)]};
  }
}

function redNote(state,id){
  const notes=state?.note?.noteDetailMap;
  const post=notes?.[id]?.note??state?.noteData?.data?.noteData??state?.note?.noteDetail;
  if(!post||id&&post.noteId&&String(post.noteId)!==id)return;
  const image=post.imageList?.[0];
  return {title:post.title||post.desc,description:post.desc,source:post.user?.nickname,body:post.desc,
    gallery:Array.isArray(post.imageList)?post.imageList.slice(0,18).map(img=>img?.urlDefault||img?.url||img?.urlPre||img?.infoList?.[0]?.url):[],
    covers:[image?.urlDefault,image?.urlPre,image?.url,
      ...Array.isArray(image?.infoList)?image.infoList.slice(0,4).map(row=>row?.url):[]]};
}

function ldPost(data){
  const entries=[data].flat().slice(0,32);
  for(const entry of entries.slice()){
    if(Array.isArray(entry?.['@graph']))entries.push(...entry['@graph'].slice(0,32));
    if(entry?.mainEntity)entries.push(entry.mainEntity);
  }
  for(const item of entries.slice(0,80)){
    if(!item||typeof item!=='object'||/^(?:Organization|Person|BreadcrumbList|WebSite)$/iu.test(String(item['@type'])))continue;
    const images=[item.image,item.thumbnailUrl,item.primaryImageOfPage].flat();
    if(item['@type']==='ImageObject')images.push(item);
    const covers=images.slice(0,5).map(img=>typeof img==='string'?img:img?.contentUrl||img?.url||img?.thumbnailUrl).filter(Boolean);
    if(!covers.length&&!item.articleBody)continue;
    const author=[item.author].flat()[0];
    return {covers,body:item.articleBody,title:item.headline||item.name,description:item.description,source:typeof author==='string'?author:author?.name};
  }
}

function embeddedPosts(html,site,id){
  let post,article;
  for(const [,tag,body] of html.matchAll(/(<script\b[^>]{0,2048}>)([\s\S]*?)<\/script\s*>/giu)){
    if(!body||body.length>1600000)continue;
    try{
      if(!article&&/application\/ld\+json/iu.test(tag))article=ldPost(JSON.parse(body));
      else if(!post&&(site==='抖音'||site==='小红书')){
        // These are JSON assignments, not scripts to be evaluated. Accept
        // undefined only in value positions, leaving quoted text untouched.
        const start=/^\s*(?:window\.)?(_ROUTER_DATA|__INITIAL_STATE__)\s*=\s*/u.exec(body);
        if(!start)continue;
        const raw=body.slice(start[0].length).trim().replace(/;$/u,'');
        let data;
        try{data=JSON.parse(raw)}catch{
          if(start[1]!=='__INITIAL_STATE__')continue;
          data=JSON.parse(raw.replace(/"(?:[^"\\]|\\.)*"|\bundefined\b/gu,v=>v==='undefined'?'null':v));
        }
        post=site==='抖音'?videoPost(data,id):redNote(data,id);
      }
    }catch{/* Truncated structured data does not invalidate other metadata. */}
    if(article&&(post||!site))break;
  }
  return {post,article};
}

const restrictedTitle=/^(?:安全验证|验证中心|环境异常|访问受限|登录|请登录|当前环境异常|访问过于频繁|验证码|小红书\s*[-–—]\s*你访问的页面不见了|404(?:\b|页面)|access denied|just a moment|verify you are human|sign in\b|log in\b)/iu;
export function blockedPage(title,site){
  return restrictedTitle.test(title)||site==='小红书'&&/^小红书(?:\s*[-–—]\s*(?:你的生活兴趣社区|标记我的生活|登录.*))?$/u.test(title)||
    site==='抖音'&&/^抖音(?:\s*[-–—]\s*记录美好生活)?$/u.test(title);
}
function bodyPictures(markup){
  const main=markup.match(/<(?:article|main)\b[^>]*>|<[^>]{1,500}\bid=["'](?:js_content|article-content)["'][^>]*>/iu);
  const area=main?markup.slice(main.index).split(/<\/(?:article|main)>/iu,1)[0]:markup;
  const covers=[];
  for(const [tag] of area.matchAll(/<(?:img|source|video)\b[^>]{1,8192}>/giu)){
    const a=attributes(tag);
    if(/(?:avatar|favicon|emoji|sprite|logo|spacer|tracker|pixel|qrcode|qr[-_]code)(?:\W|_|$)/iu.test([a.id,a.class,a.alt].join(' ')))continue;
    if([a.width,a.height].some(v=>v&&/^\d+(?:px)?$/u.test(v)&&parseInt(v,10)<70))continue;
    const sets=(a['data-srcset']||a.srcset||'').split(',').slice(0,6).map(part=>part.trim().split(/\s/u)[0]).filter(Boolean);
    const sources=[a.poster,a['data-src'],a['data-original'],a['data-lazy-src'],a['data-actualsrc'],a['data-original-src'],sets.at(-1),a.src];
    for(const url of sources){
      if(!url||/^data:/iu.test(url)||covers.includes(url))continue;
      if(/(?:^|[\/_.-])(?:avatar|favicon|emoji|sprite|logo|spacer|tracker|pixel|qrcode|qr[-_]code|loading|placeholder)(?:\W|_|$)/iu.test(url))continue;
      covers.push(url);
    }
    if(covers.length>=6)break;
  }
  return covers;
}

export function readShareDocument(html,site='',url,guide=false){
  const tags=new Map(),metaImages=[],linked=[];
  const markup=html.replace(/<!--[\s\S]*?-->|<(script|style|svg|template)\b[^>]*>[\s\S]*?<\/\1\s*>/giu,' ');
  for(const [tag] of markup.matchAll(/<(?:meta|link)\b[^>]{1,8192}>/giu)){
    const a=attributes(tag);
    const key=(a.property||a.name||a.itemprop||a.rel||'').toLowerCase();
    if(!key)continue;
    const value=a.content??a.href;
    if(!value)continue;
    if(/^(?:og:image(?::(?:url|secure_url))?|twitter:image(?::src)?|image|thumbnailurl)$/iu.test(key)){
      if(metaImages.length<24)metaImages.push(value);
    }else if(key==='image_src'||key==='preload'&&a.as==='image'&&a.fetchpriority==='high')linked.push(value);
    if(!tags.has(key))tags.set(key,clean(value));
  }
  const get=key=>tags.get(key);
  const heading=get('og:title')||get('twitter:title')||clean(html.match(/\b(?:msg_title|var title)\s*=\s*['"]([^'"\n]{1,512})/u)?.[1])||
    clean(markup.match(/<title\b[^>]*>([^<]{1,512})<\/title>/iu)?.[1]);
  if(blockedPage(heading,site))return {blocked:true,covers:[]};
  const id=url?.pathname.match(/\/(?:item|explore|video|note|slides)\/([\w-]+)/u)?.[1];
  const {post,article}=embeddedPosts(html,site,id);
  const inn=url&&['www.hitou.or.jp','hitou.or.jp'].includes(url.hostname)&&/^\/(?:provider\/|hotel\b)/.test(url.pathname);
  const name=inn&&clean(markup.match(/<h1\b[^>]*\bid=["']providerName["'][^>]*>([\s\S]{1,1000}?)<\/h1>/iu)?.[1]);
  const title=name||clean(post?.title)||heading||clean(article?.title)||clean(markup.match(/<h1\b[^>]*>([\s\S]{1,1000}?)<\/h1>/iu)?.[1]);
  const description=get('og:description')||get('description')||get('twitter:description')||clean(post?.description)||clean(article?.description)||
    clean(html.match(/\bmsg_desc\s*=\s*['"]([^'"\n]{1,1000})/u)?.[1]);
  const cdn=html.match(/\b(?:msg_cdn_url|cdn_url|msg_cover)\s*=\s*['"]([^'"\n]{1,2048})/u)?.[1];
  const account=site==='微信'?clean(html.match(/\bnick_name\s*[:=]\s*['"]([^'"\n]{1,150})/u)?.[1]):'';
  const author=account||clean(post?.source)||clean(markup.match(/\bid=['"]js_name['"][^>]*>\s*([^<]{1,160})</iu)?.[1])||
    clean(html.match(/\b(?:nickname|msg_author)\s*=\s*['"]([^'"\n]{1,150})/u)?.[1])||
    get('author')||get('article:author')||get('og:article:author')||get('twitter:creator')||clean(article?.source);
  const source=(author&&!/^https?:/iu.test(author)?author:get('og:site_name')||get('application-name'))?.slice(0,80);
  const candidates=[...post?.covers??[],get('og:image:secure_url'),...metaImages,cdn,...article?.covers??[],...linked];
  // Social pages have unrelated recommended feeds. Avoid their thumbnails.
  if(!['小红书','抖音'].includes(site))candidates.push(...bodyPictures(markup));
  const covers=[...new Set(candidates.map(clean).filter(Boolean))].slice(0,12);
  const address=inn?[...markup.matchAll(/<tr\b[^>]*>([\s\S]{1,3600}?)<\/tr>/giu)]
    .map(m=>clean(m[1])).filter(s=>/^(住所|温泉地|交通\/電車|所在地|アクセス)/u.test(s)).slice(0,4).join(' '):'';
  const record=post??article;
  const details=guide?{body:typeof record?.body==='string'?record.body:'',heading:clean(record?.heading),
    gallery:record?.gallery?.map(clean).filter(Boolean)??[],post:!!post,declared:[...metaImages,cdn,...article?.covers??[],...linked].map(clean).filter(Boolean)}:{};
  return {title:title.slice(0,180),description:[address,description].filter(Boolean).join(' ').slice(0,480),covers,...source&&{source},...details};
}

export function shareMetadata(html){
  const {blocked,covers,...rest}=readShareDocument(html);
  return blocked?{}:{...rest,cover:covers[0]||''};
}
