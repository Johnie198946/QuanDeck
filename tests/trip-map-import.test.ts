import assert from 'node:assert/strict';
import {mapLink,amapPoint,mapLineStyle} from '../desktop/app/trip-map-link.mjs';
import {mapBatch,mapShareOnly,placeClip,checkedPlaceUrl,validatePlace} from '../src/data/tripPlaceCapture';
import {mainlandMapCenter,alternateTwoWheeler,amapLayers,changeMapRoute,endpointsOnly,importedRoute,nearbyLink,type MapRoutePreview} from '../src/data/tripMapImport';
import {railSource,publicTripLayers} from '../src/data/maps/publicTrip';
import {newStudio} from '../src/data/travelStudio';
import {arrivalDay,routeMinutes,routeHighlights,transitChanges} from '../src/data/tripRouteComparison';

for(const [lon,lat] of [[102.722277,25.015257],[102.698418,25.042276],[116.39,39.87]]){
  const point=amapPoint(lon+','+lat)!;
  const center=mainlandMapCenter(point.lat,point.lon)!;
  assert.ok(Math.abs(center.lon-lon)<.000001&&Math.abs(center.lat-lat)<.000001);
}
assert.equal(mainlandMapCenter(50,-1),undefined);
assert.equal(mainlandMapCenter(NaN,130),undefined);

const place='https://www.google.com/maps/place/'+encodeURIComponent('西浜湯')+'+'+encodeURIComponent('別館')+
  '/@35.0964379,132.349762,17z/data=!4m10!3d35.0963933!4d132.349665!16s%2Fg%2Fexample?entry=ttu&g_ep=abc';
const route='https://www.google.com/maps/dir/'+encodeURIComponent('大阪站 日本 Osaka, Kita Ward')+'/'+encodeURIComponent('京都站 日本 Kyoto, Shimogyo Ward')+
  '/@34.85,135.45,11z/data=!1d135.4959506!2d34.7024854!1sxyz!1d135.7587667!2d34.985849!3e3?entry=ttu';
const markdown=(url:string)=>'['+url+']('+url.replace(/&/g,'\\&')+')';
const clip=placeClip(markdown(place));
assert.equal(clip.fields.name,'西浜湯 別館');
assert.equal(clip.fields.coordinates,'35.0963933, 132.349665');
assert.equal(validatePlace(clip.fields),clip.fields.name);
assert.equal(checkedPlaceUrl(clip.fields.url!),clip.fields.url);
const link=mapLink(route);
assert.ok(link?.kind==='route');
assert.equal(link.mode,'transit');
assert.deepEqual(link.stops.map(s=>[s.label,s.lat,s.lon]),[['大阪站',34.7024854,135.4959506],['京都站',34.985849,135.7587667]]);
assert.deepEqual(mapBatch(markdown(place)+'【资料】；'+markdown(route)+'【车次】'),[clip.fields.url,link.url]);
assert.deepEqual(mapBatch(place+'\n'+place+'\n'+route),[clip.fields.url,link.url]);
assert.deepEqual(mapBatch(place+'\nhttps://news.example.org/'),[]);
assert.deepEqual(mapBatch(place+'\nhttps://uri.amap.com/marker?token=abc'),[]);
assert.deepEqual(placeClip(route).fields,{url:link.url});
const via=mapLink('https://www.google.com/maps/dir/?api=1&origin=A&waypoints=B%7CC&destination=D&travelmode=walking&destination_place_id=ChIJx');
assert.ok(via?.kind==='route');
assert.equal(via.mode,'walking');
assert.deepEqual(via.stops.map(s=>s.label),['A','B','C','D']);
assert.equal(via.stops[3].placeId,'ChIJx');
const camera=mapLink('https://www.google.com/maps/dir/A/B/@12,34,6z/data=!1d42!2d23!3e3');
assert.ok(camera?.kind==='route'&&camera.stops.every(p=>p.lat==null));
const point=amapPoint('116.397026,39.918058');
assert.ok(point?.approximate&&Math.abs(point.lon-116.3908)<.0002);
assert.deepEqual(amapPoint('116.397026,39.918058',true),{lat:39.918058,lon:116.397026});
const china=mapLink('https://uri.amap.com/navigation?from=116.42,39.91,A&to=116.38,39.87,B&mode=bus&coordinate=gaode');
assert.ok(china?.kind==='route'&&china.mode==='transit');
assert.deepEqual(china.stops.map(p=>p.label),['A','B']);
assert.equal(china.stops[0].gcj,'116.42,39.91');
const web='https://www.amap.com/ssr/';
const toAirport=web+'dir?dname=海湾机场T2航站楼&dlat=39.92&dlon=116.42&did=BEXAMPLE06&fname=我的位置&flat=39.870000012345&flon=116.390000012345';
const airportShare=toAirport+'&type=1&policy=0&dateTime=now';
for(const share of [place,route,airportShare,markdown(airportShare),markdown(airportShare)+' 和'+markdown(place),
  'https://surl.amap.com/demo','https://maps.app.goo.gl/example'])assert.equal(mapShareOnly(share),true);
