import assert from 'node:assert/strict';
import {test} from 'node:test';
import {atlasPlace,catalogNameHint,matchTripPlaces,placeFilter,searchCatalog,type CatalogBatch} from '../src/data/tripCatalog';
import {samePoint} from '../src/data/tripEdits';
import {permittedLookup,type AtlasReader,type AtlasRow} from '../src/data/tripAtlas';
import {byName} from './fixtures/atlas/ui';
import {mapCardFacts,newStudio,placeItem,studioPlaces} from '../src/data/travelStudio';
import {dailyJourney,directions,visitRoute} from '../src/data/maps/studioRoute';

const first=byName('清水寺');

test('local display filters accept script variants and keep all words on a single card',()=>{
  const place=(name:string,local:string,region:string)=>atlasPlace({...first,name,local,region,play:'参观',reason:'散步'},[])!;
  const coffee=place('藍瓶咖啡 京都カフェ','Blue Bottle Coffee','日本·京都');
  const shop=place('開化堂咖啡','開化堂カフェ','日本·京都');
  const park=place('大阪樂高樂園','レゴランド・ディスカバリー・センター大阪','日本·大阪');
  const list=[coffee,shop,park],before=structuredClone(list);
  for(const q of ['京都　 蓝瓶','蓝瓶咖啡  京都','ＢＬＵＥ bottle','京都カフェ'])
    assert.deepEqual(list.filter(placeFilter(q)),[coffee],q);
  assert.deepEqual(list.filter(placeFilter('京都 开化堂')),[shop]);
  assert.deepEqual(list.filter(placeFilter('大阪乐高乐园')),[park]);
  assert.deepEqual(list.filter(placeFilter('京都 乐高')),[]);
  assert.deepEqual(list.filter(placeFilter('蓝瓶 开化堂')),[]);
  assert.deepEqual(list.filter(placeFilter('蓝瓶咖啡京都カフェ')),[]);
  assert.deepEqual(list.filter(placeFilter('　 ')),list);
  assert.deepEqual(list,before);
});

test('only a unique public city can complete a bare unrecognised fragment',()=>{
  assert.deepEqual(catalogNameHint('高山'),{country:'日本',city:'飞驒高山'});
  assert.deepEqual(catalogNameHint('古屋'),{country:'日本',city:'名古屋'});
  for(const text of ['京都','飞驒高山','高山市','张家','飞驒','冰岛','高山咖啡','高山，禁止联网','高山\n','山','高山1'])
    assert.equal(catalogNameHint(text),undefined,text);
});

test('an old offshore point stays out of map projections without rewriting the traveller’s own pins',()=>{
  const row:AtlasRow={...first,name:'海口假日海滩',local:'Holiday Beach, Hainan',kind:'海滩',region:'中国·海南·海口',
    source:'https://zh.wikipedia.org/wiki/'+encodeURIComponent('假日海滩'),point:[110.38916667,20.07916667]};
  const card=atlasPlace(row,[])!,studio=newStudio('海南',true);
  studio.userPlaces=[card];
  const before=structuredClone(card);
  const [view]=studioPlaces(studio);
  assert.equal(view.point.lat,undefined);
  assert.equal(view.point.lon,undefined);
  assert.equal(view.point.openSource,undefined);
  assert.deepEqual(view.sources,card.sources);
  assert.deepEqual(card,before);
  const visit=placeItem(card);
  assert.equal(dailyJourney([visit]).stops[0].lat,undefined);
  assert.equal(new URL(directions(visit)!).searchParams.get('query'),row.region+' '+row.local);
  for(const point of [{personalPin:true as const},{placeId:'selected'},{lon:110.232,lat:20.039},
    {openSource:'https://www.openstreetmap.org/node/11465792412'}]){
    studio.userPlaces=[{...card,point:{...card.point,...point}}];
    assert.deepEqual(studioPlaces(studio)[0].point,studio.userPlaces[0].point);
  }
});

