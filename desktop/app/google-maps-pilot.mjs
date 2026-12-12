import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { kyotoTsuruga, tsurugaKanazawa } from './d4-rail-reference.mjs';

import { kyotoRailReference } from './kyoto-rail-reference.mjs';
import { noteMapPage, noteMapRequest } from './note-google-map.mjs';

const host = '127.0.0.1';

const kyoto = { label: 'JR 京都站', lat: 34.985444, lon: 135.757778 };
const tsuruga = { label: 'JR 敦贺站', lat: 35.64472, lon: 136.07667 };
const kanazawa = { label: 'JR 金泽站', lat: 36.578269, lon: 136.647762 };
const d4 = [
  { from: kyoto, to: tsuruga, departure: '2027-02-07T09:15:00+09:00' },
  { from: tsuruga, to: kanazawa, departure: '2027-02-07T10:20:00+09:00' },
];

// Project stops and the D4 preset share these station coordinates. Only attach
// the published railway alignment when both endpoints identify the same rail leg.
function withRailway(leg) {
  const matches = (a, b) => a.lat === b.lat && a.lon === b.lon;
  const index = d4.findIndex(pair => matches(pair.from, leg.from) && matches(pair.to, leg.to));
  if (index < 0) return leg;
  const railway = index === 0
    ? { name: '雷鸟特急 · 经湖西线', coordinates: kyotoTsuruga }
    : { name: '北陆新干线', coordinates: tsurugaKanazawa };
  return { ...leg, railway };
}

export async function queryTransitRoute(key, from, to, departureTime, request = fetch) {
  const waypoint = stop => ({ location: { latLng: { latitude: stop.lat, longitude: stop.lon } } });
  const response = await request('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST', referrerPolicy: 'strict-origin', credentials: 'omit', signal: AbortSignal.timeout(25000),
    headers: {
      'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'routes.polyline,routes.duration,routes.warnings,routes.legs.steps.transitDetails.transitLine.agencies',
    },
    body: JSON.stringify({
      origin: waypoint(from), destination: waypoint(to), travelMode: 'TRANSIT',
      departureTime, polylineEncoding: 'GEO_JSON_LINESTRING', languageCode: 'zh-CN',
    }),
  });
  if (!response.ok) {
    const hints = {
      400: '请求无效，请核对日期和 API Key。',
      403: 'Google 拒绝请求。请核对 Routes API 权限与网站限制。',
      429: '已达到 Google 请求限额，请稍后重试。',
    };
    return { error: hints[response.status] || 'Google 服务暂时不可用，请稍后重试。' };
  }
  const { routes } = await response.json();
  const route = routes?.[0];
  if (!route) return { error: 'Google 未返回这段公共交通路线，请在 Google 地图或运营方查询班次。' };
  const coords = route.polyline?.geoJsonLinestring?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2 ||
      !coords.every(point => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]))) {
    return { error: 'Google 返回了路线，但缺少可绘制的路径。' };
  }
  return { route, path: coords.map(([lng, lat]) => ({ lat, lng })) };
}

function pilotLegs(legs) {
  if (legs === undefined) return d4;
  if (!Array.isArray(legs) || legs.length < 1 || legs.length > 2) throw new Error('请选择一到两段公共交通。');
  function stop(place) {
    if (typeof place?.label !== 'string' || !place.label.trim() || place.label.trim().length > 100 ||
        !Number.isFinite(place.lat) || Math.abs(place.lat) > 90 || !Number.isFinite(place.lon) || Math.abs(place.lon) > 180) {
      throw new Error('路线端点的名称或经纬度无效。');
    }
    return { label: place.label.trim(), lat: place.lat, lon: place.lon };
  }
  return Array.from(legs, leg => {
    const from = stop(leg?.from);
    const to = stop(leg?.to);
    if (leg.departure === undefined) return { from, to };
    const { departure } = leg;
    const format = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
    if (typeof departure !== 'string' || !format.test(departure) || !Number.isFinite(Date.parse(departure)) ||
        new Date(departure.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) !== departure.slice(0, 10)) {
      throw new Error('路线出发时刻无效，请使用含时区的 ISO 日期时间。');
    }
    return { from, to, departure };
  });
}

