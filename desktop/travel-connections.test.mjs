import test from 'node:test';
import assert from 'node:assert/strict';
import {planAudit,requestCheck} from './app/travel-review.mjs';
import {shorterWait,datedRailSearch,buffer,stationQuery,readRailChoices,alignRail,matchServices} from './app/travel-connections.mjs';
import {readBudget,budgetTasks,priceGuide} from './app/travel-budget.mjs';
import {connectTracks,readTracks,itineraryRail} from './app/travel-track.mjs';
import {lodgingPoint,locateLodgings,assortedPhotos,namedPhoto,propertyGallery,propertyPhotos} from './app/travel-albums.mjs';
import {japanStation,stationArticle} from './app/travel-evidence.mjs';

const event=(a='09:10',b='10:00',title='新干线')=>[a,b,'train',title,'东岸駅','西岸駅','下一程在站内换乘','','','plan','',''];
const day='2030-04-30',url='https://transit.yahoo.co.jp/search/result?from=test';
const html=`<html><script>1本前 2019年01月01日(日) 12:00 出発</script>
  2030年04月30日(火) 09:06 出発 ルート 1 早 09:12発 → 10:05着 53分 乗換: 0回 現金優先: 2,510円
  乗車券 1,300円 特別料金 1,210円 カレンダーに登録
  09:12発 東岸 時刻表 地図 ＪＲ海辺新幹線 自由席 [発] 4 番線 [着] 2 番線
  10:05着 西岸(北県) 時刻表 地図</html>`;
test('shared terminals use the operator from explicit directions without disclosing text',()=>{
  const rail=event('10:45','11:25','前往机场');
  rail[4]='中心駅';rail[5]='羽田空港第3ターミナル駅';
  const transfer=['10:10','10:30','walk','换乘京急','中心駅','中心駅','按标识步行，不要发送我的备注。'];
  const resolve=(prev=transfer)=>stationQuery(rail,day,japanStation,[],'',prev);
  const dest=p=>new URL(p.url).searchParams.get('to');
  assert.equal(dest(resolve()),'羽田空港第3ターミナル(京急)');
  assert.doesNotMatch(JSON.stringify(resolve()),/备注|步行/);
  assert.equal(dest(resolve([...transfer.slice(0,5),'别处駅'])),'羽田空港第3ターミナル');
  assert.equal(dest(resolve(['08:00','08:10',...transfer.slice(2)])),'羽田空港第3ターミナル');
  rail[6]='留意京急和东京单轨站台不同。';
  assert.equal(dest(resolve()),'羽田空港第3ターミナル');
  rail[6]='不用京急。搭乘单轨。';
  assert.equal(dest(resolve(null)),'羽田空港第3ターミナル(東京モノレール)');
  rail[6]='选停靠机场的京急上行列车。';
  assert.equal(dest(resolve(null)),'羽田空港第3ターミナル(京急)');
});
test('a saved landmark keeps its ticket check when the place also has a generic category',()=>{
  const row=['10:00','10:50','visit','参观山海寺','','山海寺','参观','p1'];
  const shape={start:day,places:[['p1','山海寺','海湾','景点']],days:[{events:[row]}]};
  const tasks=budgetTasks(shape,{});
  assert.deepEqual(tasks.map(t=>[t.key,t.category,t.label]),[['d1_1','ticket','山海寺']]);
  assert.deepEqual(readBudget({},tasks,{}).prices,[]);
  row[5]=shape.places[0][1]='山海寺路';
  assert.deepEqual(budgetTasks(shape,{}),[]);
  row[5]=shape.places[0][1]='古庙（正门）';
  assert.equal(budgetTasks(shape,{})[0].category,'ticket');
});
test('admission follows the bound venue even when the title is generic, excluding exterior stops and nearby addresses',()=>{
  const row=['10:00','10:50','visit','文物赏鉴','','河湾博物馆南岸馆','看馆藏','p1'];
  const shape={start:day,places:[['p1',row[5],'河湾','景点']],days:[{events:[row]}]};
  const tasks=()=>budgetTasks(shape,{});
  assert.deepEqual(tasks().map(t=>t.label),['河湾博物馆南岸馆']);
  row[5]='';
  assert.equal(tasks()[0].label,'河湾博物馆南岸馆');
  row[5]='河湾博物馆地铁站';
  assert.deepEqual(tasks(),[]);
  row[5]=shape.places[0][1]='河湾植物园';
  row[3]='赏花';
  assert.equal(tasks()[0].label,'河湾植物园');
  row[3]='河湾植物园门口集合';
  assert.deepEqual(tasks(),[]);
  row[3]='博物馆外观拍摄';
  row[6]='只在馆外拍照，不入内';
  assert.deepEqual(tasks(),[]);
  row[6]='门口集合后入内参观';
  assert.equal(tasks()[0].category,'ticket');
});
test('admission for a bound sightseeing garden excludes the surrounding district, residential gardens and transit',()=>{
  const apply=(label,type='景点',title='午后赏景',detail='欣赏曲廊和假山',destination=label)=>{
    const row=['14:00','15:00','visit',title,'',destination,detail,'p4'];
    const shape={start:'',places:[['p4',label,'河湾',type]],days:[{events:[row]}]};
    return budgetTasks(shape,{},{flexible:true}).map(t=>t.label);
  };
  for(const name of ['东园','水月园','东園','环翠苑（南区）','旧庭園','River Garden']){
    assert.deepEqual(apply(name,name.startsWith('环')?'古典园林':'景点'),[name]);
  }
  assert.deepEqual(apply('水月园','景点','观景','赏花',''),['水月园']);
  assert.deepEqual(apply('水月园',''),['水月园']);
  assert.deepEqual(apply('东湖花园','','集合','等待车辆'),[]);
  assert.deepEqual(apply('西溪别院','景点','古典园林游赏','欣赏假山',''),['西溪别院']);
  assert.deepEqual(apply('东园','景点','门口集合后入园游览'),['东园']);
  for(const name of ['河湾幼儿园','东园商城','东园地铁站','东园路','东园附近','东园码头','产业园','科技园','软件园','水月家园']){
    assert.deepEqual(apply(name),[],name);
  }
  for(const type of ['住宅','餐厅','酒店','商业街','公交站','购物'])assert.deepEqual(apply('东园',type),[],type);
  assert.deepEqual(apply('东园','景点','路过','园外拍照'),[]);
  assert.deepEqual(apply('东园','景点','园外散步'),[]);
  assert.deepEqual(apply('东园','景点','门口集合','不入园游览'),[]);
  assert.deepEqual(apply('东园','景点','不入内参观','外观拍摄'),[]);
  assert.deepEqual(apply('东园','景点','附近散步','只逛商圈，不进园'),[]);
  assert.deepEqual(apply('东园','景点','午后散步','环湖','东园商业街'),[]);
  assert.deepEqual(apply('东园','景点','门口集合'),[]);
});
test('a train with admission keeps the full pass coverage without asking for unrelated rooms or meals',()=>{
  const rail=event(),back=event('18:00','19:00','返程列车');
  const shape={area:'海湾',start:day,places:[],days:[{events:[rail]},{events:[back]}]};
  const tasks=budgetTasks(shape,{});
  const guide=priceGuide(shape,tasks,{},'',false,true);
  assert.match(guide,/全程铁路/);
  assert.match(guide,/通票/);
  assert.match(guide,/1\.1.*2\.1/);
  assert.doesNotMatch(guide,/房型|餐厅菜单|早餐/);
  const revised=priceGuide(shape,tasks.slice(1),{},'',true,true);
  assert.match(revised,/只查本次变动/);
  assert.ok(!revised.includes('"1.1"'));
  const hotel=priceGuide(shape,[...tasks,{key:'d1_stay',category:'stay',label:'海湾旅社'}],{},'',false,true);
  assert.match(hotel,/房型/);
  assert.match(hotel,/单人/);
});
test('platform entry for photography is priced separately from a ride',()=>{
  const row=['10:00','10:50','visit','拍火车','東駅','東駅','核对进站条件','','','reference','入站费用待查',''];
  const shape={start:day,places:[],profiles:[],sources:[],days:[{events:[row]}]};
  assert.equal(budgetTasks(shape,{})[0].label,'東駅 · 站台票');
  row[10]='站外拍摄，无需进站费';
  assert.equal(budgetTasks(shape,{}).length,0);
  row[10]='入場券 160円';
  assert.equal(budgetTasks(shape,{})[0].category,'ticket');
});
const q=stationQuery(event(),day,japanStation),location=[{name:'西岸駅',region:'北県'}];
const options=readRailChoices(html,q,location);

