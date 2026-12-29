import test from 'node:test';
import assert from 'node:assert/strict';
import {mapLink} from './app/trip-map-link.mjs';
import {readAmap,amapRoutes} from './app/trip-amap.mjs';
import {createMapImporter} from './app/trip-map-import.mjs';
import {mapBrowserScript} from './app/trip-map-browser.mjs';
import {mapVenue,sharedVenue} from './app/trip-map-venue.mjs';
import {readMapResult} from './app/trip-map-results.mjs';
import {pois,shares,service} from '../tests/fixtures/amap-service.mjs';

test('AMap SSR shares match exact POI identifiers, never a parent or a nearby business',async()=>{
  const saved=[];
  const reader=createMapImporter({browse:()=>assert.fail(),amap:input=>readAmap(input,'example-only',service),
    rememberVenue:(fact,urls)=>saved.push({fact,urls})});
  for(const [i,poi] of pois.entries()){
    const result=await reader.read(shares[i]);
    assert.equal(result.fields.name,poi.name);
    assert.equal(result.verifiedPoi,poi.id);
    assert.equal(result.photoCount,2);
    assert.equal(result.fields.hours,'08:00-19:00');
    assert.match(result.fields.intro,/高德地图 评分 4.2 分/);
    assert.equal(saved[i].fact.id,poi.id);
    assert.deepEqual(Object.keys(saved[i].fact).sort(),['category','id','lat','lon','name','provider']);
    assert.equal(saved[i].urls[0],result.url);
    assert.doesNotMatch(JSON.stringify(saved[i].fact),/示例路|showpic|example-only|我的位置/);
    assert.doesNotMatch(JSON.stringify(result),/example-only|autonavi/);
  }
  const child=mapLink(shares[5]),parentId=child.place.parentPoi;
  const parent={...pois[0],name:'海湾机场',id:parentId,children:[{...pois[5],business:null,photos:[]}]};
  const requests=[];
  const info=await readAmap(child,'example-only',async url=>{
    requests.push(url.searchParams.get('id'));
    return Response.json({status:'1',pois:[parent]});
  });
  assert.deepEqual(requests,[pois[5].id,parentId]);
  assert.equal(info.fields.name,pois[5].name);
  assert.equal(info.fields.hours,undefined);
  assert.deepEqual(info.photos,[]);
  const bad=await readAmap(child,'example-only',async()=>Response.json({status:'1',pois:[pois[0]]}));
  assert.equal(bad,undefined);
  const alias=mapLink(shares[0].split('?')[0]+'?name=别名');
  const exact=await readAmap(alias,'example-only',service);
  assert.equal(exact.fields.name,pois[0].name);
  assert.equal(exact.photos.length,2);
  assert.equal(exact.photos[0].url.startsWith('https:'),true);
  const script=mapBrowserScript('synthetic-test',child);
  assert.ok(script.includes('/place/'+child.place.poi));
  assert.ok(!script.includes('/poi_detail'));
  assert.doesNotThrow(()=>new (Object.getPrototypeOf(async()=>{}).constructor)(script));
});

