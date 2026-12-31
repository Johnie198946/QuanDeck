import test from 'node:test';
import assert from 'node:assert/strict';
import {mapLink} from './app/trip-map-link.mjs';
import {readAmap,amapRoutes} from './app/trip-amap.mjs';
import {createMapImporter} from './app/trip-map-import.mjs';
import {mapBrowserScript} from './app/trip-map-browser.mjs';
import {amapBlocked,readAmapPlans} from './app/trip-amap-web.mjs';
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

test('AMap keeps textual directions across incomplete or discontinuous road geometry',()=>{
  const drive=(...parts)=>amapRoutes({route:{paths:[{duration:600,
    steps:parts.map(polyline=>({polyline,instruction:'在路口左转'}))}]}},'driving')[0].steps[0];
  const first='116.39,39.87;116.4,39.89',second='116.4000,39.89;116.42,39.92';
  assert.equal(drive(first,second).coordinates.length,3);
  for(const segments of [[first,'116.41,39.9;116.42,39.92'],[first,undefined,second],
    [first,'116.4,39.89;bad;116.41,39.9;116.42,39.92']]){
    const item=drive(...segments);
    assert.deepEqual(item.coordinates,[]);
    assert.equal(item.instructions.length,segments.length);
  }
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
      }else assert.fail('No destination category request is needed for a route');
      return service(u);
    };
    const preview=await readAmap(input,'example-only',fetcher);
    assert.equal(preview.options.length,2);
    assert.deepEqual(preview.nearby,[]);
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
  assert.doesNotMatch(limited.notice,/登录|验证/);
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