test('date, exact stations, no transfers and consistent ordinary ticket charges are all required',()=>{
  const hit={name:'西岸駅',matched:'西岸駅 (東北県)',reference:'https://ja.wikipedia.org/wiki/place'};
  const duplicate=html.replace('西岸(北県)','西岸(東北県)');
  assert.equal(readRailChoices(duplicate,q,[hit]).length,1);
  assert.equal(readRailChoices(duplicate,q,[hit,...location]).length,0);
  assert.equal(readRailChoices(duplicate,q,[{...hit,matched:'東岸駅 (東北県)'}]).length,0);
  assert.equal(readRailChoices(duplicate,q,[{...hit,reference:'https://example.org/'}]).length,0);
  assert.equal(q.from,'東岸');assert.equal(q.to,'西岸');
  const params=new URL(q.url).searchParams;
  assert.equal(params.get('ticket'),'normal');
  assert.equal(params.get('m1')+params.get('m2'),'06');
  assert.deepEqual(options,[{dep:'09:12',arr:'10:05',line:'JR海辺新幹線',fare:2510,base:1300,extra:1210,seat:'自由席',platform:'4',out:'2'}]);
  assert.deepEqual(readRailChoices(html,q),[]);
  for(const [was,now] of [['北県','南県'],['2030年','2029年'],['0回','1回'],['現金優先','IC優先'],['東岸','東岸東'],
    ['2,510円','2,511円'],['自由席',''],['ＪＲ海辺新幹線','高速バス'],['10:05着 西岸','10:06着 西岸']])
    assert.deepEqual(readRailChoices(html.replace(was,now),q,location),[],was);
  const privateRow=event();privateRow[4]='住所 1234';
  assert.equal(stationQuery(privateRow,day,japanStation),undefined);
  assert.equal(stationQuery(event('99:59'),day,japanStation),undefined);
  assert.deepEqual(readRailChoices(html,{...q,text:'普通列車'},location),[]);
});

test('boarding, arrivals on foot and through services have different margins',()=>{
  const train=event();
  const inbound=event();inbound[2]='flight';
  const walk=event();walk[2]='walk';
  const wait=event();wait[2]='visit';wait[3]='在站台候车';
  const direct=event();direct[6]='同车直通';
  assert.equal(buffer(train,walk),0);
  assert.equal(buffer(walk,train),15);
  assert.equal(buffer(walk,train,true),30);
  assert.equal(buffer(train,train),15);
  assert.equal(buffer(wait,train),0);
  assert.equal(buffer(train,direct),0);
  assert.equal(buffer(inbound,train),90);
});
const proposed=()=>({start:day,sources:[],area:'日本',places:[],days:[{events:[event()],food:'昼食',base:'山の宿'},{events:[],food:'昼食'}]});
const ground=()=>({rail:[],windows:[],tickets:[{i:0,k:0,day,url,options}],points:location});
test('adjust only movable, conflict-free windows and never override a published non-running service',()=>{
  const s=proposed(),g=ground();
  alignRail(s,g);
  assert.equal(g.connections[0].changed,true);
  assert.deepEqual(s.days[0].events[0].slice(0,2),['09:12','10:05']);
  assert.match(s.days[0].events[0][10],/2,510/);
  assert.equal(s.sources[0][2],url);
  const conflict=proposed();conflict.days[0].events.push(event('10:04','10:30'));
  const g2=ground();alignRail(conflict,g2);
  assert.equal(g2.connections[0].selected,undefined);
  assert.equal(conflict.days[0].events[0][0],'09:10');
  const fixed=proposed();fixed.days[0].events[0][3]='已预订新干线';
  assert.equal(alignRail(fixed,ground())[0].changed,false);
  const ref={i:0,k:0,dep:'09:12',arr:'10:05',checkedRoute:true,forDay:day,serviceDay:'unlisted',train:'901B',url:'https://timetables.jreast.co.jp/train/demo.html'};
  assert.deepEqual(matchServices(event(),0,0,day,{...ground(),rail:[ref]}),[]);
  const official=matchServices(event(),0,0,day,{...ground(),windows:[{i:0,k:0,services:[{...ref,serviceDay:'listed'}]}]});
  assert.equal(official.length,1);assert.equal(official[0].train,'901B');assert.equal(official[0].fare,2510);
  assert.equal(official[0].tariff,url);assert.equal(official[0].url,ref.url);
});
test('one dated purchase per target, no guessed zeros, double billing, or unsupported pass sections',()=>{
  const s=proposed(),g=ground();alignRail(s,g);
  const work=budgetTasks(s,g);
  assert.deepEqual(work.map(t=>t.key),['d1_stay','d1_meal','d2_meal']);
  const source='https://example.org/tariff',row=['d1_stay',300,600,'JPY','room','泊',source];
  const b=readBudget({prices:[row,row,['d1_meal',0,0,'JPY','person','不确定',source],
    ['d2_meal',200,190,'JPY','person','菜单',source],['d2_meal',200,210,'JPY','person','早饭','https://google.com/search?q=1'],
    ['d2_meal',0,0,'JPY','person','住宿已含',source],['missing',100,100,'JPY','person','餐费',source]],
    passes:[['Test',1,2300,'JPY',source,'普通席',['1.1','2.9']],['Other',2,1400,'JPY',source,'普通席',['3.3']]]},work,g);
  assert.deepEqual(b.prices.map(t=>t.key),['d1_stay','d2_meal']);
  assert.equal(b.prices[0].unit,'room');assert.equal(b.prices[1].low,0);
  assert.equal(b.passes.length,1);assert.deepEqual(b.passes[0].rides,[[0,0]]);
});

test('rail geometry requires one uninterrupted oriented path and the same operating company',()=>{
  const feature=(name,coords,operator='山鉄道')=>({properties:{N02_003:'山線',N02_004:operator,N02_005:name},geometry:{coordinates:coords}});
  const a=[140,36],b=[140.001,36],c=[140.5,36.35],d=[141,36],e=[141.001,36];
  const stations=[feature('東岸',[a,b]),feature('西岸',[d,e])];
  const req=[{i:0,k:0,from:'東岸駅',to:'西岸',hint:'山線',src:a,dest:d}];
  const run=(sections,points=stations)=>connectTracks(points,[...points,...sections],req);
  assert.deepEqual(run([]),[]);assert.deepEqual(run([feature('',[b,c]),feature('',[c,d],'別社')]),[]);
  const route=[feature('',[c,b]),feature('',[c,d])];
  assert.deepEqual(run([...route,feature('',[b,d])]),[]);
  assert.deepEqual(run(route,[stations[0],feature('西岸',[d,e],'別社')]),[]);
  const [track]=run(route);
  assert.equal(track.edition,'N02-25');assert.equal(track.line,'山線');
  assert.deepEqual(track.points,[[140.0005,36],b,c,d,[141.0005,36]]);
  assert.deepEqual(connectTracks(stations,route,[{...req[0],src:[135,35]}]),[]);
  assert.deepEqual(connectTracks(stations,route,[{...req[0],hint:'新干线'}]),[]);
  assert.deepEqual(readTracks(Buffer.from('not valid'),req),[]);
});
test('parallel railway branches leave separate surveyed pieces, never a through line',()=>{
  const point=n=>[137+n*.001,35+n*n*.00002];
  const entry=(line,name,coordinates)=>({properties:{N02_003:line,N02_004:'東海旅客鉄道',N02_005:name},geometry:{coordinates}});
  const a=entry('空線','星',[point(0),point(1)]),b=entry('海線','浜',[point(13),point(14)]);
  const station=entry('空線','中央',[point(8),point(9)]);
  const shared=entry('海線','中央',[point(8),point(9)]);
  const paths=[entry('空線','',[point(1),point(2),point(3)]),
    entry('空線','',[point(3),point(4),point(5)]),entry('空線','',[point(3),[137.004,35.008],point(5)]),
    entry('空線','',[point(5),point(6),point(8)]),entry('海線','',[point(9),point(11),point(13)])];
  const check=(other,request={},extras=[])=>{
    const stops=[a,b,station,other,...extras],partial=[];
    const tracks=connectTracks(stops,[...stops,...paths],[{from:'星駅',to:'浜駅',hint:'JR',i:0,k:0,...request}],partial);
    assert.deepEqual(tracks,[]);
    return partial;
  };
  const [match]=check(shared);
  assert.equal(match.line,'空線 / 海線');
  assert.deepEqual(match.pieces,[paths[0],paths[3],paths[4]].map(p=>p.geometry.coordinates));
  assert.deepEqual(check(shared,{from:'浜駅',to:'星駅'})[0].pieces,
    [...match.pieces].reverse().map(p=>p.slice().reverse()));
  assert.deepEqual(check(shared,{hint:'新幹線'}),[]);
  assert.deepEqual(check(entry('海線','同名異站',[point(8),point(9)])),[]);
  assert.deepEqual(check(entry('海線','中央',[point(8),point(9.01)])),[]);
  assert.deepEqual(check(shared,{},[entry('海線','別站',[point(11),point(12)]),entry('空線','別站',[point(11),point(12)])]),[]);
});