test('an exact older Asuka publication uses the cited location across favorites, day maps and directions',()=>{
  const row:AtlasRow={...first,name:'明日香石舞台古坟',local:'Ishibutai Kofun',kind:'遗址',region:'日本·奈良',
    source:'https://zh.wikipedia.org/wiki/'+encodeURIComponent('石舞台古墳'),point:[135.82615,34.41678889]};
  const card=atlasPlace(row,[])!,studio=newStudio('奈良',true);
  studio.userPlaces=[card];
  const item=placeItem(card),other=placeItem(atlasPlace(first,[])!);
  const before=structuredClone({item,card});
  const [view]=studioPlaces(studio);
  const lat=+(34+28/60+.44/3600).toFixed(8);
  assert.deepEqual(view.point,{...card.point,lat});
  assert.equal(dailyJourney([item]).stops[0].lat,lat);
  assert.equal(visitRoute(other,item)!.to!.lat,lat);
  assert.equal(visitRoute(item,other)!.from.lat,lat);
  assert.equal(new URL(directions(item)!).searchParams.get('query'),lat+',135.82615');
  assert.deepEqual({item,card},before);
  for(const change of [{personalPin:true as const},{placeId:'selected'},{address:'我选的入口'},
    {label:'入口'},{lat:34.4167},{openSource:row.source+'2'}]){
    const own={...card,point:{...card.point,...change}};
    studio.userPlaces=[own];
    assert.deepEqual(studioPlaces(studio)[0].point,own.point);
    const visit=placeItem(own);
    assert.equal(dailyJourney([visit]).stops[0].lat,own.point.lat);
    assert.equal(visitRoute(other,visit)!.to!.lat,own.point.lat);
    assert.equal(new URL(directions(visit)!).searchParams.get('query'),own.point.lat+',135.82615');
  }
  const detached=placeItem({...card,sources:[]});
  assert.equal(dailyJourney([detached]).stops[0].lat,card.point.lat);
});

test('a saved branch has a usable pin but an obsolete conflicting address. Preserve manual corrections',()=>{
  const local='ポケモンカフェ オーサカDX',old='大阪市北区梅田31';
  const row:AtlasRow={...first,name:local,local,kind:'咖啡',region:'日本·大阪',address:old,play:old,photo:null,
    source:'https://www.openstreetmap.org/node/7012998620',point:[135.5007617,34.6731251]};
  const card=atlasPlace(row,[])!,studio=newStudio('大阪',true);
  studio.userPlaces=[card];
  const before=structuredClone(card);
  const [view]=studioPlaces(studio);
  assert.match(view.profile.play,/核对入口/);
  assert.doesNotMatch(view.summary+view.point.address+view.profile.address,/梅田/);
  assert.equal(view.point.openSource,row.source);
  assert.deepEqual(card,before);
  card.profile.address=card.point.address='我选的入口';
  assert.equal(studioPlaces(studio)[0].point.address,'我选的入口');
});

test('reopening a saved store keeps the original note and pin but shows the dated closure ahead of stale map hours',()=>{
  const row:AtlasRow={...first,name:'藤井大丸',local:'藤井大丸',kind:'百货商店',region:'日本·京都',
    source:'https://www.openstreetmap.org/way/205749231',point:[135.7666203,35.0032669],
    photo:null,play:'沿街建筑',hours:'地图记录 Mo-Su 10:00-20:00，出发前请复核'};
  const card=atlasPlace(row,[])!,studio=newStudio('京都',true);
  studio.userPlaces=[card];
  studio.favorites=[card.key];
  const before=structuredClone(studio);
  const [view]=studioPlaces(studio);
  assert.match(view.summary,/2026 年 5 月.*重建暂停营业/);
  assert.match(mapCardFacts(view)!.summary!,/重建暂停营业.*沿街建筑/);
  assert.equal(view.profile.hours,'');
  assert.deepEqual(view.point,card.point);
  assert.deepEqual(studio,before);
  for(const point of [{personalPin:true as const},{lon:135.765},{openSource:row.source+'1'}]){
    studio.userPlaces=[{...card,point:{...card.point,...point}}];
    assert.deepEqual(studioPlaces(studio)[0].profile,card.profile);
  }
});

