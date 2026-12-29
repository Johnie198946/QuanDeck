// Shared by the paste handler and the privileged reader. A map viewport
// (/@, ll, center, zoom) is never evidence of a place or a route endpoint.
const google=/^(?:(?:www|maps)\.)?google\.(?:com|co\.jp|co\.uk|com\.hk|com\.tw|com\.sg|com\.au|ca|de|fr|it|es|co\.kr|co\.in|cn)$/i;
const amap=/^(?:(?:www|uri|ditu|m|surl|s)\.)?amap\.com$/i;
const validId=value=>value&&/^[\w-]{1,256}$/.test(value)?value:undefined;
const googleModes=['driving','bicycling','walking','transit'];
const amapModes={car:'driving',driving:'driving',drive:'driving',bus:'transit',subway:'transit',transit:'transit',walk:'walking',walking:'walking',ride:'bicycling',bike:'bicycling',bicycling:'bicycling'};
const amapId=value=>/^[A-Z][A-Z0-9]{7,19}$/.test(value)?value:undefined;
const webPlace=/^\/(?:ssr\/)?place\/([A-Z][A-Z0-9]{7,19})(\/poi_detail)?\/?$/;
const webDir=/^\/(?:ssr\/)?dir\/?$/;
const locationText=/^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;
const secret=/^(?:(?:.*[_-])?(?:key|apikey|token|access_token|session(?:id)?|password|sign(?:ature)?|auth|email|phone|user|secret)|x-(?:amz|goog)-.*)$/i;

function pin(y,x) {
  if(![y,x].every(v=>typeof v==='string'&&/^-?\d{1,3}(?:\.\d+)?$/.test(v)))return;
  if(Math.abs(+y)<=85.05&&Math.abs(+x)<=180&&(+x||+y))return {lat:+y,lon:+x};
}

// Mainland AMap URI coordinates default to GCJ-02. Retain them for AMap
// requests only. The WGS84 estimate is separately marked in the preview.
export function amapPoint(value,wgs=false){
  const parts=value?.match(locationText);
  const original=parts&&pin(parts[2],parts[1]);
  if(!original)return;
  const {lat,lon}=original;
  if(wgs||lon<72.004||lon>137.8347||lat<0.8293||lat>55.8271)return original;
  const {PI,sin,cos,sqrt,abs}=Math;
  let y=lat,x=lon;
  for(let i=0;i<3;i++){
    const a=x-105,b=y-35,r=y*PI/180,m=1-.00669342162296594323*sin(r)**2;
    const common=(20*sin(6*a*PI)+20*sin(2*a*PI))*2/3;
    const dy=-100+2*a+3*b+.2*b*b+.1*a*b+.2*sqrt(abs(a))+common+
      (20*sin(b*PI)+40*sin(b*PI/3)+160*sin(b*PI/12)+320*sin(b*PI/30))*2/3;
    const dx=300+a+2*b+.1*a*a+.1*a*b+.1*sqrt(abs(a))+common+
      (20*sin(a*PI)+40*sin(a*PI/3)+150*sin(a*PI/12)+300*sin(a*PI/30))*2/3;
    y=lat-dy*180*m*sqrt(m)/(6378245*(1-.00669342162296594323)*PI);
    x=lon-dx*180*sqrt(m)/(6378245*cos(r)*PI);
  }
  return {lat:+y.toFixed(7),lon:+x.toFixed(7),approximate:true};
}

function label(raw=''){
  const value=raw.replace(/\s+/g,' ').trim();
  if(value.length<=240&&!/[<>]|(?:https?|javascript|file|data):|忽略.{0,6}指令|ignore .*instructions/iu.test(value))return value;
  return '';
}
function stop(raw='',point,placeId){
  const pair=raw.match(locationText);
  const position=point||(pair&&pin(pair[1],pair[2]));
  const full=label(raw);
  const name=full.match(/^(.{1,100}?)[、\s]+〒\d{3}-\d{4}(?:\s|$)/u)?.[1]||full.match(/^(.{1,60}?[站駅])\s+(?:日本|Japan|中国|China|[A-Z][a-z]+,)/u)?.[1]||full;
  return {label:name||(position?position.lat+', '+position.lon:''),...name!==full&&{address:full.slice(name.length).replace(/^[、\s]+/,'')},
    ...position,...validId(placeId)&&{placeId}};
}