test('a shared rail boundary requires identical surveyed platform geometry on the same line',async()=>{
  const east='東海旅客鉄道',west='西日本旅客鉄道';
  const point=(n)=>[137+n*.001,35+n*n*.0001];
  const feature=(name,op,coordinates)=>({properties:{N02_003:'海岸線',N02_004:op,N02_005:name},geometry:{coordinates}});
  const a=feature('南',east,[point(0),point(1)]),b=feature('北',west,[point(8),point(9)]);
  const junction=feature('中央',east,[point(4),point(5)]);
  const between=[feature('',east,[point(1),point(2),point(4)]),feature('',west,[point(5),point(6),point(8)])];
  const run=(border,network=between)=>{
    const stations=[a,junction,b,border];
    return connectTracks(stations,[...stations,...network],[{from:'南駅',to:'北駅',hint:'JR',i:0,k:0}]);
  };
  const same=feature('中央',west,[point(4),point(5)]);
  assert.equal(run(same).length,1);
  assert.deepEqual(run(feature('中央',west,[point(4),point(5.001)])),[]);
  assert.deepEqual(run(feature('別駅',west,[point(4),point(5)])),[]);
  assert.deepEqual(run(same,between.slice(1)),[]);
  assert.equal(await itineraryRail('no-files',[['private text','北駅','']]),undefined);
  assert.equal(await itineraryRail('no-files',[['南駅','北駅','私人备注']]),undefined);
  assert.equal(await itineraryRail('no-files',Array(49).fill(['南駅','北駅',''])),undefined);
});
test('parallel platforms use only their common surveyed rail, divergent services remain gaps',()=>{
  const feature=(s,coordinates)=>({properties:{N02_003:'海岸線',N02_004:'港鉄',N02_005:s},geometry:{coordinates}});
  const a=feature('東',[[140,35],[140.001,35]]),b=feature('西',[[141,35],[141.001,35]]);
  const b2=feature('西',[[141,35.0002],[141.001,35.0002]]);
  const common=[[140.001,35],[140.5,35.08],[140.999,35.001]];
  const sections=[feature('',common),feature('',[common[2],b.geometry.coordinates[0]]),
    feature('',[common[2],b2.geometry.coordinates[0]])];
  const match=()=>connectTracks([a,b,b2],sections,[{from:'東駅',to:'西駅',i:0,k:0,hint:''}]);
  assert.deepEqual(match()[0].points,[[140.0005,35],...common.slice(1)]);
  b2.geometry.coordinates[0][1]=35.5;
  assert.deepEqual(match(),[]);
});

test('only pictures for the selected branch, terminal, and an assortment of subjects',()=>{
  assert.equal(propertyGallery('https://example.org/HOTEL/9876/gallery.html'),'');
  const page=propertyGallery('https://travel.rakuten.co.jp/HOTEL/9876/9876.html');
  const cover='https://trvimg.r10s.jp/share/HOTEL/9876/9876.jpg';
  const doc={page,html:'<title>東岸旅館 写真・動画</title><meta property="og:image" content="'+cover+'">'};
  assert.deepEqual(propertyPhotos(doc,['x','西岸旅館']),[]);
  assert.equal(propertyPhotos(doc,['x','東岸旅館'])[0].url,cover);
  assert.deepEqual(propertyPhotos({...doc,html:doc.html.replace('9876.jpg','8765.jpg')},['x','東岸旅館']),[]);
  const file={title:'File:Mountain Airport Terminal Station.jpg',imageinfo:[{width:990,height:570,thumburl:'https://upload.wikimedia.org/wikipedia/commons/a/photo.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:photo.jpg',extmetadata:{LicenseShortName:{value:'CC BY 4.0'},Artist:{value:'Author'}}}]};
  const place=['x','山空港','東岸','机场航站楼','','','山空港ターミナル'];
  assert.equal(namedPhoto(file,place,['Mountain Airport Terminal']),undefined);
  assert.ok(namedPhoto({...file,title:'File:Mountain Airport Terminal outside.jpg'},place,['Mountain Airport Terminal']));
  const ordered=assortedPhotos(['站牌','站牌','站牌','大厅','站台'].map((t,i)=>({url:'https://example.org/'+i,caption:'山空港 · '+t})));
  assert.deepEqual(ordered.map(r=>r.caption.split(' · ')[1]),['站牌','大厅','站台','站牌']);
});

test('a second photo can miss the return bus, a later pickup is viable and a new location keeps its profile',async()=>{
  const {photoReturn}=await import('./app/travel-window.mjs');
  const {mergeReview}=await import('./app/travel-review.mjs');
  const visit=event('08:00','09:20','拍桥梁列车');visit[2]='visit';
  const bus=event('09:25','09:40','预约巴士');bus[2]='bus';
  const back=event('09:10','09:21','下山');back[2]='walk';
  const take='08:35 过桥，09:06 过桥，09:09 下山预留 11 分钟';
  assert.match(photoReturn([visit,bus],0,take),/09:06.*只余 5 分钟/);
  assert.match(photoReturn([visit,back,bus],0,'上山 10 分钟，09:06 过桥'),/只余 4 分钟/);
  assert.equal(photoReturn([visit,event('09:49','10:00')],0,take),undefined);
  assert.equal(photoReturn([visit,bus],0,'上山 10 分钟，放弃 09:06 过桥'),undefined);
  const plan=proposed();plan.places=[['x','公园']];plan.profiles=[{id:'x',play:'留空'}];
  const fixed=mergeReview(plan,{patches:[[1,{name:'海边',events:[event()]}]],places:[['y','车站']],
    profiles:[{id:'y',play:'看海'},{id:'x',play:'覆盖'},{id:'z',play:'无关'}]});
  assert.deepEqual(fixed.profiles,[{id:'x',play:'留空'},{id:'y',play:'看海'}]);
});


test('research uses published stay prices, admissions, baggage and unpriced long-distance services',async()=>{
  const {priceGuide}=await import('./app/travel-budget.mjs');
  const s={...proposed(),area:'北県',places:[['inn','山あいの宿','','','','sheet','山あいの宿']],
    profiles:[{id:'inn',fee:'二食付き9,900円',sources:'sheet'}],sources:[['sheet','宿','https://example.org/tariffs']]};
  const g={connections:[{i:0,k:0,selected:{train:'81B'}}]};
  s.days[0].base='山あいの宿';
  s.days[0].events.push(
    ['12:30','14:15','visit','温泉与休息','山温泉','山温泉','','','sheet','plan','3小时 620日元'],
    ['15:00','15:20','visit','询问行李寄存','案内所','案内所','','','sheet','plan','寄存参考300日元'],
    ['16:00','17:00','visit','回住宿休息','山宿','山宿','','','sheet','plan','房费9000日元']);
  const tasks=budgetTasks(s,g),guide=priceGuide(s,tasks,g);
  assert.match(guide,/二食付き9,900円/);assert.match(guide,/example.org\/tariffs/);
  assert.match(guide,/81B/);assert.match(guide,/1\.1/);
  assert.deepEqual(tasks.filter(t=>t.category==='ticket').map(t=>t.label),['山温泉','案内所 · 行李寄存']);
  const source=s.sources[0][2],budget=readBudget({prices:[['d1_1',1100,1420,'JPY','person','单程',source],
    ['d1_stay',7000,9000,'JPY','person','需2人入住',source]],
    passes:[['春のパス',1,1050,'JPY',source,'普通車',['1.1','1.2','1.3']]]},tasks,g);
  assert.deepEqual(budget.prices.map(t=>t.key),['d1_1']);
  assert.deepEqual(budget.passes[0].rides,[[0,0]]);
});