test('old Rakusai department store cards keep their original identity while the dated closure replaces stale hours',()=>{
  const row:AtlasRow={...first,name:'高島屋',local:'高島屋',kind:'百货商店',region:'日本·京都',recorded:1798579371,
    source:'https://www.openstreetmap.org/node/1969966006',point:[135.6762952,34.9620238],
    photo:null,play:'TAKASHIMAYA',hours:'地图记录 Mo-Su 10:00-20:00，出发前请复核'};
  const card=atlasPlace(row,[])!,studio=newStudio('京都',true);
  studio.userPlaces=[card];studio.favorites=[card.key];
  const before=structuredClone(studio);
  const [view]=studioPlaces(studio);
  assert.match(view.summary,/高岛屋洛西店.*闭店/);
  assert.match(mapCardFacts(view)!.details,/2026 年 8 月 3 日闭店/);
  assert.equal(view.profile.hours,'');
  assert.deepEqual(view.point,card.point);
  assert.deepEqual(studio,before);
  for(const patch of [{point:{...card.point,personalPin:true as const}},{capture:{version:'2',fields:[]}},
    {kind:'商店'},{name:'高島屋京都店'},{region:'日本·大阪'},
    {profile:{...card.profile,catalogAt:'2027-01-10T10:00:00.000Z'}}]){
    studio.userPlaces=[{...card,...patch}];
    assert.equal(studioPlaces(studio)[0].profile.play,card.profile.play);
  }
});

test('reopening the original Kyoto record does not transfer a pin or café photograph between venues',()=>{
  const row:AtlasRow={...first,name:'開化堂',local:'開化堂',kind:'咖啡',region:'日本·京都',hours:'门店时刻',
    source:'https://www.openstreetmap.org/node/5123253922',point:[135.7676239,34.9930405],
    photo:{url:'https://www.kaikado-cafe.jp/images/header_img01.jpg',page:'https://www.kaikado-cafe.jp/',
      credit:'Kaikado Café',caption:'開化堂'}};
  const card=atlasPlace(row,[])!,studio=newStudio('京都',true);
  studio.userPlaces=[card];
  const before=structuredClone(card);
  const [view]=studioPlaces(studio);
  assert.match(view.profile.tips,/本店与咖啡馆/);
  assert.equal(view.point.lon,undefined);
  assert.equal(view.profile.photos.length,0);
  assert.equal(view.profile.hours,'');
  assert.deepEqual(card,before);
  card.point.personalPin=true;
  assert.equal(studioPlaces(studio)[0].point.lon,row.point![0]);
});

test('a duplicate brand never adopts the first branch, its private pin or its picture',async()=>{
  const cafe:AtlasRow={...first,name:'小池咖啡',local:'小池珈琲',kind:'咖啡店',address:'北区 12 号',
    source:'https://www.openstreetmap.org/node/771',point:[135.77,35.01]};
  const other:AtlasRow={...cafe,source:'https://www.openstreetmap.org/node/772',address:'南区 25 号',point:[135.78,35.02],photo:null};
  const north=atlasPlace(cafe,[])!;
  const south=atlasPlace(other,[north])!;
  assert.notEqual(south.key,north.key);
  assert.equal(south.point.openSource,other.source);
  assert.equal(south.profile.address,other.address);
  assert.deepEqual(south.profile.photos,[]);
  const saved=[north,south];
  assert.equal(atlasPlace(other,saved)?.key,south.key);
  assert.deepEqual(matchTripPlaces('小池咖啡',saved).map(p=>p.key),[north.key,south.key]);
  assert.deepEqual(matchTripPlaces('小池咖啡',saved,true),[],'a name alone cannot decide which branch to save');
  assert.deepEqual(matchTripPlaces('小池咖啡',saved,false,[other,cafe]).map(p=>p.key),[south.key,north.key]);
  assert(!samePoint(north.point,{...north.point,openSource:other.source}));
  const privatePin={...north,point:{...north.point,personalPin:true as const}};
  assert.notEqual(atlasPlace(cafe,[privatePin])?.key,north.key);
  const more=async(row:AtlasRow)=>searchCatalog('京都咖啡店','京都',[north],async()=>({fromMap:true,rows:[row]}),()=>true);
  assert.equal((await more(cafe)).known[0]?.key,north.key);
  assert.equal((await more(other)).fresh.length,1);
  assert.equal((await more({...cafe,name:'小池咖啡西口店',local:'小池珈琲西口店'})).fresh.length,1);
});

