import {openPlacePreview} from './travel-open-config.mjs';
import {diningPoint} from './travel-directory.mjs';
import {readPhotoPage,readPublicStoryImage,decodeText} from './knowledge-source.mjs';
import {eatery,bathArticle,bathPhotos,propertyGallery,propertyPhotos,readPropertyGallery,offTopicPhoto,subjectPhotos} from './travel-albums.mjs';
import {publicLink} from './travel-receipt.mjs';
import {commonsPictures,safePhoto,sameGallerySubject,tourismArticle} from './travel-evidence.mjs';
import {createHash} from 'node:crypto';

const plain = s=>String(s??'').replace(/<[^>]*>/g,' ').replace(/&amp;|&#38;/gi,'&').replace(/&quot;/g,'"').replace(/\s+/g,' ').trim();
const normalize=s=>plain(s).normalize('NFKC').toLowerCase().replace(/[\s・()'‘’"｜|_\-.、（）]/g,'');
const reject= /(?:NDL-DC|Utagawa|painting|lithograph|engraving|ship_tablet|woodcut|woodblock|古図|版画|絵図|図面|logo|avatar|favicon|icon|spacer|(?:^|[/_. -])(?:ads?|advert(?:ising)?|promo(?:tion)?|sponsor(?:ed)?)(?:[-_ /.]|banner|$)|button|sns[-_]|\/qr|qrcode|sprite|badge|\/ad[s_/]|map[-._]|noimage|placeholder|loading|captcha|poster\.gif|\.svg|\.pdf|\.gif|ロゴ|地図|地图|二維碼|二维码|线路图|パンフレット|時刻表|アクセスマップ|バナー)/i;
function absolute(url,base){
  try{return url && publicLink(new URL(plain(url),base).href)}catch{return ''}
}
// A site's default share image is often a full-size logo. Do not mistake
// it for a venue photo even on a page whose title exactly matches the venue.
// Keep article-specific ogp.jpg files and names such as "pine-view.jpg".
function decoration(url){
  let path;
  try{path=decodeURIComponent(new URL(url).pathname)}catch{return true}
  return /\/(?:(?:cmn|common|shared|global|default)\/(?:(?:img|images)\/)?(?:ogp?|og[-_]image|share)|(?:map[-_]?)?(?:pin|marker)[-_]?\d{0,3}|(?:e?mail[-_]?)address|(?:site[-_]?)?logo(?:[-_](?:header|footer|main))?)(?:@\dx)?\.(?:jpe?g|png|webp|avif)$/i.test(path);
}
function photoKey(src) {
  const u = new URL(src);
  const site=/^(?:upload|thumb)\.wikimedia\.org$/.test(u.hostname)?'upload.wikimedia.org':u.hostname;
  return site+u.pathname.replace(/\/thumb\/(.+?)\/\d+px-[^/]+$/,'/$1')
    .replace(/(?:__\d{2,5}_\d{2,5}|[-_](?:small|large|thumb|medium|sp|pc|\d+x\d+))(?=\.\w+$)/i,'');
}
const attrs = tag=>Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/g)]
  .map(m=>[m[1].toLowerCase(),plain(m[2]||m[3]||m[4])]));