test('retail and visitor aliases require the same type, district and municipality',async()=>{
  const {publicStops}=await import('./app/travel-locations.mjs');
  const shape={area:'北県',days:[],profiles:[{id:'B',address:'北県港市港南4丁目'}],
    places:[['A','雪野町観光交流舘ひかりみち','北県雪野町','观光交流馆','','s1'],
      ['B','港南千代','北県港市','购物','','s2']]};
  const lookup=async word=>[['ひかりみち','雪野町','office'],['ひかりみち','星市','restaurant'],['千代港南店','港市','department_store']].flatMap(([name,city,kind],m)=>
    name===word?[{properties:{osm_id:m+1,osm_type:'N',osm_value:kind,name,countrycode:'JP',city,locality:'港南四丁目',state:'北県'},
      geometry:{coordinates:[139,35]}}]:[]);
  const query=()=>publicStops(shape,[],true,japanStation,new AbortController().signal,lookup);
  assert.deepEqual((await query()).map(t=>t.id),['A','B']);
  shape.places[0][2]='北県星市';shape.profiles[0].address='北県港市ほかの町4丁目';
  assert.deepEqual(await query(),[]);
});

test('a viewpoint search cannot silently swap a named platform or retain it after a change',async()=>{
  const {publicStops}=await import('./app/travel-locations.mjs');
  const shape={area:'北県',profiles:[],days:[{events:[
    ['09:00','09:20','walk','上山至B观景点','入口','星川橋梁ビューポイント','','p','s']
  ]}],places:[['p','星川橋梁ビューポイント','北県','摄影点','','s']]};
  const hit=mark=>({properties:{osm_id:13,osm_type:'N',osm_value:'viewpoint',name:'星川橋梁ビューポイント'+mark+'ポイント',countrycode:'JP',state:'北県'},
    geometry:{coordinates:[139,36]}});
  const query=(letter,prior=[])=>publicStops(shape,[],true,japanStation,new AbortController().signal,async()=>[hit(letter)],undefined,prior);
  assert.equal((await query('A')).length,0);
  const precise=await query('Ｂ');
  assert.equal(precise.length,1);
  shape.days[0].events[0][3]='上山至C点';
  assert.equal((await query('B',precise)).length,0);
});
test('repeated photo windows and stranded waits have their own actionable checks',async()=>{
  const {planAudit}=await import('./app/travel-review.mjs');
  const photo=['10:10','10:55','visit','桥梁列车摄影','雪桥','雪桥','上行列车约10:48过桥。','spot','s1'];
  const days=[{base:'酒店',name:'早起摄影',events:[photo]},{name:'重拍',events:[photo,
    ['12:00','16:15','visit','站前取暖休息','山駅','山駅','16:00回站。','','s2']]}];
  const issues=planAudit({days,start:day},'拍火车');
  assert.equal(issues.filter(x=>x.kind==='repeatPhoto').length,1);
  assert.equal(issues.filter(x=>x.kind==='shelter').length,1);
});
test('station images exclude meals, group repeated illuminations and avoid gallery reuse',async()=>{
  const {separateAlbums}=await import('./app/travel-gallery.mjs');
  const photo=name=>({page:'https://commons.wikimedia.org/wiki/File:'+name+'.jpg',caption:'山駅',url:'https://example.org/'+name+'.jpg'});
  assert.equal(assortedPhotos(['車站弁当','弁当','駅弁','イルミネーション1','イルミネーション2','外観'].map(photo)).length,2);
  const shape={profiles:[{photos:[photo('home'),photo('interior')]},{photos:[photo('home-800x600')]}]};
  separateAlbums(shape);
  assert.equal(shape.profiles.flatMap(p=>p.photos).length,2);
});

test('two operators at the same terminal have separate platforms, timetable and fare',()=>{
  const start=event('09:00','10:00','京急');
  start[4]='羽田空港第3ターミナル駅';
  const a=stationQuery(start,day,japanStation);
  assert.equal(new URL(a.url).searchParams.get('from'),'羽田空港第3ターミナル(京急)');
  const page=html.replace('東岸 時刻表','羽田空港第3ターミナル(京急) 時刻表').replace('ＪＲ海辺新幹線','京急空港線急行');
  assert.equal(readRailChoices(page,a,location).length,1);
  assert.equal(readRailChoices(page.replace('京急空港線急行','東京モノレール'),a,location).length,0);
  assert.equal(readRailChoices(page.replace('(京急)','(東京モノレール)'),a,location).length,0);
  start[3]='搭乘单轨';
  const b=stationQuery(start,day,japanStation);
  assert.equal(new URL(b.url).searchParams.get('from'),'羽田空港第3ターミナル(東京モノレール)');
  assert.equal(readRailChoices(page,b,location).length,0);
});

test('guest bathing is not a second day ticket, and a multi-guest quote cannot fund a solo stay',async()=>{
  const {applyPlaceFees}=await import('./app/travel-budget.mjs');
  const s={start:day,days:[{base:'星川旅館',events:[
    ['17:00','18:00','visit','泡汤休息','','星川旅館','入住后去浴场','h'],
    ['18:30','19:00','visit','私汤入浴','','星川旅館','另付费用','h']
  ]},{events:[]}],places:[['h','星川旅館']],profiles:[{id:'h',fee:'旧价',sources:'host'}],sources:[['host','旅館','https://example.org/inn']]};
  const tasks=budgetTasks(s,{});
  assert.deepEqual(tasks.map(v=>v.key),['d1_stay','d1_2']);
  const url='https://example.org/inn/prices';
  const prices=[['d1_stay',12300,12300,'JPY','person','２名１室 每人每晚',url]];
  assert.equal(readBudget({prices},tasks,{}).prices.length,0);
  assert.equal(readBudget({prices},tasks,{},'我们两人出发').prices.length,1);
  assert.equal(readBudget({prices},tasks,{},'12人同行').prices.length,0);
  prices[0][5]='2名1室每人价含单人补差后合计';
  assert.equal(readBudget({prices},tasks,{}).prices.length,1);
  applyPlaceFees(s,{fees:[['h','bad','javascript:alert(1)'],['other','unrelated',url]]});
  assert.equal(s.profiles[0].fee,'旧价');
  applyPlaceFees(s,{fees:[['h','日归另计，住宿需另询',url],['h','duplicate',url]]});
  assert.equal(s.profiles[0].fee,'日归另计，住宿需另询');
  assert.equal(s.sources.length,2);
  assert.equal(s.sources[1][2],url);
  assert.equal(s.profiles[0].sources,s.sources[1][0]+',host');
});

test('hotel images cannot borrow another property, nor can a single tenant fill a shopping guide',async()=>{
  const {separateAlbums}=await import('./app/travel-gallery.mjs');
  const page=propertyGallery('https://travel.rakuten.co.jp/HOTEL/9876/9876.html');
  const html='<title>東岸旅館 写真・動画</title>'+['本館の外観','星の湯の外観','別施設の大浴場','提携ホテル 入口','洋朝食'].map((alt,i)=>
    '<img alt="'+alt+'" src="https://trvimg.r10s.jp/share/image_up/9876/origin/photo'+i+'.jpg">').join('');
  const pics=propertyPhotos({html,page},['h','東岸旅館']);
  assert.deepEqual(pics.map(p=>p.url.slice(-5)).sort(),['0.jpg','4.jpg']);
  const shape={profiles:[{photos:['外观','北楼内海星专柜正面','北楼内海星专柜内景','北楼内山茶旗舰店'].map((caption,i)=>({caption,url:'https://example.org/dept-image-'+i+'.jpg'}))}]};
  separateAlbums(shape);
  assert.deepEqual(shape.profiles[0].photos.map(p=>p.caption),['外观','北楼内海星专柜正面','北楼内山茶旗舰店']);
});

