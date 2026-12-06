// Only normalized map inputs cross into the isolated Google Maps browser frame.
export function noteMapRequest(input) {
  if (!input || !['walking','driving','transit','bicycling'].includes(input.mode)) throw Error('地图交通方式无效。');
  const stop = raw => {
    if (!raw || typeof raw.label !== 'string' || !raw.label.trim() || raw.label.length > 500) throw Error('地点名称无效。');
    const result = { label: raw.label.trim() };
    if (typeof raw.address === 'string') result.address = raw.address.slice(0, 500);
    if (typeof raw.placeId === 'string' && /^[\w-]{1,256}$/.test(raw.placeId)) result.placeId = raw.placeId;
    if (Number.isFinite(raw.lat) && Math.abs(raw.lat) <= 90 && Number.isFinite(raw.lon) && Math.abs(raw.lon) <= 180) {
      result.lat = raw.lat; result.lon = raw.lon;
    }
    if (['place','cafe','station','airport','attraction','restaurant','hotel'].includes(raw.kind)) result.kind=raw.kind;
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
    return {from:leg.from,to:leg.to,mode:leg.mode,...(leg.departure && {departure:leg.departure}),...(typeof leg.label==='string' && leg.label.trim() && {label:leg.label.trim().slice(0,100)})};
  });
  return { ...(input.routeOnly===true && {routeOnly:true}), ...(legs && {legs}), ...(input.lookup===true && {lookup:true}), ...(input.visual===true && {visual:true}), ...(input.nativeJourneys===true && {nativeJourneys:true}), ...(input.stops && {stops:input.stops.map(stop)}), from: stop(input.from), ...(input.to && { to: stop(input.to) }), mode: input.mode };
}

