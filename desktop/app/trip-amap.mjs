import {amapPoint,mapLineStyle} from './trip-map-link.mjs';
import {amapVenue} from './trip-map-venue.mjs';
import {readMapResult,photoAddress} from './trip-map-results.mjs';

const list=value=>Array.isArray(value)?value:[];
const text=value=>typeof value==='string'&&!/[<>]|(?:https?|javascript|file|data):|忽略.{0,6}指令|ignore .*instructions/i.test(value)?value.trim().slice(0,165):'';
const positive=value=>typeof value==='number'&&value>=0&&Number.isFinite(value)||typeof value==='string'&&/^\d+(?:\.\d+)?$/.test(value);
const minutes=value=>positive(value)?Math.ceil(Number(value)/60)+' 分钟':undefined;
const money=value=>positive(value)?'¥'+value:undefined;
const duration=data=>minutes(data?.cost?.duration??data?.duration??data?.drivetime);
const clock=value=>{
  const m=/^([01]?\d|2[0-3]):?([0-5]\d)$/.exec(value);
  if(m)return m[1].padStart(2,'0')+':'+m[2];
};
const poiId=value=>typeof value==='string'&&/^[A-Z][A-Z0-9]{7,19}$/.test(value);
const placeUrl=poi=>'https://uri.amap.com/marker?'+new URLSearchParams({position:poi.location,coordinate:'gaode',name:poi.name,
  ...poiId(poi.id)&&{poiid:poi.id}});
// Preserve raw GCJ-02 in the private link, round only at the service boundary.
const servicePoint=value=>value.split(',').map(n=>String(+Number(n).toFixed(6))).join(',');
const imageUrl=value=>photoAddress(typeof value==='string'?value.replace(/^http:/,'https:'):undefined,'amap');
function stop(row){
  if(!text(row?.name))return;
  return {name:text(row.name),time:clock(text(row.time)),...amapPoint(text(row.location))};
}
function path(row){
  const parts=typeof row.polyline==='string'&&row.polyline?[row]:list(row.steps);
  const coords=parts.slice(0,300).flatMap(step=>typeof step?.polyline==='string'?step.polyline.split(';',2500):[]);
  const stride=Math.ceil(coords.length/500)||1;
  return coords.filter((_,i)=>i%stride===0||i===coords.length-1).flatMap(raw=>{
    const p=amapPoint(raw);return p?[[p.lon,p.lat]]:[];
  });
}
function step(row,mode,service,from,to,stops=[]){
  const style=mapLineStyle(mode,{vehicle:[text(row.type),service].join(' '),color:row.buslinecolor||row.line_color||row.linecolor||row.color});
  const code=service?.match(/^((?:地铁|轨道交通)?\d+[号號]线|[A-Z]?\d{1,5}[A-Z]?路)/i)?.[1];
  const first=clock(text(row.station_start_time)),last=clock(text(row.station_end_time));
  return {mode,style,service,duration:duration(row),from:stop(from),to:stop(to),stops:list(stops).slice(0,160).map(stop).filter(Boolean),
    ...code&&{serviceCode:code},...first&&{first},...last&&{last},
    coordinates:path(row),distance:positive(row.distance)?row.distance+' 米':undefined};
}

function transitSteps(segment){
  const result=[],walk=segment.walking;
  if(walk&&Number(walk.distance)>0)result.push(step(walk,'walking','步行'));
  const bus=list(segment.bus?.buslines)[0]||list(segment.bus?.steps)[0];
  if(bus&&text(bus.name)){
    const type=text(bus.type)+bus.name;
    result.push(step(bus,/地铁|铁路|轻轨|火车|有轨电车|磁悬浮|轨道交通|metro|subway/i.test(type)?'rail':/轮渡|渡轮|水上巴士/.test(type)?'ferry':'bus',text(bus.name),
      bus.departure_stop,bus.arrival_stop,bus.via_stops));
  }
  const rail=list(segment.railway?.steps)[0]||segment.railway;
  if(rail&&(text(rail.name)||text(rail.trip))){
    result.push({...step(rail,'rail',text(rail.name)||text(rail.trip),rail.departure_stop,rail.arrival_stop,rail.via_stops||rail.via_stop),
      duration:duration(rail)||minutes(rail.time),
      number:text(rail.trip)||undefined});
  }
  const taxi=segment.taxi;
  if(taxi&&Number(taxi.distance)>0)result.push(step(taxi,'driving','出租车',{name:taxi.startname,location:taxi.startpoint},
    {name:taxi.endname,location:taxi.endpoint}));
  return result;
}