test('a numbered bridge has its own viewpoint, separate from the approach and the next bridge',async()=>{
  const {selectPublicPoint}=await import('./app/travel-locations.mjs');
  const {photoWindow}=await import('./app/travel-window.mjs');
  const query={name:'第二星川橋梁ビュースポット',japan:true,area:'北県',kind:'摄影点'};
  const find=name=>selectPublicPoint([{properties:{osm_id:34,osm_type:'N',osm_value:'viewpoint',name,countrycode:'JP',state:'北県'},
    geometry:{coordinates:[139,36]}}],query);
  assert.ok(!find('第一星川橋梁ビューポイント'));
  assert.ok(!find('星川橋梁ビューポイント'));
  assert.ok(find('第二星川橋梁ビューポイント'));
  assert.equal(photoWindow('旧表上行约12:59过第二桥，但本段不等该班。','09:30','12:30'),undefined);
  assert.equal(photoWindow('上行列车约 12:59 过第二桥。','09:30','12:30')?.warn,true);
});


test('only a single cited association record in the requested town can locate a missing venue',async()=>{
  const {directoryPoint,directoryStops}=await import('./app/travel-directory.mjs');
  const page='https://www.japan47go.travel/ja/detail/aaaaaaaa-0000-4000-8000-000000000000';
  const q={name:'山川旅館',id:'hotel',area:'雪山県青葉郡星川町',labels:['山川旅館']};
  const script=data=>'<script type="application/ld+json">'+JSON.stringify(data)+'</script>';
  const row={'@type':'LocalBusiness',name:'山川旅館',url:page,geo:{'@type':'GeoCoordinates',latitude:36,longitude:140},
    address:{addressCountry:'JP',addressRegion:'雪山県',addressLocality:'青葉郡星川町'}};
  const html=script(row);
  assert.deepEqual(directoryPoint(html,page,q).xy,[140,36]);
  assert.equal(directoryPoint(html,page,{...q,area:'雪山県青葉郡山川町'}),undefined);
  assert.equal(directoryPoint(html,page,{...q,name:'山川旅館第二店'}),undefined);
  assert.equal(directoryPoint(html,page,{...q,area:'星川町'}),undefined);
  assert.equal(directoryPoint(html+html,page,q),undefined);
  assert.equal(directoryPoint(script({...row,url:page+'?x=1'}),page,q),undefined);
  assert.equal(directoryPoint(script({...row,geo:{...row.geo,longitude:240}}),page,q),undefined);
  const shape={places:[[q.id,q.name,'','','','a,b,c']],sources:[['a','Host',page],['b','Bad',page+'?q=1'],['c','Bad',page.replace('travel/','travel.invalid/')]]};
  const requested=[],points=[];
  const read=async url=>{requested.push(url);return html};
  const run=()=>directoryStops(shape,[q],points,read,new AbortController().signal);
  await run();await run();
  assert.deepEqual(requested,[page]);assert.equal(points[0].reference,page);
  shape.places[0][5]='b,c';
  points.length=0;await run();
  assert.deepEqual(requested,[page]);assert.deepEqual(points,[]);
});


test('a full shopping day stays separate from airport transfers unless requested',async()=>{
  const {planAudit}=await import('./app/travel-review.mjs');
  const ensure=(events,request='为购物留一天')=>planAudit({start:day,days:[{events}]},request).some(v=>v.kind==='wholeDay');
  const shopping=['10:00','18:00','visit','百货购物','商场','商场','午餐分时安排'];
  const departing=['18:40','19:15','train','搭乘快线','城南駅','北空港第3ターミナル駅',''];
  assert.equal(ensure([shopping]),false);
  assert.equal(ensure([shopping,departing]),true);
  assert.equal(ensure([shopping,departing],'留一天购物后去机场'),false);
  assert.equal(ensure([[...shopping.slice(0,1),'10:20',...shopping.slice(2)],['17:15','17:45',...shopping.slice(2)]]),true);
  const cold=['08:00','11:30','visit','取暖和午餐','道の駅','道の駅','等待午餐。'];
  const check=()=>planAudit({start:day,days:[{events:[cold]}]},'拍火车').filter(x=>['shelter','wait'].includes(x.kind));
  assert.equal(check().length,1);
  cold[6]='有室内休息室，开放时间 08:00–17:00，餐厅 11:00 开门。';
  assert.equal(check().length,0);
});


test('a same-station wait opens an earlier search without overwriting or repricing the selected train',async()=>{
  const e=event('13:12','14:05'),wait=['07:30','12:50','visit','站内候车','东岸駅','东岸駅','取暖区开放时间待确认','','','plan'];
  const events=[wait,e],days=[{name:'沿岸',base:'西岸',events}];
  const urls=[];
  const get=await datedRailSearch(days,day,[],japanStation,async url=>{
    const h=new URL(url).searchParams.get('hh');urls.push(h);
    return h==='08'?html:html.replaceAll('09:','13:').replaceAll('10:','14:');
  },new AbortController().signal);
  assert.deepEqual(urls,['13','08']);
  const g={tickets:get(location)},shape={start:day,days,sources:[],places:[]};
  alignRail(shape,g);
  const choice=g.connections[0];
  assert.equal(choice.selected.dep,'13:12');
  assert.equal(new URL(choice.selected.tariff).searchParams.get('hh'),'13');
  assert.equal(new URL(choice.options[0].tariff).searchParams.get('hh'),'08');
  const issues=planAudit(shape,'车站拍照',g);
  assert.ok(issues.some(x=>x.kind==='shelter'));
  assert.ok(issues.some(x=>x.kind==='dwell'&&x.why.includes('09:12')));
  assert.ok(requestCheck({plan:shape,issues,ground:g}).includes(choice.options[0].tariff));
  wait[3]='车站午餐与候车';
  assert.equal(shorterWait(events,choice),undefined);
  wait[3]='站台拍摄列车及候车';
  assert.equal(shorterWait(events,choice),undefined);
  wait[3]='站内候车';
  e[6]='已购车票';
  assert.equal(shorterWait(events,choice),undefined);
});
test('a delayed departure can shorten an idle stop but must keep the transfer and a usable meal window',()=>{
  const e=event('06:10','07:30'),alt={k:0,selected:{dep:e[0],arr:e[1]},options:[{dep:'07:30',arr:'09:05'},{dep:'10:00',arr:'11:00'}]};
  const events=[e,['07:30','07:55','visit','出站及等车','西岸駅','西岸駅','','','','plan'],
    ['07:55','08:15','car','出租车','西岸駅','道の駅','','','','plan'],
    ['08:15','11:45','visit','取暖和午餐','道の駅','道の駅','','','','plan']];
  assert.equal(shorterWait(events,alt).dep,'07:30');
  events[2][6]='已预订';
  assert.equal(shorterWait(events,alt),undefined);
  events[2][6]='';events[2][2]='bus';
  assert.equal(shorterWait(events,alt),undefined);
});

test('Japanese station requests can include an explicit prefecture, never a hotel or an inferred province',()=>{
  assert.equal(stationArticle('海辺駅','日本 · 东海县东海市'),'海辺駅 (東海県)');
  assert.equal(stationArticle('海辺駅','日本 东京都千代田区'),'海辺駅 (東京都)');
  assert.equal(stationArticle('海辺駅','东海市'),'');
  assert.equal(stationArticle('海辺駅前ホテル','东海县'),'');
});

test('an official property access page must match the branch and full numbered address',async()=>{
  const page='https://travel.rakuten.co.jp/HOTEL/8215/rtmap.html';
  const place=['p','山上旅馆','山川市','温泉住宿','','s','山上・旅館'];
  const address='山川県山川市緑町1-4-1';
  const html='<title>山上旅館 地図・アクセス【楽天トラベル】</title><li data-locate="hotel-address"><dd>〒123-1234山川県山川市緑町１−４−１</dd></li>'+
    '<input type="hidden" name="latitude" value="35.12345"><input type="hidden" name="longitude" value="139.43211">';
  const hit=lodgingPoint({html,page},place,address);
  assert.deepEqual(hit.xy,[139.43211,35.12345]);
  assert.equal(lodgingPoint({html,page},place,address.replace('4-1','41')),undefined);
  assert.equal(lodgingPoint({html,page},[...place.slice(0,6),'山上旅館南館'],address),undefined);
  assert.equal(lodgingPoint({html:html+html,page},place,address),undefined);
  assert.equal(lodgingPoint({html,page:'https://example.org/HOTEL/8215/rtmap.html'},place,address),undefined);
  const shape={places:[place],profiles:[{id:'p',address,sources:'s',photos:[],links:[]}],sources:[['s','山上',page.replace('rtmap','gallery')]]};
  const g={points:[]},req=[];
  const read=async(link,o)=>{req.push([link,o.redirect,o.credentials]);return new Response(html,{headers:{'content-type':'text/html'}})};
  for(let i=0;i<2;i++)await locateLodgings(shape,g,new AbortController().signal,read);
  assert.deepEqual(req,[[page,'error','omit']]);
  assert.deepEqual(g.points,[hit]);
});