// Only a single, explicitly labelled reservation anchor on the matched
// venue page can be offered as an action. No guessing paths or form posts.
export function reservationLink({html,page}={},kind='',names=[]){
  if(!html||!publicLink(page))return;
  const dining=eatery.test(kind)||/甜品|甜点|茶馆|小吃|美食|烘焙|bistro|bakery|dining/i.test(kind);
  if(!dining&&!/住宿|旅馆|酒店|旅館|ホテル|宾馆|民宿|客栈|度假村|hotel|inn|ryokan|resort/i.test(kind))return;
  const origin=new URL(page).origin;
  const identity=names.map(normalize).filter(name=>name.length>=3);
  const subject=raw=>identity.includes(normalize(raw));
  const merchant=new URL(page).hostname.split('.').some(subject);
  const links=new Set();
  const content=html.replace(/<!--[\s\S]*?-->|<(script|style|template|aside|footer)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
  const site=merchant||[...content.matchAll(/<meta\b[^>]{1,2048}>/gi)].some(([tag])=>{
    const meta=attrs(tag);
    return meta.property==='og:site_name'&&subject(meta.content);
  });
  for(const [,tag,body] of content.matchAll(/<a\b([^>]{1,2048})>([\s\S]{1,800}?)<\/a\s*>/gi)){
    const a=attrs(tag);
    const label=plain(body)||a['aria-label']||a.title;
    if(!label||! /^(?:book(?: now| (?:a |your )?(?:table|room|stay))?|reserve(?: now| (?:a |your )?(?:table|room|stay))?|(?:table |room )?reservations?|make a reservation|(?:在线|立即|前往)?(?:预订|预定|订座|订房|预约|預訂|訂位|訂房|預約)|ご予約|宿泊予約|席を予約|จองโต๊ะ|จองห้องพัก)$/i.test(label))continue;
    if((dining?/room|stay|订房|訂房|宿泊|ห้องพัก/i:/table|订座|訂位|席を|โต๊ะ/i).test(label))continue;
    if(!a.href||a.href.includes('#')||a.href.includes('?')||/\bsponsored\b/i.test(a.rel||''))continue;
    const url=absolute(a.href,page);
    if(!url||url===page)continue;
    const dest=new URL(url);
    if(dest.origin!==origin||dest.pathname==='/'||/(?:redirect|outbound|checkout|payment|cancel|logout|%2f|%3a)/i.test(dest.pathname))continue;
    let path;
    try{path=decodeURIComponent(dest.pathname)}catch{continue}
    if(!site&&!path.split('/').some(subject))continue;
    links.add(url);
  }
  if(links.size===1)return {url:[...links][0],source:page};
}
// A guide can show only the sign at the trailhead. Follow the publisher's
// own conditions / gallery page and one matching seasonal archive, never a
// generic image-search result or a link carrying query parameters.
function viewpoint(place){
  for(const raw of [place[6],place[1]]){
    const item=normalize(raw).match(/^(.{3,60}?)(ビューポイント|ビュースポット|展望台|撮影ポイント|观景台|观景点|摄影点|机位|viewpoint)([a-z0-9])(?:地点|点|号机位)?$/i);
    if(item)return {stem:item[1],marker:item[2],letter:item[3]};
    const entry=normalize(raw).match(/^(.{3,60}?)(ビューポイント|ビュースポット|展望台|撮影ポイント|观景台|观景点|摄影点)(入口|入り口)$/);
    if(entry)return {stem:entry[1],marker:entry[2],letter:entry[3],entry:true};
  }
  // A general lookout can show several labelled camera positions. It is
  // deliberately distinct from a request for a particular letter or entrance.
  for(const raw of [place[6],place[1]]){
    const group=normalize(raw).match(/^(.{4,60}?)(ビューポイント|ビュースポット|展望台|撮影ポイント|观景台|观景点|摄影点|viewpoint)$/i);
    if(group)return {stem:group[1],marker:group[2],general:true};
  }
}
function viewList(record,spot,month){
  if(!record?.html||!publicLink(record.page))return;
  const {html,page}=record,source=new URL(page);
  if(source.protocol!=='https:')return;
  const clean=html.replace(/<!--[\s\S]*?-->|<(script|style|nav|aside|footer|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
  const headings=[...clean.matchAll(/<(title|h1)\b[^>]*>([\s\S]{1,400}?)<\/\1>/gi)].map(m=>normalize(m[2]));
  if(!headings.some(t=>t.includes(spot.stem)))return;
  let gallery='',archive='',newest=0;
  for(const [tag,,inner] of clean.matchAll(/<a\b([^>]{1,1800})>([\s\S]{1,200}?)<\/a>/gi)){
    const label=normalize(inner);
    const season=label.match(/^(20\d\d)年(\d{1,2})月(?:[~〜至](\d{1,2})月)?$/);
    const current=/^(?:現在の状況|現在の様子|最新の様子|今の様子|写真ギャラリー|写真集|四季の風景|最新实况|实景相册|photogallery)$/.test(label);
    if(!season&&!current)continue;
    const url=absolute(attrs(tag.slice(0,tag.indexOf('>')+1)).href,page);
    if(!url||url===page||new URL(url).origin!==source.origin||/[?#]/.test(url)||!/(?:\.html?|\/)$/i.test(url))continue;
    if(current&&!gallery)gallery=url;
    if(season&&+season[1]>newest&&+season[2]<=month&&+(season[3]||season[2])>=month){
      archive=url;newest=+season[1];
    }
  }
  const photos=[],seen=new Set();
  let date;
  for(const [tag,y,m,d] of clean.matchAll(/<(?:p|h[2-6]|time)\b[^>]*>\s*(?:<[^>]+>\s*){0,3}(20\d\d)年\s*(\d{1,2})月\s*(\d{1,2})日|<img\b[^>]{1,3700}>/gi)){
    if(y){
      date=+m>=1&&+m<=12&&+d>=1&&+d<=31?{year:y,month:+m,day:+d}:undefined;
      continue;
    }
    const a=attrs(tag),alt=normalize(a.alt||a.title);
    const origin=spot.marker+spot.letter;
    const tail=alt.split(origin)[1];
    const general=spot.general&&alt.match(/^(?:ビューポイント|ビュースポット|展望台|撮影ポイント)(入口|入り口|[a-z0-9])(?:地点|点)?(?:(?:から|より).{0,22})?(?:の)?(?:画像|写真)?\d*$/);
    if(spot.general?!general:(tail===undefined||
        (spot.entry?!/^(?:の)?(?:画像|写真)?\d*$/.test(tail):!/^(?:地点|点)?(?:から|より|望去|眺望|拍摄)/.test(tail))||
        (!spot.entry&&/入口|進入/.test(alt))))continue;
    if(/案内|階段|标牌|路标|地图|地図|足元|通行|工事|標識|看板/.test(alt)||
        parseInt(a.width)<200||parseInt(a.height)<135)continue;
    const url=absolute(a['data-src']||a.src,page);
    if(!url||new URL(url).origin!==source.origin||!/\.(jpe?g|webp|png)$/i.test(url)||reject.test(url))continue;
    const entry=spot.entry||general&&/入口|入り口/.test(general[1]);
    const camera=general&&!entry?general[1].toUpperCase()+' 点':'';
    const scene=entry?'步道入口':camera+(/列車通過|驶过|を渡る列車/.test(alt)?'列车驶过':camera?'实景':'从机位望去');
    const stamp=date?date.year+' 年 '+date.month+' 月 '+date.day+' 日':'';
    const angle=stamp+alt.replace(/(?:の)?(?:画像|写真)\d*$/,'');
    if(seen.has(angle))continue;
    seen.add(angle);
    // A dated entry identifies the archive day, not snow or a train.
    const dim=key=>parseInt(a[key]||a.style?.match(new RegExp(key+'\\s*:\\s*([0-9]+)px','i'))?.[1]);
    const wide=dim('width')>dim('height');
    const score=(scene.includes('列车驶过')?4:entry&&spot.general?0:1)+(month&&date?.month===month?6:0)+(wide ? 0.5 : 0);
    photos.push({url,page,credit:source.hostname,caption:scene+(stamp?' · '+stamp+' 记录':''),score});
  }
  return {gallery,archive,photos:photos.sort((a,b)=>b.score-a.score).slice(0,6)};
}
async function gatherViews(found,reads,month,page,signal){
  const jobs=found.filter(x=>viewpoint(x.p)).slice(0,5);
  const requests=new Map();
  const load=async url=>{
    if(reads.has(url))return reads.get(url);
    if(signal.aborted||requests.size>=8&&!requests.has(url))return;
    if(!requests.has(url))requests.set(url,Promise.resolve().then(()=>page(url,signal)).catch(()=>undefined));
    const result=await requests.get(url);
    if(result?.page===url)return result;
  };
  await pool(jobs,3,signal,async x=>{
    const spot=viewpoint(x.p);
    const records=x.sites.map(url=>viewList(reads.get(url),spot,month)).filter(Boolean);
    const guide=records.find(r=>r.gallery);
    if(guide){
      const item=viewList(await load(guide.gallery),spot,month);
      if(item)records.push(item);
    }
    const past=records.find(r=>r.archive);
    if(past){
      const item=viewList(await load(past.archive),spot,month);
      if(item)records.push(item);
    }
    const photos=records.flatMap(v=>v.photos).sort((a,b)=>b.score-a.score).slice(0,5)
      .map(p=>({...p,caption:x.p[1]+' · '+p.caption}));
    x.candidates.unshift(...photos);
    x.views=photos;
  });
}
// An article may mention an entire region. A generic thumbnail only belongs to
// this point when the page itself is about it. On lists require matching alt text.
// Responsive publishers often keep a transparent pixel in src. Pick one
// display size the publisher actually lists, and keep the original as a
// fallback. Never generate a guessed file name from a size suffix.
function responsiveImage(a) {
  const set=a['data-srcset']||a['data-lazy-srcset']||a.srcset||'';
  // A CDN may include comma-separated transforms in a single image URL.
  // Match a complete URL + density/width descriptor before consuming commas.
  const choices=[];
  for(const hit of set.matchAll(/(?:^|,)\s*(\S+)\s+(\d+(?:\.\d+)?)(w|x)\s*(?=,|$)/gi)){
    if(/^(?:data|blob):/i.test(hit[1]))continue;
    const width=Number(hit[2])*(hit[3]==='x'?720:1);
    if(width>=240&&width<=4096)choices.push({url:hit[1],width});
    if(choices.length>=24)break;
  }
  return choices.sort((a,b)=>Math.abs(a.width-900)-Math.abs(b.width-900))[0]?.url;
}

export function pagePhotos({html,page}={},place,aliases=[]) {
  if(!html || !publicLink(page)) return [];
  const names=[place[6],place[1],...aliases].map(normalize).filter(k=>k.length>=2);
  const relevant=t=>names.some(n=>normalize(t).includes(n));
  const clean=html.replace(/<!--[\s\S]*?-->|<(script|style|nav|aside|footer|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
  const title=plain(clean.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  const heading=plain(clean.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]);
  if(/access denied|sign in|just a moment|用户登录|ログイン|captcha/i.test(title))return [];
  // A banner may be a publisher's original scenic photo. Require a
  // matching subject and reject promotional/navigation slots by context.
  const direct=relevant(heading)||relevant(title);
  const main=clean.match(/<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/i)?.[2]||clean;
  const out=[];
  function offer(raw,caption,score){
    const url=raw&&absolute(decodeText(raw),page);
    if(!url||decoration(url)||reject.test(url+' '+caption)||/banner/i.test(url)&&!direct&&!relevant(caption))return;
    out.push({url,caption:plain(caption).slice(0,90)||place[1],page,credit:new URL(page).hostname,score});
  }
  if(direct)for(const [tag] of clean.matchAll(/<meta\b[^>]{1,3600}>/gi)){
    const attr=attrs(tag);
    if(/^(?:og:image(?::secure_url)?|twitter:image)$/i.test(attr.property||attr.name))offer(attr.content,place[1],3);
  }
  let formats;
  for(const [tag,type] of main.matchAll(/<(\/?picture|source|img)\b[^>]{0,6000}>/gi)){
    if(type.toLowerCase()==='picture'){formats=[];continue}
    if(type.toLowerCase()==='/picture'){formats=undefined;continue}
    if(type.toLowerCase()==='source'){
      const source=attrs(tag);
      if(formats&&formats.length<4&&(!source.type||/^image\/(?:jpeg|webp|png)$/i.test(source.type)))
        formats.push(responsiveImage(source));
      continue;
    }
    const responsive=formats;
    formats=undefined;
    const a=attrs(tag),alt=a.alt||a.title||'';
    if(parseInt(a.width)<200||parseInt(a.height)<120||reject.test([a.class,a.id,a.role].join(' ')))continue;
    const matched=relevant(alt);
    if(!matched&&(!direct||/他の|周辺|related|recommend|foot|header|sidebar|pickup|广告|関連|vote[-_ ]?review|tiktok|social[-_ ]?media/i.test(tag)))continue;
    const src=a['data-src']||a['data-original']||a['data-lazy-src']||a['data-lazy']||a.src;
    if(!matched && alt && alt.length>8 && !/本堂|楼門|客室|外観|館内|風呂|境内|料理|雪景|ホーム|改札|ゲレンデ|部屋|露天|眺望|眺め|庭園|鳥居|観音|view|suite|entrance|room|interior|exterior/i.test(alt))continue;
    const best=responsiveImage(a)||responsive?.find(Boolean);
    if(best)offer(best,alt,matched?5:2);
    if(src!==best)offer(src,alt,matched?4:1);
  }
  return out.sort((a,b)=>b.score-a.score).slice(0,24);
}
const cap = 8;
export async function pool(work,n,signal,fn) {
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
// A camera original may exceed our read budget. The thumbnail is from
// the same Commons file, with the same credit. Never redirect or try another site.
export function commonsDerivative(url){
  const src=safePhoto(url);
  if(!src)return;
  const path=new URL(src).pathname;
  const file=/^\/wikipedia\/commons\/([\da-f])\/(\1[\da-f])\/([^/]+\.(?:jpe?g|png|webp))$/i.exec(path);
  if(!file||/%(?:2f|5c|00)/i.test(path))return;
  return 'https://upload.wikimedia.org/wikipedia/commons/thumb/'+file[1]+'/'+file[2]+'/'+file[3]+'/960px-'+file[3];
}
async function commonsPreview(url,signal,read){
  const src=safePhoto(url);
  if(!src||!/\.(?:jpe?g|png|webp)$/i.test(new URL(src).pathname))throw Error('非图库文件。');
  const res=await read(src,{redirect:'error',credentials:'omit',headers:{'User-Agent':'QuanDeck (https://github.com/Johnie198946/QuanDeck)'},
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(8500)]):AbortSignal.timeout(8500)});
  const type=res.headers.get('content-type')?.split(';')[0];
  if(!res.ok||!/^image\/(?:jpeg|png|webp)$/.test(type)){await res.body?.cancel();throw Error('公开照片不可用。')}
  const limit=7*1024*1024;
  const smaller=()=>{
    const thumb=commonsDerivative(src);
    if(thumb&&!signal?.aborted)return commonsPreview(thumb,signal,read);
    throw Error('照片过大。');
  };
  if(Number(res.headers.get('content-length'))>limit){await res.body?.cancel();return smaller()}
  const chunks=[];let size=0;
  for await (const chunk of res.body){
    size+=chunk.length;
    if(size>limit)return smaller();
    chunks.push(chunk);
  }
  return 'data:'+type+';base64,'+Buffer.concat(chunks).toString('base64');
}
const memory = new Map();
let bytesHeld=0;
// One reviewed PNG is served with an incorrect JPEG content type.
// An edited file, a different URL or an unknown format still fails closed.
const verifiedPng=new Map([['https://www2.myjcom.jp/special/jch/fukuaji/shop/upimage/kansai17_okaru_main.jpg',
  'e7cd3647ab0ec3d143d38178c2be58b4510c3a39af0290585452adc9d55dd2cb']]);

export async function travelPicture(value,signal,read=fetch) {
  const url=publicLink(value);
  if(!url||reject.test(url))throw Error('未找到可公开阅读的照片。');
  const prior=memory.get(url);
  if(prior && prior.expires>Date.now())return prior.data;
  const data=safePhoto(url) ? await openPlacePreview(url,signal)||await commonsPreview(url,signal,read) :
    await readPublicStoryImage(url,6*1024*1024,{signal,agentReference:true,pngDigest:verifiedPng.get(url)});
  if(data.length<4000)throw Error('照片过小。');
  bytesHeld+=data.length-(memory.get(url)?.data?.length||0);
  memory.set(url,{expires:Date.now()+600000,data});
  while(bytesHeld>40*1024*1024){
    const k=memory.keys().next().value;
    bytesHeld-=memory.get(k).data.length;memory.delete(k);
  }
  return data;
}
// A shared article can supply several POIs. Do not turn one file into
// separate gallery entries just because the agent used a different crop.
export function separateAlbums(shape){
  const used=new Set();
  const ordered=shape.profiles.slice().sort((a,b)=>a.photos.length-b.photos.length);
  for(const p of ordered){
    const faces=new Map();
    const place=shape.places?.find(v=>v[0]===p.id);
    const kind=place?.[3];
    // Last guard also covers Agent supplements and card attachments.
    if(place&&eatery.test(kind))
      p.photos=subjectPhotos(p.photos,place,p.aliases);
    const unique=photo=>{
      if(!publicLink(photo.url)||offTopicPhoto(photo.url+' '+photo.page+' '+photo.caption,kind))return false;
      const key=photoKey(photo.url);
      if(used.has(key))return false;
      // A department store guide can be a press feature about just one
      // tenant. Repeated storefront shots should not crowd out the building.
      const label=String(photo.caption||'').normalize('NFKC').replace(/\s+/g,'');
      const tenant=label.match(/(?:内|馆内|店内|商场的|楼内)(.{2,20}?)(?:专柜|專櫃|专卖店|专门店|精品店|店铺|门店|旗舰店)/)?.[1];
      if(tenant){
        const count=faces.get(tenant)||0;
        if(count>=1)return false;
        faces.set(tenant,count+1);
      }
      used.add(key);
      return true;
    };
    p.photos=p.photos.filter(unique);
    if(p.candidates)p.candidates=p.candidates.filter(unique);
  }
}
export function pictureCandidates(photos,known=[]) {
  const used=new Set(known.map(p=>publicLink(p.url)).filter(Boolean).map(photoKey));
  return photos.filter(p=>{
    const url=publicLink(p.url),page=publicLink(p.page);
    if(!url||!page||page===url||decoration(url)||reject.test(url)||offTopicPhoto(url+' '+page+' '+p.caption)||/\.html?(?:$|\?)/i.test(url))return false;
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

// Some publishers serve a large photograph under two different asset IDs.
// Observe only the candidate images loading in this window during the probe.
// Never fetch a second copy, read pixels across origins, forward headers,
// store browsing data or mistake the dimensions alone for an image match.
const watching=new WeakMap();
function watchPictures(sender,links,bytes){
  const session=sender?.session;
  if(!session?.webRequest||!links.length)return ()=>{};
  const active=watching.get(session)||new Set();
  const origins=new Set();
  const urls=new Set(links.flatMap(([url])=>{
    try{
      const u=new URL(url);
      if(u.protocol!=='https:'||u.username||u.password||u.port)return [];
      u.hash='';origins.add(u.origin+'/*');return [u.href];
    }catch{return []}
  }));
  const item={id:sender.id,urls,bytes,origins};
  if(!urls.size)return ()=>{};
  const collect=info=>{
    if(info.statusCode!==200||info.resourceType!=='image')return;
    for(const row of active){
      if(row.id!==info.webContentsId||!row.urls.has(info.url))continue;
      const fields=info.responseHeaders||{};
      const len=Number((fields['content-length']||fields['Content-Length'])?.[0]);
      const mime=(fields['content-type']||fields['Content-Type'])?.[0];
      if(/^image\/jpeg\b/i.test(mime)&&Number.isSafeInteger(len)&&len>=262144)row.bytes.set(info.url,len);
    }
  };
  const apply=()=>{
    if(!active.size){session.webRequest.onCompleted(null);watching.delete(session);return}
    const urls=[...new Set([...active].flatMap(x=>[...x.origins]))];
    session.webRequest.onCompleted({urls,types:['image']},collect);
    watching.set(session,active);
  };
  active.add(item);
  try{apply()}catch{active.delete(item);return ()=>{}}
  return ()=>{active.delete(item);try{apply()}catch{/* window was closed */}};
}

export async function probePictures(sender,links,run){
  const bytes=new Map(),detach=watchPictures(sender,links,bytes);
  try{
    const flags=await run();
    if(bytes.size&&Array.isArray(flags))Object.defineProperty(flags,'sizes',{value:bytes});
    return flags;
  }finally{detach()}
}

function samePublisherPhoto(photo,bytes){
  const u=new URL(photo.url);
  u.hash='';
  const len=bytes.get(u.href);
  if(!len||!/\.(?:jpe?g)$/i.test(u.pathname)||u.search)return '';
  const name=normalize(photo.caption).replace(/积雪中|積雪中|冬季|冬天|的|の|实景|照片|写真|外观|外観/g,'');
  return name.length>=5?new URL('.',u).href+'|'+len+'|'+name:'';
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
  const seen=new Map();
  jobs.forEach(({p,c},i)=>{
    if(flags[i]===true){
      if(flags.sizes?.has(c.url)){
        const k=samePublisherPhoto(c,flags.sizes);
        if(!seen.has(p))seen.set(p,new Set());
        if(k&&seen.get(p).has(k))return;
        if(k)seen.get(p).add(k);
      }
      if(p.photos.length<8)p.photos.push(c);
    }else if(flags[i]===false){
      if(!unavailable.has(p.id))unavailable.set(p.id,[]);
      unavailable.get(p.id).push(c);
    }else (p.candidates??=[]).push(c);
  });
}

export function scenePhoto(media,place){
  const v=media.find(x=>x.id===place[0]);
  const name=place[6]||place[1]||'';
  const stem=name.replace(/(?:ビューポイント|展望台|观景点|観景台|撮影ポイント|ビュースポット|觀景台|拍摄点|摄影点|觀景點| viewpoint)$/i,'').trim();
  if(!v||v.precise||stem===name||stem.length<3||!sameGallerySubject(stem,v.matched,place[2]))return;
  // A photo of the view can be used at a viewpoint. Its geographical
  // coordinates must never replace the entrance or camera position.
  return {...v,scene:true,xy:undefined};
}
export async function galleryPage(url,signal){
  return await tourismArticle(url,signal)??readPhotoPage(url,signal);
}
export function galleryLead(p,profile,media){
  const wiki=media.find(v=>v.id===p[0]&&v.precise&&sameGallerySubject(p[6]||p[1],v.matched,p[2]))||scenePhoto(media,p);
  const candidates=[...profile?.photos||[]];
  if(p[9]&&p[10])candidates.push({url:p[9],page:p[10],caption:p[1]});
  if(wiki?.image&&wiki.credit)candidates.unshift({url:wiki.image,page:wiki.credit.page,caption:(wiki.scene?'从观景区看 '+wiki.matched:p[1])+(wiki.season==='winter'?' · 冬景':''),
    credit:wiki.credit.author,license:wiki.credit.license,lic:wiki.credit.lic});
  return {wiki,candidates};
}
export async function gatherGalleries(shape,media=[],signal,progress=()=>{},
  {page=galleryPage,picture=travelPicture,commons=commonsPictures,album=readPropertyGallery,perPlace=cap,rank=(candidates)=>candidates}={}) {
  const found=shape.places.slice(0,24).map(p=>{
    const [id,,,,,,,,,,origin]=p;
    const profile=shape.profiles.find(x=>x.id===id);
    const ids=new Set([profile?.sources,p[5]].join(',').split(','));
    const refs=shape.sources.filter(s=>ids.has(s[0])).map(s=>s[2]);
    const links=[origin,...(viewpoint(p)?refs:[]),...(profile?.albums||[]),...(profile?.photos||[]).map(t=>t.page),...refs,...profile?.links?.map(t=>t[1])||[]];
    const catalog=[...new Set([...links.filter(bathArticle),...links.map(propertyGallery).filter(Boolean)])].slice(0,2);
    const sites=[...new Set([...catalog,...links].filter(u=>u&&!/\.pdf\b|\.csv\b|\/maps\/|timetables\.jreast\.co\.jp/.test(u)))].slice(0,5);
    const {wiki,candidates}=galleryLead(p,profile,media);
    return {id,p,profile,sites,wiki,candidates,photos:[],keys:new Set(),hashes:new Set()};
  });
  const reads=new Map();
  const pages=[...new Set(found.flatMap(x=>x.sites))].slice(0,40);
  const guard=AbortSignal.any([signal,AbortSignal.timeout(10500)]);
  await Promise.all([
    pool(pages,6,guard,async url=>reads.set(url,await (propertyGallery(url)===url?album:page)(url,guard))),
    commons(found.map(x=>x.wiki).filter(Boolean),guard,found.map(x=>({place:x.p,aliases:shape.profiles.find(p=>p.id===x.id)?.aliases}))).then(all=>{
      for(const x of found)x.extra=all.get(x.id)
    }).catch(()=>{})
  ]);
  if(!signal.aborted)await gatherViews(found,reads,Number(shape.start?.slice(5,7)),page,
    AbortSignal.any([signal,AbortSignal.timeout(4800)]));
  for(const x of found){
    for(const url of x.sites)if(reads.has(url)){
      const record=reads.get(url);
      if(propertyGallery(url)===url||bathArticle(url)){
        const photos=bathArticle(url)?bathPhotos(record,x.p):propertyPhotos(record,x.p);
        if(photos.length)x.property=photos;
      }else x.candidates.push(...pagePhotos(record,x.p,x.profile?.aliases));
    }
    x.candidates.push(...x.extra||[]);
    const aliases=shape.profiles.find(p=>p.id===x.id)?.aliases||[];
    x.candidates=rank(subjectPhotos(x.candidates,x.p,aliases,!!x.wiki?.precise),x.p).filter(c=>{
      if(!publicLink(c.url)||!publicLink(c.page)||reject.test(c.url)||/(?:^|\.)googleusercontent\.com$/.test(new URL(c.url).hostname))return false;
      const k=photoKey(c.url);
      if(x.keys.has(k))return false;
      x.keys.add(k);return true;
    }).slice(0,14);
  }
  // Interleave places so one large gallery cannot use the entire request budget.
  let count=0;
  const photo=(x,{url,page,credit,caption,license,lic})=>({url,page,credit:credit||new URL(page).hostname,caption:caption||x.p[1],license,lic});
  const jobs=Array.from({length:14},(_,i)=>found.filter(x=>x.candidates[i]).map(x=>[x,x.candidates[i]])).flat().slice(0,128);
  await pool(jobs,6,signal,async([x,c])=>{
    if(x.photos.length>=perPlace)return;
    const data=await picture(c.url,AbortSignal.any([signal,AbortSignal.timeout(5400)]));
    if(!data||signal.aborted||x.photos.length>=perPlace)return;
    const hash=createHash('sha256').update(data).digest('hex');
    if(x.hashes.has(hash))return;
    x.hashes.add(hash);
    x.photos.push(c);
    progress(++count,x.id,photo(x,c));
  });
  return found.map(x=>({id:x.id,point:diningPoint(x.p,x.profile,shape.sources,reads),candidates:[...(x.views||[]),...(x.property||[])],photos:x.photos.sort((a,b)=>x.candidates.indexOf(a)-x.candidates.indexOf(b))
    .map(c=>photo(x,c))}));
}
