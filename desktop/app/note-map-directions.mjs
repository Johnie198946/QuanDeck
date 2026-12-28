import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const provider = /google\s*maps?|谷歌地图|google\s*地图/i;
const route = /路线|导航|怎么走|怎么去|怎么到|directions|\broute\b|how (?:do i|to) get/i;
const distance = /^([\d.,]+)\s*(公里|千米|米|km|mi|ft|m)$/i;
const duration = /^(?:\d+\s*(?:小时|分钟|天|hrs?|hours?|mins?|minutes?|days?)\s*)+$/i;
const modes = {
  driving: '驾车',
  transit: '公共交通',
  walking: '步行',
  bicycling: '骑行',
};

export function noteMapDirectionsRequest(question, quote, previousQuestion = '') {
  if (!provider.test(question) && /^(?:请|你|能|可以|直接|帮我|再|麻烦|实际|去|查|询|找|搜|看|一下|下|吧|\s|[。！？?!])*$/u.test(question)
      && /查|搜|找/.test(question)) question = previousQuestion;
  if (!provider.test(question) || !route.test(question) ||
      /(?:不要|不用|别用|无需|不必)\s*(?:使用|用|打开)?\s*(?:google\s*maps?|谷歌地图|google\s*地图)/i.test(question)) return;

  const mode = /公共交通|地铁|公交|transit|metro|subway/i.test(question) ? 'transit'
    : /步行|走路|walking|on foot/i.test(question) ? 'walking'
    : /骑行|骑车|cycling|bicycling/i.test(question) ? 'bicycling' : 'driving';
  const clause = question.trim().split(/[。！？!?；;\n]/).find(part =>
    /(?:从|\bfrom\s+).+?(?:到|至|\s+to\s+)/i.test(part)) ?? '';
  const endpoints = clause.match(/(?:从\s*|\bfrom\s+)(.+?)(?:\s*(?:到|至)\s*|\s+to\s+)(.+)$/i);
  const place = (value = '') => {
    const name = value.replace(/(?:的\s*)?(?:(?:开车|驾车|打车|步行|公交|公共交通|骑车|骑行)\s*)?(?:路线|导航|怎么走|怎么去|怎么到|\s+directions|\s+route)(?:.*)$/i, '')
      .replace(/[,，]\s*.*(?:google\s*maps?|谷歌地图|google\s*地图).*$/i, '')
      .trim();
    if (/^(?:这里|那里|这个地方|这个地点|选中(?:的)?(?:地点|地方|文字|词)?|这儿|那儿|the (?:selected|highlighted) (?:place|text)|here|there)$/i.test(name)) return quote.trim();
    return name;
  };
  return { mode, origin: place(endpoints?.[1]), destination: place(endpoints?.[2]) };
}

function snapshotText(snapshot) {
  return Array.from(snapshot.matchAll(/^[ \t]*(?:(?:text|h[1-6]) )?("(?:[^"\\]|\\.)*")[ \t]*$/gm), match => JSON.parse(match[1]))
    .filter(text => !/^[\uE000-\uF8FF]+$/.test(text));
}

// Ego Lite 2.3 prints @ references, CSS labels and bare text. Keep the
// previous accessibility format for clients still on the older release.
function routeEndpoints(snapshot) {
  const endpoints = [];
  for (const [,field,quoted] of snapshot.matchAll(/^[ \t]*textbox (?:@\d+ [^\n]*?aria-label=)?"(出发地|目的地|Starting point|Destination|Choose starting point|Choose destination)\s+((?:[^"\\]|\\.)+)"(?:\s+\[ref=|\])/gmi)) {
    const index = /^(?:出发地|(?:choose )?starting point)$/i.test(field) ? 0 : 1;
    const label=JSON.parse('"'+quoted+'"').trim();
    if(label&&!endpoints[index])endpoints[index]=label;
  }
  return endpoints[0]&&endpoints[1]?endpoints:[];
}