// Runs only in the system browser. The Electron renderer never loads remote scripts.
async function runPilot(queryTransitRoute) {
  const status = document.getElementById('status');
  const form = document.getElementById('route-form');
  const controls = document.getElementById('controls');
  const submit = document.getElementById('submit');
  const sessionToken = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  const position = stop => ({ lat: stop.lat, lng: stop.lon });
  let stations;
  let segments;
  let requested;
  let railCount;
  const lines = [];
  let authFailed = false;
  let key;
  let map;

  const colorFor = index => index === 0 ? '#28619c' : '#9c522e';

  function routeLink(from, to) {
    const url = new URL('https://www.google.com/maps/dir/');
    url.search = new URLSearchParams({
      api: '1', origin: from.lat + ',' + from.lon, destination: to.lat + ',' + to.lon, travelmode: 'transit',
    });
    const link = document.createElement('a');
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = '在 Google 地图查班次';
    return link;
  }

  function denyMap() {
    authFailed = true;
    controls.disabled = true;
    status.textContent = 'Google 拒绝加载底图。请核对 Maps JavaScript API 和网站限制，然后从 QuanDeck 设置重新打开试跑页。';
  }

  try {
    const response = await fetch('/session', {
      method: 'POST', headers: { Authorization: 'Bearer ' + sessionToken }, cache: 'no-store',
    });
    if (!response.ok) throw new Error('session');
    const session = await response.json();
    key = session.key;
    segments = session.legs;
    const unique = new Map();
    for (const { from, to } of segments) {
      for (const stop of [from, to]) unique.set(stop.lat + ',' + stop.lon, stop);
    }
    stations = [...unique.values()];
    const title = session.isD4 ? 'D4 京都 → 敦贺 → 金泽' : '公共交通试跑';
    document.getElementById('title').textContent = title;
    document.title = title + ' · QuanDeck';
    requested = segments.flatMap((leg, index) => leg.railway ? [] : [index]);
    railCount = segments.length - requested.length;
    form.hidden = requested.length === 0;
    document.getElementById('rail-source').hidden = railCount === 0;
    document.getElementById('intro').textContent = session.isD4
      ? '乘雷鸟特急沿琵琶湖西岸到敦贺，换乘北陆新干线前往金泽。'
      : '请向运营方确认换乘衔接和实际班次。';
    submit.textContent = '查询公共交通';
    segments.forEach((segment, index) => {
      const name = segment.from.label + ' → ' + segment.to.label;
      const row = document.createElement('li');
      const heading = document.createElement('strong');
      heading.textContent = name;
      const result = document.createElement('span');
      result.dataset.result = String(index);
      if (segment.railway) {
        result.textContent = segment.railway.name;
        if (segment.departure) {
          const local = new Intl.DateTimeFormat('sv-SE', {
            timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
          }).format(new Date(segment.departure));
          result.append(' · 计划 ' + local + '（日本时间）');
        }
      } else {
        const label = document.createElement('label');
        const timezone = segment.departure?.match(/(Z|[+-]\d{2}:\d{2})$/)?.[1] || '';
        label.append(name + ' · 出发时间（' + (timezone ? timezone === 'Z' ? 'UTC' : 'UTC' + timezone : '本机时区') + '）');
        const input = document.createElement('input');
        input.type = 'datetime-local';
        input.value = segment.departure?.slice(0, 16) || '';
        input.id = 'time-' + index;
        input.dataset.timezone = timezone;
        label.append(input);
        controls.insertBefore(label, submit);
        result.textContent = '待查询';
      }
      row.append(heading, result, routeLink(segment.from, segment.to));
      document.getElementById('segments').append(row);
    });
  } catch {
    status.textContent = '本次试跑凭据已失效。请从 QuanDeck 的 Google 地图服务设置重新打开。';
    return;
  }

  try {
    status.textContent = '正在加载 Google 底图…';
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('timeout')), 20000);
      window.quanDeckMapReady = () => { clearTimeout(timeout); resolve(); };
      window.gm_authFailure = () => { clearTimeout(timeout); denyMap(); reject(new Error('auth')); };
      const script = document.createElement('script');
      const url = new URL('https://maps.googleapis.com/maps/api/js');
      url.search = new URLSearchParams({ key, loading: 'async', v: 'weekly', callback: 'quanDeckMapReady', language: 'zh-CN' });
      script.src = url.href;
      script.referrerPolicy = 'strict-origin';
      script.onerror = () => { clearTimeout(timeout); reject(new Error('network')); };
      document.head.append(script);
    });
    const { Map } = await google.maps.importLibrary('maps');
    const { AdvancedMarkerElement } = await google.maps.importLibrary('marker');
    if (authFailed) return;
    map = new Map(document.getElementById('map'), {
      center: position(stations[0]), zoom: 8, mapId: 'DEMO_MAP_ID', streetViewControl: false,
    });
    const bounds = new google.maps.LatLngBounds();
    for (const stop of stations) {
      new AdvancedMarkerElement({ position: position(stop), title: stop.label, map });
      bounds.extend(position(stop));
    }
    segments.forEach((leg, index) => {
      if (!leg.railway) return;
      const path = leg.railway.coordinates.map(([lng, lat]) => ({ lat, lng }));
      new google.maps.Polyline({ map, path, strokeColor: colorFor(index), strokeWeight: 5 });
      for (const point of path) bounds.extend(point);
    });
    map.fitBounds(bounds, 40);
    controls.disabled = false;
    status.textContent = railCount
      ? '已绘制 ' + railCount + ' 段铁路走向。请打开查班次链接，选择行程日期和出发时间。'
      : '底图已加载。可调整出发时间再查询，留空按当前时间查询。';
  } catch {
    if (!authFailed) status.textContent = 'Google 底图加载失败。请检查网络或密钥，从 QuanDeck 设置重新试跑。';
    return;
  }

  function clearRoutes() {
    for (const line of lines) line.setMap(null);
    lines.length = 0;
    for (const index of requested) document.querySelector('[data-result="' + index + '"]').textContent = '待查询';
  }

  async function drawSegment(index, bounds) {
    const result = document.querySelector('[data-result="' + index + '"]');
    const { from, to } = segments[index];
    const input = document.getElementById('time-' + index);
    const color = colorFor(index);
    result.textContent = '查询中…';
    try {
      const original = segments[index].departure;
      let departureTime;
      if (input.value && input.value === original?.slice(0, 16)) departureTime = original;
      else if (input.value) departureTime = new Date(input.value + input.dataset.timezone).toISOString();
      const { route, path, error } = await queryTransitRoute(key, from, to, departureTime);
      if (error) {
        result.textContent = error;
        return false;
      }
      if (authFailed) return false;
      lines.push(new google.maps.Polyline({ map, path, strokeColor: color, strokeWeight: 5 }));
      for (const point of path) bounds.extend(point);
      const seconds = Number.parseFloat(route.duration);
      result.textContent = Number.isFinite(seconds) ? '约 ' + Math.round(seconds / 60) + ' 分钟' : '已绘制';
      const agencies = new Map();
      for (const leg of route.legs || []) {
        for (const step of leg.steps || []) {
          for (const agency of step.transitDetails?.transitLine?.agencies || []) {
            if (agency.name) agencies.set(agency.name, agency.uri);
          }
        }
      }
      for (const [name, uri] of agencies) {
        result.append(' · ');
        if (uri && /^https?:\/\//i.test(uri)) {
          const link = document.createElement('a');
          link.href = uri;
          link.textContent = name;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          result.append(link);
        } else result.append(name);
      }
      for (const warning of route.warnings || []) result.append(' · ' + warning);
      return true;
    } catch {
      result.textContent = '路线查询失败。请检查网络并重试。';
      return false;
    }
  }

  form.addEventListener('input', () => {
    clearRoutes();
    status.textContent = '出发时间已更新，请重新查询路线。';
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (controls.disabled) return;
    controls.disabled = true;
    clearRoutes();
    status.textContent = '正在查询公共交通…';
    const bounds = new google.maps.LatLngBounds();
    const results = await Promise.all(requested.map(index => drawSegment(index, bounds)));
    if (authFailed) return;
    const count = results.filter(Boolean).length;
    if (count) {
      for (const stop of stations) bounds.extend(position(stop));
      map.fitBounds(bounds, 40);
    }
    status.textContent = count
      ? 'Google 返回 ' + count + ' / ' + requested.length + ' 段可绘制路线。'
      : '本次未绘制 Google 公共交通路线。请查看各段的查询结果。';
    submit.textContent = '重新查询路线';
    controls.disabled = false;
  });
}