test('guest benefit checks cover the stay, room-price text, and the actual checkout-day time range',()=>{
  const bath=(title,detail,price)=>['09:45','11:15','visit',title,'星馆','星馆',detail,'h','s1','plan',price];
  const free=bath('泡汤休息','日归棟','退房日10:00至12:00免费');
  const s={start:day,places:[],profiles:[],sources:[],days:[
    {name:'住店',base:'星馆',events:[bath('入住与温泉','普通客房','每晚6120日元')]},
    {name:'休息',base:'星馆',events:[bath('温泉与休息','住客浴室，明日退房','')]},
    {name:'出发',events:[free]}]};
  assert.deepEqual(budgetTasks(s,{}).map(t=>t.key),['d1_stay','d2_stay','d3_1']);
  assert.ok(planAudit(s,'泡温泉').some(v=>v.kind==='benefit'));
  free[0]='10:05';
  assert.deepEqual(budgetTasks(s,{}).map(t=>t.key),['d1_stay','d2_stay']);
  assert.equal(planAudit(s,'泡温泉').some(v=>v.kind==='benefit'),false);
  free[6]='另付私汤';
  assert.equal(budgetTasks(s,{}).at(-1).key,'d3_1');
});

test('a district prefix preserves one matched hotel and its guest bath, never an alternative',async()=>{
  const {lodgingGuide}=await import('./app/travel-budget.mjs');
  const href='https://example.org/yukiyama';
  const bath=['10:15','11:15','visit','泡汤','雪山旅馆','雪山旅馆','住客大浴场','inn','s','plan',''];
  const s={start:day,places:[['inn','雪山旅馆','雪川','温泉住宿','','s','雪山旅館']],
    profiles:[{id:'inn',fee:'住客入浴条件待查',sources:'s'}],sources:[['s','旅馆',href]],
    days:[{base:'雪川站：雪山旅館',events:[bath]},{base:'雪川站 : 雪山旅馆',events:[bath]},{events:[]}]};
  const matching=budgetTasks(s,{});
  assert.deepEqual(matching.map(t=>t.key),['d1_stay','d2_stay']);
  assert.equal(matching[0].refs[0],href);
  assert.ok(lodgingGuide(matching,{prices:[]},'一人').includes(href));
  bath[6]='住客另付包场费';
  assert.equal(budgetTasks(s,{}).filter(t=>t.category==='ticket').length,2);
  s.days[0].base='另一个地区待定：雪山旅館';
  assert.equal(budgetTasks(s,{})[0].refs.length,0);
  s.places.push(['other','雪山旅馆','龙川','温泉住宿','','s','雪山旅館']);
  assert.equal(budgetTasks(s,{}).find(t=>t.key==='d2_stay').refs.length,0);
});

test('rural locality marker is optional but street, unit number and proper names are exact',()=>{
  const page='https://travel.rakuten.co.jp/HOTEL/85401/rtmap.html';
  const place=['p','森林屋','山川市','温泉住宿','','s','森林屋'];
  const html='<title>森林屋 地図・アクセス</title><li data-locate="hotel-address"><dd>山川県雪郡北村大字山下字緑野561</dd></li>'+
    '<input type="hidden" name="latitude" value="35.12345"><input type="hidden" name="longitude" value="139.43211">';
  const street='山川県雪郡北村山下緑野561';
  assert.ok(lodgingPoint({page,html},place,street));
  assert.equal(lodgingPoint({page,html},place,street+'5'),undefined);
  assert.equal(lodgingPoint({page,html},place,street.replace('緑野','青野')),undefined);
  assert.equal(lodgingPoint({page,html:html.replace('山下字','十文字')},place,street.replace('山下','十文')),undefined);
});

test('leaving the viewpoint includes the entire trail and the final walk, not another taxi warning',async()=>{
  const {photoReturn}=await import('./app/travel-window.mjs');
  const shoot=['09:25','10:35','visit','拍铁桥列车','雪桥','雪桥','下行10:26过桥。','view'];
  const down=['10:35','10:55','walk','下山回入口','雪桥','登山口'];
  const transfer=['10:55','11:05','walk','返回乘车处','登山口','游客中心'];
  const taxi=['11:05','11:45','car','返程出租车','游客中心','旅馆','乘预约出租车'];
  const events=[shoot,down,transfer,taxi];
  const msg=photoReturn(events,0,shoot[6]);
  assert.match(msg,/下撤 20 分钟，再到乘车处 10 分钟后只余 0 分钟.*11:20/);
  const issues=planAudit({start:day,days:[{events}]},'拍火车');
  assert.equal(issues.filter(v=>['return','pickup'].includes(v.kind)).length,1);
  taxi[0]='11:20';
  assert.equal(photoReturn(events,0,shoot[6]),undefined);
  const visit=['10:00','11:20','visit','拍站房','站外','站外','本段不拍车，不以车站或桥梁时刻作为拍摄时刻。'];
  const audit=planAudit({start:day,days:[{events:[visit,taxi]}]},'拍火车');
  assert.equal(audit.some(v=>['passage','stationPhoto'].includes(v.kind)),false);
  assert.equal(audit.filter(v=>v.kind==='pickup').length,1);
  const repeat=planAudit({start:day,days:[{events:[shoot]},{events:[shoot],tip:'若首拍成功可取消，天气不好则不去。'}]},'拍火车');
  assert.equal(repeat.some(v=>v.kind==='repeatPhoto'),false);
});

test('a train interval after the descent sentence is not time spent walking',async()=>{
 const {railPhotoVisit,photoWindow,photoReturn}=await import('./app/travel-window.mjs');
 const phrase='上行约10:08过桥。10:16收机下山。两班车间隔65分钟。';
 const info=railPhotoVisit('拍摄桥上列车',phrase,'桥梁取景点');
 const shot=photoWindow(info.now,'09:36','10:16');
 assert.equal(shot.warn,false);
 assert.equal(shot.left,8);
 const group=[['09:36','10:16','visit','拍摄桥上列车'],['10:16','10:38','walk','下山'],['10:38','10:45','walk','走回车站'],['11:00','11:15','car','约车']];
 assert.equal(photoReturn(group,0,info.now),undefined);
 group[3][0]='10:45';
 assert.match(photoReturn(group,0,info.now),/只余 0 分钟/);
 assert.equal(photoWindow('列车10:08过桥，预留下山，约20分钟','09:36','10:16').warn,true);
});

test('station and retail photo claims use category metadata as well as plain titles',async()=>{
  const {usefulImage,subjectPhotos}=await import('./app/travel-albums.mjs');
  const file=(title,categories='',desc='')=>({title,imageinfo:[{extmetadata:{Categories:{value:categories},ImageDescription:{value:desc}}}]});
  assert.equal(usefulImage(file('File:East_Station_Aerial_photo_(1979).webp'),'车站'),false);
  assert.equal(usefulImage(file('File:Mall_(481567).jpg','Tokyo|Temporarily shop closed signs in Japan'),'购物'),false);
  assert.equal(usefulImage(file('File:Mall.jpg','','<b>臨時休業</b>'),'购物'),false);
  assert.equal(usefulImage(file('File:JR_Station_20250115.jpg','Stations in Asia'),'车站'),true);
  const photos=['Station Entrance','Terminal_2','Terminal_3_Station','Terminal_3_Entrance','Terminal_3_vending_machine'].map((p,i)=>({
    page:'https://commons.wikimedia.org/wiki/File:Example_Airport_'+p+'.jpg',url:'https://example.org/'+i}));
  assert.deepEqual(subjectPhotos(photos,['id','海岸空港第3ターミナル','地方','机场航站楼','','s','海岸空港第3ターミナル']),[photos[3]]);
  const series=['2025-06-15_001','2025-06-15_002','2026-02-08_001'].map((p,i)=>({
    page:'https://commons.wikimedia.org/wiki/File:Example_Airport_Terminal3---'+p+'.jpg',url:'https://example.org/'+i}));
  assert.deepEqual(assortedPhotos(series),[series[0],series[2]]);
});