export function readDirectionsSnapshot(snapshot,mode) {
  const panel = snapshot.match(/^([ \t]*)main "(?:路线|Directions)"[^\n]*\n([\s\S]*)/mi);
  if (!panel) return [];
  const lines = panel[2].split('\n');
  const end = lines.findIndex(line => line.trim() && line.search(/\S/) <= panel[1].length);
  const inside = lines.slice(0, end === -1 ? undefined : end).join('\n');
  const cards = inside.split(/^([ \t]*)(?:link|button)(?: "[^"]*")? (?:\[ref=\d+[^\n]*\]|@\d+[^\n]*)\n\1  image "(驾车|步行|公共交通|骑行|骑车|Driving|Walking|Transit|Cycling|Bicycling)"[^\n]*\n/gmi);
  const routes = [];
  const labels={driving:/^(?:驾车|driving)$/i,walking:/^(?:步行|walking)$/i,transit:/^(?:公共交通|transit)$/i,bicycling:/^(?:骑行|骑车|cycling|bicycling)$/i};
  for (let i = 3; i < cards.length; i += 3) {
    if(mode&&!labels[mode]?.test(cards[i-1]))continue;
    const indent = cards[i - 2].length;
    const siblings = cards[i].split('\n');
    const limit = siblings.findIndex(line => line.trim() && line.search(/\S/) <= indent);
    const text = snapshotText(siblings.slice(0, limit === -1 ? undefined : limit).join('\n'));
    const eta = text.find(item => duration.test(item));
    const length = text.find(item => distance.test(item));
    const viaIndex = text.findIndex(item => /^(?:途经|via)$/i.test(item));
    const via = viaIndex === -1 ? text.find(item => /^(?:途经\s*\S|via\s+\S)/i.test(item))?.replace(/^(?:途经|via)\s*/i, '') : text[viaIndex + 1];
    const tolls = text.find(item => /收费站|tolls?\b/i.test(item));
    const notice = text.find(item => /(?:含有|包含|搭乘|乘坐).*(?:轮渡|渡轮)|(?:includes|requires|has).*ferr(?:y|ies)/i.test(item));
    if (eta && (length || via || !routes.length)) routes.push({ eta, length, via, tolls, ...notice&&{notice} });
  }
  return routes.slice(0, 3);
}

// Read the same service badges and vehicle icons visible on each Google Maps alternative.
function visibleTransitOptions() {
  const seen=new Set();
  const options=[];
  for(const card of document.querySelectorAll('[data-trip-index]')) {
    const index=card.getAttribute('data-trip-index');
    if(seen.has(index))continue;
    const lines=(card.innerText || '').split(/\n/).map(t=>t.trim());
    const eta=lines.find(text=>/^(?:\d+\s*(?:小时|分钟|天|hrs?|hours?|mins?|minutes?|days?)\s*)+$/i.test(text));
    const rides=[];
    for(const icon of card.querySelectorAll('img[alt]')) {
      const cls=icon.alt+' '+icon.src.split('/').pop();
      const mode=/bus|公交|巴士/i.test(cls)?'bus':/rail|train|tram|subway|metro|鉄|電車|火车|地铁|列车|铁路/i.test(cls)?'rail':/ferry|渡轮/i.test(cls)?'ferry':'';
      const service=icon.parentElement?.parentElement?.innerText?.trim().split(/\n/).pop()?.trim();
      if(mode && service && service.length<=100 && !rides.some(r=>r.mode===mode && r.service===service))rides.push({mode,service});
    }
    if(eta && rides.length){seen.add(index);options.push({eta,rides});}
  }
  return options.slice(0,8);
}

const browserScript = (url, withTransitOptions) => `
const task = await (typeof createTaskSpace==='function'?createTaskSpace:taskSpace)(${JSON.stringify('QuanDeck Maps ' + randomUUID())});
const page = task.page("p1");
try {
  await page.goto(${JSON.stringify(url)}, {timeout: 20000});
  await page.waitForFunction(() => /(?:\\d\\s*(?:分钟|小时|公里|mins?|hours?|km|mi)|找不到路线|无法计算从|couldn.t find|no route)/i.test(document.body?.innerText ?? ""), undefined, {timeout: 20000}).catch(() => {});
  // Maps may show a time in the mode selector while both endpoint fields
  // are still empty. Only accept the card once the two labels also exist.
  const routeEndpoints = ${routeEndpoints.toString()};
  let snapshot;
  for(let n=0;n<12;n++){
    snapshot = await page.snapshot({scope:"full_page"});
    if((routeEndpoints(snapshot).length===2 &&
        /main "(?:路线|Directions)"/i.test(snapshot) && /image "(?:驾车|步行|公共交通|骑行|骑车|Driving|Walking|Transit|Cycling|Bicycling)"/i.test(snapshot)) ||
        /找不到路线|无法计算从|couldn.t find|no route/i.test(snapshot))break;
    if(n<11)await new Promise(resolve=>setTimeout(resolve,300));
  }
  console.log("QUANDECK_MAP_RESULT " + JSON.stringify({snapshot,transitOptions:${withTransitOptions?'await page.evaluate('+visibleTransitOptions.toString()+')':'[]'}}));
} finally {
  await task.finish({keep:[]});
}
`;

function markdownText(value) {
  return value.replace(/[\r\n]+/g, ' ').replace(/[\\*_[\]<>&`~]/g, '\\$&');
}

export async function lookupNoteMapDirections(request, { findBrowser, signal, run = exec }) {
  const { origin, destination, mode } = request;
  if (!origin || !destination || origin.length > 240 || destination.length > 240)
    return { answer: '请告诉我具体的出发地和目的地，我会用 Google Maps 查询路线。' };

  signal?.throwIfAborted();
  const binary = await findBrowser();
  if (!binary) throw Error('找不到 Ego Lite 的 ego-browser。请启动或安装 Ego Lite 后重试。');

  const url = new URL('https://www.google.com/maps/dir/');
  url.search = new URLSearchParams({ api:'1', origin, destination, travelmode:mode });
  for(const [name,id] of [['origin_place_id',request.originPlaceId],['destination_place_id',request.destinationPlaceId]])
    if(typeof id==='string' && /^[\w-]{1,256}$/.test(id))url.searchParams.set(name,id);
  let page;
  try {
    const { stdout, stderr } = await run(binary, ['nodejs', '-e', browserScript(url.href,request.structured && mode==='transit')], {
      signal, timeout: 55000, maxBuffer: 2 * 1024 * 1024, windowsHide: true,
    });
    const result = [stdout, stderr].filter(Boolean).join('\n').split(/\r?\n/).map(line => line.trim()).find(line => line.startsWith('QUANDECK_MAP_RESULT '));
    if (result) page = JSON.parse(result.slice('QUANDECK_MAP_RESULT '.length));
  } catch {
    signal?.throwIfAborted();
    throw Error('Ego Lite 未能读取 Google Maps。请检查 Ego Lite 是否已启动、Google Maps 是否可访问，然后重试。');
  }
  const routes = typeof page?.snapshot === 'string' ? readDirectionsSnapshot(page.snapshot,mode) : [];
  const places = typeof page?.snapshot === 'string' ? routeEndpoints(page.snapshot) : [];
  if (!routes.length || places.length !== 2 || (mode !== 'transit' && !routes.some(item => item.length))) {
    if(places.length===2&&/找不到路线|无法计算从|couldn.t find|no route/i.test(page.snapshot))
      throw Error('Google Maps 未提供这两站之间的'+modes[mode]+'路线。请改用其他出行方式或核对站点。');
    throw Error('Google Maps 没有返回可用的路线数据。请核对出发地、目的地或出行方式后重试。');
  }

  const checkedAt = new Date().toISOString();
  const title = places.map(place => markdownText(place.split(',')[0])).join(' → ');
  const summaries = routes.filter(item => mode === 'transit' || item.length).map(({eta, length, via, tolls, notice}) =>
    '- **' + markdownText(eta) + '**' + (length ? ' · **' + markdownText(length) + '**' : '') +
    (via ? ' · 经 ' + markdownText(via) : '') + (tolls ? ' · ' + markdownText(tolls) : '') + (notice ? ' · ' + markdownText(notice) : ''));
  const answer = '**' + title + '**\n\nGoogle Maps ' + modes[mode] + '路线\n\n' + summaries.join('\n') +
    (mode === 'transit' && !routes[0].length ? '\n\nGoogle Maps 未显示公共交通全程距离。' : '') +
    '\n\n[在 Google Maps 打开路线](' + url.href + ')';
  return {
    ...(request.structured===true && {summary:{options:mode==='transit' && page.transitOptions?.length ? page.transitOptions : routes,places,checkedAt,sourceUrl:url.href}}),
    answer,
    sources: [{url:url.href, title:'Google Maps · ' + places.join(' → '),
      excerpt:summaries.join('\n').replace(/\*\*/g, '').slice(0, 340), checkedAt, label:'Google Maps'}],
  };
}

export async function lookupNoteMapPlaces(query, {findBrowser, run = exec}) {
  if (typeof query !== 'string' || !query.trim() || query.length > 200) throw Error('地点搜索词无效。');
  const binary = await findBrowser();
  if (!binary) throw Error('请启动 Ego Lite 后再搜索地点。');
  const url = new URL('https://www.google.com/maps/search/');
  url.search = new URLSearchParams({api:'1',query:query.trim()});
  const script = `
const task = await (typeof createTaskSpace==='function'?createTaskSpace:taskSpace)(${JSON.stringify('QuanDeck Place Search ' + randomUUID())});
const page = task.page("p1");
try {
  await page.goto(${JSON.stringify(url.href)}, {timeout:8500,waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => document.querySelector('a[aria-label][href*="/maps/place/"]') ||
    (document.querySelector('h1') && (location.pathname.includes('/maps/place/') || document.querySelector('[data-item-id="address"]'))) ||
    /没有找到|未找到结果|no results|can.t find/i.test(document.body?.innerText ?? ""), undefined, {timeout:3600}).catch(()=>{});
  // A single-place sheet can load its heading before Maps replaces the
  // search URL with a marker. Wait briefly for the precise pin, never /@.
  if(await page.evaluate(()=>!!document.querySelector('h1')&&!document.querySelector('[role="feed"] a[aria-label][href*="/maps/place/"]')&&!location.pathname.includes('!3d')))
    await page.waitForFunction(()=>location.pathname.includes('!3d')||!!document.querySelector('[role="feed"] a[aria-label][href*="/maps/place/"]'),undefined,{timeout:3600}).catch(()=>{});
  // Maps fills lazy images and types after the links. Give them one short
  // window, without blocking on a broken photo or scrolling the results.
  await page.waitForFunction(()=>{
    const cards=[...document.querySelectorAll('[role="feed"] a[aria-label][href*="/maps/place/"]')].slice(0,4);
    const ready=root=>[...(root?.querySelectorAll('img')??[])].some(img=>(img.currentSrc||img.src).includes('.googleusercontent.com/'));
    return cards.length ? cards.every(a=>ready(a.closest('[role="article"], .Nv2PK')??a.parentElement))
      : ready(document.querySelector('button[jsaction*="heroHeaderImage"],button[jsaction*="placeHeroHeaderImage"]')) ||
        /没有找到|未找到结果|no results|can.t find/i.test(document.body?.innerText??'');
  },undefined,{timeout:800}).catch(()=>{});
  const result = await page.evaluate(() => {
    const photoIn = root => [...(root?.querySelectorAll('img') ?? [])].flatMap(img=>[img.currentSrc,img.src])
      .find(src=>{try{const url=new URL(src);return url.hostname.endsWith('.googleusercontent.com') && ['/p/','/gps-cs-s/','/grass-cs/','/places/'].some(path=>url.pathname.startsWith(path));}catch{return false;}});
    const hotel=text=>/^[1-5]\\s*(?:星[级級]酒店|星[级級]飯店|[- ]?star hotel)$/i.test(text.trim());
    const feed=document.querySelector('[role="feed"]');
    const rows = [...(feed??document).querySelectorAll('a[aria-label][href*="/maps/place/"]')].flatMap(link=>{
      const card=link.closest('[role="article"], .Nv2PK') ?? link.parentElement;
      const sponsored=(card?.innerText??'').split(/\\r?\\n/).some(line=>
        /^(赞助商|贊助商|赞助内容|廣告|广告|スポンサー(?:広告)?|sponsored|ad|advertisement)$/i.test(line.trim()));
      if(sponsored)return [];
      // Use only the public category and street line. Additional rows can
      // contain opening hours, snippets or a different nearby business.
      const lines=[...(card?.querySelectorAll('.W4Efsd')??[])].map(n=>n.innerText.split('\\n')[0]);
      const fields=lines.find(line=>line.includes('·')&&!/^\\s*\\d/.test(line))?.split('·')
        .map(value=>value.replace(/[\\uE000-\\uF8FF]/g,'').trim()).filter(Boolean)??[];
      const [category,...rest]=fields;
      const kind=lines.some(hotel)?'hotel':category;
      const address=rest.filter(text=>!/^[$¥₩€£]|^(?:已结束营业|营业中|Open|Closed)/i.test(text)).at(-1);
      const star=card?.querySelector('[role="img"][aria-label*="星级"],[role="img"][aria-label*="stars" i]')?.getAttribute('aria-label');
      const rating=Number(star?.match(/^([0-5](?:[.,]\\d+)?)\\s*(?:星级|stars)/i)?.[1]?.replace(',','.'));
      return [{url:link.href,label:link.getAttribute('aria-label'),image:photoIn(card),address,kind,rating}];
    }).slice(0,8);
    if (rows.length) return {rows};
    // Maps can render a complete single-place sheet while retaining the original
    // search URL. Never infer its coordinates from the centre of the viewport.
    const address=document.querySelector('[data-item-id="address"]')?.innerText?.replace(/[\\uE000-\\uF8FF]/g,'').trim();
    if (location.pathname.includes('/maps/place/') || address) {
      const hero=document.querySelector('button[jsaction*="heroHeaderImage"], button[jsaction*="pane.placeHeroHeaderImage"]');
      // Only the editorial overview on the single-place sheet. Do not
      // collect ratings, visitor reviews, ads or other businesses nearby.
      const overview=document.querySelector('[role="main"] .y0K5Df .PYvSYb')?.innerText?.trim();
      const kind=document.querySelector('button[jsaction*="category"]')?.textContent?.trim() ||
        (document.querySelector('[role="main"]')?.innerText.split('\\n').slice(0,10).some(hotel)?'hotel':undefined);
      return {rows:[{label:document.querySelector('h1')?.textContent,address,kind,url:location.href,image:photoIn(hero),overview}]};
    }
    return {rows,empty:/没有找到|未找到结果|no results|can.t find/i.test(document.body?.innerText ?? '')};
  });
  console.log("QUANDECK_PLACE_RESULT " + JSON.stringify(result));
} finally { await task.finish({keep:[]}); }
`;
  let payload;
  try {
    const {stdout,stderr}=await run(binary,['nodejs','-e',script],{timeout:19100,maxBuffer:512*1024,windowsHide:true});
    const prefix='QUANDECK_PLACE_RESULT ';
    const line=[stdout,stderr].filter(Boolean).join('\n').split(/\r?\n/).map(line=>line.trim()).find(line=>line.startsWith(prefix));
    if (line) payload=JSON.parse(line.slice(prefix.length));
  } catch {
    throw Error('Ego Lite 暂时无法读取 Google Maps。');
  }
  const seen=new Set();
  const places=(Array.isArray(payload?.rows)?payload.rows:[]).flatMap(row=>{
    if (typeof row?.label!=='string' || !row.label.trim() || typeof row.url!=='string') return [];
    try {
      const link=new URL(row.url);
      if (link.origin!=='https://www.google.com' || link.username || link.password) return [];
      const address=typeof row.address==='string'&&!/[<>@\r\n]|https?:/i.test(row.address) ? row.address.trim().slice(0,250) : '';
      const kind=typeof row.kind==='string'&&/^[\p{L}][\p{L}\p{M} _-]{0,63}$/u.test(row.kind)
        ? row.kind.trim().toLocaleLowerCase().replaceAll(' ','_') : undefined;
      link.search=''; link.hash='';
      if (!link.pathname.startsWith('/maps/place/')) {
        if (!address || link.pathname!=='/maps/search/') return [];
        link.search=new URLSearchParams({api:'1',query:row.label.trim().slice(0,150)+' '+address});
      }
      if (seen.has(link.href)) return [];
      seen.add(link.href);
      const point=link.pathname.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)(?:!|$)/);
      const lat=Number(point?.[1]),lon=Number(point?.[2]);
      const placeId=link.pathname.match(/!19s([\w-]+)(?:!|$)/)?.[1];
      return [{label:row.label.trim().slice(0,150),url:link.href,...(address && {address}),
        ...(Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180&&{lat,lon}),
        ...(placeId && {placeId}),...(kind&&{kind}),
        ...(Number.isFinite(row.rating)&&row.rating>0&&row.rating<=5&&{rating:row.rating}),
        ...(payload.rows.length===1&&point&&typeof row.overview==='string'&&row.overview.length<=300&&
          !/[<>@\uE000-\uF8FF]|https?:/i.test(row.overview)&&{mapSummary:row.overview.trim()}),
        ...(typeof row.image==='string' && row.image.length<=2048 && /^https:\/\/lh\d+\.googleusercontent\.com\/(?:p|gps-cs-s|grass-cs|places)\/[\w=@.-]+$/.test(row.image) &&
          {thumbnail:{url:row.image,source:link.href,credit:'Google Maps'}})}];
    } catch { return []; }
  });
  if (!places.length && !payload?.empty) throw Error('Google Maps 暂时没有返回可读取的地点。');
  return places;
}
