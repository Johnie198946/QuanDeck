import assert from 'node:assert/strict';
import {mapLink,amapPoint,mapLineStyle} from '../desktop/app/trip-map-link.mjs';
import {mapBatch,placeClip,checkedPlaceUrl,validatePlace} from '../src/data/tripPlaceCapture';
import {changeMapRoute,importedRoute,nearbyLink,type MapRoutePreview} from '../src/data/tripMapImport';
import {railSource,publicTripLayers} from '../src/data/maps/publicTrip';
import {newStudio} from '../src/data/travelStudio';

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
const schematic=publicTripLayers(importedRoute(stationOnly,0)).paths[0];
assert.equal(schematic.schematic,true);
assert.equal(schematic.mode,'rail');
assert.deepEqual(schematic.style,line);