test('a public terminal name can supply English names, but not station images or airport-wide matches',async()=>{
  const {completeNamedPhotos}=await import('./app/travel-albums.mjs');
  const urls=[];
  const read=async url=>{
    const u=new URL(url);urls.push(u);
    if(u.hostname==='ja.wikipedia.org')return {query:{pages:[{langlinks:[{lang:'en',title:'North Airport'}],
      extract:'北国際空港（きたこくさいくうこう、英語: North International Airport）'}]}};
    return {};
  };
  await completeNamedPhotos([{place:['x','北空港第１ターミナル','北海道','机场航站楼','','s','北空港第１ターミナル']}],new Map(),read,new AbortController().signal);
  assert.equal(urls[0].searchParams.get('titles'),'北空港');
  const q=urls.map(u=>u.searchParams.get('gsrsearch')).filter(Boolean);
  assert.ok(q.includes('"North International Airport Terminal 1" filetype:bitmap'));
  assert.ok(q.includes('"North Airport Terminal 1" filetype:bitmap'));
  assert.ok(q.every(t=>t.includes('1')));
});

test('bath albums require the cited article, exact name, municipality and a descriptive picture',async()=>{
  const {bathArticle,bathPhotos}=await import('./app/travel-albums.mjs');
  const place=['x','山の湯','福岛县会津若松市','日归温泉','','s','山の湯'];
  const page='https://www.supersento.com/region/county/test.html';
  const html='<title>山の湯(会津若松市)利用レポート</title>'+
    '<img src="img/lobby.jpg" alt="山の湯：受付"><img src="img/bath.jpg" alt="山の湯：露天風呂＆内風呂">'+
    '<img src="img/spam.jpg" alt="山の湯：公式サイト"><img src="img/other.jpg" alt="海の湯：外観">'+
    '<img src="https://elsewhere.test/bath.jpg" alt="山の湯：外観">';
  const p=bathPhotos({page,html},place);
  assert.deepEqual(p.map(x=>x.caption),['山の湯 · 前台','山の湯 · 露天浴池、室内浴池']);
  assert.equal(p[0].url,'https://www.supersento.com/region/county/img/lobby.jpg');
  assert.deepEqual(bathPhotos({page,html:html.replace('会津若松市','田村市')},place),[]);
  assert.deepEqual(bathPhotos({page,html:html.replace('山の湯','海の湯')},place),[]);
  for(const url of [page+'?param=1',page.replace('/region/','/../'),page.replace('www.','user@www.'),page.replace('com','com.example.org')])assert.equal(bathArticle(url),false);
});

test('transfer evidence uses one survey station area, without guessing among homonyms',async()=>{
  const {stationPosition,publicStationPosition}=await import('./app/travel-track.mjs');
  const station=(line,y)=>({properties:{N02_005:'北星',N02_003:line},geometry:{coordinates:[[139,y],[139,y+.0001]]}});
  const nearby=[station('北星線',36),station('西線',36.0001)];
  assert.deepEqual(stationPosition(nearby,'北星駅').lines,['北星線','西線']);
  const jr=[station('東線',36),station('西線',37)];
  for(const f of jr)f.properties.N02_004='東日本旅客鉄道';
  assert.equal(stationPosition(jr,'JR北星駅'),null);
  assert.deepEqual(stationPosition(jr,'JR北星駅（東線）').lines,['東線']);
  assert.equal(stationPosition(jr,'JR北星駅（海岸線）'),null);
  assert.equal(stationPosition(jr,'JR北星駅（.*線）'),null);
  jr[1].properties.N02_003='東線';
  assert.equal(stationPosition(jr,'JR北星駅（東線）'),null);
  assert.equal(stationPosition(nearby,'北星駅前'),null);
  assert.equal(stationPosition([...nearby,station('北星線',37)],'北星駅'),null);
  assert.equal(await publicStationPosition('','不会请求 / 09'),null);
});

test('airport timetable checks direction, stop, public holidays and both adult fares',async()=>{
  const {regularExpress,laterServices}=await import('./app/travel-departures.mjs');
  const tr=r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
  const section=(calendar,dep)=>'<h4>'+calendar+'</h4><table>'+
    tr(['号','成田空港','空港第2ビル','新鎌ヶ谷','青砥','日暮里','京成上野'])+
    tr(['発','発','着','着','着','着'])+
    tr(['40','15:59','16:02','-','-','16:40','16:45'])+
    tr(['42',dep,'16:13','-','-','16:50','16:55'])+'</table>';
  const html=section('平日','16:10')+section('土曜・休日','16:09');
  const tariff=tr(['区間','スカイライナー (京成上野・日暮里～空港第2ビル・成田空港)','運賃',
    '[ＩＣ]大人1,100円／小児550円<br>[磁気]大人1,120円／小児560円','ライナー料金','大人1,200円／小児600円']);
  const days=new Map([['2027-05-03','祝日']]);
  const input={from:'京成成田空港駅',to:'京成上野駅',kind:'skyliner',day:'2027-05-18',after:'16:00'};
  const result=regularExpress(input,html,tariff,days);
  for(const from of ['京成成田空港站（第一航站楼）','成田机场第1航站楼站','成田空港駅（第1ターミナル）']){
    const actual=await laterServices({...input,from},{read:async url=>url.includes('timetable')?html:tariff,holidays:async()=>days});
    assert.deepEqual(actual,result);
  }
  for(const from of ['JR成田空港駅','成田机场第1航站楼','成田空港駅（酒店）','成田机场第3航站楼站'])
    assert.deepEqual(await laterServices({...input,from},{read:()=>assert.fail('not a valid Keisei stop')}),[]);
  assert.deepEqual(result.map(r=>[r.dep,r.arr,r.fare,r.icFare]),[['16:10','16:55',2320,2300]]);
  for(const date of ['2027-05-03','2027-05-08'])assert.equal(
    regularExpress({...input,day:date},html,'',days)[0].dep,'16:09');
  assert.equal(regularExpress(input,html,'',days)[0].fare,undefined);
  assert.deepEqual(regularExpress(input,html,tariff,new Map()),[]);
  assert.deepEqual(regularExpress(input,html+html,tariff,days),[]);
  assert.deepEqual(regularExpress({...input,to:input.from,from:input.to},html,tariff,days),[]);
  assert.deepEqual(regularExpress({...input,day:'2027-12-31'},html,tariff,days),[]);
  for(const invalid of [{from:'用户自填饭店'},{from:'https://example.com'},{day:'2027-02-30'},{after:'25:00'}])
    assert.deepEqual(await laterServices({...input,...invalid},{read:()=>assert.fail('no public request')}),[]);
});

test('a single admission covers continuous time in the venue, including a rest after bathing',()=>{
  const a=['14:10','16:40','visit','温泉入浴','','山中汤','入馆','p1','','plan','成人全天票','',''];
  const b=['16:40','17:55','visit','馆内休息','','山中汤','同票','p1','','plan','',''];
  const shape={start:'2030-02-01',days:[{events:[a,b]}],places:[],profiles:[]};
  const tasks=budgetTasks(shape,{});
  assert.equal(tasks.length,1);
  assert.match(tasks[0].hint,/14:10 17:55.*225 分钟/);
  const cost=note=>readBudget({prices:[['d1_1',800,800,'JPY','person',note,'https://example.org/fees']]},tasks,{}).prices;
  assert.equal(cost('成人3小时票，无需购买全天票').length,0);
  assert.equal(cost('成人一日券，含馆内休息').length,1);
  b[5]='山中汤西店';
  assert.equal(budgetTasks(shape,{})[0].continuous,undefined);
  b[5]=a[5];b[0]='16:55';
  assert.equal(budgetTasks(shape,{})[0].continuous,undefined);
});