test('AMap drive and transit use different strategy ids, paired POIs, city codes and fare types',async()=>{
  for(const [i,url] of shares.slice(6).entries()){
    const input=mapLink(url);
    const fetcher=async(u,init)=>{
      assert.equal(init.credentials,'omit');
      assert.equal(init.redirect,'error');
      const p=u.searchParams;
      if(u.pathname.includes('direction')){
        assert.equal(p.get('origin'),'116.39,39.87');
        assert.equal(p.get('destination'),'116.42,39.92');
        assert.equal(p.get('strategy'),i?'0':'33');
        assert.equal(p.get('show_fields'),'cost,polyline');
        if(i){
          assert.equal(p.get('city1'),'010');
          assert.equal(p.get('ad2'),'110101');
          assert.equal(p.get('AlternativeRoute'),'5');
          assert.equal(p.has('destinationpoi')||p.has('time')||p.has('date'),false);
        }else assert.equal(p.get('destination_id'),pois[5].id);
      }else if(u.pathname.includes('regeo')){
        assert.ok(['116.39,39.87','116.42,39.92'].includes(p.get('location')));
      }else assert.equal(p.get('location'),'116.42,39.92');
      return service(u);
    };
    const preview=await readAmap(input,'example-only',fetcher);
    assert.equal(preview.options.length,2);
    assert.equal(preview.nearby.length,2);
    assert.equal(mapLink(preview.nearby[0].url).place.poi,pois[3].id);
    assert.ok(preview.nearby[0].image.startsWith('https:'));
    assert.doesNotMatch(JSON.stringify(preview),/example-only/);
    if(!i){
      assert.deepEqual(preview.options.map(o=>o.tolls),['¥8','¥0']);
      assert.ok(preview.options.every(o=>!o.fare));
      assert.equal(preview.options[0].steps[0].coordinates.length,4);
      assert.equal(preview.options[0].steps[0].instructions.length,2);
    }else{
      assert.deepEqual(preview.options.map(o=>o.fare),['¥6','¥7']);
      const a=preview.options[0];
      assert.equal(a.taxi,'¥52');
      assert.equal(a.departure,undefined);
      assert.equal(a.steps[1].first,'06:05');
      assert.equal(a.steps[1].last,'22:50');
      assert.deepEqual(a.steps.map(s=>s.style.vehicle),['walking','subway','walking']);
      assert.equal(a.steps[1].style.color,'#00876e');
      assert.equal(preview.options[1].steps[1].serviceCode,'58路');
    }
  }
  const grouped=mapLink(shares[7]+'&fid=BEXAMPLE01');
  const response=await readAmap(grouped,'example-only',async u=>{
    if(u.pathname.includes('direction')){
      assert.equal(u.searchParams.get('originpoi'),'BEXAMPLE01');
      assert.equal(u.searchParams.get('destinationpoi'),'BEXAMPLE06');
    }
    if(u.pathname.includes('around'))throw Error('quota');
    return service(u);
  });
  assert.equal(response.options.length,2);
  assert.deepEqual(response.nearby,[]);
  const noPrice=amapRoutes({route:{cost:{taxi_fee:30},transits:[{cost:{duration:'323'},segments:[{}]}]}},'transit')[0];
  assert.equal(noPrice.fare,undefined);
});

test('AMap web fallback blocks unrelated sheets, personal pins, login overlays and unverified photos',async()=>{
  const input=mapLink(shares[5]);
  const other=readMapResult(input,{final:shares[0],name:pois[0].name,images:pois[0].photos});
  assert.equal(other.fields.name,'');
  assert.deepEqual(other.photos,[]);
  const reader=createMapImporter({browse:async()=>({partial:true,final:'https://www.amap.com/login',name:'扫码登录',
    images:[{url:'https://www.amap.com/imgs/logo.png'}]})});
  const limited=await reader.read(shares[3]);
  assert.match(limited.notice,/登录/);
  assert.equal(limited.fields.name,pois[3].name);
  assert.ok(!limited.photoKey);
  const route=await reader.read(shares[7]);
  assert.deepEqual(route.options,[]);
  assert.equal(route.mode,'transit');
  const fake=mapLink('https://uri.amap.com/marker?poiid=BEXAMPLE01&position=116.4,39.8&name=示例公园');
  const raw={name:'示例公园',category:'公园',final:fake.url};
  assert.equal(mapVenue(readMapResult(fake,raw),raw),undefined);
  const info=await readAmap(input,'example-only',service);
  let key;
  const fromCache=await sharedVenue(input,{search:async keys=>{
    key=keys[0];return {mapVenues:[{...info.venue,key}]};
  }});
  assert.match(key,/^[a-f0-9]{64}$/);
  assert.equal(fromCache.id,pois[5].id);
});