for(const other of ['解释一下 '+route,place+' 有什么好玩的',airportShare+'&token=private',
  'https://www.amap.com.invalid/ssr/place/BEXAMPLE06','https://example.org/',place+'\n请比较一下'])assert.equal(mapShareOnly(other),false);
const driving=toAirport+'&type=0&policy=1',transit=toAirport+'&type=1&policy=0&dateTime=now';
const motorcycle=toAirport+'&type=4&policy=0';
for(const text of [motorcycle,markdown(motorcycle),new URL(motorcycle).href]){
  assert.ok(mapShareOnly(text));
  const link=placeClip(text).link;
  assert.ok(link?.kind==='route'&&link.mode==='motorcycling'&&link.provider==='amap');
  assert.equal(link.url,new URL(motorcycle).href);
  assert.equal(link.policy,'0');
  assert.equal(link.stops[0].gcj,'116.390000012345,39.870000012345');
  assert.equal(link.stops[1].poi,'BEXAMPLE06');
  const moto={...link,mode:link.mode,checkedAt:new Date().toISOString(),options:[],nearby:[]};
  assert.equal(endpointsOnly(moto),true);
  const bike=mapLink(alternateTwoWheeler(moto)?.url);
  assert.ok(bike?.kind==='route'&&bike.mode==='bicycling');
  assert.deepEqual(bike.stops,moto.stops);
  assert.equal(new URL(moto.url).searchParams.get('type'),'4');
  const leg={mode:link.mode,coordinates:link.stops.map(s=>[s.lon!,s.lat!] as [number,number]),stops:[]};
  const edges={...moto,options:[{mode:link.mode,steps:[leg],eta:'24分钟'}]};
  assert.equal(amapLayers(importedRoute(edges,0)).paths.length,0);
  leg.coordinates.splice(1,0,[116.4,39.9]);
  const full={...moto,options:[{mode:link.mode,steps:[leg],eta:'24分钟'}]};
  const studio=newStudio('海湾',true);
  changeMapRoute(studio,studio,full,0);
  const saved=structuredClone(studio.mapRoutes![0]);
  const track=amapLayers(importedRoute(saved,0)).paths[0];
  assert.equal(saved.mode,'motorcycling');
  assert.equal(track.mode,'motorcycling');
  assert.equal(track.style?.vehicle,'motorcycle');
  assert.ok(track.localOnly&&!track.schematic);
}
assert.deepEqual(mapBatch(markdown(motorcycle)+' 和'+markdown(transit)),[new URL(motorcycle).href,new URL(transit).href]);
const sub=web+'place/BEXAMPLE00/poi_detail?source=sub_poi_navi&name=海湾机场&id=BEXAMPLE06';
const examples=['Bay+Plaza购物中心','北岸自然保护区','滨海乐园','Sand+Bakery%28海湾店%29','湾前%28地铁站%29'].map((name,i)=>
  web+'place/'+(i===4?'BV99900001':'BEXAMPLE0'+(i+1))+'?source=map&name='+name);