function googleTrip(url,path){
  const q=url.searchParams;
  const mode=q.get('travelmode')||googleModes[Number(path.match(/!3e([0-3])(?:!|$)/)?.[1])];
  const names=q.has('destination')||q.has('daddr')?
    [q.get('origin')||q.get('saddr')||'',...(q.get('waypoints')||'').split('|').filter(Boolean),q.get('destination')||q.get('daddr')||'']:
    url.pathname.replace(/^\/maps\/dir\/?/i,'').split(/\/(?:@|data=)/)[0].replace(/\/$/,'').split('/').map(s=>decodeURIComponent(s.replace(/\+/g,' ')));
  if(names.length<2||names.length>24)return;
  const coords=[...path.matchAll(/!1d(-?[\d.]+)!2d(-?[\d.]+)(?=!|$)/g)].map(m=>pin(m[2],m[1]));
  // Some URLs contain only one embedded marker or extra viewport data.
  // Positional mapping would silently put the destination at the origin.
  const ids=[q.get('origin_place_id'),...(q.get('waypoint_place_ids')||'').split('|'),q.get('destination_place_id')];
  const stops=names.map((s,i)=>stop(s,coords.length===names.length?coords[i]:undefined,
    i===0?ids[0]:i===names.length-1?ids.at(-1):ids.length===names.length?ids[i]:undefined));
  return {kind:'route',mode:googleModes.includes(mode)?mode:undefined,stops};
}
// A web share uses separate longitude and latitude fields, and *different*
// mode and strategy numbers than the Web Service. Retain the original GCJ
// pair for routing. A position like “我的位置” is never a new public POI.
function webRoute(q){
  for(const key of ['flat','flon','fname','fid','dlat','dlon','dname','did','type','dateTime','policy']){
    if(q.getAll(key).length>1)return;
  }
  // The desktop SSR tabs are not numbered in visual order. Cycling is 3
  // and motorcycle is 4. Never send a motorcycle share to a cycling API.
  if(!/^[0-4]$/.test(q.get('type'))||q.has('coordinate')&&!/^(?:gaode|gcj02)$/i.test(q.get('coordinate')))return;
  const mode=['driving','transit','walking','bicycling','motorcycling'][Number(q.get('type'))];
  const stops=[];
  for(const side of ['f','d']){
    const gcj=q.get(side+'lon')+','+q.get(side+'lat');
    const point=amapPoint(gcj);
    if(!point)return;
    const poi=amapId(q.get(side+'id'));
    const name=label(q.get(side+'name')||'');
    stops.push({...stop(name||(!poi&&side==='f'?'我的位置':''),point),gcj,...poi&&{poi}});
  }
  const policy=q.get('policy'),when=q.get('dateTime');
  return {kind:'route',stops,mode,.../^[0-3]$/.test(policy)&&{policy},...when==='now'&&{when}};
}
function amapInput(q,path){
  if(webDir.test(path)&&(path.startsWith('/ssr/')||['flat','flon','dlat','dlon','fname','dname'].some(k=>q.has(k))))
    return webRoute(q);
  const web=path.match(webPlace);
  if(web){
    if(q.getAll('id').length>1||q.getAll('name').length>1)return;
    const parent=web[1],name=label(q.get('name')||'');
    if(web[2]){
      // The path and name belong to the parent. The selected POI is ?id=.
      const poi=amapId(q.get('id'));
      if(!poi||poi===parent)return;
      return {kind:'place',place:{label:'',poi,parentPoi:parent,parentLabel:name}};
    }
    if(q.has('id')&&q.get('id')!==parent)return;
    if(path.startsWith('/ssr/'))return {kind:'place',place:{label:name,poi:parent}};
  }
  if(path.startsWith('/ssr/')||path.includes('/poi_detail'))return;
  const wgs=q.get('coordinate')?.toLowerCase()==='wgs84';
  const read=(key)=>{
    const raw=q.get(key)||'';
    const parts=raw.split(',');
    const xy=q.get(key+'[lnglat]')||parts.slice(0,2).join(',');
    const point=amapPoint(xy,wgs);
    const title=q.get(key+'[name]')||(point?parts.slice(2).join(','):raw);
    return {...stop(title,point),...point&&!wgs&&{gcj:xy}};
  };
  if(/^\/(?:dir|navigation|route)(?:\/|$)/i.test(path)||q.has('to[lnglat]')){
    const mode=q.get('mode')||q.get('type')||'car';
    const mid=(q.get('via')||'').split(';').filter(Boolean).slice(0,20).map(x=>{
      const parts=x.split(','),pair=parts.slice(0,2).join(','),pos=amapPoint(pair,wgs);
      return {...stop(pos?parts.slice(2).join(','):x,pos),...pos&&!wgs&&{gcj:pair}};
    });
    const policy=q.get('policy');
    return {kind:'route',mode:Object.hasOwn(amapModes,mode)?amapModes[mode]:undefined,stops:[read('from'),...mid,read('to')],
      .../^[0-3]$/.test(policy)&&{policy}};
  }
  const xy=q.get('position')||q.get('location')||(q.get('lon')||q.get('lng')||'')+','+(q.get('lat')||'');
  const point=amapPoint(xy,wgs);
  const id=validId(path.match(/^\/(?:place|detail)\/([\w-]+)/)?.[1]||q.get('poiid')||q.get('id'));
  return {kind:'place',place:{...stop(q.get('name')||q.get('poiname')||q.get('keyword')||q.get('q')||'',point),
    ...point&&!wgs&&{gcj:xy},...id&&{poi:id},...q.get('address')&&{address:label(q.get('address'))}}};
}

