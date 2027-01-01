import {mapLineStyle} from './trip-map-link.mjs';
import {travelGlyphs} from './travel-glyphs.mjs';
import travelSymbols from './travel-symbols.json' with {type:'json'};
import {googlePlaceGuide, matchGooglePlace} from './note-place-guide.mjs';

// Only normalized map inputs cross into the isolated Google Maps browser frame.
export function noteMapRequest(input,glyphs=travelSymbols,lineStyle=mapLineStyle) {
  if (!input || !['walking','driving','transit','bicycling'].includes(input.mode)) throw Error('地图交通方式无效。');
  const actualRoute=input.showSequence===true&&(input.actualRoute===true||['day','overview'].includes(input.itinerary?.view));
  const stop = raw => {
    if (!raw || typeof raw.label !== 'string' || !raw.label.trim() || raw.label.length > 500) throw Error('地点名称无效。');
    const result = { label: raw.label.trim() };
    if(actualRoute){
      if(raw.hiddenStop===true)result.hiddenStop=true;
      if(typeof raw.displayLabel==='string'&&raw.displayLabel.trim())result.displayLabel=raw.displayLabel.trim().slice(0,510);
      if(Number.isInteger(raw.displayNumber)&&raw.displayNumber>=1&&raw.displayNumber<=256)result.displayNumber=raw.displayNumber;
    }
    if (Array.isArray(raw.matchNames)) result.matchNames=raw.matchNames.slice(0,3).filter(v=>
      typeof v==='string' && v.trim().length>=2 && v.length<=120 && !/[@\n\r<>]|https?:/i.test(v));
    if (typeof raw.address === 'string') result.address = raw.address.slice(0, 500);
    if (typeof raw.placeId === 'string' && /^[\w-]{1,256}$/.test(raw.placeId)) result.placeId = raw.placeId;
    if (Number.isFinite(raw.lat) && Math.abs(raw.lat) <= 90 && Number.isFinite(raw.lon) && Math.abs(raw.lon) <= 180) {
      result.lat = raw.lat; result.lon = raw.lon;
    }
    if (['place','cafe','station','airport','attraction','restaurant','hotel'].includes(raw.kind)) result.kind=raw.kind;
    if(Number.isInteger(raw.areaZoom)&&raw.areaZoom>=3&&raw.areaZoom<=12)result.areaZoom=raw.areaZoom;
    if(input.atlas===true&&raw.planned===true)result.planned=true;
    if(input.atlas===true&&Number.isInteger(raw.priceTier)&&raw.priceTier>=0&&raw.priceTier<=4)result.priceTier=raw.priceTier;
    if (typeof raw.glyph==='string' && Object.hasOwn(glyphs,raw.glyph)) result.glyph=raw.glyph;
    if (typeof raw.photo?.url==='string' && /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\//.test(raw.photo.url) &&
        typeof raw.photo.source==='string' && raw.photo.source.startsWith('https://commons.wikimedia.org/') && typeof raw.photo.credit==='string') {
      result.photo = {url:raw.photo.url.slice(0,2048),source:raw.photo.source.slice(0,2048),credit:raw.photo.credit.slice(0,240)};
    }
    return result;
  };
  if (input.stops !== undefined && (!Array.isArray(input.stops) || input.stops.length>256)) throw Error('地图地点过多。');
  if (input.legs!==undefined && (!Array.isArray(input.legs) || input.legs.length>256 || !input.stops)) throw Error('地图路段无效。');
  const legs=input.legs?.map(leg=>{
    const valid=i=>Number.isInteger(i) && i>=0 && i<input.stops.length;
    if(!leg || !valid(leg.from) || !valid(leg.to) || leg.from===leg.to || !['walking','driving','transit','bicycling'].includes(leg.mode)) throw Error('地图路段无效。');
    if(leg.departure!==undefined && (typeof leg.departure!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/.test(leg.departure) || !Number.isFinite(Date.parse(leg.departure)))) throw Error('路线出发时间无效。');
    const travel=leg.mode==='transit'?leg.transitMode==='RAIL'?'rail':leg.transitMode==='BUS'?'bus':'transit':leg.mode;
    return {from:leg.from,to:leg.to,mode:leg.mode,...actualRoute&&['flight','ferry'].includes(leg.crossing)&&{crossing:leg.crossing},...leg.style&&{style:lineStyle(travel,leg.style)},...(leg.googleOnly===true && {googleOnly:true}),...(['RAIL','BUS'].includes(leg.transitMode) && {transitMode:leg.transitMode}),...(leg.departure && {departure:leg.departure}),...(typeof leg.label==='string' && leg.label.trim() && {label:leg.label.trim().slice(0,100)})};
  });
  // Accept frames from the earlier boolean protocol at this boundary only.
  const operations = {map: null, directions: 'routeOnly', locate: 'matchLocation', search: 'lookup', guide: 'guide', preview: 'visual'};
  const flags = Object.values(operations).filter(flag => flag && input[flag] === true);
  if (input.purpose !== undefined && (typeof input.purpose !== 'string' || !Object.hasOwn(operations, input.purpose)))
    throw Error('地图请求类型无效。');
  const operation = input.purpose === undefined ? flags[0] : operations[input.purpose];
  if (flags.some(flag => flag !== operation)) throw Error('地图请求包含多个操作。');
  const stops = input.stops?.map(stop);
  const legacySegments = !legs && input.to && stops?.length > 2
    ? stops.slice(1).map((_, i) => ({from:i, to:i + 1, mode:input.mode})) : undefined;
  return {
    from: stop(input.from), ...(input.to && {to:stop(input.to)}), mode:input.mode,
    ...(stops && {stops}), ...((legs || legacySegments) && {legs:legs || legacySegments}),
    ...(input.showSequence===true && !operation && {showSequence:true,...(actualRoute&&{actualRoute:true,
      ...(input.atlas===true&&(input.itinerary?.mapPage===true||input.mapPage===true)&&{mapPage:true})}),...(input.atlas===true&&{atlas:true})}),
    ...(operation==='guide' && input.coverOnly===true && {coverOnly:true}),
    ...(operation==='lookup' && input.mapDetails===true && {mapDetails:true}),
    ...(operation==='lookup' && [1,5,20,50].includes(input.radiusKm) && {radiusKm:input.radiusKm}),
    ...(operation==='lookup' && input.textOnly===true && {textOnly:true}), ...(operation==='routeOnly' && input.googleOnly===true && {googleOnly:true}), ...(operation && {[operation]:true}), ...(input.nativeJourneys === true && !actualRoute && !operation && {nativeJourneys:true}),
  };
}

// Passed to the isolated browser as source. Route pins are keyboard-operable
// buttons above a styled raster map. Other surfaces keep their original map ID.
export function routeOverlay(maps) {
  // A station and a hotel can be a pixel apart on an airport-scale map.
  // Offset only their buttons. Leave the real path and locations intact.
  const visible=new Set();
  let scheduled=false,hostBoxes=[];
  // The zoom, layers and fit controls live inside this frame. The search
  // and selection panels belong to the embedding application. Both sets
  // may move when a responsive card wraps or the map is resized.
  function controlBoxes(){
    const boxes=hostBoxes.slice();
    const controls=typeof document==='undefined'?null:document.getElementById('map-controls');
    for(const control of controls?.querySelectorAll?.('button')||[]){
      const r=control.getBoundingClientRect();
      if(r.width&&r.height)boxes.push([r.left,r.top,r.right,r.bottom]);
    }
    return boxes;
  }
  const obstructed=(boxes,x,y,w,h)=>boxes.some(([a,b,c,d])=>x<c+4&&x+w+4>a&&y<d+4&&y+h+4>b);
  const captionWidth=(label,width)=>Math.min(164,width*.46,Math.ceil(Array.from(label).reduce((n,c)=>n+(c.charCodeAt(0)>255?12.5:7.6),20)));
  // Independent recommendations must stay at their projected point. Only
  // their captions may change sides. Cluster against a real member, never
  // against a centroid out at sea, and promote a newly chosen member.
  function arrangeAtlas(markers,controls){
    const groups=[];
    markers.sort((a,b)=>b.priority-a.priority||a.index-b.index);
    for(const pin of markers){
      const {x,y,width,height}=pin.pixel;
      pin.members=[];
      if(x<-21||y<-21||x>width+21||y>height+21){pin.node.hidden=true;continue;}
      const parent=groups.find(p=>Math.hypot(x-p.pixel.x,y-p.pixel.y)<(pin.wide||p.wide?67:43));
      pin.node.hidden=!!parent;
      if(parent){parent.members.push(pin);continue;}
      pin.members.push(pin);
      groups.push(pin);
    }
    const boxes=groups.map(({pixel:{x,y},wide})=>[x-(wide?36:20),y-20,x+(wide?36:20),y+20]);
    for(const pin of groups){
      const {x,y,width,height}=pin.pixel;
      const {node,members,label}=pin;
      const count=members.length;
      if(pin.atlas==='itinerary'){
        node.title=count>1?members.map(m=>m.label).join('、')+'，点按放大':label;
        if(count>1)node.setAttribute('aria-label',node.title);
        else node.setAttribute('aria-label',pin.description||label);
        continue;
      }
      node.setAttribute('data-count',count>1?String(count):'');
      node.setAttribute('aria-label',count>1?label+'等 '+count+' 个地点，展开查看':label);
      const w=captionWidth(label,width);
      const gap=pin.wide?38:22;
      const right=[x+gap,y-14],left=[x-w-gap,y-14],above=[x-w/2,y-50],below=[x-w/2,y+22];
      const candidates=x<width/2?[right,left,above,below]:[left,right,above,below];
      const position=candidates.find(([l,t])=>l>=4&&t>=4&&l+w<=width-4&&t+28<=height-4&&
        (hostBoxes.length||(!(l<Math.min(width-12,370)&&t<122)&&!(t+28>height-120&&width>380)))&&
        !obstructed(controls,l,t,w,28)&&
        !boxes.some(([a,b,c,d])=>l<c+2&&l+w+2>a&&t<d+2&&t+30>b));
      node.setAttribute('data-caption',position?'on':'off');
      if(!position)continue;
      const [l,t]=position;
      boxes.push([l,t,l+w,t+28]);
      node.style.setProperty('--caption-x',Math.round(l-x)+'px');
      node.style.setProperty('--caption-y',Math.round(t-y)+'px');
      node.style.setProperty('--caption-w',w+'px');
    }
  }
  function arrange(){
    scheduled=false;
    const placed=[];
    const atlas=Array.from(visible).filter(p=>p.atlas&&p.pixel);
    const controls=atlas.length||hostBoxes.length?controlBoxes():[];
    for(const badge of visible){
      if(!badge.pixel||!badge.node.dataset?.vehicle)continue;
      const {x,y}=badge.pixel;
      controls.push([x-14,y-14,x+14,y+14]);
      placed.push({x,y});
    }
    if(atlas.length)arrangeAtlas(atlas,controls);
    for(const pin of visible){
      if(!pin.pixel||pin.atlas||pin.node.dataset?.vehicle)continue;
      const {x,y,width,height}=pin.pixel;
      const step=x<width/2 ? 42 : -42;
      const shift=[0,step,-step,2*step,-2*step,3*step,-3*step,4*step,-4*step].find(dx=>
        (!dx || x+dx>=22 && x+dx<width-22) &&
        placed.every(p=>Math.abs(p.x-x-dx)>=40 || Math.abs(p.y-y)>=40)) ?? 0;
      placed.push({x:x+shift,y});
      let side=x+shift>width*.58?'left':x+shift<width*.42?'right':'center';
      let below=y<Math.min(158,height*.4);
      if(controls.length&&pin.label){
        const w=captionWidth(pin.label,width)+6;
        const order=[side,...['center','left','right'].filter(s=>s!==side)];
        // The route number and its link to the original point stay put.
        // Only flip the selected/hovered caption around the button.
        for(const down of [below,!below]){
          const t=y+(down?22:-52);
          if(t<4||t+30>height-4)continue;
          const clear=order.find(s=>{
            const l=x+shift+(s==='left'?19-w:s==='right'?-19:-w/2);
            return l>=4&&l+w<=width-4&&!obstructed(controls,l,t,w,30);
          });
          if(clear){side=clear;below=down;break;}
        }
      }
      if(pin.offset!==shift){
        pin.offset=shift;
        pin.node.style.transform='translate(-50%,-50%) translateX('+shift+'px)';
        pin.node.style.setProperty('--anchor-x',-shift+'px');
      }
      if(pin.side!==side){pin.side=side;pin.node.setAttribute('data-side',side);}
      if(pin.below!==below){pin.below=below;pin.node.setAttribute('data-below',String(below));}
    }
  }
  function refresh(){
    if(scheduled)return;
    scheduled=true;
    void Promise.resolve().then(arrange);
  }
  return class RouteMarker extends maps.OverlayView {
    static setControlBoxes(boxes){
      if(!Array.isArray(boxes)||boxes.length>12||!boxes.every(r=>Array.isArray(r)&&r.length===4&&
        r.every(n=>Number.isFinite(n)&&Math.abs(n)<100000)&&r[2]>r[0]&&r[3]>r[1]))return;
      hostBoxes=boxes;
      refresh();
    }
    constructor({map,position,content,zIndex,atlas,index,title}){
      super();
      this.atlas=atlas;this.index=index;this.label=title;
      this.description=content.getAttribute?.('aria-label');this.wide=!!content.querySelector?.('.price');
      this.point=position;this.node=content;
      content.style.position='absolute';
      content.style.transform='translate(-50%,-50%)';
      this.zIndex=zIndex;
      this.setMap(map);
    }
    onAdd(){
      this.getPanes().overlayMouseTarget.append(this.node);
      visible.add(this);
      maps.OverlayView.preventMapHitsFrom(this.node);
    }
    draw(){
      const projection=this.getProjection();
      if(!projection)return;
      const point=new maps.LatLng(this.point.lat,this.point.lng);
      const coords=projection.fromLatLngToDivPixel(point);
      if(!coords)return;
      this.node.style.left=Math.round(coords.x)+'px';
      this.node.style.top=Math.round(coords.y)+'px';
      const pixel=projection.fromLatLngToContainerPixel(point);
      if(pixel){
        const {clientWidth:width,clientHeight:height}=this.getMap().getDiv();
        this.pixel={x:pixel.x,y:pixel.y,width,height};
        refresh();
      }
    }
    onRemove(){visible.delete(this);this.node.remove();refresh();}
    set position(next){this.point=next;if(this.getMap())this.draw();}
    set zIndex(z){this.node.style.zIndex=String(z);this.priority=z;if(this.atlas)refresh();}
  };
}

