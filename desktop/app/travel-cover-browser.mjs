import {publicName} from './travel-locations.mjs';
import {publicLink} from './travel-receipt.mjs';
import {pictureCandidates} from './travel-gallery.mjs';
import {subjectPhotos} from './travel-albums.mjs';

const identity=value=>publicName(value)&&/^[\p{L}\p{M}\d ’'.,，·・（）()ー–-]+$/u.test(value)&&
  !/\b(?:www|https?|email|home|private|user|password|token)\b|\.com\b|住所|住址|住宅|公司|我家|家里|家附近|家人|公寓楼|小区|宿舍|地址|门牌|预订号|订单|账号|密码|联系人|电话|房间号|接送|出发地|目的地|(?:\d[ -]?){5}/iu.test(value);
const images='https://www.bing.com/images/search?q=';
const alternate='https://images.search.yahoo.com/search/images?p=';
export function coverQueries(row){
  const [,name,region,kind,,,local]=row;
  if(!identity(name)||!identity(region))return;
  const subject=identity(local)?local:name;
  const area=region.split(/[·・，,]/)[0].trim();
  if(!identity(area)||/^(?:景点|酒店|旅馆|住宿|餐饮|餐厅|机场|车站|附近|住处|hotel|restaurant|station|park)$/i.test(subject))return;
  const latin=/[a-z]/i.test(subject)&&!/[\p{Script=Han}]/u.test(subject);
  const mixed=latin&&/\p{Script=Han}/u.test(area);
  const keyword=/酒店|住宿|旅馆|宾馆|民宿|客栈|旅館|ホテル|hotel|resort/i.test(kind)?'booking':'';
  const words=(...parts)=>parts.filter(Boolean).join(' ');
  const short=words(subject,subject.includes(area)||mixed?'':area);
  const detailed=mixed&&!/\b(?:hotel|inn|hostel|resort|restaurant|shrine|station)\b/i.test(subject);
  const queries=[
    images+encodeURIComponent(words(detailed?words(subject,region):short,'photos')),
    alternate+encodeURIComponent(short),
    images+encodeURIComponent(words(mixed&&!keyword?name:subject,keyword||region,'photos')),
  ];
  return [...new Set(queries)];
}

const fold=value=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim();
const has=(text,words)=>/\p{Script=Han}/u.test(words)?text.replaceAll(' ','').includes(words.replaceAll(' ','')):
  (' '+text+' ').includes(' '+words+' ');
const partnerHosts=[
  ['agoda.com',['agoda.net','agodacdn.com','bstatic.com']],
  ['booking.com',['bstatic.com']],
  ['trip.com',['tripcdn.com','ctrip.com']],
  ['tripadvisor.com',['tripadvisor.com']],
];
const within=(host,domain)=>host===domain||host.endsWith('.'+domain);
const catalog=/(\.|^)(?:dreamstime|alamy|shutterstock|istockphoto|gettyimages|depositphotos|freepik|adobestock|stock\.adobe|123rf)\.[a-z.]+$/i;
function attributed(page,file){
  const host=page.hostname.replace(/^www\./,'');
  if(within(file.hostname,host))return true;
  return partnerHosts.some(([platform,domains])=>within(host,platform)&&domains.some(d=>within(file.hostname,d)));
}

// Require the result's own title, publisher and original image. A query
// echo, an unrelated thumbnail or a name in an article list cannot qualify.
export function browserCovers(row,rows,known=[],sources=[]){
  if(!coverQueries(row)||!Array.isArray(rows))return [];
  const [,name,region,kind,,,local]=row;
  const city=fold(region.split(/[·・，,]/)[0]);
  const names=[local,name].filter(identity).map(fold).filter(label=>label.length>=3&&label!==city);
  // Only a page already linked to this exact place can attest the foreign
  // spelling. Do not infer a translation of a city from a search result.
  const articles=new Set(sources.map(publicLink).filter(Boolean).map(s=>s.replace(/\/$/,'')));
  const localName=identity(local)?fold(local):'';
  const distinctive=new Set(localName.split(' ').filter(w=>w.length>=3&&!/^(?:the|night|market|city|old|town|grand|park|central|street|hotel|temple|station|restaurant|resort|mall|beach|airport|palace|plaza|fairs)$/.test(w))).size>=3;
  const attested=distinctive&&[...articles].some(s=>{
    try{return has(fold(decodeURIComponent(new URL(s).pathname)),localName)}catch{return false}
  });
  const matches=[];
  for(const result of rows.slice(0,24)){
    if(typeof result?.title!=='string'||result.title.length>300||
       /(?:\b(?:top|best|nearby|near|versus|vs|logo|map|render|illustration|poster|drawing|floor plan|stock|royalty.free|closed|closure|closes|relocated|fire|shuts down)\b|周边|附近|排行|示意|地图|效果图|攻略合集|闭店|停业|閉業|閉店|移転)/i.test(result.title))continue;
    const link=publicLink(result.page),photo=publicLink(result.url);
    if(!link||!photo)continue;
    const page=new URL(link),file=new URL(photo);
    if(page.search||catalog.test(page.hostname)||!attributed(page,file)||/\.(?:webp|png|jpe?g|pdf)$/i.test(page.pathname)||
       !/\.(?:jpe?g|png|webp)$/i.test(file.pathname)||/(\.|^)(?:bing\.com|bing\.net|gstatic\.com|googleusercontent\.com|wikimedia\.org|wikipedia\.org|facebook\.com|youtube\.com)$/i.test(file.hostname)||
       [...file.searchParams].some(([k,v])=>!/^(?:w|h|s|q|quality|width|height)$/i.test(k)||!/^\d{1,4}(?:x\d{1,4})?$/.test(v)))continue;
    let path,image;
    try{path=fold(decodeURIComponent(page.pathname));image=fold(decodeURIComponent(file.pathname))}catch{continue}
    const title=fold(result.title);
    const label=names.find(n=>has(title,n));
    if(!label||/\d/.test(localName)&&label!==localName)continue;
    // Do not trade one branch for another. For cross-script names without
    // a literal city, require the entire distinctive local name on the
    // hotel's own listing AND in the publisher's photo filename.
    const extra=title.replace(label,' ');
    if(/分店|支店|旗舰店|本店|机场店|车站店|駅前店|\b(?:branch|outlet|airport|station|downtown)\b/i.test(extra))continue;
    const fullName=has(title,city)||has(path,city);
    const citySuffix=/\b(?:hotel|inn|resort|hostel|restaurant)\s+[\p{L}]{3,}$/iu.test(label)&&
      /\p{Script=Han}/u.test(city)&&!/\p{Script=Han}/u.test(label);
    const property=label===fold(local||'')&&label.length>=9&&
      label.split(' ').filter(word=>word.length>=3&&!/^(?:the|hotel|inn|hostel|grand|resort|spa|city|suites|palace|river|park)$/.test(word)).length>=2&&
      title.startsWith(label+' ')&&has(path,label)&&has(image,label)&&/\bhotel\b|酒店|旅馆/iu.test(title)&&
      /住宿|旅馆|酒店|旅店|民宿|客栈|hotel|resort/i.test(kind)&&/\p{Script=Han}/u.test(city);
    const linked=articles.has(link.replace(/\/$/,''));
    const specific=label===localName&&has(path,label)&&!/\p{Script=Han}/u.test(label)&&
      /\p{Script=Han}/u.test(city)&&(linked||attested&&title.startsWith(label+' '));
    if(!fullName&&!citySuffix&&!property&&!specific)continue;
    const candidate={url:photo,page:link,caption:name,credit:page.hostname};
    if(linked)matches.unshift(candidate);else matches.push(candidate);
  }
  return pictureCandidates(subjectPhotos(matches,row),known);
}

// Search only the anonymous image results document. No account, downloads,
// popups or third-party requests. Never navigate to URLs supplied by a result.
function results(){
  const rows=[];
  for(const a of document.querySelectorAll('a.iusc[m],a.image-tile[data-referenceurl][data-origurl]')){
    if(a.closest('.b_ad,[data-ad],[data-sponsored]'))continue;
    try{
      const {t,purl,murl}=a.hasAttribute('m')?JSON.parse(a.getAttribute('m')):{
        t:a.querySelector('.tile-title')?.textContent,purl:a.dataset.referenceurl,murl:a.dataset.origurl
      };
      if(typeof t==='string'&&t.length<=300&&typeof purl==='string'&&purl.length<=2048&&typeof murl==='string'&&murl.length<=2048)
        rows.push({title:t,page:purl,url:murl});
    }catch{/* An incomplete result is skipped. */}
    if(rows.length===24)break;
  }
  return rows;
}

// Keep article discovery separate from images. Only extract candidate
// URLs here. The pinned HTTPS reader must independently read each article.
function articleResults(){
  const links=[];
  for(const a of document.querySelectorAll('h2 a[href], h3 a[href]')){
    if(a.closest('.b_ad,[data-ad],[data-sponsored]')||a.href.length>4000)continue;
    links.push({title:a.textContent.trim().slice(0,220),href:a.href});
    if(links.length===12)break;
  }
  return links;
}
function articleQuery(row){
  if(!coverQueries(row))return;
  const [,name,region,,,,local]=row;
  const label=identity(local)?local:name;
  const japanese=/[\p{Script=Hiragana}\p{Script=Katakana}]|日本|東京|京都|东京|北海道|札幌|小樽|大阪|奈良|横浜|函馆|冲绳/u.test(region+label);
  const area=region.replace(/^(?:日本|泰国)[ ·・]+/u,'').replace(/[·・]/gu,' ');
  const words=[label,area,japanese?'観光 公式':/[\p{Script=Han}]/u.test(label)?'旅游 官方':'official tourism'];
  return ['https://www.bing.com/search?q='+encodeURIComponent(words.join(' '))];
}

export function articleLinks(row,list){
  if(!articleQuery(row)||!Array.isArray(list))return [];
  const names=[row[6],row[1]].filter(identity).map(fold).filter(n=>n.length>=2);
  const links=new Map();
  for(const result of list.slice(0,12)){
    if(typeof result?.title!=='string'||typeof result.href!=='string'||result.href.length>4000||
      !names.some(n=>has(fold(result.title),n)))continue;
    try{
      let url=new URL(result.href);
      if(['www.bing.com','cn.bing.com'].includes(url.hostname)&&url.pathname==='/ck/a'){
        const target=url.searchParams.get('u');
        if(!/^a1[\w-]+$/.test(target))continue;
        url=new URL(Buffer.from(target.slice(2),'base64url').toString());
      }
      const link=publicLink(url.href);
      if(!link||url.search||url.hash||/(?:^|\.)(?:bing\.com|microsoft\.com|google\.[a-z.]+|wikipedia\.org|youtube\.com|facebook\.com|instagram\.com)$/i.test(url.hostname)||
        /(?:\/(?:login|account|admin|redirect|search|share|private|user|orders?)(?:\/|$)|\.(?:pdf|jpe?g|png|webp|svg|zip|exe|mp4)$)/i.test(decodeURIComponent(url.pathname)))continue;
      const firstParty=/(?:^|\.)(?:go|or|gov|city|pref)\.|(?:^|\.)tourismthailand\.org$|^(?:www\.)?visit[-.a-z]+\./i.test(url.hostname);
      const official=/公式|観光協会|官方网站|official|tourism authority/i.test(result.title);
      links.set(link,Number(firstParty)*2+Number(official));
    }catch{/* Incomplete search results cannot supply a page. */}
  }
  return [...links].sort((a,b)=>b[1]-a[1]).slice(0,2).map(([url])=>url);
}

export const createCoverSearch=deps=>createSearch(deps,false);
export const createVenueSearch=deps=>createSearch(deps,true);
function createSearch({BrowserWindow,session},articles){
  let sandbox;
  const pending=[];
  let count=0;
  function init(){
    const browser=session.fromPartition(articles?'quandeck-public-venue-search':'quandeck-public-cover-search',{cache:false});
    browser.setPermissionRequestHandler((_p,_perm,reply)=>reply(false));
    browser.setPermissionCheckHandler(()=>false);
    browser.on('will-download',event=>event.preventDefault());
    browser.webRequest.onBeforeRequest((request,reply)=>{
      let allowed=false;
      try{
        const url=new URL(request.url);
        const paths=articles?['https://www.bing.com/search','https://cn.bing.com/search']:
          ['https://www.bing.com/images/search','https://cn.bing.com/images/search','https://images.search.yahoo.com/search/images'];
        const site=paths.includes(url.origin+url.pathname);
        allowed=site&&request.method==='GET'&&!url.username&&!url.password&&request.resourceType==='mainFrame';
      }catch{/* Block malformed or external requests. */}
      reply({cancel:!allowed});
    });
    browser.webRequest.onBeforeSendHeaders(({requestHeaders},reply)=>{
      for(const header of Object.keys(requestHeaders))if(/^(cookie|referer|authorization)$/i.test(header))delete requestHeaders[header];
      reply({requestHeaders});
    });
    browser.webRequest.onHeadersReceived(({responseHeaders},reply)=>{
      for(const key of Object.keys(responseHeaders))if(/^set-cookie$/i.test(key))delete responseHeaders[key];
      responseHeaders['Content-Security-Policy']=["default-src 'none'; base-uri 'none'; form-action 'none'"];
      reply({responseHeaders});
    });
    return browser;
  }
  async function read(row,queries,known,signal,verify,sources){
    signal.throwIfAborted();
    const win=new BrowserWindow({show:false,skipTaskbar:true,webPreferences:{
      session:sandbox??=init(),sandbox:true,nodeIntegration:false,contextIsolation:true,images:false,
    }});
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    const close=()=>{if(!win.isDestroyed())win.destroy()};
    signal.addEventListener('abort',close,{once:true});
    try{
      const code='('+(articles?articleResults:results).toString()+')()';
      for(const url of queries){
        signal.throwIfAborted();
        // One unreachable provider must not use the whole search budget.
        const timer=setTimeout(()=>{if(!win.isDestroyed())win.webContents.stop()},2400);
        let list;
        try{
          await win.loadURL(url);
          list=await win.webContents.executeJavaScriptInIsolatedWorld(1,[{code}]);
        }catch{continue}
        finally{clearTimeout(timer)}
        if(articles)return articleLinks(row,list);
        const candidates=browserCovers(row,list,known,sources);
        if(!candidates.length)continue;
        if(!verify)return candidates;
        const usable=await verify(candidates,signal);
        if(usable.length)return usable;
        // The result page can have valid metadata while every original
        // refuses to load. Continue on the other provider, skipping repeats.
        known=[...known,...candidates];
      }
      return [];
    }finally{signal.removeEventListener('abort',close);close()}
  }
  // A large saved collection must not create one browser per tile.
  function next(){
    while(count<3&&pending.length){
      const {row,query,known,signal,verify,sources,resolve}=pending.shift();
      if(signal.aborted){resolve([]);continue}
      count++;
      read(row,query,known,AbortSignal.any([signal,AbortSignal.timeout(9000)]),verify,sources).catch(()=>[]).then(resolve)
        .finally(()=>{count--;next()});
    }
  }
  return (row,signal,known=[],verify,sources=[])=>{
    const query=articles?articleQuery(row):coverQueries(row);
    if(!query||signal.aborted)return Promise.resolve([]);
    return new Promise(resolve=>{pending.push({row,query,known,signal,verify,sources,resolve});next()});
  };
}