const pasted=[...examples,sub,driving,transit].map(markdown).join('\u00a0和');
const batch=mapBatch(pasted);
assert.equal(batch.length,8);
assert.deepEqual(batch.slice(0,6).map(url=>placeClip(url,batch).fields.name),
  ['Bay Plaza购物中心','北岸自然保护区','滨海乐园','Sand Bakery(海湾店)','湾前(地铁站)','海湾机场T2航站楼']);
const child=placeClip(batch[5],batch);
assert.ok(child.link?.kind==='place'&&child.link.place.poi==='BEXAMPLE06'&&child.link.place.parentPoi==='BEXAMPLE00');
assert.ok(child.fields.coordinates);
assert.doesNotMatch(child.fields.url!,/flon|flat|39\.87|116\.39/);
assert.equal(placeClip(sub).fields.name,undefined);
assert.equal(placeClip(sub,[transit,driving.replace('T2','T9')]).fields.name,undefined);
assert.equal(placeClip(sub,[driving.replace('did','fid')]).fields.name,undefined);
assert.equal(mapLink(batch[6])?.kind,'route');
const trip=mapLink(batch[7]);
assert.ok(trip?.kind==='route'&&trip.mode==='transit'&&trip.when==='now'&&trip.policy==='0');
assert.equal(trip.stops[0].gcj,'116.390000012345,39.870000012345');
assert.equal(trip.stops[1].poi,'BEXAMPLE06');
assert.deepEqual(trip.stops.map(s=>s.label),['我的位置','海湾机场T2航站楼']);
assert.equal(mapLink(transit.replace('/ssr',''))?.kind,'route');
for(const invalid of [web+'place/XYZ',sub.replace('&id=','&other='),sub+'&id=BEXAMPLE04',motorcycle+'&type=1',motorcycle+'&policy=0',
  motorcycle.replace('type=4','type=04'),motorcycle.replace('type=4','type=5'),motorcycle+'&token=private',motorcycle+'&flon=116.5',
  transit+'&flat=7',transit.replace('type=1','type=9'),driving.replace('39.92','139.92'),driving.replace('dlon=','bad='),
  transit+'&coordinate=wgs84',transit+'&token=leak',web+'admin/console']){
  assert.equal(mapLink(invalid),undefined);
  assert.equal(placeClip(invalid).link,undefined);
}
const empty:MapRoutePreview={kind:'route',url:trip.url,mode:'transit',stops:trip.stops,provider:'amap',nearby:[],options:[],checkedAt:new Date().toISOString()};
const owner=newStudio('海湾',true);
assert.equal(endpointsOnly(empty),true);
assert.equal(endpointsOnly({...empty,stops:[trip.stops[1],trip.stops[0]]}),false);
changeMapRoute(owner,owner,empty,0);
const mark=owner.mapRoutes![0];
assert.equal(endpointsOnly(mark),true);
assert.equal(amapLayers(importedRoute(mark,0)).pins.length,2);
assert.equal(amapLayers(importedRoute(mark,0)).paths.length,0);
const [a,b]=trip.stops;
const data:MapRoutePreview={...empty,options:[{mode:'transit',eta:'13 分钟',fare:'¥6',steps:[{mode:'rail',stops:[],
  style:mapLineStyle('rail',{vehicle:'subway',color:'00876e'}),coordinates:[[a.lon!,a.lat!],[116.4,39.9],[b.lon!,b.lat!]]}]}]};