// Serialized with the note frame. Only the scheduled layer on the travel
// note's map tab owns this camera. No transforms on tiles or overlays.
function itineraryCamera(map,area) {
  const fractional=map.get?.('isFractionalZoomEnabled');
  map.setOptions?.({isFractionalZoomEnabled:true});
  let reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false;
  let frame,goal;
  const samples=[];
  function cancel(){
    if(frame!=null)cancelAnimationFrame(frame);
    frame=goal=undefined;
    samples.length=0;
  }
  function focus(zoom,position){
    cancel();
    const start=map.getZoom()??zoom;
    const center=map.getCenter?.();
    if(!map.moveCamera || !window.requestAnimationFrame || map.get?.('isFractionalZoomEnabled')===false){
      if(position)map.setCenter(position);
      map.setZoom(zoom);
      return;
    }
    if(reduced || (start===zoom&&!position)){
      map.moveCamera({zoom,...(position&&{center:position})});
      return;
    }
    const duration=Math.min(480,260+34*Math.abs(zoom-start));
    const begin=performance.now();
    goal=zoom;
    const tick=now=>{
      const t=Math.min(1,Math.max(0,(now-begin)/duration));
      const ease=1-(1-t)**3;
      const next={zoom:t===1?zoom:start+(zoom-start)*ease};
      if(position&&center){
        const lon=(position.lng-center.lng()+540)%360-180;
        next.center=t===1?position:{lat:center.lat()+(position.lat-center.lat())*ease,lng:center.lng()+lon*ease};
      }
      map.moveCamera(next);
      if(t<1)frame=requestAnimationFrame(tick);
      else frame=goal=undefined;
    };
    frame=requestAnimationFrame(tick);
  }
  // Keep the same padding as fitBounds. A user-initiated fit can be much
  // larger than the viewport, where the SDK may otherwise jump instantly.
  function frameBounds(bounds,pad,expand=false){
    const projection=map.getProjection?.();
    if(!projection?.fromPointToLatLng||!pad)return false;
    const sw=projection.fromLatLngToPoint(bounds.getSouthWest());
    const ne=projection.fromLatLngToPoint(bounds.getNorthEast());
    if(!sw||!ne)return false;
    const width=area.clientWidth-pad.left-pad.right,height=area.clientHeight-pad.top-pad.bottom;
    const dx=(ne.x-sw.x+256)%256,dy=sw.y-ne.y;
    if(width<=0||height<=0||!(dx||dy))return false;
    const zoom=Math.max(2,Math.min(17,Math.log2(Math.min(width/dx,height/dy))));
    if(expand&&zoom<=(map.getZoom()??0)+.5)return false;
    const scale=2**zoom;
    const center=projection.fromPointToLatLng(new google.maps.Point(
      sw.x+dx/2+(pad.right-pad.left)/(2*scale),ne.y+dy/2+(pad.bottom-pad.top)/(2*scale)));
    if(!center)return false;
    focus(zoom,{lat:center.lat(),lng:center.lng()});
    return true;
  }
  // Let Maps track the pointer. If it already coasts after release, let it
  // finish. Otherwise ask Maps to ease a short distance at the release speed.
  function point(){
    const center=map.getCenter?.();
    const p=center&&map.getProjection?.()?.fromLatLngToPoint(center);
    return p&&{x:p.x,y:p.y,time:performance.now(),zoom:map.getZoom()};
  }
  function sample(){
    if(reduced||!map.panBy)return;
    const p=point();
    if(!p)return;
    while(samples.length&&p.time-samples[0].time>90)samples.shift();
    samples.push(p);
  }
  const drag=map.addListener('drag',sample);
  const end=map.addListener('dragend',()=>{
    const first=samples[0],last=samples.at(-1);
    samples.length=0;
    if(!last||first.zoom!==last.zoom||last.time-first.time<8||performance.now()-last.time>60)return;
    const scale=2**last.zoom;
    const dx=((last.x-first.x+384)%256-128)*scale,dy=(last.y-first.y)*scale;
    const distance=Math.hypot(dx,dy);
    const factor=Math.min(85/(last.time-first.time),.16*Math.min(area.clientWidth,area.clientHeight)/distance);
    if(!(distance*factor>4))return;
    frame=requestAnimationFrame(()=>{
      frame=undefined;
      const now=point();
      if(!now||now.zoom!==last.zoom||Math.hypot(now.x-last.x,now.y-last.y)*scale>1)return;
      map.panBy(Math.round(dx*factor),Math.round(dy*factor));
    });
  });
  return {
    cancel,focus,frameBounds,sample,
    step(delta){focus(Math.max(2,Math.min(21,(goal??map.getZoom()??11)+delta)))},
    reduce(value){reduced=value;if(reduced)cancel()},
    dispose(){cancel();drag?.remove();end?.remove();map.setOptions?.({isFractionalZoomEnabled:fractional})}
  };
}

