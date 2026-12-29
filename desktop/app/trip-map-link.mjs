// Shared by the paste handler and the privileged reader. A map viewport
// (/@, ll, center, zoom) is never evidence of a place or a route endpoint.
const google=/^(?:(?:www|maps)\.)?google\.(?:com|co\.jp|co\.uk|com\.hk|com\.tw|com\.sg|com\.au|ca|de|fr|it|es|co\.kr|co\.in|cn)$/i;
const amap=/^(?:(?:www|uri|ditu|m|surl|s)\.)?amap\.com$/i;
const validId=value=>value&&/^[\w-]{1,256}$/.test(value)?value:undefined;
const googleModes=['driving','bicycling','walking','transit'];
const amapModes={car:'driving',driving:'driving',drive:'driving',bus:'transit',subway:'transit',transit:'transit',walk:'walking',walking:'walking',ride:'bicycling',bike:'bicycling',bicycling:'bicycling'};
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
  const name=full.match(/^(.{1,60}?[站駅])\s+(?:日本|Japan|中国|China|[A-Z][a-z]+,)/u)?.[1]||full;
  return {label:name||(position?position.lat+', '+position.lon:''),...name!==full&&{address:full.slice(name.length).trim()},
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
function amapInput(q,path){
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
    return {kind:'route',mode:Object.hasOwn(amapModes,mode)?amapModes[mode]:undefined,stops:[read('from'),...mid,read('to')]};
  }
  const xy=q.get('position')||q.get('location')||(q.get('lon')||q.get('lng')||'')+','+(q.get('lat')||'');
  const point=amapPoint(xy,wgs);
  const id=validId(path.match(/^\/(?:place|detail)\/([\w-]+)/)?.[1]||q.get('poiid')||q.get('id'));
  return {kind:'place',place:{...stop(q.get('name')||q.get('poiname')||q.get('keyword')||q.get('q')||'',point),
    ...point&&!wgs&&{gcj:xy},...id&&{poi:id},...q.get('address')&&{address:label(q.get('address'))}}};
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
    if(china&&!(/^\/(?:marker|navigation|search|detail|place|poi|regeo|dir|route|view|map)(?:\/[\w/-]*)?$/i.test(path)||
      /^(?:surl|s)\./.test(h)&&/^\/[\w/-]+$/.test(path)||path==='/'))return;
    for(const [key,value] of [...q]){
      if(secret.test(key)||/[\u0000-\u001f\\<>]|(?:https?|javascript|file|data):/i.test(value))return;
      if(/^(?:utm_.+|g_ep|entry|authuser|rclk|ved|g_st|g_mp|share_token|src|innersrc|source|client|gclid)$/i.test(key))q.delete(key);
    }
    url.hash='';
    const base={provider:china?'amap':'google',url:url.href};
    if(short||china&&/^(?:surl|s)\./.test(h))return {...base,kind:'short'};
    if(china)return {...base,...amapInput(q,path)};
    if(/^\/maps\/dir(?:\/|$)/i.test(path)||q.has('destination')||q.has('daddr')){
      return {...base,...(googleTrip(url,path)||{kind:'route',stops:[]})};
    }
    const marker=path.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)(?=!|$)/);
    const slug=url.pathname.match(/^\/maps\/(?:place|search)\/(?!@|data=)([^/]+)/)?.[1];
    const name=slug?decodeURIComponent(slug.replace(/\+/g,' ')):q.get('query')||q.get('q')||'';
    const id=q.get('query_place_id')||path.match(/!19s([\w-]+)/)?.[1];
    return {...base,kind:'place',place:{...stop(name,marker&&pin(marker[1],marker[2]),id),...q.get('address')&&{address:label(q.get('address'))}}};
  }catch{return}
}