changeMapRoute(owner,owner,data,0,mark.version);
assert.throws(()=>changeMapRoute(owner,owner,empty,0,owner.mapRoutes![0].version),/已保留/);
const plan=importedRoute(owner.mapRoutes![0],0),layers=amapLayers(plan);
assert.equal(publicTripLayers(plan).pins.length,0);
assert.equal(layers.paths[0].points.length,3);
assert.equal(layers.paths[0].localOnly,true);
assert.equal(layers.paths[0].style?.color,'#00876e');
plan.legs![0].coordinates=[[b.lon!,b.lat!],[116.4,39.9],[a.lon!,a.lat!]];
assert.equal(amapLayers(plan).paths.length,0);
plan.legs![0].coordinates=[[a.lon!,a.lat!],[a.lon!,a.lat!],[b.lon!,b.lat!]];
assert.equal(amapLayers(plan).paths.length,0);
plan.legs![0].coordinates=[[0,1],[2,3]];
assert.equal(amapLayers(plan).paths.length,0);
assert.equal(placeClip('https://uri.amap.com/marker?position=116.397026,39.918058&name=北岸公园').fields.name,'北岸公园');
for(const url of ['https://surl.amap.com/xyz','https://maps.app.goo.gl/AbCde','https://goo.gl/maps/abc'])assert.equal(mapLink(url)?.kind,'short');
for(const url of ['https://maps.google.com.example.com/maps/place/A','file:///tmp/abc','https://www.google.com/url?q=x',
  'https://a:pw@www.google.com/maps/place/A','https://uri.amap.com/marker?key=x','https://www.google.com:4040/maps/dir/A/B',
  'https://www.google.com/maps/dir/A/B?url=https%3A%2F%2Flocalhost','https://www.google.com/maps/place/%3Cdiv%3E'])
  assert.equal(mapLink(url),undefined,url);

const track:[number,number][]=[[135.49,34.70],[135.58,34.86],[135.76,34.98]];
const line=mapLineStyle('rail',{vehicle:'train',color:'#1073c0',icon:'https://maps.gstatic.com/mapfiles/transit/iw2/svg/jp/K.svg'});
const preview:MapRoutePreview={provider:'google',kind:'route',url:link.url,mode:'transit',checkedAt:new Date().toISOString(),stops:link.stops,
  options:[{mode:'transit',eta:'30 分钟',fare:'JP¥580',via:'快车',steps:[{mode:'rail',service:'快车',stops:[],number:'121T',style:line,
    from:{name:'大阪',lat:34.70,lon:135.49,rail:true},to:{name:'京都',lat:34.98,lon:135.76,rail:true},
    railway:{company:'铁路',line:'本线',edition:'N02-25',points:track}}]},
    {mode:'transit',eta:'50 分钟',fare:'JP¥630',steps:[{mode:'walking',stops:[]},{mode:'rail',service:'市营线',stops:[],
      from:{name:'北口'},to:{name:'中间站'}},{mode:'walking',stops:[]},{mode:'bus',from:{name:'四条'},to:{name:'京都'},stops:[]}]}],
  nearby:[{name:'京都塔',image:'https://lh3.googleusercontent.com/p/temporary',rating:4.3}]};
const train=importedRoute(preview,0);
assert.equal(train.stops?.[0].openSource,railSource);
assert.equal(train.legs?.[0].transitMode,'RAIL');
assert.deepEqual(train.legs?.[0].coordinates,track);
assert.deepEqual(train.legs?.[0].style,line);
assert.deepEqual(publicTripLayers(train).paths[0].style,line);
assert.equal(publicTripLayers(train).paths[0].schematic,false);
const transfer=importedRoute(preview,1);
assert.deepEqual(transfer.stops?.map(p=>p.label),['大阪站','北口','中间站','四条','京都站']);
assert.deepEqual(transfer.legs?.map(p=>p.transitMode||p.mode),['walking','RAIL','walking','BUS']);
assert.deepEqual(transfer.stops?.map(p=>p.kind),[undefined,'车站','车站','公交站',undefined]);
assert.equal(mapLink(nearbyLink(preview.nearby[0],preview))?.kind,'place');
const s=newStudio('关西',true);
const original=JSON.stringify(s);
changeMapRoute(s,s,preview,1);
const saved=s.mapRoutes![0];
assert.equal(saved.selected,1);
assert.deepEqual(saved.options[0].steps[0].style,line);
assert.deepEqual(saved.options[1].steps.map(r=>r.style?.vehicle),['walking','train','walking','bus']);
assert.deepEqual(importedRoute(JSON.parse(JSON.stringify(saved)),0).legs?.[0].style,line);
assert.equal(saved.options[0].steps[0].number,'121T');
assert.doesNotMatch(JSON.stringify(s),/googleusercontent|temporary/);
assert.throws(()=>changeMapRoute(s,s,preview,0),/更新/);
assert.throws(()=>changeMapRoute(s,{briefRevision:10},preview,0,saved.version),/变更/);
changeMapRoute(s,s,preview,0,saved.version);
assert.equal(s.mapRoutes!.length,1);
assert.throws(()=>changeMapRoute(s,s,preview,null,saved.version),/更新/);
changeMapRoute(s,s,preview,null,s.mapRoutes![0].version);
assert.equal(JSON.stringify(s),original);
console.log('Map links, true pins, route alternatives, station transfers, railway shapes, line styles, selection and stale guards passed');