export async function runNoteMap(queryJourney, referenceJourney) {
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
      const res = await fetch(url, {method:body?'POST':'GET',credentials:'omit',referrerPolicy:'strict-origin',signal:AbortSignal.timeout(15000),
        headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':mask},body:JSON.stringify(body)});
      if (!res.ok) throw Error(res.status===403?'Google 拒绝查询，请检查所需 API、网站限制及配额。':'Google 地图查询失败（'+res.status+'）。');
      return res.json();
    };
    if (noteMap.routeOnly) {
      let journey;
      try { journey=await queryJourney(noteMap,request); }
      catch (error) {journey={routes:[],issue:error.message};}
      if (!journey.routes.length && reference) journey=await referenceJourney(noteMap,reference,queryJourney,request);
      parent.postMessage({journey},'quandeck://app');return;
    }
    if (noteMap.lookup) {
      try {
        const data=await request('https://places.googleapis.com/v1/places:searchText','places.id,places.location,places.displayName,places.formattedAddress',{textQuery:from.label,languageCode:'zh-CN',pageSize:5});
        const results=(data.places || []).filter(p=>p.id && p.displayName?.text && p.location).map(p=>{
          const url=new URL('https://www.google.com/maps/search/');
          url.search=new URLSearchParams({api:'1',query:p.displayName.text,query_place_id:p.id}).toString();
          return {label:p.displayName.text,placeId:p.id,address:p.formattedAddress,lat:p.location.latitude,lon:p.location.longitude,url:url.href};
        });
        parent.postMessage({results},'quandeck://app');
      } catch(error) { parent.postMessage({error:error.message},'quandeck://app'); }
      return;
    }
    function photoName(photo) {
      return /^places\/[\w-]+\/photos\/[\w-]+$/.test(photo?.name) ? photo.name : undefined;
    }
    async function photoUrl(photo) {
      const name=photoName(photo);
      if(!name)return;
      const {photoUri}=await request('https://places.googleapis.com/v1/'+name+'/media?maxWidthPx=720&skipHttpRedirect=true','*');
      if(/^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(photoUri || ''))return photoUri;
    }
    async function findPlace(place) {
      const known=Number.isFinite(place.lat) ? {lat:place.lat,lng:place.lon} : undefined;
      const fields='id,displayName,location,photos';
      const languageCode=/[\p{Script=Han}]/u.test(place.label)?'zh-CN':'en';
      let candidates;
      try {
        if(place.placeId){
          candidates=[await request('https://places.googleapis.com/v1/places/'+encodeURIComponent(place.placeId)+'?languageCode='+languageCode,fields)];
        } else {
          const match=await request('https://places.googleapis.com/v1/places:searchText',
            fields.split(',').map(field=>'places.'+field).join(','),
            {textQuery:place.address || place.label,languageCode,pageSize:3});
          candidates=match.places ?? [];
        }
      } catch {return known && {position:known};}
      const normalize=text=>(text || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
      const parts=place.label.split(',');
      const names=new Set(parts.map((_,index)=>normalize(parts.slice(0,index+1).join(','))));
      const trusted=place.placeId ? candidates[0] : candidates.find(candidate=>
        names.has(normalize(candidate.displayName?.text)) &&
        (!known || Math.hypot(candidate.location?.latitude-known.lat,candidate.location?.longitude-known.lng)<0.005));
      const location=(trusted ?? candidates[0])?.location;
      const position=known ?? (Number.isFinite(location?.latitude) && Number.isFinite(location?.longitude)
        ? {lat:location.latitude,lng:location.longitude}:undefined);
      if(position)return {position,id:trusted?.id,photo:trusted?.photos?.find(photoName)};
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
    function loadedImage(url) {
      return new Promise((resolve,reject)=>{
        const img=document.createElement('img');
        img.alt='';img.referrerPolicy='no-referrer';
        const timeout=window.setTimeout(()=>reject(Error('地点照片加载超时')),8000);
        img.onload=()=>{window.clearTimeout(timeout);resolve(img);};
        img.onerror=()=>{window.clearTimeout(timeout);reject(Error('地点照片不可用'));};
        img.src=url;
      });
    }
    const visual=noteMap.visual;
    isVisual=visual;
    let visualPoint;
    if(visual) {
      const located=await findPlace(from);
      visualPoint=located?.position;
      try {
        const url=await photoUrl(located?.photo);
        if(url){
          const img=await loadedImage(url);
          document.body.classList.add('place-visual');
          document.getElementById('map').append(img);
          const credits=document.createElement('div');credits.className='visual-credit';
          const google=document.createElement('span');google.textContent='Google Maps';credits.append(google);
          photoCredits(located.photo,credits);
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
    const map = new GoogleMap(document.getElementById('map'), {center:Number.isFinite(from.lat)?{lat:from.lat,lng:from.lon}:{lat:0,lng:0},zoom:Number.isFinite(from.lat)?11:2,mapId:'DEMO_MAP_ID',mapTypeControl:false,streetViewControl:false,fullscreenControl:false,scaleControl:true,zoomControl:false});

    const controls=document.getElementById('map-controls');
    if(controls){
      controls.hidden=false;
      document.getElementById('map-layers').onclick=event=>{
        const terrain=event.currentTarget.getAttribute('aria-pressed')!=='true';
        map.setMapTypeId(terrain?'terrain':'roadmap');
        event.currentTarget.setAttribute('aria-pressed',String(terrain));
      };
      document.getElementById('map-plus').onclick=()=>map.setZoom(Math.min(21,(map.getZoom()??11)+1));
      document.getElementById('map-minus').onclick=()=>map.setZoom(Math.max(2,(map.getZoom()??11)-1));
    }
    const stops=noteMap.stops?.length ? noteMap.stops : to ? [from,to] : [from];
    const legs=noteMap.legs ?? (to?[{from:0,to:1,mode}]:[]);
    const marks=new Map(),positions=[],routePositions=[],credits=new Map();

    let selected=0, manual=false,received=false,located=false,fit=false,drawnLegs=0;
    const info=document.getElementById('credits');
    function credit(name,url) {
      if(!name || credits.has(name))return;
      const link=document.createElement('a');link.textContent=name;link.href=url;link.title=name;
      link.onclick=e=>{e.preventDefault();parent.postMessage({creditUrl:url},'quandeck://app');};
      document.getElementById('sources').append(link);credits.set(name,url);info.hidden=false;
    }
    function report(onPositioned) {
      if(!located && !drawnLegs)return;
      const points=routePositions.length ? routePositions : positions;
      const waiting=legs.length && !received;
      area.setAttribute('aria-description',marks.size+' 个地点，已绘制 '+drawnLegs+' 段路线');
      if(!manual && !fit && points.length && (!waiting || marks.size===stops.length)){
        fit=true;
        if(onPositioned){
          const finish=google.maps.event.addListenerOnce(map,'idle',()=>{
            clearTimeout(timeout);notice.hidden=true;onPositioned(true);
          });
          const timeout=setTimeout(()=>{finish.remove();onPositioned(false);},8000);
        }
        if(points.every(p=>p.lat===points[0].lat && p.lng===points[0].lng)){
          map.setCenter(points[0]);map.setZoom(15);
        } else {
          const bounds=new google.maps.LatLngBounds();
          points.forEach(p=>bounds.extend(p));
          map.fitBounds(bounds,{top:35,left:30,bottom:38,right:Math.min(145,Math.round(area.clientWidth*.3))});
        }
      } else if(onPositioned) onPositioned(false);
      if(!onPositioned && !(noteMap.nativeJourneys && drawnLegs))notice.hidden=true;
    }
    map.addListener('dragstart',()=>{manual=true;});
    const area=document.getElementById('map');
    area.addEventListener('pointerdown',()=>{manual=true;});
    area.addEventListener('wheel',()=>{manual=true;},{passive:true});
    function select(index){
      selected=index;
      for(const [i,mark] of marks){mark.node.setAttribute('aria-pressed',String(i===index));mark.marker.zIndex=i===index?1000:1;}
    }
    addEventListener('message',event=>{
      if(event.origin!=='quandeck://app' || event.source!==parent)return;
      if(Number.isInteger(event.data?.focusStop)){select(event.data.focusStop);return;}
      if(Number.isInteger(event.data?.guideStop)){
        const {guideStop:i,lat,lon}=event.data;
        if(i<0 || i>=stops.length)return;
        if(Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180)pin(i,{lat,lng:lon},2);
        report();return;
      }
      if(!noteMap.nativeJourneys) drawJourneys(event.data?.journeys);
    });
    function drawJourneys(journeys) {
      if(received || !Array.isArray(journeys) || journeys.length!==legs.length)return;
      received=true;
      journeys.forEach((journey,i)=>{
        const route=journey.routes?.find(r=>r.routeLabels?.includes('DEFAULT_ROUTE')) ?? journey.routes?.[0];
        const pieces=route?.polyline ? [{coords:route.polyline.geoJsonLinestring?.coordinates,walking:legs[i].mode==='walking'}]
          : (route?.legs || []).flatMap(leg=>(leg.steps || []).flatMap(step=>(step.geometryPaths || [step.polyline?.geoJsonLinestring?.coordinates])
            .map(coords=>({coords,walking:step.travelMode==='WALK'}))));
        let firstPoint,lastPoint,labelAt;
        for(const piece of pieces){
          const coords=piece.coords;
          if(!Array.isArray(coords) || coords.length<2 || !coords.every(pair=>Array.isArray(pair) && Number.isFinite(pair[0]) && Math.abs(pair[0])<=180 && Number.isFinite(pair[1]) && Math.abs(pair[1])<=90))continue;
          const path=coords.map(([lng,lat])=>({lat,lng}));
          routePositions.push(...path);
          firstPoint ??= path[0];
          lastPoint=path.at(-1);
          const walking=piece.walking || legs[i].mode==='walking';
          const color='#202124';
          const dashes=walking ? {icons:[{icon:{path:'M 0,-1 0,1',strokeColor:color,strokeOpacity:1,scale:2},repeat:'9px'}]} : {};
          new google.maps.Polyline({map,path,strokeColor:'#ffffff',strokeWeight:6,strokeOpacity:.94,clickable:false,zIndex:1});
          new google.maps.Polyline({map,path,strokeColor:color,strokeWeight:3,strokeOpacity:walking?0:.98,clickable:false,zIndex:2,...dashes});
          if (!labelAt || path.length>labelAt.length) labelAt=path;
        }
        if(firstPoint && lastPoint){
          drawnLegs++;
          pin(legs[i].from,firstPoint,1);
          pin(legs[i].to,lastPoint,1);
          const leg=legs[i], walking=leg.mode==='walking';
          const transit=route?.legs?.flatMap(part=>part.steps||[]).find(step=>step.transitDetails?.transitLine)?.transitDetails?.transitLine;
          const label=leg.label || transit?.nameShort || transit?.name || (walking?'步行':'');
          const mins=/^\d+(?:\.\d+)?s$/.test(route?.duration || '') ? Math.round(parseFloat(route.duration)/60) : undefined;
          if(label && labelAt && legs.length<=8 && typeof AdvancedMarkerElement==='function'){
            const badge=document.createElement('div');badge.className='leg-badge';
            badge.setAttribute('data-color',walking?'walk':i%2?'amber':'green');
            badge.textContent=label+(mins!==undefined?' · 约 '+mins+' 分钟':'');
            new AdvancedMarkerElement({map,position:labelAt[Math.floor(labelAt.length/2)],content:badge,anchorLeft:"10px",anchorTop:"-50%",zIndex:2});
          }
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
        report(positioned=>parent.postMessage({routeDrawn:positioned,...(!positioned && {routeIssue:'temporary'})},'quandeck://app'));
      } else {
        report();
        parent.postMessage({routeDrawn:complete,...(temporary && {routeIssue:'temporary'})},'quandeck://app');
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
    function pin(i,position,rank) {
      const place=stops[i];
      let slot=marks.get(i);
      if(!slot){
        positions.push(position);
        const node=document.createElement('button');node.type='button';node.className=legs.length?'pin route-stop':'pin';
        const disc=document.createElement('span');disc.className='photo';disc.setAttribute('aria-hidden','true');
        const number=document.createElement('span');number.className='stop-number';number.textContent=String(i+1);
        disc.append(number);
        const name=document.createElement('span');name.className='name';name.textContent=place.label;
        node.append(disc,name);node.setAttribute('aria-label',legs.length?'第 '+(i+1)+' 站，'+place.label:place.label);node.setAttribute('aria-pressed',String(i===selected));
        node.onclick=()=>{
          select(i);
          parent.postMessage({stop:i,coordinate:{lat:slot.position.lat,lon:slot.position.lng,placeId:slot.placeId}},'quandeck://app');
        };
        const marker=new AdvancedMarkerElement({map,position,title:place.label,content:node,anchorLeft:legs.length?"-16px":"-8px",anchorTop:"-50%",zIndex:i===selected?1000:1});
        slot={node,disc,marker,rank,position};marks.set(i,slot);
      } else if(rank>slot.rank){
        slot.marker.position=position;slot.rank=rank;slot.position=position;
      }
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
      slot.disc.append(img);
      slot.disc.setAttribute('data-photo','true');
    }
    async function mark(place,i) {
      const known=Number.isFinite(place.lat)?{lat:place.lat,lng:place.lon}:undefined;
      const knownPhoto=legs.length && known ? commonsPhoto(place,known) : undefined;
      const id=JSON.stringify([place.label,place.address,place.placeId,place.lat,place.lon]);
      if(!found.has(id))found.set(id,findPlace(place));
      const fix=await found.get(id);
      if(!fix){
        parent.postMessage({needGuide:i},'quandeck://app');return;
      }
      const slot=pin(i,fix.position,3);
      slot.placeId=fix.id;
      if(!legs.length)return;
      const fallback=knownPhoto ?? commonsPhoto(place,fix.position);
      try {
        const imgUrl=await photoUrl(fix.photo);
        if(imgUrl){
          const img=await loadedImage(imgUrl);
          showAvatar(slot,img);
          for(const author of fix.photo.authorAttributions ?? []){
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
        const photo=await fallback;
        if(photo){
          showAvatar(slot,await loadedImage(photo.url));
          credit(photo.credit,photo.source);
        }
      } catch { /* Keep the numbered avatar if neither photo can be loaded. */ }
    }
    parent.postMessage({mapReady:true},'quandeck://app');
    if(noteMap.nativeJourneys && legs.length) void loadJourneys();
    let cursor=0;
    async function locateNext(){while(cursor<stops.length){const i=cursor++;await mark(stops[i],i);}}
    await Promise.all(Array.from({length:Math.min(3,stops.length)},locateNext));
    located=true;report();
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
    if(Number.isFinite(p.lat) && Number.isFinite(p.lon))return {location:{latLng:{latitude:p.lat,longitude:p.lon}}};
    return {address:[p.label,p.address].filter(Boolean).join(' ')};
  }
  const modes={walking:'WALK',driving:'DRIVE',transit:'TRANSIT',bicycling:'BICYCLE'};
  const leg=note.legs?.[0];
  const body={origin:waypoint(note.from),destination:waypoint(note.to),travelMode:modes[note.mode],languageCode:'zh-CN',
    polylineEncoding:'GEO_JSON_LINESTRING',computeAlternativeRoutes:true,polylineQuality:'HIGH_QUALITY'};
  if(leg?.departure && note.mode==='transit'){
    const days=(Date.parse(leg.departure)-Date.now())/86400000;
    if(days < -7 || days>100)return {routes:[],issue:'所选日期超出 Google 的班次查询范围。'};
    body.departureTime=new Date(leg.departure).toISOString();
  }
  const mask=['routes.polyline','routes.duration','routes.distanceMeters','routes.routeLabels','routes.warnings',
    'routes.localizedValues.transitFare','routes.legs.steps.travelMode','routes.legs.steps.staticDuration','routes.legs.steps.distanceMeters',
    'routes.legs.steps.transitDetails','routes.legs.steps.navigationInstruction'].join(',');
  const result=await request('https://routes.googleapis.com/directions/v2:computeRoutes',mask,body);
  return {routes:result.routes || [],source:'Google Maps',...(!result.routes?.length && {issue:'Google 暂未提供这段'+(note.mode==='transit'?'公共交通':'')+'路线。'})};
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
    .photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.name{max-width:140px;overflow:hidden;text-overflow:ellipsis}.kind{font:13px system-ui}
    .pin{background:none;border:0;box-shadow:none;padding:0;gap:3px;color:#181a20}.pin:after,.pin .kind{display:none}
    .pin .photo{width:15px;height:15px;box-sizing:border-box;border:2px solid #161b21;background:white;font-size:0;overflow:visible}
    .pin .photo img{display:none}.pin .name{padding:5px 9px;background:white;border-radius:999px;box-shadow:0 2px 5px #17212330}
    .pin[aria-pressed=true]{background:none}.pin[aria-pressed=true] .name{outline:1px solid #383d42}
    .pin.route-stop{gap:6px;padding:3px 9px 3px 3px;min-height:32px;border:1px solid #20212433;
      border-radius:999px;background:#fff;color:#202124;box-shadow:0 2px 5px #2021242e;max-width:178px}
    .route-stop .photo{flex:none;width:24px;height:24px;border:0;background:#eceeef;color:#202124;font-size:11px;overflow:hidden}
    .route-stop .photo img{display:none;border-radius:50%;pointer-events:none}
    .route-stop .photo[data-photo] img{display:block}
    .route-stop .photo[data-photo] .stop-number{visibility:hidden}
    .route-stop .name{padding:0;background:none;border-radius:0;box-shadow:none;outline:none}
    .route-stop[aria-pressed=true]{border-color:#202124}
    .route-stop[aria-pressed=true] .photo{background:#202124;color:#fff}
    .route-stop[aria-pressed=true] .name{outline:none}
    .place-visual #map>img{display:block;width:100%;height:100%;object-fit:cover}
    .visual-credit{position:absolute;bottom:0;left:0;right:0;padding:2px 4px;background:#fffe;display:flex;gap:2px 5px;flex-wrap:wrap;
      color:#252525;font:10px/1.2 system-ui}
    .visual-credit a{color:inherit}
    .leg-badge{pointer-events:none;max-width:165px;border:1px solid #83cbb0;border-radius:12px;padding:5px 8px;background:#e6f8ee;color:#07583c;box-shadow:0 2px 6px #18232124;font-weight:700}
    .leg-badge[data-color=amber]{background:#fff4d4;border-color:#f2bf5e;color:#704300}
    .leg-badge[data-color=walk]{background:white;border-color:#e8edf6;color:#1956d8}
    #map-controls:not([hidden]){position:absolute;inset:0;pointer-events:none}
    #map-controls button{pointer-events:auto;border:0;background:white;color:#171a21;padding:7px 11px}
    #map-controls div{position:absolute;display:grid;right:12px;bottom:64px;border-radius:10px;overflow:hidden;box-shadow:0 2px 7px #18232132}
    #map-controls div button{font-size:18px;min-width:34px}#map-controls div button+button{border-top:1px solid #e8e8eb}
    #map-layers{position:absolute;bottom:44px;left:10px;border-radius:10px;box-shadow:0 2px 7px #18232132}
    #map-controls button[aria-pressed=true]{background:#eee}
    #status,#retry,#credits{position:absolute;background:white;border:1px solid #ddd;border-radius:10px;padding:6px 10px;box-shadow:0 1px 5px #0002}
    #status{top:8px;left:10px;right:10px;width:fit-content;max-height:24%;overflow:auto;margin:auto}#retry{top:60px;left:45%}
    #credits{bottom:22px;left:8px;font-size:10px;max-width:85%;max-height:20%;overflow:auto}#sources a{display:block;color:inherit}
  </style><div id="map" aria-label="Google 地图"></div><p id="status" role="status">正在加载行程地图…</p><button id="retry" hidden>重试地图</button>
  <div id="map-controls" hidden><button id="map-layers" type="button" aria-pressed="false">◇ 图层</button><div><button id="map-plus" type="button" aria-label="放大地图">＋</button><button id="map-minus" type="button" aria-label="缩小地图">−</button></div></div>
  <details id="credits" hidden><summary>图片与路线来源</summary><div id="sources"></div></details><script nonce="${nonce}">(${runNoteMap.toString()})(${queryJourney.toString()},${referenceJourney.toString()});</script></html>`;
}
