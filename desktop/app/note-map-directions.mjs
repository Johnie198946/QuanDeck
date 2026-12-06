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
  return Array.from(snapshot.matchAll(/^\s*text ("(?:[^"\\]|\\.)*")\s*$/gm), match => JSON.parse(match[1]))
    .filter(text => !/^[\uE000-\uF8FF]+$/.test(text));
}

export function readDirectionsSnapshot(snapshot) {
  const panel = snapshot.match(/^([ \t]*)main "(?:路线|Directions)"[^\n]*\n([\s\S]*)/mi);
  if (!panel) return [];
  const lines = panel[2].split('\n');
  const end = lines.findIndex(line => line.trim() && line.search(/\S/) <= panel[1].length);
  const inside = lines.slice(0, end === -1 ? undefined : end).join('\n');
  const cards = inside.split(/^([ \t]*)(?:link|button)(?: "[^"]*")? \[ref=\d+[^\n]*\]\n\1  image "(?:驾车|步行|公共交通|骑行|骑车|Driving|Walking|Transit|Cycling|Bicycling)"[^\n]*\n/gmi);
  const routes = [];
  for (let i = 2; i < cards.length; i += 2) {
    const indent = cards[i - 1].length;
    const siblings = cards[i].split('\n');
    const limit = siblings.findIndex(line => line.trim() && line.search(/\S/) <= indent);
    const text = snapshotText(siblings.slice(0, limit === -1 ? undefined : limit).join('\n'));
    const eta = text.find(item => duration.test(item));
    const length = text.find(item => distance.test(item));
    const viaIndex = text.findIndex(item => /^(?:途经|via)$/i.test(item));
    const via = viaIndex === -1 ? text.find(item => /^(?:途经\s*\S|via\s+\S)/i.test(item))?.replace(/^(?:途经|via)\s*/i, '') : text[viaIndex + 1];
    const tolls = text.find(item => /收费站|tolls?\b/i.test(item));
    if (eta && (length || via || !routes.length)) routes.push({ eta, length, via, tolls });
  }
  return routes.slice(0, 3);
}

const browserScript = url => `
const task = await taskSpace(${JSON.stringify('QuanDeck Maps ' + randomUUID())});
const page = task.page("p1");
try {
  await page.goto(${JSON.stringify(url)}, {timeout: 20000});
  await page.waitForFunction(() => /(?:\\d\\s*(?:分钟|小时|公里|mins?|hours?|km|mi)|找不到路线|couldn.t find|no route)/i.test(document.body?.innerText ?? ""), undefined, {timeout: 20000}).catch(() => {});
  const snapshot = await page.snapshot({scope:"full_page"});
  console.log("QUANDECK_MAP_RESULT " + JSON.stringify({snapshot}));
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
  let page;
  try {
    const { stdout, stderr } = await run(binary, ['nodejs', '-e', browserScript(url.href)], {
      signal, timeout: 55000, maxBuffer: 2 * 1024 * 1024, windowsHide: true,
    });
    const result = [stdout, stderr].filter(Boolean).join('\n').split(/\r?\n/).map(line => line.trim()).find(line => line.startsWith('QUANDECK_MAP_RESULT '));
    if (result) page = JSON.parse(result.slice('QUANDECK_MAP_RESULT '.length));
  } catch {
    signal?.throwIfAborted();
    throw Error('Ego Lite 未能读取 Google Maps。请检查 Ego Lite 是否已启动、Google Maps 是否可访问，然后重试。');
  }
  const routes = typeof page?.snapshot === 'string' ? readDirectionsSnapshot(page.snapshot) : [];
  const places = typeof page?.snapshot === 'string'
    ? Array.from(page.snapshot.matchAll(/^\s*textbox "(?:出发地|目的地|Starting point|Destination|Choose starting point|Choose destination)\s+((?:[^"\\]|\\.)+)" \[ref=/gmi),
      match => JSON.parse('"' + match[1] + '"')).slice(0, 2)
    : [];
  if (!routes.length || places.length !== 2 || (mode !== 'transit' && !routes.some(item => item.length))) {
    throw Error('Google Maps 没有返回可用的路线数据。请核对出发地、目的地或出行方式后重试。');
  }

  const checkedAt = new Date().toISOString();
  const title = places.map(place => markdownText(place.split(',')[0])).join(' → ');
  const summaries = routes.filter(item => mode === 'transit' || item.length).map(({eta, length, via, tolls}) =>
    '- **' + markdownText(eta) + '**' + (length ? ' · **' + markdownText(length) + '**' : '') +
    (via ? ' · 经 ' + markdownText(via) : '') + (tolls ? ' · ' + markdownText(tolls) : ''));
  const answer = '**' + title + '**\n\nGoogle Maps ' + modes[mode] + '路线\n\n' + summaries.join('\n') +
    (mode === 'transit' && !routes[0].length ? '\n\nGoogle Maps 未显示公共交通全程距离。' : '') +
    '\n\n[在 Google Maps 打开路线](' + url.href + ')';
  return {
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
const task = await taskSpace(${JSON.stringify('QuanDeck Place Search ' + randomUUID())});
const page = task.page("p1");
try {
  await page.goto(${JSON.stringify(url.href)}, {timeout:15000});
  await page.waitForFunction(() => document.querySelector('a[aria-label][href*="/maps/place/"]') ||
    (location.pathname.includes('/maps/place/') && document.querySelector('h1')) ||
    /没有找到|未找到结果|no results|can.t find/i.test(document.body?.innerText ?? ""), undefined, {timeout:12000}).catch(()=>{});
  const result = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('a[aria-label][href*="/maps/place/"]')].slice(0,8)
      .map(link=>({url:link.href,label:link.getAttribute('aria-label')}));
    if (rows.length) return {rows};
    if (location.pathname.includes('/maps/place/')) return {rows:[{label:document.querySelector('h1')?.textContent,url:location.href}]};
    return {rows,empty:/没有找到|未找到结果|no results|can.t find/i.test(document.body?.innerText ?? '')};
  });
  console.log("QUANDECK_PLACE_RESULT " + JSON.stringify(result));
} finally { await task.finish({keep:[]}); }
`;
  let payload;
  try {
    const {stdout,stderr}=await run(binary,['nodejs','-e',script],{timeout:34000,maxBuffer:512*1024,windowsHide:true});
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
      if (link.origin!=='https://www.google.com' || !link.pathname.startsWith('/maps/place/')) return [];
      link.search=''; link.hash='';
      if (seen.has(link.href)) return [];
      seen.add(link.href);
      const point=link.pathname.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)(?:!|$)/);
      const lat=Number(point?.[1]),lon=Number(point?.[2]);
      const placeId=link.pathname.match(/!19s([\w-]+)(?:!|$)/)?.[1];
      return [{label:row.label.trim().slice(0,150),url:link.href,
        ...(Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180&&{lat,lon}),
        ...(placeId && {placeId})}];
    } catch { return []; }
  });
  if (!places.length && !payload?.empty) throw Error('Google Maps 暂时没有返回可读取的地点。');
  return places;
}