const hotels='https://www.google.com/maps/search/hotel/@39.747406,141.0964464,11z/data=!3m1!4b1';
assert.deepEqual(placeClip(hotels).fields,{url:hotels});
assert.deepEqual(mapBatch(markdown(place)+' 和'+markdown(hotels)+'和'+markdown(route)),[clip.fields.url,hotels,link.url]);
const postal=mapLink('https://www.google.com/maps/dir/'+encodeURIComponent('新青森 〒038-0003 Aomori')+'/'+
  encodeURIComponent('函馆站前、〒040-0063 Hokkaido')+'/data=!1d140.69!2d40.82!1d140.72!2d41.77!3e3');
assert.ok(postal?.kind==='route');
assert.deepEqual(postal.stops.map(s=>s.label),['新青森','函馆站前']);
const stationOnly=structuredClone(preview);
delete stationOnly.options[0].steps[0].railway;
const stationLayers=publicTripLayers(importedRoute(stationOnly,0));
assert.equal(stationLayers.paths.length,0);
assert.equal(stationLayers.requests[0].mode,'rail');
assert.deepEqual(stationLayers.requests[0].style,line);

{
  const a={...preview.options[0],eta:'5 小时 18 分钟',departure:'23:53',arrival:'05:11',fare:'JP¥6,280起'};
  const b={...preview.options[1],eta:'1 小时 02 分钟',departure:'05:46',arrival:'06:48',fare:'JP¥7,080起'};
  assert.equal(routeMinutes('1時間2分'),62);
  assert.equal(routeMinutes('1 hr 2 mins'),62);
  assert.equal(routeMinutes('大约 2 分钟、120 米'),2);
  assert.equal(routeMinutes('7分钟，1.1 公里'),7);
  assert.equal(routeMinutes('5 分钟到站'),undefined);
  assert.equal(routeMinutes('3 stops'),undefined);
  assert.equal(arrivalDay(a),'次日');
  assert.equal(arrivalDay(b),undefined);
  assert.equal(arrivalDay({...a,eta:'15 分钟'}),undefined);
  assert.equal(transitChanges(a),'直达');
  assert.equal(transitChanges(b),'换乘 1 次');
  assert.deepEqual(routeHighlights([a,b]).map(x=>[x.label,x.index]),[['最快',1],['最低起价',0]]);
  assert.deepEqual(routeHighlights([a,{...b,fare:'¥50'}]).map(x=>x.label),['最快']);
  assert.deepEqual(routeHighlights([a,{...b,fare:'JP¥8,000'}]).map(x=>x.label),['最快']);
  assert.deepEqual(routeHighlights([a,{...b,fare:undefined,eta:'未提供'}]),[]);
  assert.deepEqual(routeHighlights([a,{...a,fare:'JP¥8,000起',fareBasis:'其他舱位'}]),[]);
  assert.deepEqual(routeHighlights([a,a]),[]);
}