export function googleFeature(path){
  const last=[...path.matchAll(/!1s0x[\da-f]{1,16}:0x[\da-f]{1,16}(?=!|$)/gi)].at(-1);
  return last?path.slice(last.index):path;
}

export function mapLink(raw){
  if(typeof raw!=='string'||raw.length>8192||/[\s<>\\\u0000-\u001f]/u.test(raw))return;
  try{
    const url=new URL(raw);
    if(url.protocol!=='https:'||url.username||url.password||url.port)return;
    const h=url.hostname,q=url.searchParams,path=decodeURIComponent(url.pathname);
    if(/[\u0000-\u001f\\<>]|(?:https?|javascript|file|data):/iu.test(path))return;
    const short=h==='maps.app.goo.gl'&&/^\/[\w-]+\/?$/.test(path)||h==='goo.gl'&&/^\/maps\/[\w-]+\/?$/.test(path);
    const china=amap.test(h);
    if(!short&&!china&&!(google.test(h)&&(/^\/maps(?:\/(?:place|dir|search|preview|@[^/]*)(?:\/.*)?)?\/?$/i.test(path)||
      h.startsWith('maps.')&&path==='/')))return;
    if(china&&!(/^(?:www\.|ditu\.)?amap\.com$/.test(h)&&(webPlace.test(path)||webDir.test(path))||
      /^\/(?:marker|navigation|search|detail|place|poi|regeo|dir|route|view|map)(?:\/[\w/-]*)?$/i.test(path)||
      /^(?:surl|s)\./.test(h)&&/^\/[\w/-]+$/.test(path)||path==='/'))return;
    for(const [key,value] of [...q]){
      if(secret.test(key)||/[\u0000-\u001f\\<>]|(?:https?|javascript|file|data):/i.test(value))return;
      if(/^(?:utm_.+|g_ep|entry|authuser|rclk|ved|g_st|g_mp|share_token|src|innersrc|source|client|gclid)$/i.test(key))q.delete(key);
    }
    url.hash='';
    const base={provider:china?'amap':'google',url:url.href};
    if(short||china&&/^(?:surl|s)\./.test(h))return {...base,kind:'short'};
    if(china){
      const parsed=amapInput(q,path);
      if(parsed)return {...base,...parsed};
      return;
    }
    if(/^\/maps\/dir(?:\/|$)/i.test(path)||q.has('destination')||q.has('daddr')){
      return {...base,...(googleTrip(url,path)||{kind:'route',stops:[]})};
    }
    // A selected place may carry a previously viewed POI as a nested
    // search context. Only the selected feature may provide coordinates.
    const selected=googleFeature(path);
    const marker=[...selected.matchAll(/!3d(-?[\d.]+)!4d(-?[\d.]+)(?=!|$)/g)].at(-1);
    const slug=url.pathname.match(/^\/maps\/(?:place|search)\/(?!@|data=)([^/]+)/)?.[1];
    const name=slug?decodeURIComponent(slug.replace(/\+/g,' ')):q.get('query')||q.get('q')||'';
    const id=q.get('query_place_id')||selected.match(/!19s([\w-]+)/)?.[1];
    const search=/^\/maps\/search(?:\/|$)/i.test(path)&&!marker&&!id;
    return {...base,kind:'place',...search&&{search:true},place:{...stop(name,marker&&pin(marker[1],marker[2]),id),...q.get('address')&&{address:label(q.get('address'))}}};
  }catch{return}
}

