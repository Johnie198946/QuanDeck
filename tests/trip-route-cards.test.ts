import assert from 'node:assert/strict';
import {newStudio,studioPlaces,type StudioTurn,type StudioResult,type StudioPlace} from '../src/data/travelStudio';
import {routeLeaders} from '../src/data/tripRouteCards';
import {namedSubject,placeSubject,routeSubjects} from '../src/data/tripSubjects';
import {searchRound} from '../src/data/tripCatalog';
import {savedTripCardBatches} from '../src/data/tripPlaceScope';

const question='改到下周，打算走大阪-京都-金泽-高山-下吕-名古屋-大阪这条线，请给些沿途推荐。';
const names=['兼六园','东茶屋街','近江町市场','长町武家屋敷迹','金泽21世纪美术馆'];
const answer='金泽重点推荐 **兼六园**、东茶屋街和近江町市场。\n| 下午 | 长町武家屋敷迹 → 金泽21世纪美术馆 |\n也可以把兼六園留在第二天。';
const region='日本·石川县金泽市';
{
  const area={country:'日本',city:'金泽'};
  const catalog=routeSubjects([area,area]);
  const garden=namedSubject('兼六園',region);
  assert(garden && catalog.has(garden), 'the area and name indexes must share the same subject');
  assert.equal(namedSubject('Kenrokuen',region),garden);
  assert.equal([...catalog].filter(row=>row.name==='兼六园').length,1);
  assert(!routeSubjects([{...area,city:'大阪'}]).has(garden));
}
function turn(id:string,answer:string,rows:string[][]=[],q=question):StudioTurn{
  const at='2026-01-01T12:00:00.000Z';
  const result:StudioResult={requestId:id,noteId:'trip',raw:answer,revision:2,sourceIds:['trip@2'],mode:'consult',at,stats:[],
    shape:{title:'',answer,assumptions:[],check:[],area:'日本',start:'',days:[],legs:[],tables:[],flights:[],document:'',sources:[],
      places:rows.map(([id,name,region,local])=>[id,name,region,'景点','','',local||name,null,null,'','']),
      profiles:rows.map(([id])=>({id,play:'',history:'',intro:'',address:'',hours:'',fee:'',season:'',transport:'',booking:'',tips:'',
        sources:'',photos:[],links:[],ideaProof:null}))}};
  return {id,mode:'consult',dialogue:true,question:q,at,result,basedOnBrief:0};
}
const list=(t:StudioTurn,prior:StudioTurn[]=[])=>{
  const studio=newStudio('日本环线',true);
  studio.turns=[...prior,t];
  const places=studioPlaces(studio);
  return {studio,places,leaders:routeLeaders(places,t)};
};
const titles=(p:StudioPlace[])=>p.map(x=>x.name);