function page(nonce) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>公共交通试跑 · QuanDeck</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;color:#232d37;background:#f4f6f8;font:15px/1.55 system-ui,sans-serif}main{max-width:980px;margin:auto;padding:clamp(16px,4vw,42px)}h1{font-size:clamp(22px,3.5vw,32px);line-height:1.25;margin:0 0 8px}p{margin:8px 0 16px;color:#425366}fieldset{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:18px 0 6px;padding:0;border:0}fieldset label{display:grid;gap:4px;font-size:13px}input,button{font:inherit;padding:6px 10px;border:1px solid #a9b7c5;border-radius:6px;background:white;color:inherit}button{border-color:#204c7a;background:#204c7a;color:white;cursor:pointer}fieldset:disabled button{opacity:.55;cursor:default}fieldset{align-items:end}#map{height:clamp(280px,52vh,540px);border-radius:10px;background:#e5ebf0}ul{padding:0;list-style:none}li{display:flex;gap:14px;flex-wrap:wrap;border-bottom:1px solid #d5dde5;padding:9px 0}li strong{min-width:10em}li a{margin-inline-start:auto}#rail-source{font-size:13px}button:active{background:#15385d}li:first-child strong{color:#28619c}li:nth-child(2) strong{color:#9c522e}a{color:#204c7a}
</style></head><body><main><h1 id="title">公共交通试跑</h1><p id="intro">请向运营方确认换乘衔接及实际班次。</p>
<form id="route-form"><fieldset id="controls" disabled><button id="submit">查询路线</button></fieldset></form>
<p role="status" id="status">正在打开试跑页…</p><ul id="segments"></ul><div id="map" aria-label="Google 公共交通路线地图"></div>
<p id="rail-source" hidden>铁路走向取自 <a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html" target="_blank" rel="noreferrer">日本国土交通省《国土数値情報・鉄道》2024</a>，按行程截取并简化（<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>）。<a href="https://www.westjr.co.jp/travel-information/sc/plan-your-trip/routes-schedule/" target="_blank" rel="noreferrer">JR 西日本车次查询</a></p></main>
<script nonce="${nonce}">(${runPilot.toString()})(${queryTransitRoute.toString()});</script></body></html>`;
}

export function createGoogleMapsPilot({ openExternal, port = 43827 }) {
  let authority;
  let origin;
  let queue = Promise.resolve();
  function serialize(operation) {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  }
  const tickets = new Map();
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'strict-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const inline = req.url === '/note';
    if (!inline) res.setHeader('X-Frame-Options', 'DENY');
    if (req.headers.host !== authority) {
      res.writeHead(403).end();
      return;
    }
    if (req.url === '/session' && req.method === 'POST') {
      const token = req.headers.authorization;
      const ticket = tickets.get(token);
      if (req.headers.origin !== origin || !ticket) {
        res.writeHead(403).end();
        return;
      }
      clearTimeout(ticket.timeout);
      tickets.delete(token);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(ticket.session));
      return;
    }
    if ((!inline && req.url !== '/') || req.method !== 'GET') {
      res.writeHead(404).end();
      return;
    }
    const nonce = randomBytes(18).toString('base64');
    res.setHeader('Content-Security-Policy', [
      "default-src 'none'", "base-uri 'none'", inline ? "frame-ancestors quandeck://app" : "frame-ancestors 'none'", "form-action 'none'",
      `script-src 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval' blob:`, `style-src 'nonce-${nonce}' https://fonts.googleapis.com`,
      "img-src https://upload.wikimedia.org https://thumb.wikimedia.org https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.googleusercontent.com data: blob:",
      "connect-src 'self' https://*.googleapis.com https://*.google.com https://*.gstatic.com"+
        (inline ? ' https://en.wikipedia.org https://zh.wikipedia.org https://commons.wikimedia.org' : '')+" data: blob:",
      "font-src https://fonts.gstatic.com", "frame-src https://*.google.com", "worker-src blob:",
    ].join('; '));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(inline ? noteMapPage(nonce) : page(nonce));
  });

  async function issue(session, inline) {
    if (!session.key || typeof session.key !== 'string') throw new Error('请先在「我的设置 → 地图服务」配置 Google 地图。');
    if (!server.listening) {
      await new Promise((resolve, reject) => {
        const onError = () => {
          server.off('listening', started);
          reject(new Error('无法启动本机地图试跑页，请检查 ' + port + ' 端口是否可用。'));
        };
        function started() {
          server.off('error', onError);
          authority = host + ':' + server.address().port;
          origin = 'http://' + authority;
          server.unref();
          resolve();
        }
        server.once('error', onError);
        server.once('listening', started);
        server.listen(port, host);
      });
    }
    const ticket = randomBytes(32).toString('base64url');
    const bearer = 'Bearer ' + ticket;
    const timeout = setTimeout(() => tickets.delete(bearer), 60000);
    timeout.unref();
    tickets.set(bearer, { session, timeout });
    if (inline) return origin + '/note#' + ticket;
    try {
      await openExternal(origin + '/#' + ticket);
    } catch {
      clearTimeout(timeout);
      tickets.delete(bearer);
      throw new Error('未能打开系统浏览器，请重新试跑。');
    }
  }

  async function close() {
    for (const { timeout } of tickets.values()) clearTimeout(timeout);
    tickets.clear();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }

  return {
    open: (key, legs) => serialize(() => issue({key,legs:pilotLegs(legs).map(withRailway),isD4:legs===undefined},false)),
    frame: (key, input) => serialize(() => {
      const noteMap=noteMapRequest(input);
      const railway=!noteMap.googleOnly && noteMap.routeOnly && noteMap.mode==='transit' && noteMap.to && withRailway({from:noteMap.from,to:noteMap.to}).railway;
      const reference=railway ? {coordinates:railway.coordinates,source:'日本国土交通省·铁路数据（2024），CC BY 4.0'}
        : !noteMap.googleOnly && noteMap.routeOnly && noteMap.mode==='transit' && noteMap.to && kyotoRailReference(noteMap.from,noteMap.to);
      return issue({key,noteMap,...(reference && {reference})},true);
    }),
    close: () => serialize(close),
  };
}