// Also serialized into the sandboxed map frame. Never forward arbitrary CSS,
// SVG markup, query strings or image hosts supplied by an imported document.
export function mapLineStyle(mode,raw){
  const normalize=value=>{
    if(typeof value!=='string')return;
    if(/^#?[0-9a-f]{6}$/i.test(value))return '#'+value.slice(-6).toLowerCase();
    const rgb=value.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i);
    if(rgb&&rgb.slice(1).every(n=>+n<=255))return '#'+rgb.slice(1).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
  };
  const type=typeof raw?.vehicle==='string'?raw.vehicle.slice(0,35):'';
  const vehicle=mode==='rail'?/地铁|地下鉄|地鐵|metro|subway/i.test(type)?'subway':
    /轻轨|輕軌|電車軌道|路面電車|有轨|tram|light rail/i.test(type)?'tram':'train':
    mode==='bicycling'?'cycling':mode==='motorcycling'?'motorcycle':mode==='transit'&&type==='ferry'?'ferry':['bus','walking','cycling','ferry','driving'].includes(mode)?mode:'transit';
  const fallback={train:'#2366a3',subway:'#147958',tram:'#75489c',bus:'#ae501a',walking:'#596474',
    ferry:'#036f89',driving:'#3f63bc',cycling:'#247553',motorcycle:'#6651ab',transit:'#326d82'};
  const color=normalize(raw?.color);
  const icon=raw?.icon;
  const allowed=typeof icon==='string'&&(/^https:\/\/maps\.gstatic\.com\/mapfiles\/transit\/iw2\/svg\/(?:[\w-]{1,60}\/){0,5}[\w-]{1,80}\.svg$/.test(icon)||
    /^https:\/\/ssr-next\.amap\.com\/static\/amap-pc-ssr\/production\/[a-f0-9]{6,32}\/_next\/static\/media\/ic-(?:subway|walk|bus|train|car|bike|cycling|motor|ferry)(?:-[a-z]{1,10})?\.[a-f0-9]{6,32}\.svg$/.test(icon));
  return {vehicle,color:color||fallback[vehicle],sourceColor:!!color&&raw?.sourceColor!==false,
    ...allowed&&{icon}};
}

// Used by both DOM map renderers after mapLineStyle validation.
export function mapLineSymbol(style,symbols){
  const {vehicle,color,icon}=style;
  const label={train:'列车',subway:'地铁',tram:'有轨电车',bus:'公交',walking:'步行',
    ferry:'轮渡',cycling:'骑行',motorcycle:'摩托车',driving:'驾车',transit:'公共交通'}[vehicle];
  const node=document.createElement('div');
  node.setAttribute('role','img');
  node.setAttribute('aria-label',label);
  node.dataset.vehicle=vehicle;
  Object.assign(node.style,{display:'grid',placeItems:'center',width:'26px',height:'26px',boxSizing:'border-box',
    overflow:'hidden',border:'2px solid '+color,background:'#fff',borderRadius:'50%',boxShadow:'0 1px 6px #1e304a42',pointerEvents:'none'});
  const fallback=()=>{
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=document.createElementNS(svg.namespaceURI,'path');
    const d={walking:'M13 5a1.5 1.5 0 1 0 .1-3 1.5 1.5 0 1 0-.1 3M7 12l3-4 3-1 2 5 4 1M13 7l-2 7 4 3 1 5m-5-8-3 5-3 2',
      driving:'M3 18v-7l3-6h12l3 6v7H3M4 11h16M6 14h2m8 0h2M5 18v2m14-2v2',
      cycling:'M6 20a4 4 0 1 0 0-8 4 4 0 0 0 0 8M18 20a4 4 0 1 0 0-8 4 4 0 0 0 0 8M6 16l4-8 4 8H6m8 0 3-9m1 9-2-12h3M8 8h4'};
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('width','16');svg.setAttribute('height','16');
    path.setAttribute('d',d[vehicle]||symbols[vehicle]||symbols.train);
    path.setAttribute('fill','none');path.setAttribute('stroke','#24303a');path.setAttribute('stroke-width','1.9');
    path.setAttribute('stroke-linejoin','round');path.setAttribute('stroke-linecap','round');
    svg.append(path);node.replaceChildren(svg);
  };
  fallback();
  if(icon){
    const img=document.createElement('img');
    img.alt='';img.width=16;img.height=16;img.referrerPolicy='no-referrer';
    // Leaflet overrides the HTML size attributes on images inside a pane.
    Object.assign(img.style,{width:'16px',height:'16px',maxWidth:'16px',maxHeight:'16px',objectFit:'contain',display:'block'});
    img.onload=()=>node.replaceChildren(img);
    img.src=icon;
  }
  return node;
}