test('an article without coordinates still needs the same source, area and full label',async()=>{
  const east={...first,point:undefined,name:'小池旅馆',local:'小池旅館',kind:'住宿',source:'https://ja.wikipedia.org/wiki/Koike_East'};
  const west={...east,source:'https://ja.wikipedia.org/wiki/Koike_West'};
  const place=atlasPlace(east,[])!;
  assert.equal(atlasPlace(east,[place])?.key,place.key);
  assert.notEqual(atlasPlace(west,[place])?.key,place.key);
  const result=await searchCatalog('京都住宿','京都',[place],async()=>({rows:[west,east]}),()=>true);
  assert.equal(result.known.length,1);
  assert.equal(result.fresh.length,1);
});

test('typed map searches preserve the local-only restriction, provenance and immediate first page',async()=>{
  const question='只查本机 京都清水寺';
  assert.equal(permittedLookup({kind:'catalog',question}),true);
  for(const kind of ['chat','material','suggest','photos'] as const)
    assert.equal(permittedLookup({kind,question}),false,kind);
  assert.equal(permittedLookup({kind:'catalog',question:'只查本机 https://example.org'}),false);
  const source='https://www.openstreetmap.org/node/7781';
  const row:AtlasRow={...first,name:'公园里的茶座',local:'公园里的茶座',source,kind:'咖啡店',
    address:'北区 12 号',hours:'Mo-Fr 10:00-18:00',photo:null,localPicturesOnly:true};
  const calls:number[]=[];
  const read:AtlasReader=async q=>{
    calls.push(q.page!);
    return {rows:[row],fromMap:true,nextPage:1,notice:'有一个主题暂时不可用'};
  };
  const result=await searchCatalog(question,'京都',[],read,()=>true);
  assert.deepEqual(calls,[0]);
  assert.equal(result.notice,'有一个主题暂时不可用');
  const [place]=result.fresh;
  assert.equal(place.point.openSource,source);
  assert.equal(place.profile.localPicturesOnly,true);
  assert.equal(place.profile.address,row.address);
  assert.equal(place.profile.hours,row.hours);
  assert.match(place.sources.map(s=>s[1]).join(' '),/OpenStreetMap contributors · ODbL/);
  const prior=atlasPlace({...row,photo:first.photo,localPicturesOnly:undefined},[])!;
  const before=structuredClone(prior);
  const known=await searchCatalog(question,'京都',[prior],async()=>({rows:[row],fromMap:true}),()=>true);
  assert.equal(known.fresh.length,0);
  assert.equal(known.known[0].key,prior.key);
  assert.equal(known.known[0].profile.localPicturesOnly,true);
  assert.deepEqual(known.known[0].profile.photos,[]);
  assert.deepEqual(prior,before);
});
const rows=Array.from({length:198},(_,i):AtlasRow=>({
  ...first,name:'演示公园'+i,local:'演示公园'+i,source:'https://ja.wikipedia.org/wiki/Park_'+i,
  point:[135.77,35+i/1000]
}));
function pages(total:number,seen:number){
  const requests:number[]=[];
  const existing=rows.slice(0,seen).map(row=>atlasPlace(row,[])!);
  const read:AtlasReader=async({page=0})=>{
    requests.push(page);
    const group=rows.slice(page*6,Math.min(total,page*6+6));
    return {rows:group,city:'京都',nextPage:group.length===6?page+1:undefined};
  };
  const more=(prior?:CatalogBatch,reader=read,active=()=>true)=>
    searchCatalog('京都还有哪些好玩的？','日本',existing,reader,active,prior);
  return {requests,read,more};
}