export async function runNoteMap(queryJourney, referenceJourney, getPlaceGuide, matchPlace, symbols, overlay, normalize, makeIcons, makeCamera) {
  const icons=makeIcons(symbols);
  const notice = document.getElementById('status');
  const retry = document.getElementById('retry');
  retry.onclick = () => parent.postMessage({retryMap:true},'quandeck://app');
  const token = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  let authFailed = false;
  let sessionReady = false;
  let isVisual=false;
  let timer;
  const deadline = AbortSignal.timeout(25000);
  try {
    const session = await fetch('/session', { signal:deadline, method:'POST', headers:{ Authorization:'Bearer '+token }, cache:'no-store' });
    if (!session.ok) throw Error('地图会话已过期，请重新打开。');
    const {key, noteMap, reference} = await session.json();
    sessionReady = true;
    const {from,to,mode} = noteMap;
    const request = async (url,mask,body) => {
      const timeout=noteMap.coverOnly?(mask==='photoUri'?2200:4200):noteMap.guide?7500:15000;
      const res = await fetch(url, {method:body?'POST':'GET',credentials:'omit',referrerPolicy:'strict-origin',signal:AbortSignal.timeout(timeout),
        headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':mask},body:JSON.stringify(body)});
      if (!res.ok && noteMap.guide) {
        if (res.status === 429) throw Error('Google 地点详情查询额度已用完，请稍后重试。');
        if (res.status === 403) {
          const issue = await res.json().catch(() => ({}));
          const disabled = issue.error?.details?.some(detail => detail.reason === 'SERVICE_DISABLED');
          throw Error(disabled ? '当前地图密钥未启用 Places API (New)。' : 'Google 未授权查询地点详情，请检查地图密钥的网站及 API 限制。');
        }
        if (res.status === 404) throw Error('Google Maps 没有这个地点的详情记录。');
        throw Error('Google 地点详情暂时不可用，请稍后重试。');
      }
      if (!res.ok) throw Error(res.status===403?'Google 拒绝查询，请检查所需 API、网站限制及配额。':'Google 地图查询失败（'+res.status+'）。');
      return res.json();
    };
    if (noteMap.guide) {
      try {
        const checkCover = url => loadedImage(url,2500).then(img=>img.naturalWidth>=150&&img.naturalHeight>=96,()=>false);
        const guide = await getPlaceGuide(from, request, matchPlace, noteMap.coverOnly, checkCover);
        parent.postMessage(guide ? {guide} : {guideError:'Google Maps 暂未匹配到这个地点。'}, 'quandeck://app');
      } catch (error) {
        parent.postMessage({guideError:error.name === 'TimeoutError' ? 'Google 地点详情查询超时。' : error.message}, 'quandeck://app');
      }
      return;
    }
    if (noteMap.routeOnly) {
      let journey;
      try { journey=await queryJourney(noteMap,request); }
      catch (error) {journey={routes:[],issue:error.message};}
      if (!journey.routes.length && reference) journey=await referenceJourney(noteMap,reference,queryJourney,request);
      parent.postMessage({journey},'quandeck://app');return;
    }
    if (noteMap.matchLocation) {
      try {
        const fields='id,displayName,formattedAddress,addressComponents,location';
        const base='https://places.googleapis.com/v1/places';
        const cityQuery=from.address?.toLowerCase().includes(from.label.toLowerCase()) ? from.address : [from.label,from.address].filter(Boolean).join(' ');
        const languageCode=/\p{Script=Han}/u.test(from.label)?'zh-CN':'en';
        const match=from.placeId ? await request(base+'/'+encodeURIComponent(from.placeId),fields) :
          matchPlace(from,(await request(base+':searchText',fields.split(',').map(f=>'places.'+f).join(','),{
            textQuery:cityQuery,languageCode,pageSize:4
          })).places??[]);
        const point=match?.location;
        parent.postMessage({matchedLocation:point ? {lat:point.latitude,lon:point.longitude,placeId:match.id,address:match.formattedAddress,label:match.displayName?.text,region:match.addressComponents?.find(part=>part.types?.includes('country'))?.shortText} : null},'quandeck://app');
      } catch {parent.postMessage({error:'暂时无法匹配地点'},'quandeck://app');}
      return;
    }
    if (noteMap.lookup) {
      try {
        const fields='places.id,places.location,places.displayName,places.formattedAddress,places.primaryType'+(noteMap.mapDetails?',places.priceLevel,places.rating,places.userRatingCount':'')+(noteMap.textOnly?'':',places.photos');
        const bias=noteMap.radiusKm&&Number.isFinite(from.lat)&&Number.isFinite(from.lon)
          ? {circle:{center:{latitude:from.lat,longitude:from.lon},radius:noteMap.radiusKm*1000}}:undefined;
        const data=await request('https://places.googleapis.com/v1/places:searchText',fields,{textQuery:from.label,languageCode:'zh-CN',
          pageSize:bias?12:5,...bias&&{locationBias:bias}});
        const places=(data.places || []).filter(p=>p.id && p.displayName?.text && p.location);
        const matches=places.map(p=>{
          const url=new URL('https://www.google.com/maps/search/');
          url.search=new URLSearchParams({api:'1',query:p.displayName.text,query_place_id:p.id}).toString();
          const priceTier=['FREE','INEXPENSIVE','MODERATE','EXPENSIVE','VERY_EXPENSIVE'].indexOf(p.priceLevel?.replace(/^PRICE_LEVEL_/,''));
          return {label:p.displayName.text,placeId:p.id,address:p.formattedAddress,lat:p.location.latitude,lon:p.location.longitude,url:url.href,
            ...noteMap.mapDetails&&priceTier>=0&&{priceTier},
            ...noteMap.mapDetails&&Number.isFinite(p.rating)&&{rating:p.rating,reviewCount:p.userRatingCount},
            ...(/^[a-z][a-z_]{1,63}$/.test(p.primaryType||'')&&{kind:p.primaryType})};
        });
        if(noteMap.textOnly){parent.postMessage({results:matches},'quandeck://app');return;}
        if(places.some(p=>p.photos?.length))parent.postMessage({matches},'quandeck://app');
        await Promise.all(matches.map(async (place,i)=>{
          const photo=places[i].photos?.[0];
          const url=await photoUrl(photo,128).catch(()=>undefined);
          if(!url)return place;
          const credit=photo.authorAttributions?.map(author=>author.displayName).filter(Boolean).join('、') || 'Google Maps';
          const source=photo.googleMapsUri?.startsWith('https://') ? photo.googleMapsUri : place.url;
          matches[i]={...place,thumbnail:{url,credit,source}};
          // First completed image can paint without waiting for slower rows.
          parent.postMessage({matches},'quandeck://app');
        }));
        parent.postMessage({results:matches},'quandeck://app');
      } catch(error) { parent.postMessage({error:error.message},'quandeck://app'); }
      return;
    }
    function photoName(photo) {
      return /^places\/[\w-]+\/photos\/[\w-]+$/.test(photo?.name) ? photo.name : undefined;
    }
    async function photoUrl(photo,maxWidth=720) {
      const name=photoName(photo);
      if(!name)return;
      const {photoUri}=await request('https://places.googleapis.com/v1/'+name+'/media?maxWidthPx='+maxWidth+'&skipHttpRedirect=true','photoUri');
      if(/^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(photoUri || ''))return photoUri;
    }
    function addressQuery(place) {
      const address=place.address?.trim();
      return address && !address.toLowerCase().includes(place.label.toLowerCase())
        ? place.label+' '+address : address || place.label;
    }
    let geocoder;
    async function geocode(place) {
      // Text Search and Geocoding have separate API permissions. Only accept a
      // full address or venue match, never a city centroid for a missing sight.
      try {
        geocoder ??= google.maps.importLibrary('geocoding').then(({Geocoder})=>new Geocoder());
        const request=place.placeId ? {placeId:place.placeId} : {address:addressQuery(place)};
        const service=await geocoder;
        let results;
        try {({results}=await service.geocode(request));} catch {results=[];}
        const venue=row=>!row.partial_match && (place.placeId ? row.place_id===place.placeId :
          row.types?.some(t=>['point_of_interest','establishment','premise','subpremise','street_address',
            ...(place.kind==='hotel'?['lodging']:['tourist_attraction','park','natural_feature'])].includes(t)));
        let matches=results.filter(venue);
        // A unique building fix for a separately supplied address can recover
        // when a query with the property name resolves to just the town.
        if(!matches.length && place.kind==='hotel' && !place.placeId && /\d/.test(place.address||'') && request.address!==place.address){
          const postal=await service.geocode({address:place.address});
          matches=postal.results.filter(row=>venue(row) && row.geometry?.location_type==='ROOFTOP' &&
            row.types.some(type=>['premise','subpremise','street_address'].includes(type)));
        }
        const match=matches.length===1 ? matches[0] : undefined;
        const p=match?.geometry?.location;
        if(p && Number.isFinite(p.lat()) && Number.isFinite(p.lng()))
          return {position:{lat:p.lat(),lng:p.lng()},markerId:match.place_id};
      } catch { /* The independent place guide can still locate this stop. */ }
    }
    async function findPlace(place) {
      const known=Number.isFinite(place.lat) ? {lat:place.lat,lng:place.lon} : undefined;
      const fields='id,displayName,location,formattedAddress'+(noteMap.showSequence?'':',photos');
      const languageCode=/\p{Script=Thai}/u.test(place.label)?'th':/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(place.label)?'ja':
        /[\p{Script=Han}]/u.test(place.label)?'zh-CN':'en';
      let candidates;
      try {
        if(place.placeId){
          candidates=[await request('https://places.googleapis.com/v1/places/'+encodeURIComponent(place.placeId)+'?languageCode='+languageCode,fields)];
        } else {
          const textQuery=addressQuery(place);
          const match=await request('https://places.googleapis.com/v1/places:searchText',
            fields.split(',').map(field=>'places.'+field).join(','),
            {textQuery,languageCode,pageSize:3});
          candidates=match.places ?? [];
        }
      } catch {candidates=[];}
      const trusted=place.placeId ? candidates[0] : matchPlace(place,candidates);
      const match=trusted ?? (place.kind==='hotel'||place.matchNames?undefined:candidates[0]);
      const location=match?.location;
      const providerPosition=Number.isFinite(location?.latitude) && Number.isFinite(location?.longitude)
        ? {lat:location.latitude,lng:location.longitude}:undefined;
      const exactId=place.placeId && match?.id===place.placeId;
      const position=exactId && providerPosition || known || providerPosition;
      // A provider ID identifies the plotted point only when its location supplied
      // that point, or the match also agrees with the saved coordinates.
      if(position)return {position,markerId:(known ? trusted : match)?.id,photos:trusted?.photos?.filter(photoName)};
      if(!noteMap.visual&&!place.matchNames)return geocode(place);
    }
    function photoCredits(photo,container) {
      for(const credit of photo?.authorAttributions ?? []) {
        if(!credit.displayName)continue;
        const raw=credit.uri?.startsWith('//')?'https:'+credit.uri:credit.uri;
        const entry=document.createElement(/^https:\/\//.test(raw || '')?'a':'span');
        entry.textContent=credit.displayName;
        if(entry.tagName==='A'){
          entry.href=raw;
          entry.onclick=e=>{e.preventDefault();parent.postMessage({creditUrl:raw},'quandeck://app');};
        }
        container.append(entry);
      }
    }
    function loadedImage(url,wait=8000) {
      return new Promise((resolve,reject)=>{
        const img=document.createElement('img');
        img.alt='';img.referrerPolicy='no-referrer';
        const timeout=window.setTimeout(()=>{img.removeAttribute('src');reject(Error('地点照片加载超时'))},wait);
        img.onload=()=>{window.clearTimeout(timeout);resolve(img);};
        img.onerror=()=>{window.clearTimeout(timeout);reject(Error('地点照片不可用'));};
        img.src=url;
      });
    }
    async function firstPlaceImage(photos) {
      for(const photo of photos ?? []){
        try {
          const url=await photoUrl(photo);
          if(url)return {img:await loadedImage(url),photo};
        } catch { /* An expired reference should not hide the next image. */ }
      }
    }
    const visual=noteMap.visual;
    isVisual=visual;
    let visualPoint;
    if(visual) {
      const located=await findPlace(from);
      visualPoint=located?.position;
      try {
        const picture=await firstPlaceImage(located?.photos);
        if(picture){
          const {img,photo}=picture;
          document.body.classList.add('place-visual');
          document.getElementById('map').append(img);
          const credits=document.createElement('div');credits.className='visual-credit';
          const google=document.createElement('span');google.textContent='Google Maps';credits.append(google);
          photoCredits(photo,credits);
          document.body.append(credits);
          notice.hidden=true;parent.postMessage({visualReady:'photo'},'quandeck://app');return;
        }
      } catch { /* Keep the location and try a map image. */ }
      if(!visualPoint){parent.postMessage({visualFailed:true},'quandeck://app');return;}
      document.body.classList.add('place-visual');
    }
    // The SDK's auth callback has no error parameter; preserve the specific
    // daily demo-key diagnostic when Google provides it through its console.
    for (const level of ['info','log','warn','error']) {
      const output=console[level].bind(console);
      console[level]=(...args)=>{
        output(...args);
        if(args.some(s=>typeof s==='string' && /Maps Demo Key limit reached:.*daily quota for Maps JavaScript 2D/i.test(s))){
          parent.postMessage({mapFailed:'quota'},'quandeck://app');
        }
      };
    }
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error('Google 地图加载超时，请检查网络后重试。')), 20000);
      window.readyMap = resolve;
      window.gm_authFailure = () => {
        authFailed = true;
        retry.hidden = false;
        notice.hidden = false;
        notice.textContent = 'Google 未授权显示内嵌地图。';
        parent.postMessage({mapFailed:'authorization'},'quandeck://app');
        reject(Error(notice.textContent));
      };
      const js = document.createElement('script');
      js.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({key,loading:'async',v:'weekly',callback:'readyMap',language:'zh-CN'});
      js.referrerPolicy = 'strict-origin';
      js.onerror = () => reject(Error('无法连接 Google 地图。'));
      document.head.append(js);
    });
    clearTimeout(timer);
    const expired = new Promise((_,reject) => {
      if (deadline.aborted) reject(deadline.reason);
      else deadline.addEventListener('abort', () => reject(deadline.reason), {once:true});
    });
    const [{Map:GoogleMap},{AdvancedMarkerElement}] = await Promise.race([
      Promise.all([google.maps.importLibrary('maps'), google.maps.importLibrary('marker')]),
      expired,
    ]);
    if (authFailed) return;
    function preview(container,position) {
      const smallMap=new GoogleMap(container,{center:position,zoom:16,mapId:'DEMO_MAP_ID',disableDefaultUI:true,
        clickableIcons:false,keyboardShortcuts:false,gestureHandling:'none'});
      new AdvancedMarkerElement({map:smallMap,position});
      return smallMap;
    }
    if(visual) {
      notice.hidden=true;
      const tileMap=preview(document.getElementById('map'),visualPoint);
      let ready=false;
      function reveal(){
        if(ready)return;
        ready=true;
        parent.postMessage({visualReady:'map'},'quandeck://app');
      }
      google.maps.event.addListenerOnce(tileMap,'tilesloaded',reveal);
      google.maps.event.addListenerOnce(tileMap,'idle',reveal);
      return;
    }
    const quiet=noteMap.showSequence && typeof google.maps.OverlayView==='function';
    const Marker=quiet ? overlay(google.maps) : AdvancedMarkerElement;
    // OverlayView.setMap writes its own map property. A setter on the
    // subclass would call setMap again on every attach and removal.
    function detachMarker(marker){
      if(quiet)marker.setMap(null);
      else marker.map=null;
    }
    const appearance=quiet ? {clickableIcons:false,gestureHandling:'cooperative',
      styles:[
        {featureType:'poi',stylers:[{visibility:'off'}]},
        {featureType:'transit',stylers:[{visibility:'off'}]},
        {featureType:'road',elementType:'labels.icon',stylers:[{visibility:'off'}]},
        {featureType:'road',elementType:'geometry',stylers:[{saturation:-82},{lightness:34}]},
        {featureType:'landscape',elementType:'geometry',stylers:[{color:'#f3f3ef'}]},
        {featureType:'water',elementType:'geometry',stylers:[{color:'#c7e4ed'}]},
        {elementType:'labels.text.fill',stylers:[{color:'#737a7a'}]},
      ]} : {mapId:'DEMO_MAP_ID'};
    if(noteMap.showSequence)document.body.classList.add('route-focus');
    if(quiet&&noteMap.atlas){
      document.body.classList.add('atlas');
      appearance.clickableIcons=true;
      appearance.gestureHandling='greedy';
      appearance.styles=[
        {featureType:'landscape',elementType:'geometry',stylers:[{color:'#f6f6f3'}]},
        {featureType:'landscape.natural.landcover',elementType:'geometry',stylers:[{color:'#d9efda'}]},
        {featureType:'poi.park',elementType:'geometry',stylers:[{color:'#c4ebce'}]},
        {featureType:'poi.business',stylers:[{saturation:-46},{lightness:12}]},
        {featureType:'road',elementType:'geometry',stylers:[{saturation:-70},{lightness:26}]},
        {featureType:'water',elementType:'geometry',stylers:[{color:'#a6d9f4'}]},
        {elementType:'labels.text.fill',stylers:[{color:'#58656e'}]},
      ];
    }
    const map = new GoogleMap(document.getElementById('map'), {center:Number.isFinite(from.lat)?{lat:from.lat,lng:from.lon}:{lat:0,lng:0},zoom:Number.isFinite(from.lat)?11:2,...appearance,mapTypeControl:false,streetViewControl:false,fullscreenControl:false,scaleControl:true,zoomControl:false,cameraControl:false});

    const controls=document.getElementById('map-controls');
    if(controls){
      controls.hidden=false;
      let layer=0;
      const types=noteMap.atlas?['roadmap','terrain','hybrid']:['roadmap','terrain'];
      document.getElementById('map-layers').onclick=event=>{
        layer=(layer+1)%types.length;
        map.setMapTypeId(types[layer]);
        event.currentTarget.setAttribute('aria-pressed',String(layer!==0));
        event.currentTarget.querySelector('span').textContent=layer===0?'图层':layer===1?'地形':'卫星';
        event.currentTarget.title='切换到'+['标准地图','地形图','卫星图'][(layer+1)%types.length];
      };
    }
    // Both panes reuse their own base map within this note. Drawings, delayed
    // Places results and stop selections belong to one route revision only.
    const reuse=quiet && !noteMap.nativeJourneys;
    let handleLayer,retire,tokenForLayer;
    addEventListener('message',event=>{
      if(event.origin!=='quandeck://app' || event.source!==parent)return;
      const {replaceRoute,routeToken}=event.data??{};
      if(reuse && replaceRoute){
        if(typeof routeToken!=='string'||!/^[a-z0-9-]{1,80}$/i.test(routeToken)||routeToken===tokenForLayer)return;
        let next;
        try {next=normalize(replaceRoute,symbols);}catch{return;}
        // An explicit empty leg list is a collection of independent pins
        // (e.g. a batch of ideas or all days), never a request for directions.
        const pinsOnly=next.legs?.length===0 && !next.to;
        if(!!next.atlas!==!!noteMap.atlas || !next.showSequence || next.nativeJourneys || !next.stops?.length || (!next.legs?.length && !pinsOnly))return;
        retire();
        tokenForLayer=routeToken;
        void paint(next,routeToken).catch(()=>{
          if(tokenForLayer===routeToken)parent.postMessage({mapFailed:'unavailable',routeToken},'quandeck://app');
        });
        return;
      }
      if(routeToken===tokenForLayer)handleLayer?.(event);
    });
    await paint(noteMap);
    async function paint(noteMap,routeToken){
      const {from,to,mode}=noteMap;
      const stops=noteMap.stops?.length ? noteMap.stops : to ? [from,to] : [from];
      const legs=noteMap.legs ?? (to?[{from:0,to:1,mode}]:[]);
      let disposed=false;
      const emit=payload=>{
        if(!disposed)parent.postMessage({...payload,...(routeToken && {routeToken})},'quandeck://app');
      };
      const paths=[],lineSymbols=[];
      const marks=new Map(),pinsById=new Map(),pinsByLocation=new Map(),routePositions=[],credits=new Map();
      const drawn=new Set(), retried=new Set();
      let journeyReplies;

      const compact=noteMap.mapPage===true;
      const area=document.getElementById('map');
      const camera=compact?makeCamera(map,area):null;
      if(controls){
        document.getElementById('map-plus').onclick=()=>camera?camera.step(1):map.setZoom(Math.min(21,(map.getZoom()??11)+1));
        document.getElementById('map-minus').onclick=()=>camera?camera.step(-1):map.setZoom(Math.max(2,(map.getZoom()??11)-1));
      }
      const atlasPins=quiet&&!compact&&noteMap.atlas&&!legs.length;
      // The travel note already owns a list of stops and location editing.
      // Other surfaces still show their own provider and segment warnings.
      let pendingStops=new Set();
      const stays=!noteMap.atlas && noteMap.showSequence && !legs.length && stops.every(stop=>stop.kind==='hotel');
      let selected=stays?-1:0, manual=false,received=false,located=false,fit=false,fittedCount=0,drawnLegs=0;
      const info=document.getElementById('credits');
      function credit(name,url) {
        if(!name || credits.has(name))return;
        const link=document.createElement('a');link.textContent=name;link.href=url;link.title=name;
        link.onclick=e=>{e.preventDefault();emit({creditUrl:url});};
        document.getElementById('sources').append(link);credits.set(name,url);info.hidden=false;
      }
      // Mark the sequence while the routing service is pending or has no
      // geometry. A dotted connector is never published as provider geometry.
      const connectors=new Map();
      // A station POI and its public pedestrian access can be tens of
      // metres apart. Show this gap without extending the provider path.
      const accessPoints=new Map(),gaps=new Map();
      function drawAccessLinks(){
        if(noteMap.actualRoute)return;
        for(const [id,{index,access}] of accessPoints){
          const point=marks.get(index)?.position,old=gaps.get(id);
          if(point && old && old.point.lat===point.lat && old.point.lng===point.lng)continue;
          if(old){old.line.setMap(null);gaps.delete(id);}
          if(!point)continue;
          const metres=111195*Math.hypot(point.lat-access.lat,(point.lng-access.lng)*Math.cos(access.lat*Math.PI/180));
          if(metres<8 || metres>250)continue;
          const line=new google.maps.Polyline({map,path:[point,access],strokeOpacity:0,clickable:false,zIndex:1,
            icons:[{icon:{path:google.maps.SymbolPath?.CIRCLE ?? 'M 0,-1 0,1',strokeColor:'#fff',strokeWeight:1,
              strokeOpacity:1,fillOpacity:1,fillColor:'#586772',scale:2.5},offset:'0',repeat:'8px'}]});
          gaps.set(id,{point,line});
        }
      }
      function drawConnections(){
        if(!noteMap.showSequence || noteMap.nativeJourneys)return;
        for(const [index,leg] of legs.entries()){
          if(noteMap.actualRoute&&leg.crossing!=='flight')continue;
          const position=i=>marks.get(i)?.position??(noteMap.actualRoute&&Number.isFinite(stops[i].lat)&&Number.isFinite(stops[i].lon)
            ?{lat:stops[i].lat,lng:stops[i].lon}:undefined);
          const first=position(leg.from),last=position(leg.to);
          const previous=connectors.get(index);
          if(previous && !drawn.has(index) && previous.first.lat===first?.lat && previous.first.lng===first?.lng &&
            previous.last.lat===last?.lat && previous.last.lng===last?.lng)continue;
          if(previous){previous.line.setMap(null);connectors.delete(index);}
          if(!first || !last || drawn.has(index) || first.lat===last.lat && first.lng===last.lng)continue;
          const line=new google.maps.Polyline({map,path:[first,last],geodesic:leg.crossing==='flight',strokeOpacity:0,clickable:false,zIndex:1,
            icons:[{icon:{path:google.maps.SymbolPath?.CIRCLE ?? 'M 0,-1 0,1',strokeColor:'#fff',strokeWeight:1,
              strokeOpacity:1,fillOpacity:1,fillColor:'#306454',scale:2.8},offset:'0',repeat:'10px'}]});
          connectors.set(index,{first,last,line});
        }
      }
      function updatePendingLayers() {
        drawConnections();
        drawAccessLinks();
        const pending=document.getElementById('pending-layers');
        const missing=located ? stops.flatMap((stop,i)=>stop.hiddenStop||marks.has(i)||pendingStops.has(i)?[]:[stop.displayLabel||stop.label]) : [];
        const segments=received ? legs.flatMap((leg,i)=>drawn.has(i)||noteMap.actualRoute&&(connectors.has(i)||journeyReplies?.[i]?.pending)?[]:[stops[leg.from].label+' → '+stops[leg.to].label]) : [];
        if(compact){pending.hidden=true;return segments}
        const roadCount=journeyReplies?.filter(item=>item?.roadReference).length??0;
        const looking=noteMap.actualRoute&&journeyReplies?.some(r=>r.pending);
        pending.hidden=!looking&&!missing.length && !segments.length && !connectors.size && !roadCount && !gaps.size;
        if(pending.hidden)return;
        const unavailable=segments.length-(noteMap.actualRoute?0:connectors.size);
        const counts=[roadCount && '橙线为道路参考',gaps.size && '灰点线为接驳示意',missing.length && missing.length+' 处地点待定位',
          unavailable>0 && unavailable+' 段路线暂无路径',
          looking && '正在查路线',noteMap.actualRoute&&connectors.size&&'点线为航班示意',
          !noteMap.actualRoute&&connectors.size && (received && !journeyReplies?.some(entry=>entry.pending)?connectors.size+' 段仅示意':'正在查路线')+' · 点线非导航'].filter(Boolean);
        document.getElementById('pending-count').textContent=stays && located && selected>=0 && !marks.has(selected)
          ? stops[selected].label+' · 位置待定位' : counts.join(' · ');
        document.getElementById('pending-names').textContent=[...(roadCount?['Google 没有返回公交路径。橙线显示两站间的驾车路线，巴士实际走向可能不同。']:[]),...missing,...segments,
          ...(gaps.size?['灰点线连接地点标记与步行路线端点，仅示意两者的间隔。站内通道、出入口请以现场标识为准。']:[]),
          ...(!noteMap.actualRoute&&connectors.size?['点线仅连接站点。查到的行驶路线为实线，步行为短虚线。']:[])].join('\n');
      }
      function areaScale(index){
        const zoom=stops[index]?.areaZoom;
        return zoom&&zoom<=7&&Math.min(area.clientHeight,area.clientWidth)<380?Math.max(2,zoom-1):zoom;
      }
      function atlasPadding(){
        return noteMap.atlas&&area.clientHeight>320 ? {
          top:Math.min(196,Math.round(area.clientHeight*.29)),bottom:Math.min(legs.length?195:152,Math.round(area.clientHeight*(legs.length ? .31 : .26))),
          left:Math.min(72,Math.round(area.clientWidth*.15)),right:Math.min(88,Math.round(area.clientWidth*.19))}:null;
      }
      // Zoom to the whole local journey first, even when a flight compresses
      // several separate groups of stops. Never remove any paths or stops.
      function expandGround(members){
        if(!camera||!legs.some(l=>l.crossing==='flight'))return false;
        const airOnly=new Set(legs.flatMap(l=>l.crossing==='flight'?[l.from,l.to]:[]));
        for(const leg of legs)if(leg.crossing!=='flight'){airOnly.delete(leg.from);airOnly.delete(leg.to)}
        const land=new Set([...marks].flatMap(([i,slot])=>airOnly.has(i)?[]:[slot]));
        if(land.size<2||land.size===new Set(marks.values()).size||members.some(m=>!land.has(marks.get(m.index))))return false;
        const bounds=new google.maps.LatLngBounds();
        land.forEach(slot=>bounds.extend(slot.position));
        routePositions.forEach(p=>bounds.extend(p));
        return camera.frameBounds(bounds,atlasPadding(),true);
      }
      function report(onPositioned,animate=false) {
        const missingLegs=updatePendingLayers();
        if(!located && !marks.size && !drawnLegs)return;
        // A route can share this view with attractions outside its path.
        const visibleMarks=new Set(marks.values());
        const points=[...routePositions,...Array.from(visibleMarks,slot=>slot.position)];
        const waiting=noteMap.nativeJourneys && legs.length && !received;
        area.setAttribute('aria-description',visibleMarks.size+' 个地点，已绘制 '+drawnLegs+' 段路线'+
          (missingLegs?.length?'。缺少完整轨迹的区间有'+missingLegs.join('、'):''));
        if(!manual && (!fit || fittedCount<marks.size) && points.length && (!waiting || marks.size===stops.length)){
          fit=true;fittedCount=marks.size;
          if(onPositioned){
            const finish=google.maps.event.addListenerOnce(map,'idle',()=>{
              clearTimeout(timeout);notice.hidden=true;onPositioned(true);
            });
            const timeout=setTimeout(()=>{finish.remove();onPositioned(false);},8000);
          }
          if(points.every(p=>p.lat===points[0].lat && p.lng===points[0].lng)){
            if(animate&&camera)camera.focus(areaScale(0)??15,points[0]);
            else {map.setCenter(points[0]);map.setZoom(areaScale(0)??15)}
          } else {
            const bounds=new google.maps.LatLngBounds();
            points.forEach(p=>bounds.extend(p));
            // Leave a little street context around very short walks. The
            // user can still zoom in to inspect the building manually.
            if(quiet && area.clientWidth>102 && legs.some(leg=>leg.mode==='walking')){
              const center=bounds.getCenter();
              const span=(area.clientWidth-102)*180/(256*2**18.5);
              bounds.extend({lat:center.lat(),lng:center.lng()-span});
              bounds.extend({lat:center.lat(),lng:center.lng()+span});
            }
            const pad=atlasPadding();
            if(animate&&camera?.frameBounds(bounds,pad)){notice.hidden=true;return}
            map.fitBounds(bounds,pad ?? (stays ? {top:56,left:48,bottom:58,right:54}:quiet ? {top:area.clientHeight>=410?132:40,left:48,bottom:72,right:54}:{top:35,left:30,bottom:38,right:Math.min(145,Math.round(area.clientWidth*.3))}));
          }
        } else if(onPositioned) onPositioned(false);
        if(!onPositioned && !(noteMap.nativeJourneys && drawnLegs))notice.hidden=true;
      }
      let cameraStop,centeredPosition;
      function userMovedMap(){manual=true;cameraStop=undefined;}
      function interrupt(){camera?.cancel();userMovedMap()}
      const fitButton=document.getElementById('map-fit');
      if(fitButton&&noteMap.atlas)fitButton.onclick=()=>{camera?.cancel();manual=false;cameraStop=undefined;fit=false;report(undefined,true);};
      function centerRequestedStop(){
        const position=marks.get(cameraStop)?.position;
        if(!position || (centeredPosition?.lat===position.lat && centeredPosition?.lng===position.lng))return;
        centeredPosition=position;
        const zoom=areaScale(cameraStop);
        if(camera)camera.focus(zoom??Math.max(15,map.getZoom()??0),position);
        else {
          map.setCenter(position);
          if(zoom!=null || (map.getZoom() ?? 0)<15)map.setZoom(zoom??15);
        }
      }
      const drag=map.addListener('dragstart',()=>{interrupt();camera?.sample()});
      // The split pane can resize after the initial idle event. Refit only
      // an untouched overview, never a traveller's manually adjusted camera.
      let viewWidth=area.clientWidth,viewHeight=area.clientHeight;
      const observer=noteMap.atlas&&typeof ResizeObserver!=='undefined'?new ResizeObserver(()=>{
        if(disposed||!area.clientWidth||!area.clientHeight)return;
        if(viewWidth===area.clientWidth&&viewHeight===area.clientHeight)return;
        viewWidth=area.clientWidth;viewHeight=area.clientHeight;
        if(!manual){fit=false;report()}
      }):null;
      observer?.observe(area);
      const zoomButtons=noteMap.atlas?['map-plus','map-minus'].map(id=>document.getElementById(id)):[];
      for(const btn of zoomButtons)btn?.addEventListener('click',userMovedMap);
      area.addEventListener('pointerdown',interrupt);
      area.addEventListener('wheel',interrupt,{passive:true});
      function select(index){
        selected=index;
        const active=marks.get(index);
        for(const mark of new Set(marks.values())){
          mark.node.setAttribute('aria-pressed',String(mark===active));
          mark.marker.zIndex=mark===active?1000:1;
        }
      }
      retire=()=>{
        disposed=true;
        camera?.dispose();
        observer?.disconnect();
        for(const btn of zoomButtons)btn?.removeEventListener('click',userMovedMap);
        drag?.remove();
        area.removeEventListener('wheel',interrupt);
        area.removeEventListener('pointerdown',interrupt);
        for(const pin of new Set(marks.values()))detachMarker(pin.marker);
        for(const path of paths)path.setMap(null);
        for(const badge of lineSymbols)detachMarker(badge);
        for(const {line} of connectors.values())line.setMap(null);
        for(const {line} of gaps.values())line.setMap(null);
        info.hidden=true;
        document.getElementById('sources').replaceChildren();
        document.getElementById('pending-layers').open=false;
      };
      handleLayer=event=>{
        if(event.origin!=='quandeck://app' || event.source!==parent)return;
        if(typeof event.data?.reduceMotion==='boolean')camera?.reduce(event.data.reduceMotion);
        if(quiet&&noteMap.atlas&&event.data?.controlBoxes){
          Marker.setControlBoxes(event.data.controlBoxes);
          if(Array.isArray(event.data.pendingStops)){
            pendingStops=new Set(event.data.pendingStops.filter(i=>Number.isInteger(i)&&i>=0&&i<stops.length));
            if(located)updatePendingLayers();
          }
          return;
        }
        if(Number.isInteger(event.data?.focusStop)){
          const i=event.data.focusStop;
          if(i<0 || i>=stops.length)return;
          select(stays && event.data.camera==='overview' ? -1 : i);
          if(stays)updatePendingLayers();
          if(event.data.camera==='stop'){
            manual=true;cameraStop=i;centeredPosition=undefined;centerRequestedStop();
          } else if(event.data.camera==='overview'){
            camera?.cancel();manual=false;cameraStop=undefined;fit=false;report();
          }
          return;
        }
        if(Number.isInteger(event.data?.guideStop)){
          const {guideStop:i,lat,lon}=event.data;
          if(i<0 || i>=stops.length)return;
          if(Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180)pin(i,{lat,lng:lon},2);
          report();retryLocatedLegs();return;
        }
        if(!noteMap.nativeJourneys) drawJourneys(event.data?.journeys);
      };
      // Publish the resolved positions independently of photo loading. The host
      // strips non-geometric provider data before saving this note's preview.
      function publishDrawing() {
        const pins=stops.map((_,i)=>{
          const point=marks.get(i)?.position;
          return point ? [point.lng,point.lat] : null;
        });
        emit({drawing:{pins,journeys:journeyReplies}});
      }
      function drawJourneys(journeys,refined=false) {
        if(!Array.isArray(journeys) || journeys.length!==legs.length)return;
        // A provider may complete one leg before another. A late success can
        // fill a missing segment, but must never erase or repaint a drawn leg.
        if(received && !refined && !journeys.some((entry,i)=>!drawn.has(i) && (entry?.routes?.length || journeyReplies?.[i]?.pending && !entry?.pending)))return;
        received=true;
        journeyReplies=journeys.map((entry,i)=>drawn.has(i)?journeyReplies[i]:entry);
        journeyReplies.forEach((journey,i)=>{
          if(drawn.has(i)||noteMap.actualRoute&&(journey.roadReference||legs[i].crossing==='flight'))return;
          const route=journey.routes?.find(r=>r.routeLabels?.includes('DEFAULT_ROUTE')) ?? journey.routes?.[0];
          const pieces=route?.polyline?.geoJsonLinestring?.coordinates?.length>=2 ? [{coords:route.polyline.geoJsonLinestring?.coordinates,walking:legs[i].mode==='walking'}]
            : (route?.legs || []).flatMap(leg=>(leg.steps || []).flatMap(step=>(step.geometryPaths || [step.polyline?.geoJsonLinestring?.coordinates])
              .map(coords=>({coords,walking:step.travelMode==='WALK'}))));
          let firstPoint,lastPoint,labelAt;
          for(const piece of pieces){
            const coords=piece.coords;
            if(!Array.isArray(coords) || coords.length<(noteMap.actualRoute?3:2) || !coords.every(pair=>Array.isArray(pair) && Number.isFinite(pair[0]) && Math.abs(pair[0])<=180 && Number.isFinite(pair[1]) && Math.abs(pair[1])<=90))continue;
            const path=coords.map(([lng,lat])=>({lat,lng}));
            for(const point of path)routePositions.push(point);
            firstPoint ??= path[0];
            lastPoint=path.at(-1);
            const walking=piece.walking || legs[i].mode==='walking';
            const imported=legs[i].style;
            const color=journey.roadReference?'#bb6417':walking&&imported&&imported.vehicle!=='walking'?'#596474':
              imported?.color||(quiet?'#1a2329':walking?'#294f9b':'#195746');
            const dashes=walking ? {icons:[{icon:{path:'M 0,-1 0,1',strokeColor:color,strokeOpacity:1,scale:2},repeat:'9px'}]} : {};
            paths.push(new google.maps.Polyline({map,path,strokeColor:'#ffffff',strokeWeight:quiet?8:6,strokeOpacity:.94,clickable:false,zIndex:1}));
            paths.push(new google.maps.Polyline({map,path,strokeColor:color,strokeWeight:quiet?4:3,strokeOpacity:walking?0:.98,clickable:false,zIndex:2,...dashes}));
            if (!labelAt || path.length>labelAt.length) labelAt=path;
          }
          if(firstPoint && lastPoint){
            drawn.add(i);drawnLegs++;
            pin(legs[i].from,firstPoint,1);
            pin(legs[i].to,lastPoint,1);
            const leg=legs[i], walking=leg.mode==='walking';
            if(quiet && walking && !journey.roadReference){
              accessPoints.set(i+'-from',{index:leg.from,access:firstPoint});
              accessPoints.set(i+'-to',{index:leg.to,access:lastPoint});
            }
            const transit=route?.legs?.flatMap(part=>part.steps||[]).find(step=>step.transitDetails?.transitLine)?.transitDetails?.transitLine;
            const label=journey.roadReference?'道路参考 · 非巴士轨迹':leg.label || transit?.nameShort || transit?.name || (walking?'步行':'');
            const mins=/^\d+(?:\.\d+)?s$/.test(route?.duration || '') ? Math.round(parseFloat(route.duration)/60) : undefined;
            if(!journey.roadReference && leg.style && document.createElementNS && labelAt && legs.length<=20 && typeof Marker==='function'){
              const pos=labelAt[Math.floor(labelAt.length/2)];
              const position=labelAt.length===2?{lat:(pos.lat+labelAt[0].lat)/2,lng:(pos.lng+labelAt[0].lng)/2}:pos;
              lineSymbols.push(new Marker({map,position,content:icons.lineBadge(leg.style),anchorLeft:'-50%',anchorTop:'-50%',zIndex:2}));
            }else if(!noteMap.showSequence && label && labelAt && legs.length<=8 && typeof AdvancedMarkerElement==='function'){
              const badge=document.createElement('div');badge.className='leg-badge';
              badge.setAttribute('data-color',journey.roadReference?'amber':walking?'walk':i%2?'amber':'green');
              if(!journey.roadReference&&document.createElementNS){
                const mode=leg.transitMode==='BUS'?'bus':leg.transitMode==='RAIL'?'rail':leg.mode==='bicycling'?'cycling':leg.mode;
                badge.append(icons.transport(mode,14));
              }
              badge.append(label+(mins!==undefined?' · 约 '+mins+' 分钟':''));
              new AdvancedMarkerElement({map,position:labelAt[Math.floor(labelAt.length/2)],content:badge,anchorLeft:"10px",anchorTop:"-50%",zIndex:2});
            }
          }
          if(journey.source==='国土交通省「国土数値情報（鉄道）2025」加工'){
            credit(journey.source,'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html');
            credit('铁路图形按站点裁剪 · CC BY 4.0','https://creativecommons.org/licenses/by/4.0/');
          }
          if(journey.source==='日本国土交通省·铁路数据（2024），CC BY 4.0'){
            credit(journey.source,'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html');
            credit('铁路图形按站点裁剪 · CC BY 4.0','https://creativecommons.org/licenses/by/4.0/');
            if(journey.referenceId==='kyoto-kifune-rail-walk'){
              credit('京都市观光协会 · 铁路走法','https://ja.kyoto.travel/area/area17.php');
              credit('贵船神社 · 到达方式','https://kifunejinja.jp/en/');
            }
          }
        });
        if(drawnLegs)fit=false;
        const temporary=journeys.some(journey=>!journey.routes?.length &&
          /(?:超时|暂时失败|请求失败|暂时无法|无法启动本机地图|及时解锁|地图查询失败（(?:429|5\d\d)）)/.test(journey.issue ?? ''));
        const complete=drawnLegs>0 && drawnLegs===legs.length;
        if(noteMap.nativeJourneys && complete){
          report(positioned=>emit({routeDrawn:positioned,...(!positioned && {routeIssue:'temporary'})}));
        } else {
          report();
          emit({routeDrawn:complete,...(temporary && {routeIssue:'temporary'})});
        }
        publishDrawing();
        retryLocatedLegs();
      }
      function retryLocatedLegs() {
        if(noteMap.actualRoute||!journeyReplies)return;
        for(const [i,leg] of legs.entries()) {
          if(journeyReplies[i]?.pending || drawn.has(i) || retried.has(i) || !marks.has(leg.from) || !marks.has(leg.to))continue;
          const issue=journeyReplies[i]?.issue || '';
          if(/额度|拒绝|未授权|403|429|日期超出/.test(issue))continue;
          const canRefine=index=>!stops[index].placeId && !Number.isFinite(stops[index].lat);
          if(!canRefine(leg.from) && !canRefine(leg.to))continue;
          retried.add(i);
          const waypoint=index=>{
            const {position,placeId}=marks.get(index);
            return {...stops[index],lat:position.lat,lon:position.lng,placeId:placeId || stops[index].placeId};
          };
          // Directions may reject a translated name even when Places resolves the
          // exact venue. Retry just the missing leg, preserving mode and departure.
          void queryJourney({from:waypoint(leg.from),to:waypoint(leg.to),mode:leg.mode,legs:[leg]},request)
            .then(reply=>{if(!disposed && reply.routes?.length){journeyReplies[i]=reply;drawJourneys(journeyReplies,true);}})
            .catch(()=>{});
        }
      }
      async function loadJourneys() {
        const journeys=new Array(legs.length);
        let cursor=0;
        async function next(){
          while(cursor<legs.length){
            const index=cursor++;
            const leg=legs[index];
            try {
              journeys[index]=await queryJourney({from:stops[leg.from],to:stops[leg.to],mode:leg.mode,legs:[leg]},request);
            } catch(error) {
              journeys[index]={routes:[],issue:error.name==='TimeoutError'?'路线请求超时':error.message};
            }
          }
        }
        await Promise.all(Array.from({length:Math.min(3,legs.length)},next));
        drawJourneys(journeys);
      }
      function pin(i,position,rank,identity=stops[i].placeId) {
        const place=stops[i];
        if(place.hiddenStop)return;
        const title=place.displayLabel||place.label,ordinal=place.displayNumber||i+1;
        let slot=marks.get(i);
        const key=noteMap.showSequence&&!identity&&Number.isFinite(place.lat)&&Number.isFinite(place.lon)
          ?JSON.stringify([place.lat,place.lon,place.label]):undefined;
        const shared=identity ? pinsById.get(identity) : key && pinsByLocation.get(key);
        if(shared && shared!==slot){
          // Route geometry may have created a provisional endpoint before Places resolved its ID.
          if(slot)detachMarker(slot.marker);
          marks.set(i,shared);
          slot=shared;select(selected);
        }
        if(!slot){
          const node=document.createElement('button');node.type='button';node.className=stops.length>1||quiet?'pin route-stop':'pin';
          const disc=document.createElement('span');disc.className='photo';disc.setAttribute('aria-hidden','true');
          if(document.createElementNS) {
            const glyph=Object.hasOwn(symbols,place.glyph)?place.glyph:'map-pin';
            disc.append(icons.place(glyph));node.setAttribute('data-glyph',glyph);
          }
          if(stops.length>1&&!atlasPins&&!compact){
            const number=document.createElement('span');number.className='stop-number';number.textContent=String(ordinal);
            disc.append(number);
          }
          node.append(disc);
          if(!compact){
            const name=document.createElement('span');name.className='name';name.textContent=title;node.append(name);
          }
          node.setAttribute('aria-label',stops.length>1?'第 '+ordinal+' 站，'+title:title);node.setAttribute('aria-pressed',String(i===selected));
          if(atlasPins){
            node.setAttribute('data-atlas','true');
            if(place.planned)node.setAttribute('data-planned','true');
            if(place.priceTier!=null){
              const price=document.createElement('span');
              price.className='price';price.textContent=place.priceTier?'¥'.repeat(place.priceTier):'免费';
              price.title=place.priceTier?'Google Maps 价格档位 '+place.priceTier+' / 4':'Google Maps 标注免费';
              node.append(price);
            }
          }
          node.onclick=()=>{
            let index=marks.get(selected)===slot?selected:i;
            const members=slot.marker.members;
            if(members?.length>1){
              const zoom=map.getZoom()??8;
              if(zoom<19&&members.some(m=>m.point.lat!==slot.position.lat||m.point.lng!==slot.position.lng)){
                userMovedMap();
                if(expandGround(members))return;
                const nearest=Math.min(...members.slice(1).map(m=>Math.hypot(m.pixel.x-members[0].pixel.x,m.pixel.y-members[0].pixel.y)).filter(d=>d>0));
                const delta=Number.isFinite(nearest)?Math.ceil(Math.log2(52/nearest)):7;
                const nextZoom=Math.min(19,zoom+Math.max(2,delta));
                if(camera)camera.focus(nextZoom,slot.position);
                else {map.setCenter(slot.position);map.setZoom(nextZoom)}
                return;
              }
              // Co-located venues stay separately reachable at maximum zoom.
              const choices=members.map(m=>m.index).sort((a,b)=>a-b);
              index=choices[(choices.indexOf(index)+1)%choices.length];
            }
            select(index);
            const chosen=marks.get(index);
            emit({stop:index,coordinate:{lat:chosen.position.lat,lon:chosen.position.lng,placeId:chosen.placeId}});
          };
          const marker=new Marker({map,position,title,content:node,...(quiet&&{atlas:compact?'itinerary':atlasPins,index:i}),anchorLeft:"-16px",anchorTop:"-50%",zIndex:i===selected?1000:1});
          slot={node,disc,marker,rank,position};marks.set(i,slot);
        } else if(rank>slot.rank){
          if(stops.length===1 && (slot.position.lat!==position.lat || slot.position.lng!==position.lng))fit=false;
          slot.marker.position=position;slot.rank=rank;slot.position=position;
        }
        if(key){
          pinsByLocation.set(key,slot);
          const visits=stops.flatMap((p,n)=>!p.hiddenStop&&p.label===place.label&&place.lat===p.lat&&place.lon===p.lon?[p.displayNumber||n+1]:[]);
          if(visits.length>1){
            const badge=slot.node.querySelector?.('.stop-number');
            if(badge)badge.textContent=visits.join('·');
            const description='第 '+visits.join('、')+' 站，'+title;
            if(compact)slot.marker.description=description;
            slot.node.setAttribute('aria-label',description);
          }
        }
        if(identity){
          pinsById.set(identity,slot);
          slot.placeId=identity;
        }
        centerRequestedStop();
        return slot;
      }
      const found=new Map();
      const photoRequests=new Map();
      function commonsPhoto(place, position) {
        const identity=JSON.stringify([place.label,position.lat,position.lng]);
        if(!photoRequests.has(identity)){
          photoRequests.set(identity,findCommonsPhoto(place,position).catch(()=>undefined));
        }
        return photoRequests.get(identity);
      }
      async function findCommonsPhoto(place, position) {
        const nearby=(lat,lon)=>Number.isFinite(lat) && Number.isFinite(lon) &&
          Math.hypot(lat-position.lat,(lon-position.lng)*Math.cos(position.lat*Math.PI/180))<0.004;
        const [first,second]=place.label.split(',').map(value=>value.trim());
        const title=first==='Atlantis' && /^The Palm$/i.test(second ?? '') ? first+', '+second : first;
        // Reviewed image, tied to the exact resort and its coordinates.
        if (/^(?:Atlantis[ ,]+The Palm|亚特兰蒂斯酒店|亚特兰蒂斯棕榈酒店)$/iu.test(title) && nearby(25.1304,55.1172)){
          return {url:'https://upload.wikimedia.org/wikipedia/commons/4/47/The_Atlantis_%285519695758%29.jpg',
            source:'https://commons.wikimedia.org/wiki/File:The_Atlantis_(5519695758).jpg',
            credit:'Aleem Yousaf · CC BY-SA 2.0 · 圆形裁切'};
        }
        if(!title || title.includes('|'))return;
        const signal=AbortSignal.timeout(5500);
        const get=async(host,params)=>{
          const url=new URL('https://'+host+'/w/api.php');
          url.search=new URLSearchParams({action:'query',format:'json',formatversion:'2',origin:'*',...params});
          const response=await fetch(url,{signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
          if(!response.ok)throw Error('地点照片查询失败');
          return response.json();
        };
        const host=/\p{Script=Han}/u.test(title)?'zh.wikipedia.org':'en.wikipedia.org';
        const data=await get(host,{titles:title,redirects:'1',prop:'coordinates|pageimages|pageprops',pilicense:'free'});
        const page=data.query?.pages?.[0];
        if (!page || 'disambiguation' in (page.pageprops ?? {}) || !page.coordinates?.some(c=>nearby(c.lat,c.lon)) ||
            !/\.jpe?g$/i.test(page.pageimage ?? '') || /logo|flag|icon|map|render/i.test(page.pageimage))return;
        const files=await get('commons.wikimedia.org',{titles:'File:'+page.pageimage,prop:'imageinfo',
          iiprop:'url|extmetadata',iiurlwidth:'120',iiextmetadatafilter:'Artist|LicenseShortName|LicenseUrl'});
        const photo=files.query?.pages?.[0]?.imageinfo?.[0];
        const meta=photo?.extmetadata;
        const license=meta?.LicenseShortName?.value;
        if(!/^CC BY(?:-SA)? [234]\.\d$/.test(license ?? '') ||
           !/^https:\/\/creativecommons\.org\/licenses\/(?:by|by-sa)\//.test(meta?.LicenseUrl?.value ?? '') ||
           !/^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\//.test(photo?.thumburl ?? '') ||
           !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(photo?.descriptionurl ?? '') || !meta.Artist?.value)return;
        const author=new DOMParser().parseFromString(meta.Artist.value,'text/html').body.textContent.trim();
        if(author)return {url:photo.thumburl,source:photo.descriptionurl,credit:author+' · '+license+' · 圆形裁切'};
      }
      function showAvatar(slot,img) {
        img.alt='';slot.disc.after(img);
      }
      const photos=[];
      async function mark(place,i) {
        if(place.hiddenStop)return;
        // Route stops already have a dedicated symbol. Known positions need
        // neither a fresh Places lookup nor a second set of thumbnail downloads.
        if(noteMap.showSequence && Number.isFinite(place.lat) && Number.isFinite(place.lon))return;
        const id=JSON.stringify([place.label,place.address,place.placeId,place.lat,place.lon]);
        if(!found.has(id))found.set(id,findPlace(place));
        const fix=await found.get(id);
        if(disposed)return;
        if(!fix){
          emit({needGuide:i});return;
        }
        const slot=pin(i,fix.position,3,place.placeId || fix.markerId);
        report();
        if(!noteMap.showSequence && stops.length>1 && !slot.loadingPhoto){
          slot.loadingPhoto=true;
          photos.push({slot,place,fix});
        }
      }
      async function loadPhoto({slot,place,fix}) {
        try {
          const picture=await firstPlaceImage(fix.photos);
          if(picture){
            const {img,photo}=picture;
            showAvatar(slot,img);
            for(const author of photo.authorAttributions ?? []){
              const uri=author.uri?.startsWith('//')?'https:'+author.uri:author.uri;
              if(uri?.startsWith('https://'))credit(author.displayName,uri);
              else if(author.displayName && !credits.has(author.displayName)){
                const label=document.createElement('span');label.textContent=author.displayName;
                document.getElementById('sources').append(label);credits.set(author.displayName,true);info.hidden=false;
              }
            }
            return;
          }
        } catch { /* Try the licensed fallback if the Google photo fails. */ }
        try {
          const photo=await commonsPhoto(place,fix.position);
          if(photo){
            showAvatar(slot,await loadedImage(photo.url));
            credit(photo.credit,photo.source);
          }
        } catch { /* The place icon remains visible without a photo. */ }
      }
      emit({mapReady:true,...(reuse && {replaceable:true})});
      if(noteMap.nativeJourneys && legs.length) void loadJourneys();
      // Known locations can be plotted before any provider or photo request completes.
      stops.forEach((place,i)=>{
        if(Number.isFinite(place.lat) && Number.isFinite(place.lon))pin(i,{lat:place.lat,lng:place.lon},2);
      });
      report();
      let cursor=0;
      async function locateNext(){while(!disposed && cursor<stops.length){const i=cursor++;await mark(stops[i],i);}}
      await Promise.all(Array.from({length:Math.min(3,stops.length)},locateNext));
      if(disposed)return;
      located=true;report();publishDrawing();retryLocatedLegs();
      let photoIndex=0;
      async function nextPhoto(){while(photoIndex<photos.length)await loadPhoto(photos[photoIndex++]);}
      await Promise.all(Array.from({length:Math.min(3,photos.length)},nextPhoto));
    }
  } catch (error) {
    retry.hidden = false;
    if(!authFailed){
      notice.hidden=false;notice.textContent=error.name==='TimeoutError'?'Google 地图加载超时。':error.message;
      if(isVisual)parent.postMessage({visualFailed:true},'quandeck://app');
      parent.postMessage({mapFailed:'unavailable', ...(sessionReady ? {} : {mapIssue:'session'})},'quandeck://app');
    }
  } finally {clearTimeout(timer);}
}

export async function queryJourney(note, request) {
  function waypoint(p){
    if(p.placeId)return {placeId:p.placeId};
    if(!p.areaZoom && Number.isFinite(p.lat) && Number.isFinite(p.lon))return {location:{latLng:{latitude:p.lat,longitude:p.lon}}};
    return {address:[p.label,p.address].filter(Boolean).join(' ')};
  }
  const modes={walking:'WALK',driving:'DRIVE',transit:'TRANSIT',bicycling:'BICYCLE'};
  const leg=note.legs?.[0];
  const body={origin:waypoint(note.from),destination:waypoint(note.to),travelMode:modes[note.mode],languageCode:'zh-CN',
    polylineEncoding:'GEO_JSON_LINESTRING',computeAlternativeRoutes:true,polylineQuality:'HIGH_QUALITY'};
  if(leg?.transitMode && note.mode==='transit')body.transitPreferences={allowedTravelModes:[leg.transitMode]};
  if(leg?.departure && note.mode==='transit'){
    const days=(Date.parse(leg.departure)-Date.now())/86400000;
    if(days < -7 || days>100)return {routes:[],issue:'所选日期超出 Google 的班次查询范围。'};
    body.departureTime=new Date(leg.departure).toISOString();
  }
  const mask=['routes.polyline','routes.duration','routes.distanceMeters','routes.routeLabels','routes.warnings',
    'routes.localizedValues.transitFare','routes.legs.steps.travelMode','routes.legs.steps.staticDuration','routes.legs.steps.distanceMeters',
    'routes.legs.steps.transitDetails','routes.legs.steps.navigationInstruction','routes.legs.steps.polyline',...(note.googleOnly?['geocodingResults']:[])].join(',');
  const result=await request('https://routes.googleapis.com/directions/v2:computeRoutes',mask,body);
  return {routes:result.routes || [],source:'Google Maps',...(note.googleOnly && result.geocodingResults && {geocodingResults:result.geocodingResults}),...(!result.routes?.length && {issue:'Google 暂未提供这段'+(note.mode==='transit'?'公共交通':'')+'路线。'})};
}

// Executed inside the same origin-bound frame as the Routes API request.
export async function referenceJourney(note, reference, queryJourney, request) {
  if (reference.coordinates) {
    return {routes:[{polyline:{geoJsonLinestring:{coordinates:reference.coordinates}}}],source:reference.source,issue:'仅有铁路线形，乘车班次请向运营方核对。'};
  }
  function point(label, [lon,lat]) { return {label,lat,lon}; }
  const agencies=reference.rows.map(row=>({
    travelMode:'TRANSIT', geometryPaths:row.paths,
    transitDetails:{transitLine:{name:row.line,nameShort:row.line,agencies:[row.agency]},
      stopDetails:{departureStop:{name:row.from},arrivalStop:{name:row.to}}},
  }));
  const outward=!reference.reverse;
  const kibune=outward ? reference.rows.at(-1).paths.at(-1).at(-1) : reference.rows[0].paths[0][0];
  const kibuneStation=point('贵船口',kibune);
  const shrine=outward ? note.to : note.from;
  const issues=[];
  async function walk(from,to) {
    try {
      const response=await queryJourney({from,to,mode:'walking'},request);
      const choice=response.routes?.[0];
      if(choice?.polyline?.geoJsonLinestring?.coordinates?.length>=2){
        return {travelMode:'WALK',polyline:choice.polyline,staticDuration:choice.duration,distanceMeters:choice.distanceMeters};
      }
    } catch {}
    issues.push(from.label+' → '+to.label+' 的步行线路暂未取得');
    return {travelMode:'WALK'};
  }
  const steps=[];
  // Transfer within the shared Tofukuji station is on foot. The published
  // track alignments end at their respective platforms; never join those
  // endpoints, or invent a pedestrian path between stations.
  const transfers=reference.rows.slice(1).map((row,i)=>{
    const name=row.from;
    if(name==='东福寺')return {travelMode:'WALK'};
    return walk(point(name+'到达站',reference.rows[i].paths.at(-1).at(-1)),point(name+'出发站',row.paths[0][0]));
  });
  const [last,...changes]=await Promise.all([walk(outward?kibuneStation:shrine,outward?shrine:kibuneStation),...transfers]);
  if(!outward)steps.push(last);
  for(let i=0;i<agencies.length;i++){if(i)steps.push(changes[i-1]);steps.push(agencies[i]);}
  if(outward)steps.push(last);
  return {routes:[{legs:[{steps}]}],source:reference.source,referenceId:reference.id,
    issue:'乘车班次请向运营方核对。',mapIssue:issues.join('；')};
}

export function noteMapPage(nonce) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>行程地图</title><style nonce="${nonce}">
    *{box-sizing:border-box}html,body,#map{height:100%;margin:0}body{background:#f5f5f3;color:#283a31;font:13px/1.4 system-ui,sans-serif}
    button,summary{font:inherit;cursor:pointer}
    .pin{position:relative;display:inline-flex;align-items:center;gap:4px;border:1px solid #a2b4a8;border-radius:20px;padding:2px 8px 2px 2px;background:#fff;color:#243b2e;box-shadow:0 1px 4px #17322644;white-space:nowrap;font:600 12px/1.2 system-ui}
    .pin:after{content:'';position:absolute;left:50%;bottom:-4px;transform:rotate(45deg);height:6px;width:6px;background:inherit;border:solid #a2b4a8;border-width:0 1px 1px 0}
    .pin[aria-pressed=true]{border-color:#425e50;background:#eff8f1}.pin:focus-visible{outline:2px solid #285c42;outline-offset:2px}
    .photo{position:relative;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;overflow:hidden;background:#deebe1;color:#365044;font-size:11px}
    .name{max-width:140px;overflow:hidden;text-overflow:ellipsis}.kind{font:13px system-ui}
    .pin{background:none;border:0;box-shadow:none;padding:0;gap:3px;color:#181a20}.pin:after,.pin .kind{display:none}
    .pin .photo{width:32px;height:32px;flex:none;box-sizing:border-box;border:2px solid white;background:white;color:#1c1c1c;
      font-size:0;overflow:visible;box-shadow:0 1px 6px #0003}
    .pin .name{padding:5px 9px;background:white;border-radius:999px;box-shadow:0 2px 5px #17212330}
    .pin[aria-pressed=true]{background:none}.pin[aria-pressed=true] .name{outline:1px solid #383d42}
    .pin.route-stop{gap:6px;padding:3px 9px 3px 3px;min-height:32px;border:1px solid #20212433;
      border-radius:999px;background:#fff;color:#202124;box-shadow:0 2px 5px #2021242e;max-width:178px}
    .route-stop .photo{width:24px;height:24px;border:0;box-shadow:none}
    .route-stop>img{width:22px;height:22px;border-radius:50%;object-fit:cover;pointer-events:none}
    .pin:not(.route-stop):is([aria-pressed=true],:focus-visible,:hover) :is(.photo,.name),
    .pin.route-stop:is([aria-pressed=true],:focus-visible,:hover),.pin.route-stop:is([aria-pressed=true],:focus-visible,:hover) .photo{background:#1c1c1c;color:white}
    .route-stop .name{padding:0;background:none;border-radius:0;box-shadow:none;outline:none}
    .route-stop[aria-pressed=true]{border-color:#202124}
    .route-stop[aria-pressed=true] .name{outline:none}
    .route-focus .pin.route-stop{border-radius:50%;width:34px;height:34px;padding:0;border:2px solid white;box-shadow:0 1px 6px #0003;cursor:pointer}
    .route-focus .pin.route-stop:before{content:'';position:absolute;z-index:-1;pointer-events:none;height:1px;background:#2229;
      left:calc(50% + min(0px,var(--anchor-x,0px)));right:calc(50% - max(0px,var(--anchor-x,0px)));top:50%}
    .route-focus .pin .photo{width:30px;height:30px;background:white;overflow:visible}
    .route-focus .pin[aria-pressed=true] .photo{background:#171717;color:white}
    .pin .stop-number{position:absolute;right:-5px;top:-6px;box-sizing:border-box;padding:0 3px;border:1px solid white;background:#181818;color:#fff;border-radius:99px;font-size:9px;min-width:15px;line-height:13px}
    .route-focus .pin:is([aria-pressed=true],:hover,:focus-visible) .stop-number{color:#191919;background:#fff;border-color:#191919}
    .route-focus .pin .name{display:none;position:absolute;left:50%;transform:translateX(-50%);bottom:calc(100% + 6px);max-width:min(170px,49vw);
      font-size:12px;color:#191919;border-radius:16px;background:white;padding:6px 10px;box-shadow:0 1px 6px #0002;pointer-events:none}
    .route-focus .pin:is([aria-pressed=true],:focus-visible,:hover) .name{display:block}
    .route-focus .pin[data-below=true] .name{top:calc(100% + 7px);bottom:auto}
    .route-focus .pin[data-side=left] .name{left:auto;right:-4px;transform:none}
    .route-focus .pin[data-side=right] .name{left:-4px;transform:none}
    .route-focus .pin[hidden]{display:none}
    .route-focus .pin[data-atlas]{background:#fff;border-color:#fff;color:#222;transition:box-shadow .16s}
    .route-focus .pin[data-atlas]:has(.price){width:auto;padding-right:7px;gap:2px;border-radius:20px}
    .route-focus .pin[data-atlas] .price{font-size:11px;line-height:14px}
    .route-focus .pin[data-atlas]:has(.price):is([aria-pressed=true],:hover,:focus-visible){background:#191919;color:white}
    .route-focus .pin[data-atlas][data-planned=true][data-count=""]:after{content:'✓';display:block;position:absolute;left:auto;right:-6px;top:-5px;bottom:auto;transform:none;border-radius:50%;
      width:16px;height:16px;box-sizing:border-box;color:white;background:#288afa;border:1.5px solid white;font:700 11px/13px system-ui}
    .route-focus .pin[data-atlas]:is(:hover,:focus-visible){z-index:2000!important;box-shadow:0 2px 10px #121a2f44}
    .route-focus .pin[data-atlas]:is(:hover,:focus-visible) .photo{color:white;background:#222}
    .route-focus .pin[data-atlas][data-count]:not([data-count=""]):after{content:attr(data-count);position:absolute;display:block;transform:none;left:auto;bottom:auto;width:auto;height:auto;right:-7px;top:-7px;
      box-sizing:border-box;min-width:18px;height:18px;padding-inline:3px;border:1.5px solid white;border-radius:20px;background:#181818;color:white;font:700 10px/15px system-ui}
    .route-focus .pin[data-caption=on] .name{display:block;left:calc(50% + var(--caption-x));top:calc(50% + var(--caption-y));bottom:auto;
      transform:none;max-width:var(--caption-w);box-sizing:border-box;padding:5px 8px;line-height:17px;pointer-events:auto;font-weight:600}
    .route-focus .pin[data-atlas][aria-pressed=true] .name{background:#191919;color:white}
    .route-focus .pin[data-caption=off]:not(:hover,:focus-visible) .name{display:none}
    .place-visual #map>img{display:block;width:100%;height:100%;object-fit:cover}
    .visual-credit{position:absolute;bottom:0;left:0;right:0;padding:2px 4px;background:#fffe;display:flex;gap:2px 5px;flex-wrap:wrap;
      color:#252525;font:10px/1.2 system-ui}
    .visual-credit a{color:inherit}
    .leg-badge{display:inline-flex;align-items:center;gap:5px;pointer-events:none;max-width:165px;border:1px solid #83cbb0;border-radius:12px;padding:5px 8px;background:#e6f8ee;color:#07583c;box-shadow:0 2px 6px #18232124;font-weight:700}
    .leg-badge[data-color=amber]{background:#fff4d4;border-color:#f2bf5e;color:#704300}
    .leg-badge[data-color=walk]{background:white;border-color:#e8edf6;color:#1956d8}
    #map-controls:not([hidden]){position:absolute;inset:0;pointer-events:none}
    #map-controls button{pointer-events:auto;border:0;background:white;color:#171a21;padding:7px 11px}
    #map-controls div{position:absolute;display:grid;right:12px;bottom:64px;border-radius:10px;overflow:hidden;box-shadow:0 2px 7px #18232132}
    #map-controls div button{font-size:18px;min-width:34px}#map-controls div button+button{border-top:1px solid #e8e8eb}
    #map-layers{position:absolute;bottom:44px;left:10px;border-radius:10px;box-shadow:0 2px 7px #18232132}
    #map-controls button[aria-pressed=true]{background:#eee}
    #map-controls svg{vertical-align:middle}
    #map-controls #map-fit{display:none}
    .atlas #map-controls button{cursor:pointer}
    .atlas #map-controls div,.atlas #map-controls #map-fit,.atlas #map-layers{box-shadow:0 2px 9px #18232122;border-radius:13px;right:14px;left:auto}
    .atlas #map-controls div{bottom:136px}
    .atlas #map-controls div button{width:38px;height:38px;padding:0;font-size:20px}
    .atlas #map-controls #map-fit,.atlas #map-layers{position:absolute;display:grid;place-items:center;width:38px;height:38px;padding:0;bottom:222px}
    .atlas #map-layers{bottom:270px}
    .atlas #map-layers span{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
    .atlas #map-controls button:hover{background:#f2f3f3}
    .atlas #map-controls button:focus-visible{outline-offset:-3px;outline:2px solid #212121}
    @media(max-height:510px){.atlas #map-controls div{bottom:110px}.atlas #map-controls #map-fit{bottom:193px}.atlas #map-layers{bottom:238px}}
    @media(max-height:390px){.atlas #map-controls #map-fit,.atlas #map-controls #map-layers{display:none}}
    #status,#retry,#credits,#pending-layers{position:absolute;background:white;border:1px solid #ddd;border-radius:10px;padding:6px 10px;box-shadow:0 1px 5px #0002}
    #status{top:8px;left:10px;right:10px;width:fit-content;max-height:24%;overflow:auto;margin:auto}#retry{top:60px;left:45%}
    #pending-layers{max-width:calc(100% - 32px);top:62px;right:14px;max-height:28%;overflow:auto}
    .route-focus #pending-layers{top:auto;bottom:50px;left:88px;right:auto;max-width:calc(100% - 155px);font-size:11px;border-radius:16px;line-height:1.5}
    .route-focus #pending-layers[open]{max-height:48%;border-radius:12px}
    @media(max-height:390px){.route-focus #map-controls div{display:none}.route-focus #map-layers{display:none}
      .route-focus #pending-layers{left:12px;bottom:32px;max-width:calc(100% - 24px)}}
    .atlas.route-focus #pending-layers{bottom:150px;right:67px;left:auto;max-width:calc(100% - 84px)}
    @media(max-height:390px){
      .atlas.route-focus #pending-layers{bottom:30px;right:12px;left:auto;max-width:calc(100% - 24px)}
      .atlas.route-focus #pending-layers:not([open]){max-height:32px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    }
    .atlas.route-focus #status{top:auto;bottom:42%;max-width:70%}
    .atlas.route-focus #retry{top:auto;bottom:34%}
    #pending-names{white-space:pre-line;padding-top:4px}
    #credits{bottom:22px;left:8px;font-size:10px;max-width:85%;max-height:20%;overflow:auto}#sources a{display:block;color:inherit}
  </style><div id="map" aria-label="Google 地图"></div><p id="status" role="status">正在加载行程地图…</p><button id="retry" hidden>重试地图</button>
  <div id="map-controls" hidden><button id="map-layers" type="button" aria-label="切换地图图层" title="切换到地形图" aria-pressed="false"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5"/></svg> <span>图层</span></button><button id="map-fit" type="button" aria-label="显示全部地点" title="显示全部地点"><svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5"/><circle cx="12" cy="12" r="3"/></svg></button><div><button id="map-plus" type="button" aria-label="放大地图">＋</button><button id="map-minus" type="button" aria-label="缩小地图">−</button></div></div>
  <details id="pending-layers" hidden><summary id="pending-count"></summary><div id="pending-names"></div></details>
  <details id="credits" hidden><summary>图片与路线来源</summary><div id="sources"></div></details><script nonce="${nonce}">(${runNoteMap.toString()})(${queryJourney.toString()},${referenceJourney.toString()},${googlePlaceGuide.toString()},${matchGooglePlace.toString()},${JSON.stringify(travelSymbols)},${routeOverlay.toString()},(input,glyphs)=>(${noteMapRequest.toString()})(input,glyphs,${mapLineStyle.toString()}),${travelGlyphs.toString()},${itineraryCamera.toString()});</script></html>`;
}