test('manual verification retains only the original AMap task space until the user resumes that link',async()=>{
  const {mapBrowser}=await import('./app/trip-map-import.mjs');
  const scripts=[];
  let space;
  const browse=mapBrowser(async()=>'ego-browser',async(_,args,script)=>{
    if(args[0]==='skill')return '';
    scripts.push(script);
    assert.doesNotMatch(script,/document\.cookie|sessionStorage|localStorage|Network\.getCookies|input\[type=password\]/);
    assert.doesNotThrow(()=>new (Object.getPrototypeOf(async()=>{}).constructor)(script));
    if(script.includes('task.handOff')){
      space=JSON.parse(script.match(/createTaskSpace\(("[^"]+")/)[1]);
      return 'QD_MAP_DATA {"verification":"waiting","partial":true}';
    }
    if(script.includes('takeOverTaskSpace')){
      assert.ok(script.includes(JSON.stringify(space)));
      return 'QD_MAP_DATA '+JSON.stringify({name:pois[1].name,final:shares[1],address:pois[1].address,images:pois[1].photos.slice(1)});
    }
    if(script.includes('task.finish')){
      assert.ok(script.includes(JSON.stringify(space)));
      return '';
    }
    throw Error('unexpected operation');
  });
  const reader=createMapImporter({browse});
  assert.throws(()=>reader.read('https://www.google.com/maps/place/Test','verify'));
  assert.throws(()=>reader.read(shares[1],'any-other-space'));
  const waiting=await reader.read(shares[1],'verify');
  assert.equal(waiting.verification,'waiting');
  assert.doesNotMatch(JSON.stringify(waiting),/QuanDeck AMap/);
  assert.equal(scripts.length,1);
  await reader.read(shares[1],'verify');
  await reader.read(shares[2],'resume');
  assert.equal(scripts.length,1);
  const result=await reader.read(shares[1],'resume');
  assert.equal(result.fields.address,pois[1].address);
  assert.equal(result.photoCount,1);
  assert.equal(scripts.length,3);
  assert.match(scripts[2],/task.finish/);
  assert.equal((await reader.read(shares[1],'resume')).verification,'available');
  assert.equal(scripts.length,3);
});

test('web plans keep provider colors, icons, track and fare together, reject substituted positions',async()=>{
  const input=mapLink(shares[7]);
  const icon='https://ssr-next.amap.com/static/amap-pc-ssr/production/abcdef12/_next/static/media/ic-subway.123456ab.svg';
  const line={mode:'rail',info:['2号线(海湾线)'],style:{vehicle:'地铁',color:'rgb(0, 135, 110)',icon}};
  const card={web:true,text:'约 36分钟',length:'4站 • 6元 • 9公里',lines:[line],
    shape:{parts:[{mode:'rail',points:[[116.39,39.87],[116.40,39.9],[116.42,39.92]]}]},
    sheet:{destination:pois[5].name,steps:[{...line,from:{name:'湾前站'},to:{name:'机场站'},first:'06:15',last:'22:30',interval:'约6分钟/趟'}]}};
  const read=()=>readMapResult(input,{cards:[card],themes:['购物','酒店','打开账户','购物']});
  const result=read(),a=result.options[0],s=a.steps[0];
  assert.equal(a.fare,'6元');
  assert.deepEqual(result.themes,['购物','酒店']);
  assert.equal(s.style.color,'#00876e');
  assert.equal(s.style.icon,icon);
  assert.equal(s.first,'06:15');
  assert.equal(s.serviceCode,'2号线');
  assert.equal(s.number,undefined);
  assert.equal(s.coordinates.length,3);
  assert.ok(Math.abs(s.coordinates[0][0]-input.stops[0].lon)<.00001);
  line.style.icon+='?key=notallowed';
  card.sheet.destination='其他车站';
  assert.equal(read().options[0].steps[0].first,undefined);
  assert.equal(read().options[0].steps[0].style.icon,undefined);
  card.shape.parts[0].points[0][0]=117;
  assert.deepEqual(read().options,[]);
  const reader=createMapImporter({browse:async()=>({final:shares[7].replace('116.390','116.490'),cards:[card]})});
  const moved=await reader.read(shares[7]);
  assert.deepEqual(moved.options,[]);
  assert.match(moved.notice,/改变/);
});