test('23 previous recommendations leave 7, then 13, 19 and 22 results as the pane advances',async()=>{
  const {more,requests}=pages(45,23);
  const first=await more();
  assert.deepEqual(requests,[0,1,2,3,4]);
  assert.equal(first.known.length,23);
  let batch=first;
  for(const count of [7,13,19,22]){
    if(count!==7)batch=await more(batch);
    assert.deepEqual(batch.fresh.map(p=>p.name),rows.slice(23,23+count).map(p=>p.name));
    assert.equal(batch.known.length,23);
  }
  assert.equal(first.fresh.length,7);
  assert.equal(batch.nextPage,undefined);
  assert.equal(await more(batch),batch);
  assert.deepEqual(requests,[0,1,2,3,4,5,6,7]);
});

test('a scroll shows one useful page even when a photo is excluded or a row repeats',async()=>{
  const {more,read,requests}=pages(30,0);
  const first=await more();
  const filtered:AtlasReader=async q=>{
    const page=await read(q);
    if(q.page===1)page.rows.shift();
    if(q.page===2)page.rows=rows.slice(0,6);
    if(q.page===3)page.rows[0]=rows[11];
    return page;
  };
  const second=await more(first,filtered);
  assert.deepEqual(requests,[0,1]);
  assert.equal(second.fresh.length,11);
  const third=await more(second,filtered);
  assert.deepEqual(requests,[0,1,2,3]);
  assert.equal(third.fresh.length,16);
  assert.deepEqual(third.fresh.slice(11).map(p=>p.name),rows.slice(19,24).map(r=>r.name));
  const last=await more(third,filtered);
  assert.equal(last.fresh.length,22);
  assert.deepEqual(requests,[0,1,2,3,4]);
});

test('a full last page needs an empty confirmation, including beyond 192 records',async()=>{
  const {more,requests}=pages(198,36);
  let batch=await more();
  assert.equal(batch.fresh.length,0);
  assert.equal(batch.nextPage,6);
  assert.equal(requests.length,6);
  while(batch.nextPage!==undefined){
    assert(requests.length<=33);
    batch=await more(batch);
  }
  assert.deepEqual(batch.fresh.map(p=>p.name),rows.slice(36).map(p=>p.name));
  assert.deepEqual(requests,Array.from({length:34},(_,i)=>i));
});

test('an interrupted query keeps the cards and clears its issue on a successful retry',async()=>{
  for(const issue of ['limited','timeout','denied'] as const){
    const {more,read}=pages(30,5);
    const partial=await more(undefined,q=>q.page===0?read(q):Promise.resolve({rows:[],unavailable:true,issue}));
    assert.equal(partial.issue,issue);
    assert.equal(partial.fresh.length,1);
    const resumed=await more(partial);
    assert(!resumed.unavailable);
    assert(!resumed.issue);
    assert.equal(resumed.fresh[0].key,partial.fresh[0].key);
  }
});

test('retry keeps partial results and skips a repeated row without fetching another batch',async()=>{
  const {more,requests,read}=pages(45,5);
  const partial=await more(undefined,q=>q.page===0?read(q):Promise.reject(Error('offline')));
  assert(partial.unavailable);
  assert.equal(partial.nextPage,1);
  assert.equal(partial.fresh.length,1);
  const resumed=await more(partial,async q=>{
    const reply=await read(q);
    reply.rows[0]=rows[5];
    return reply;
  });
  assert(!resumed.unavailable);
  assert.equal(resumed.nextPage,2);
  assert.deepEqual(resumed.fresh.map(p=>p.name),[5,7,8,9,10,11].map(i=>rows[i].name));
  assert.deepEqual(requests,[0,1]);
  const invalid=await more(resumed,async q=>({rows:[],nextPage:q.page}));
  assert(invalid.unavailable);
  assert.equal(invalid.nextPage,2);
  let active=true;
  const cancelled=await more(resumed,async q=>{active=false;return read(q)},()=>active);
  assert.deepEqual(cancelled.fresh,resumed.fresh);
  assert.deepEqual(requests,[0,1,2]);
});