{
  const t=turn('route',answer);
  const original=structuredClone(t);
  const {studio,places,leaders}=list(t);
  assert.deepEqual(titles(leaders),names);
  assert.equal(places.length,5);
  assert(places.every(p=>p.profile.ideaProof===null&&!p.profile.photos.length&&!p.sources.length&&!p.point.lat&&!p.point.openSource));
  assert.deepEqual(savedTripCardBatches(studio,'trip'),[]);
  assert.deepEqual(t,original);
  studio.favorites=[leaders[0].key];
  assert.deepEqual(studioPlaces(JSON.parse(JSON.stringify(studio))),places);
  studio.briefRevision=1;
  const previous=studioPlaces(studio);
  assert.deepEqual(titles(previous),[names[0]]);
  assert.deepEqual(routeLeaders(previous,t),[]);
  studio.membershipRevision=1;
  assert.deepEqual(studioPlaces(studio),[]);
}
{
  const prior=turn('old','以前看过的地点。',[['older',names[0],region,'兼六園'],['other','京都站','日本·京都府京都市']],'计划住哪里？');
  const t=turn('mixed',answer,[['venue1','金泽站',region],['venue2',names[4],region],['p1',names[1],region],['p2','沿河工艺馆',region]]);
  t.result!.routePicks=['venue2','p1','p2'];
  t.result!.catalog={lookup:'hit',search:true,saved:0,reused:2};
  const {places,leaders}=list(t,[prior]);
  assert.deepEqual(titles(leaders),[...names,'沿河工艺馆']);
  assert.equal(leaders[0].key,list(prior).places[0].key);
  assert.equal(places.length,8);
  assert.equal(searchRound(places,t.result!).length,7);
  assert.deepEqual(t.result!.shape.places.map(r=>r[0]),['venue1','venue2','p1','p2']);
  assert(places.every(p=>p.name!=='大阪城'));
}
{
  const t=turn('order','请按个人喜好选择。',[['venue1','甲庭园',region],['venue2','乙庭园',region],['p1','丙庭园',region]]);
  t.result!.routePicks=['p1','venue2'];
  assert.deepEqual(titles(list(t).leaders),['丙庭园','乙庭园']);
  delete t.result!.routePicks;
  assert.deepEqual(titles(list(t).leaders),['丙庭园']);
}
{
  const t=turn('aliases','建议走兼六園 → ひがし茶屋街 → 近江町市場 → 長町武家屋敷跡 → 金沢21世紀美術館。');
  assert.deepEqual(titles(list(t).leaders),names);
  assert.deepEqual(titles(list({...t,dialogue:undefined,resolved:true}).leaders),names);
  assert(list({...t,dialogue:undefined,resolved:true}).leaders.every(p=>p.fromAnswer));
  assert.deepEqual(titles(list(turn('nested','大阪城公园、心斎橋。京都站酒店。不建议去兼六园，东茶屋街这次跳过。')).leaders),['大阪城公园','心斋桥']);
  for(const patch of [{question:'金泽怎么去'},{question:'沿途不要推荐景点'},{question:'沿途推荐，电话13800000000'},
    {question:'东京沿线推荐'},{memoryOmitted:true},{workspaceContent:true},{direct:true},{stopped:true},{dismissed:true},{dialogue:false},{error:'超时'},
    {channel:'research' as const},{operation:{} as StudioTurn['operation']},{basedOnBrief:1},{tripOwner:'different'},
    {originalId:'article'},{result:{...t.result!,requestId:'another'}},{result:{...t.result!,sourceIds:[]}},
    {result:{...t.result!,clarification:true}}])
    assert.deepEqual(list({...t,...patch}).leaders,[],JSON.stringify(patch));
  assert.deepEqual(list(turn('urls','https://example.org/兼六园'+'\n'+String.fromCharCode(96).repeat(3)+'\n东茶屋街\n'+String.fromCharCode(96).repeat(3))).leaders,[]);
}
{
  for(const [name,area,expected] of [
    ['大阪城公园','日本·大阪府大阪市','大阪城公园'],['心齋橋','日本·大阪','心斋桥'],
    ['関西国際空港','日本·大阪府泉佐野市','关西国际机场'],['JR京都站','日本·京都府京都市','京都站'],
    ['大阪城','日本·大阪','大阪城'],['近江町市场','日本·石川县·金泽市','近江町市场'],
    ...names.map(n=>[n,region,n])]){
    assert.equal(namedSubject(name,area)?.name,expected,name+' '+area);
  }
  for(const [name,area] of [['心斋桥','日本·京都'],['大阪城公园','日本·大阪府堺市'],['京都站','中国·京都市'],
    ['京都站附近','日本·京都'],['关西国际机场','日本·东京'],['兼六园','日本'],['兼六园','日本·石川县小松市']])
    assert.equal(namedSubject(name,area),undefined,name+' '+area);
  const place=list(turn('cover','大阪城公园')).places[0];
  assert.equal(placeSubject(place)?.name,place.name);
  assert.equal(placeSubject({...place,point:{...place.point,personalPin:true}}),undefined);
  assert.equal(placeSubject({...place,kind:'酒店'}),undefined);
  assert.equal(placeSubject({...place,capture:{fields:['address']} as StudioPlace['capture']}),undefined);
  assert.equal(placeSubject({...place,capture:{fields:[],album:{hidden:['hidden']}} as StudioPlace['capture']}),undefined);
}
{
  const more=turn('extra','### 金泽推荐景点\n- 青岚工艺博物馆、北岸艺术馆\n- 未确认的酒店\n### 大阪\n- 南滨步道、大阪城公园\n- 不推荐去湖边资料馆');
  const {leaders}=list(more);
  assert.deepEqual(titles(leaders),['青岚工艺博物馆','北岸艺术馆','南滨步道','大阪城公园']);
  assert.deepEqual(leaders.map(p=>p.region),['日本·金泽','日本·金泽','日本·大阪','日本·大阪']);
  assert.deepEqual(list(turn('noarea','青岚工艺博物馆、北岸艺术馆')).leaders,[]);
  assert.deepEqual(list(turn('misplaced','### 大阪\n- 兼六园\n- 密码是1234567')).leaders,[]);
  assert.deepEqual(titles(list(turn('takayama','建议高山三町老街、下吕温泉。')).leaders),['高山三町老街','下吕温泉']);
  assert.equal(namedSubject('东京铁塔','日本·东京')?.name,'东京塔');
  assert.equal(namedSubject('高山三町老街','日本·岐阜县高山市')?.name,'高山三町老街');
}
{
  const original=turn('early','上午先去兼六园。');
  const {studio,leaders}=list(original);
  studio.favorites.push(leaders[0].key);
  const later=turn('late','先去兼六园，再看东茶屋街。',[['p1','兼六园',region,'兼六園']]);
  studio.turns.push(later);
  const all=studioPlaces(studio);
  assert.equal(all.length,2);
  assert.equal(all.filter(p=>p.key===studio.favorites[0]).length,1);
  assert.deepEqual(titles(routeLeaders(all,later)),names.slice(0,2));
  assert.deepEqual(titles(routeLeaders(all,original)),['兼六园']);
}
