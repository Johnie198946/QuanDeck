import assert from 'node:assert/strict';
import {checkedBrief,openBrief} from '../src/data/tripBrief';
import {checkWhere,destinationStop,whereSummary,stopRole,stopRoles,type DestinationStop} from '../src/data/maps/tripWhere';
import {placeIcon,symbolGroup,type PlaceSymbol} from '../src/data/maps/placeSymbol';
import symbols from '../desktop/app/travel-symbols.json';

const legacy={destination:'日本、关西',when:'日期灵活',companions:'稍后决定'};
assert.deepEqual(checkedBrief(legacy),legacy);
assert.equal(openBrief({...legacy,destination:''}).destination,'一起找目的地');
const osaka={label:' 大阪 ',placeId:'map-demo-1',lat:34.69,lon:135.5,address:'大阪府',days:2,role:'stay',
  priceTier:3,planned:true,url:'https://example.org',rating:4,thumbnail:{url:'https://example.org/image'}} as const;
const where=checkWhere({roadTrip:true,stops:[osaka,{label:'京都',role:'visit',days:20},{label:'大阪',role:'return'}]},2);
assert.deepEqual(where.stops[0],{label:'大阪',placeId:'map-demo-1',lat:34.69,lon:135.5,address:'大阪府',days:2,role:'stay',kind:'stay'});
assert.deepEqual(where.stops[1],{label:'京都',role:'visit',kind:'via'});
assert.equal(checkedBrief({...legacy,where}).destination,'大阪 → 京都 → 大阪');
assert.equal(whereSummary(where),'自驾路线 大阪（大阪府） 停留 2 天 → 京都 游览 → 大阪 返回');
assert.equal(stopRole({label:'via',kind:'via'}),'transit');
assert.equal(stopRole({label:'x',role:'toString'} as unknown as DestinationStop),'stay');
for(const role of Object.keys(stopRoles) as (keyof typeof stopRoles)[]){
  const stop=destinationStop({label:'替换的城市'}, {...osaka,role});
  assert.equal(stop.role,role);
  assert.equal(stop.days,role==='stay'?2:undefined);
  assert.equal(stop.placeId,undefined);
}
assert.throws(()=>checkWhere({...where,stops:[]}),/目的地/);
assert.throws(()=>checkWhere(where,1),/超过/);
for(const days of [-1,0,1.5,61,Infinity])assert.throws(()=>checkWhere({...where,stops:[{label:'大阪',days}]}),/天/);
for(const label of [' ','Google 地图','a\nb','https://example.org'])assert.throws(()=>checkWhere({...where,stops:[{label}]}),/地点/);
for(const bad of [{lat:91,lon:1},{lat:0,lon:181},{lat:1,lon:NaN},{lat:1},{lat:1,lon:2,url:'https://www.google.com/maps/@1,2,7z'}]){
  assert.deepEqual(destinationStop({label:'地点',...bad,personalPin:true,address:'https://example.org',placeId:'bad id'}),
    {label:'地点',role:'stay',kind:'stay'});
}
assert.equal(destinationStop({label:'原点',lat:0,lon:0,personalPin:true}).personalPin,true);
assert.equal(destinationStop({label:'地点',lat:20,lon:25,openSource:'https://example.org/wiki/Demo'}).openSource,undefined);

const cases:[string,string,PlaceSymbol][]=[
  ['','街区','map-pin'],['country','日本','flag'],['ramen_restaurant','食事処','fork-knife'],
  ['','Café Aurora','coffee'],['wine_bar','酒店旁','bar'],['温泉旅馆','北山温泉','bed'],
  ['airport','关西','airplane'],['','京都駅','train'],['bus_station','车站','bus'],['','客运码头','ferry'],
  ['','錦市場','shopping-bag'],['art_gallery','东山','landmark'],['','稻荷大社','shrine'],
  ['buddhist_temple','東山','temple'],['tourist_attraction','岚山公园','park'],['','徒步','mountain'],
  ['','海水浴场','coast'],['observation_deck','山麓','camera'],['碳酸温泉','旅馆','onsen'],['体验','散步','star'],
];
assert.equal(placeIcon('寺庙','伏見稲荷大社'),'shrine');
assert.equal(placeIcon('旅游胜地','观光设施'),'star');
assert.equal(placeIcon('旅遊勝地','山谷溫泉'),'onsen');
assert.equal(placeIcon('室外浴场','海边公园'),'onsen');
assert.equal(placeIcon('海水浴场','海边公园'),'coast');
assert.equal(placeIcon('餐饮','OUR Bakery(雍熙荣黑金店)'),'coffee');
assert.equal(placeIcon('景点','福田红树林自然保护区'),'park');
assert.equal(placeIcon('旅游胜地','鉛温泉 白糸の滝'),'coast');
assert.equal(placeIcon('hotel','咖啡馆旁边的酒店'),'bed');
assert.equal(placeIcon('公交站','天安门东'),'bus');
assert.equal(placeIcon('地铁站','前海湾(地铁站)'),'train');
assert.equal(placeIcon('', '深圳宝安国际机场 T3 航站楼'),'airplane');
assert.equal(placeIcon('', '関西空港駅'),'train');
assert.equal(placeIcon('', '关西机场站'),'train');
assert.equal(placeIcon('', '国际机场巴士站'),'bus');
assert.equal(placeIcon('', 'Kansai Airport Station'),'train');
assert.equal(placeIcon('', 'Bo space购物中心'),'shopping-bag');
assert.deepEqual(cases.map(c=>c[2]).sort(),Object.keys(symbols).sort());
for(const [kind,label,glyph] of cases){
  assert.equal(placeIcon(kind,label),glyph,label);
  assert.ok(symbolGroup[glyph]&&symbols[glyph].length>0);
}
console.log('Trip destinations, stop roles, day budget, private fields and all map symbols passed.');