test('rail endpoints retain their display name and exclude other operators, homonyms, entrances and hotels',async()=>{
  const {stationPosition}=await import('./app/travel-track.mjs');
  const station=(label,company,y)=>({properties:{N02_005:label,N02_004:company,N02_003:'東線'},
    geometry:{coordinates:[[139,y],[139.001,y]]}});
  const jr='東日本旅客鉄道';
  const local=[station('越後湯沢',jr,37),station('越後湯沢','駅前電車',35),station('銀座','東京地下鉄',35),
    station('JR難波','西日本旅客鉄道',34),station('銀座','別鉄道',36)];
  const point=stationPosition(local,'ＪＲ 越后汤泽站');
  assert.equal(point.label,'ＪＲ 越后汤泽站');
  assert.equal(point.lat,37);
  assert.equal(stationPosition(local,'越後湯沢駅'),null);
  assert.equal(stationPosition([...local,station('越後湯沢','西日本旅客鉄道',34)],'JR越后汤泽站'),null);
  assert.equal(stationPosition(local,'东京地铁银座站').lat,35);
  assert.equal(stationPosition(local,'銀座站'),null);
  assert.equal(stationPosition(local,'JR难波站').lat,34);
  for(const bad of ['JR银座站','JR越后汤泽站东口','JR越后汤泽站周边','难波站','JR 越后汤泽站 / 酒店','JR越后汤泽站\n上车'])
    assert.equal(stationPosition(local,bad),null);
});

test('Narita station variants resolve to exactly one terminal and preserve the railway company',async()=>{
  const {stationPosition}=await import('./app/travel-track.mjs');
  const station=(name,company,y,line)=>({properties:{N02_005:name,N02_004:company,N02_003:line},
    geometry:{coordinates:[[140,y],[140.001,y]]}});
  const rows=[station('成田空港','京成電鉄',35.75,'本線'),station('成田空港','東日本旅客鉄道',35.751,'成田線'),
    station('空港第2ビル','京成電鉄',35.77,'成田空港線')];
  const label='京成成田空港站（第一航站楼）';
  assert.deepEqual(stationPosition(rows,label).lines,['本線']);
  assert.equal(stationPosition(rows,label).label,label);
  assert.equal(stationPosition(rows,'JR 成田机场第１航站楼站').lat,35.751);
  assert.equal(stationPosition(rows,'成田空港駅（第1ターミナル）').lat,35.75);
  assert.equal(stationPosition(rows,'成田機場第二航站樓站').lat,35.77);
  assert.equal(stationPosition(rows,'空港第2ビル駅（第2・第3ターミナル）').lat,35.77);
  assert.equal(stationPosition(rows,'JR成田机场第2航站楼站'),null);
  for(const bad of ['成田机场第1航站楼','成田空港駅（第2ターミナル）','成田机场第3航站楼站','成田T1',
    '成田机场第1航站楼站附近住宿','成田空港駅（本日任务）','成田机场第1航站楼站\n地址','成田机场大巴站']){
    assert.equal(stationPosition(rows,bad),null,bad);
  }
  const from=stationQuery(['16:20','17:04','train','去市区',label,'京成上野站'],'2027-05-18',s=>s);
  assert.equal(new URL(from.url).searchParams.get('from'),'成田空港');
  assert.equal(new URL(from.url).searchParams.get('to'),'京成上野');
  assert.equal(stationQuery(['16:20','17:04','train','京成','JR成田空港駅','京成上野站'],'2027-05-18',s=>s),undefined);
  assert.equal(stationQuery(['16:20','17:04','train','市区','成田机场第3航站楼站','上野站'],'2027-05-18',s=>s),undefined);
});

test('the manual editor can price a whole two-train trip without treating either leg as direct',async()=>{
  const {laterServices}=await import('./app/travel-departures.mjs');
  const input={from:'山口駅',to:'湖岸駅',day:'2030-04-30',kind:'regular',after:'18:02'};
  const sample=`2030年04月30日(火) 18:02 出発
    ルート 1 早 18:32 発→ 19:31 着 59分 (乗車 43分 ) 乗換: 1 回 現金優先: 4,940 円 (乗車券2,300円 特別料金2,640円)
    通勤 1 か月 90,000 円 カレンダーに登録
    18:32 発 山口 時刻表 地図 ＪＲ谷線 [着] 4 番線 2 駅 18:41 着 18:57 発 中央 時刻表 地図
    JR新幹線かもめ7号 [発] 11 番線 → [着] 8 番線 自由席 : 2,640 円 2,090円 19:31 着 湖岸 時刻表 地図`;
  const lookup=(html,options)=>laterServices({...input,connections:true,...options},{read:async()=>html,normalize:x=>x});
  const [ride]=await lookup(sample);
  assert.equal(ride.fare,4940);
  assert.equal(ride.out,'8');
  assert.deepEqual(ride.change,{first:'JR谷線',second:'JR新幹線かもめ7号',station:'中央',reach:'18:41',leave:'18:57',inPlatform:'4',outPlatform:'11'});
  assert.deepEqual(await lookup(sample,{connections:false}),[]);
  assert.deepEqual(await lookup(sample,{kind:'bullet'}),[]);
  assert.deepEqual(await lookup(sample,{day:'2030-05-01'}),[]);
  assert.deepEqual(await lookup(sample,{after:'18:03'}),[]);
  const second=sample.slice(sample.indexOf('ルート')).replace('中央','新港');
  assert.equal((await lookup(sample+' '+second)).length,2);
  assert.equal((await lookup(sample+' '+second.replace('新港','中央'))).length,1);
  for(const [a,b] of [['1 回','2 回'],['中央','湖岸'],['谷線','バス線'],['18:41 着','18:35 着 徒歩 18:41 着'],
    ['2,300円','2,100円'],['乗車 43','乗車 42'],['4,940 円','9,000 円'],['湖岸','本町'],['山口','他駅'],
    ['19:31 着','01:11 着'],['18:57','18:38'],['自由席','グリーン車'],['18:41 着','18:41 着 運休'],
    ['JR新幹線かもめ7号','地下鉄北線']])assert.deepEqual(await lookup(sample.replace(a,b)),[],a);
  assert.deepEqual(await lookup(sample.replace('18:57','18:56').replace('43分','44分')).then(r=>r.map(o=>o.change.leave)),['18:56']);
  assert.deepEqual(await lookup(sample.replace('18:57','18:55').replace('43分','45分')),[]);
});

test('station-only airport lookup never prices the terminal walk, wrong terminal or a different carrier',async()=>{
  const {laterServices}=await import('./app/travel-departures.mjs');
  const request={from:'成田空港駅',to:'南岸站',day,kind:'regular',after:'09:06',connections:true};
  const rail=html.replace('東岸','成田空港(鉄道)').replace('西岸(北県)','南岸')
    .replace('ＪＲ海辺新幹線','JR特急つばさ5号').replace('自由席','指定席');
  const lookup=(page,r={},expected='成田空港(鉄道)')=>laterServices({...request,...r},{
    normalize:japanStation,read:async url=>{
      assert.equal(new URL(url).searchParams.get('from'),expected);
      return page;
    }
  });
  const [matched]=await lookup(rail);
  assert.equal(matched.fare,2510);
  assert.match(matched.timetable,/成田空港駅，不含机场步行/);
  assert.deepEqual(await lookup(rail.replace('(鉄道)','(東京)')),[]);
  assert.deepEqual(await lookup(rail.replace('成田空港','空港第2ビル')),[]);
  assert.deepEqual(await lookup(rail.replace('JR特急','京成特急'),{from:'JR成田空港駅'}),[]);
  assert.deepEqual(await lookup(rail.replace('JR特急','徒歩')),[]);
  assert.deepEqual(await lookup(rail.replace('JR特急つばさ5号','JR特急成田エクスプレス5号').replace('指定席','')),[]);
  assert.deepEqual(await lookup(rail,{from:'成田机场第一航站楼'}),[]);
  const line=html.replace('東岸','野原').replace('西岸(北県)','南岸');
  assert.equal((await lookup(line,{from:'野原站'},'野原'))[0].extra,1210);
  assert.deepEqual(await lookup(line,{from:'野原站',connections:false},'野原'),[]);
  assert.deepEqual(await lookup(line.replace('自由席',''),{from:'野原站'},'野原'),[]);
  assert.deepEqual(await lookup(line.replace('1,210','2,110'),{from:'野原站'},'野原'),[]);
});