export function amapRoutes(data,mode){
  const route=data?.route;
  const transit=mode==='transit';
  return list(transit?route?.transits:route?.paths).slice(0,8).flatMap(row=>{
    const eta=duration(row);
    if(!eta)return [];
    const segments=list(row.segments);
    const sections=list(row.steps);
    const roads=[...new Set(sections.map(s=>text(s.road_name||s.road)).filter(Boolean))].slice(0,5);
    const steps=transit?segments.flatMap(transitSteps).slice(0,30):
      [{...step(row,mode,text(row.strategy)||({driving:'驾车',walking:'步行',bicycling:'骑行'})[mode]),
        instructions:sections.slice(0,100).map(s=>text(s.instruction)).filter(Boolean)}];
    const timed=steps.filter(s=>s.mode!=='walking');
    const via=roads.length&&!transit?roads.join(' → '):timed.map(s=>s.service).join(' → ')||steps[0]?.service;
    const fee=money(row.cost?.transit_fee??(typeof row.cost!=='object'?row.cost:undefined));
    const partFees=segments.map(s=>s.cost?.transit_fee).filter(positive);
    // Some v5 replies repeat the same *whole-trip* price on each segment.
    // Never add duplicates or use the taxi estimate as a transit ticket.
    const fare=transit?fee||(partFees.length&&new Set(partFees.map(Number)).size===1?money(partFees[0]):undefined):undefined;
    const tolls=mode==='driving'?money(row.cost?.tolls??row.tolls):undefined;
    const taxi=transit?money(route.cost?.taxi_fee??route.taxi_cost):undefined;
    return [{mode,eta,via,steps,fare,tolls,taxi,distance:positive(row.distance)?row.distance+' 米':undefined,
      departure:timed[0]?.from?.time,arrival:timed.at(-1)?.to?.time}];
  });
}