test('verification stays inside one pending read, without exposing a browser handle to the editor',async()=>{
  const {mapBrowser}=await import('./app/trip-map-import.mjs');
  const scripts=[];
  let finish;
  const approve=new Promise(resolve=>{finish=resolve});
  const browse=mapBrowser(async()=>'ego-browser',async(_,args,script)=>{
    if(args[0]==='skill')return '';
    scripts.push(script);
    assert.doesNotMatch(script,/document\.cookie|sessionStorage|localStorage|Network\.getCookies|input\[type=password\]|takeOverTaskSpace/);
    if(script.includes('task.finish'))return '';
    assert.match(script,/task\.handOff\(\)[\s\S]*task\.waitForControl/);
    await approve;
    return 'QD_MAP_DATA '+JSON.stringify({returned:true,name:pois[1].name,final:shares[1],address:pois[1].address,images:pois[1].photos.slice(1)});
  });
  const reader=createMapImporter({browse});
  assert.throws(()=>reader.read(shares[1],'resume'));
  const first=reader.read(shares[1]);
  const second=reader.read(shares[1]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(scripts.length,1);
  finish();
  const result=await first;
  assert.deepEqual(result,await second);
  assert.equal(result.returned,true);
  assert.equal(result.fields.address,pois[1].address);
  assert.equal(result.photoCount,1);
  assert.doesNotMatch(JSON.stringify(result),/QuanDeck Maps|我已验证|验证后继续/);
  assert.equal(scripts.length,2);
  assert.match(scripts[1],/task.finish/);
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
  assert.equal(result.themes,undefined);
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

test('SSR motorcycle and bicycle keep their own tab, icons and tracks without substituting a car',async()=>{
  const motor=shares[6].replace('type=0&policy=1','type=4&policy=0'),bicycle=motor.replace('type=4','type=3');
  const input=mapLink(motor),bike=mapLink(bicycle);
  const icon='https://ssr-next.amap.com/static/amap-pc-ssr/production/123abcde/_next/static/media/ic-motor-s.123456fa.svg';
  const card={web:true,selected:'motorcycling',text:'55分钟\n10.1公里',length:'10.1公里',icon,via:'途经：示例路',
    shape:{drive:[[116.39,39.87],[116.40,39.91],[116.42,39.92]],instructions:['沿示例路直行','右转']}};
  let keys=0,access=0;
  assert.equal(await readAmap(input,'example-only',async()=>{keys++}),undefined);
  const reader=createMapImporter({amap:async()=>{keys++},browse:async p=>{
    access++;return {final:p.url,cards:[card,{...card,selected:'driving'}]};
  }});
  const result=await reader.read(motor);
  assert.equal(keys,0);
  assert.equal(access,1);
  assert.equal(result.options.length,1);
  const leg=result.options[0].steps[0];
  assert.equal(leg.mode,'motorcycling');
  assert.equal(leg.style.vehicle,'motorcycle');
  assert.equal(leg.style.icon,icon);
  assert.equal(result.options[0].fare,undefined);
  assert.equal(leg.coordinates.length,3);
  assert.equal(leg.instructions.length,2);
  assert.deepEqual(readMapResult(bike,{cards:[card]}).options,[]);
  assert.equal(readMapResult(input,{cards:[{...card,icon:icon+'?token=not-allowed'}]}).options[0].steps[0].style.icon,undefined);
  const reply=await readAmap(bike,'example-only',async url=>{
    if(url.pathname.endsWith('around'))return service(url);
    assert.equal(url.pathname,'/v5/direction/bicycling');
    return Response.json({status:'1',route:{paths:[{cost:{duration:'600'},distance:'2800',steps:[]}]}});
  });
  assert.equal(reply.options[0].steps[0].style.vehicle,'cycling');
  assert.equal(reply.options[0].eta,'10 分钟');
});

test('a genuine gate brings the original page forward and waits for Ego to return control',async()=>{
  const {mapBrowser}=await import('./app/trip-map-import.mjs');
  const input=mapLink(shares[6]);
  const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
  async function scenario({change=url=>url,abandon=false,transient=false,blockedTwice=false}={}){
    const events=[];
    let current,owned=true,blocked=true,visits=0,checks=0,ready=0;
    const page={
      goto:async raw=>{visits++;current=raw},
      waitForFunction:async(_fn,_args,options)=>{
        if(transient&&options.timeout===1450)blocked=false;
        if(options.timeout===9200)ready++;
      },
      url:async()=>{assert.ok(owned);return current},
      snapshot:async()=>{assert.ok(owned);return blocked?'扫码登录':'登录\n路线方案'},
      cdp:async method=>{assert.equal(method,'Page.bringToFront');events.push('front')},
      evaluate:async fn=>{
        assert.ok(owned);
        if(fn.name==='amapBlocked')return blocked;
        assert.equal(blocked,false);
        if(fn.name==='amapList'){
          assert.ok(ready>=2,'wait for the route after the login sheet disappears');
          return {cards:[]};
        }
        if(fn.name==='amapPanel'){
          events.push('read');
          return {cards:[{web:true,selected:'driving',text:'22分钟',length:'5.2公里'}]};
        }
        throw Error('unexpected read');
      },
    };
    const task={page:key=>{assert.equal(key,'p1');return page},
      handOff:async()=>{events.push('handoff');owned=false},
      waitForControl:async({timeout})=>{
        assert.ok(timeout>0&&timeout<=900000);
        events.push('wait');
        if(abandon)throw Error('expired');
        owned=true;blocked=blockedTwice&&checks++===0;current=change(current);
      }};
    const browse=mapBrowser(async()=>'ego-browser',async(_,args,script)=>{
      if(args[0]==='skill')return '';
      if(script.includes('task.finish')){assert.ok(owned);events.push('close');return ''}
      let output='';
      await new AsyncFunction('console','createTaskSpace',script)({log:s=>{output+=s}},async()=>task);
      return output;
    });
    const result=await createMapImporter({browse}).read(input.url);
    assert.equal(visits,1);
    assert.equal(result.url,input.url);
    assert.doesNotMatch(JSON.stringify(result),/我已验证|Ego Lite 窗口|登录后|verification/);
    return {result,events};
  }
  const {result,events}=await scenario({change:href=>{
    const same=new URL(href);assert.equal(same.searchParams.get('fname'),'分享起点');
    same.searchParams.set('flat','39.87');same.searchParams.sort();return same.href;
  }});
  assert.deepEqual(events,['front','handoff','wait','read','close']);
  assert.equal(result.options[0].eta,'22分钟');
  assert.equal(result.returned,true);
  assert.deepEqual((await scenario({transient:true})).events,['read','close']);
  assert.deepEqual((await scenario({blockedTwice:true})).events,['front','handoff','wait','front','handoff','wait','read','close']);
  assert.deepEqual((await scenario({abandon:true})).events,['front','handoff','wait']);
  for(const change of [url=>url.replace('type=0','type=4'),url=>url.replace('policy=1','policy=2'),url=>url.replace('116.39','116.49'),
    url=>url+'&type=0',url=>url.replace('www.amap.com','example.org'),url=>url.replace('BEXAMPLE06','BEXAMPLE07')]){
    const mismatch=await scenario({change});
    assert.deepEqual(mismatch.events,['front','handoff','wait','close']);
    assert.equal(mismatch.result.options.length,0);
    assert.equal(mismatch.result.returned,undefined);
    assert.match(mismatch.result.notice,/页面已改变/);
  }
});

test('a challenge when opening a plan stops further detail clicks',async()=>{
  assert.equal(amapBlocked('登录\n自行车路线'),false);
  assert.equal(amapBlocked('请完成滑块验证'),true);
  let calls=0;
  const page={evaluate:async()=>{calls++;return {cards:[{text:'10分钟'}]}},snapshot:async()=>'请先登录'};
  assert.deepEqual(await readAmapPlans(page),{partial:true});
  assert.equal(calls,1);
});

test('AMap short links bind the handoff to a validated full destination only',async()=>{
  const opened=[];
  const short='https://surl.amap.com/demo';
  const reader=createMapImporter({browse:async(input,action)=>{
    opened.push([input.url,action]);
    return input.kind==='short'?{final:shares[6],partial:true}:{returned:true,cards:[{web:true,selected:'driving',text:'17分钟'}]};
  }});
  const result=await reader.read(short);
  assert.equal(result.options[0].eta,'17分钟');
  assert.equal(result.returned,true);
  assert.equal(result.url,mapLink(shares[6]).url);
  assert.deepEqual(opened,[[short,undefined],[result.url,undefined]]);
  assert.throws(()=>reader.read(short,'resume'));
});

test('distinguish an unavailable browser, onboarding and an empty AMap response',async()=>{
  const {mapBrowser}=await import('./app/trip-map-import.mjs');
  for(const [browse,pattern] of [[async()=>{throw Error('native failure')},/无法连接 Ego Lite/],
    [mapBrowser(async()=>'ego-browser',async()=>'Please complete the onboarding process first.'),/首次使用引导/],
    [async()=>({}),/尚未读到路线方案/]]){
    const result=await createMapImporter({browse}).read(shares[6]);
    assert.equal(result.returned,undefined);
    assert.match(result.notice,pattern);
    assert.doesNotMatch(result.notice,/Web 服务|native failure/);
  }
});