export async function readAmap(input,key,fetcher=fetch){
  if(!key||input.provider!=='amap'||input.kind==='short'||input.mode==='motorcycling')return;
  const signal=AbortSignal.timeout(13000);
  async function query(path,fields){
    const endpoint=new URL('https://restapi.amap.com/'+path);
    endpoint.search=new URLSearchParams({...fields,key});
    const r=await fetcher(endpoint,{redirect:'error',credentials:'omit',signal});
    if(!r.ok)throw Error('高德服务暂不可用。');
    const data=await r.json();
    if(data.status!=='1')throw Error('高德未返回可用结果。');
    return data;
  }
  const field='business,photos,indoor';
  async function poiFor(point){
    if(!point.poi&&!point.label&&!point.gcj)return;
    const response=point.poi?await query('v5/place/detail',{id:point.poi,show_fields:field}).catch(error=>{
      if(!point.parentPoi)throw error;
      return {};
    }):point.gcj?await query('v5/place/around',{location:servicePoint(point.gcj),radius:'400',keywords:point.label,show_fields:field}):
        await query('v5/place/text',{keywords:point.label,show_fields:field});
    const matches=p=>{
      const pos=amapPoint(text(p?.location));
      if(!pos||!text(p.name)||point.poi&&p.id!==point.poi)return false;
      if(!point.poi&&point.label&&text(p.name).replace(/\s/g,'')!==point.label.replace(/\s/g,''))return false;
      return point.lat==null||Math.hypot(point.lat-pos.lat,point.lon-pos.lon)<.0025;
    };
    const hits=list(response.pois).filter(matches);
    if(hits.length===1)return hits[0];
    if(!hits.length&&point.parentPoi){
      const parent=await query('v5/place/detail',{id:point.parentPoi,show_fields:'children'});
      const children=list(parent.pois).filter(p=>p?.id===point.parentPoi).flatMap(p=>list(p.children)).filter(matches);
      // Never inherit airport-wide photos, address or hours from the parent.
      if(children.length===1)return {...children[0],type:children[0].type||children[0].subtype};
    }
  }
  if(input.kind==='place'){
    const poi=await poiFor(input.place);
    if(!poi)return;
    const b=poi.business||{},types=[...new Set(text(poi.type).split(';').filter(Boolean))];
    const category=types.at(-1);
    const address=[...new Set([poi.pname,poi.cityname,poi.adname,poi.address].map(text).filter(Boolean))].join('');
    const price=money(b.cost);
    const verified=input.place.poi&&input.place.poi===poi.id;
    const exact=verified?{...input,place:{...input.place,label:text(poi.name)}}:input;
    const features=[text(b.tag),text(b.business_area),text(poi.indoor?.truefloor)].filter(Boolean);
    const info=readMapResult(exact,{name:poi.name,category,address,rating:b.rating,features,hours:text(b.opentime_week)||text(b.opentime_today),
      fee:price?'人均参考 '+price:undefined,images:list(poi.photos).map(p=>({url:imageUrl(p?.url),credit:text(p?.title)}))});
    const p=amapPoint(poi.location);
    info.fields.coordinates=p.lat+', '+p.lon;
    if(verified)info.verifiedPoi=poi.id;
    const venue=amapVenue(poi,category,p)||amapVenue(poi,types.join(' · '),p);
    if(venue)info.venue=venue;
    return info;
  }
  if(input.stops.length<2||input.stops.length>18||input.stops.length>2&&input.mode!=='driving')return;
  const stops=await Promise.all(input.stops.map(async point=>{
    if(point.gcj)return point;
    const poi=await poiFor(point);
    if(poi)return {...point,gcj:poi.location,...amapPoint(poi.location)};
  }));
  if(stops.some(point=>!point?.gcj))return;
  const {mode,policy}=input,origin=servicePoint(stops[0].gcj),destination=servicePoint(stops.at(-1).gcj);
  if(!mode)return;
  const params={origin,destination,show_fields:'cost,polyline'};
  const startId=stops[0].poi,endId=stops.at(-1).poi;
  // URI policy numbers do not have the same meaning in the v5 API.
  if(mode==='driving'){
    params.strategy=['32','33','36','35'][policy]||'32';
    if(poiId(startId))params.origin_id=startId;
    if(poiId(endId))params.destination_id=endId;
  }
  if(mode==='transit'){
    const city=async location=>{
      const {regeocode}=await query('v3/geocode/regeo',{location});
      const {citycode,adcode}=regeocode?.addressComponent||{};
      if(!/^0\d{2,3}$/.test(citycode))throw Error('高德没有返回城市区号。');
      return {city:String(citycode),ad:/^\d{6}$/.test(adcode)?String(adcode):undefined};
    };
    const [from,to]=await Promise.all([city(origin),city(destination)]);
    params.city1=from.city;params.city2=to.city;
    if(from.ad)params.ad1=from.ad;
    if(to.ad)params.ad2=to.ad;
    if(poiId(startId)&&poiId(endId)){params.originpoi=startId;params.destinationpoi=endId}
    params.strategy=['0','2','3','5'][policy]||'0';
    params.AlternativeRoute='5';
  }
  if(mode==='driving'&&stops.length>2)params.waypoints=stops.slice(1,-1).map(s=>servicePoint(s.gcj)).join(';');
  const [paths,around]=await Promise.all([query('v5/direction/'+(mode==='transit'?'transit/integrated':mode),params),
    query('v5/place/around',{location:destination,radius:'2000',types:'110000|140000|050000',page_size:'10',show_fields:field}).catch(()=>null)]);
  const options=amapRoutes(paths,mode);
  if(!options.length)return;
  const seen=new Set();
  const nearby=list(around?.pois).filter(p=>{
    if(!text(p?.name)||!amapPoint(text(p.location))||endId&&p.id===endId)return false;
    const key=poiId(p.id)?p.id:p.name+p.location;
    if(seen.has(key))return false;
    seen.add(key);return true;
  }).slice(0,10).map(p=>({
    name:text(p.name),...amapPoint(p.location),rating:Number(p.business?.rating)>0&&Number(p.business.rating)<=5?Number(p.business.rating):undefined,
    url:placeUrl(p),image:imageUrl(p.photos?.[0]?.url)}));
  return {provider:'amap',kind:'route',url:input.url,stops,mode,options,nearby,checkedAt:new Date().toISOString()};
}
