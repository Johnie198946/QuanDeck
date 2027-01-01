import {byName,rows,springs} from './fixtures/atlas/ui';
import assert from 'node:assert/strict';
import {matchTripPlaces} from '../src/data/tripCatalog';
import {linkOriginal,newOriginal} from '../src/data/tripMaterials';
import {outlineScope,applyOutline,outlineWithCards,unappliedOutline} from '../src/data/tripOutline';
import {catalogArea,missingTripCards} from '../src/data/tripPlaceScope';
import {newTripDay,newTripItem} from '../src/data/tripPlan';
import {placeItem} from '../src/data/travelStudio';
import {openBrief,tripBrief} from '../src/data/tripBrief';
import {plannedVisits,scheduleFlexibleStop} from '../src/data/studioSchedule';
import type {Studio,StudioTurn} from '../src/data/travelStudio';

const t={mode:'ideas',id:'q1',dialogue:true,question:'大阪往返，京都留几天？共十一天'} as StudioTurn;
const s={seed:t.question,kind:'travel',turns:[t],favorites:[],clips:[]} as Studio;
assert.equal(outlineScope(s,t)?.days,11);
assert.equal(outlineScope({...s,briefRevision:4,turns:[{...t,basedOnBrief:1}]},t),undefined);
const d=newTripDay();
d.items.push(newTripItem());
const plan={title:'行程',days:[d],ideas:[],revision:1};
assert.equal(outlineScope(s,t,plan),undefined);
assert.throws(()=>applyOutline(plan,s,t.id));
assert.equal(d.items.length,1);
const picks=matchTripPlaces('先去清水寺，随后逛道顿堀。清水寺只去一次。',[],true,rows);
assert.deepEqual(picks.map(p=>p.name),['清水寺','道顿堀']);
assert.ok(picks.every(p=>p.point.openSource&&p.point.lat&&p.profile.photos.length===1));
const saved=newOriginal({body:'清水寺和道顿堀'});
s.collected=[saved];
for(const p of picks)linkOriginal(s,saved.id,p,[]);
assert.equal(saved.placeKeys?.length,2);
assert.equal(s.userPlaces?.length,2);
assert.equal(matchTripPlaces('清水寺',picks,true)[0].key,picks[0].key);
assert.equal(matchTripPlaces('https://ja.wikipedia.org/wiki/%E6%B8%85%E6%B0%B4%E5%AF%BA',[],true,rows)[0].name,'清水寺');
assert.equal(matchTripPlaces('https://example.org/a?private=清水寺',[],true,rows).length,0);
assert.equal(matchTripPlaces('不去清水寺',[],true,rows).length,0);
assert.equal(matchTripPlaces('温泉',[],true,rows).length,0);
assert(matchTripPlaces('温泉',[],false,springs).length>1);
const incomplete=openBrief({destination:'日本',when:'过年 · 11 天',companions:'',days:11});
assert.equal(incomplete.companions,'稍后决定');
assert.equal(incomplete.start,undefined);
const partial={destination:'海湾',days:12} as typeof incomplete;
const readBack=tripBrief({...s,trip:partial,turns:[]});
assert.deepEqual([readBack.destination,readBack.days,readBack.when,readBack.companions],['海湾',12,'','']);
assert.deepEqual(partial,{destination:'海湾',days:12});
assert.throws(()=>openBrief({...incomplete,days:66}));
const follow={...t,id:'q2',mode:'consult' as const,question:'京都短停，2027 年春节前后（2 月）',
  result:{requestId:'q2',mode:'consult'} as StudioTurn['result']};
assert.equal(tripBrief({...s,trip:incomplete,turns:[t,follow]}).when,'2027年春节前后（2月）');
assert.equal(tripBrief({...s,trip:incomplete,turns:[t,{...follow,question:'如果2027年春节去呢？'}]}).when,incomplete.when);
const article='https://en.wikipedia.org/wiki/Shinhotaka_Ropeway';
const [rope]=matchTripPlaces(article+'?from=京都#清水寺',[],true,rows);
assert.equal(rope.name,'新穗高空中缆车');
assert.deepEqual(matchTripPlaces('Shinhotaka Ropeway',[rope],true).map(p=>p.key),[rope.key]);
assert.equal(matchTripPlaces('https://en.wikipedia.org.example.org/wiki/Shinhotaka_Ropeway',[],true,rows).length,0);
assert.equal(matchTripPlaces('https://example.org@en.wikipedia.org/wiki/Shinhotaka_Ropeway',[],true,rows).length,0);
assert.deepEqual(matchTripPlaces('Osaka Castle  大阪城\nKiyomizu-dera 清水寺\nArima Onsen 有马温泉',[],true,rows).map(p=>p.name),['大阪城','清水寺','有马温泉']);
assert.equal(JSON.stringify(newOriginal({body:'自己写的文字',detected:'不要保存识别文字'})).includes('不要保存识别文字'),false);
const flexible={...plan,days:[newTripDay(),newTripDay()]};
const visit=placeItem(rope);
scheduleFlexibleStop(flexible,visit,0);
scheduleFlexibleStop(flexible,visit,1);
assert.equal(flexible.days[0].items.length,0);
assert.deepEqual(plannedVisits(flexible,rope.key).map(v=>v.day),[1]);
assert.equal(flexible.days[1].items[0].visitTime,undefined);
assert.throws(()=>scheduleFlexibleStop(flexible,{...visit,timeLocked:true},0));
flexible.days[1].items[0].visitTime={start:'11:30',minutes:45};
assert.throws(()=>scheduleFlexibleStop(flexible,{...visit,visitTime:undefined},0));
assert.equal(flexible.days[1].items[0].id,visit.id);
console.log('Travel atlas · scope, repeat visits, exact material matches and plan guard passed');

import {mapCandidates,distanceKm,capturePlaces,tripShare} from '../src/data/tripCatalog';
const loose={...t,question:'我想过年去日本玩'};
const undated={...s,seed:loose.question,turns:[loose],collected:[],trip:undefined};
assert.equal(outlineScope(undated,loose)?.discovery,true);
const manualTrip={...undated,trip:incomplete};
const localTurn={...follow,question:'京都可玩地方再多一些',channel:'travel' as const,basedOnBrief:0};
assert.equal(catalogArea({...manualTrip,turns:[loose,localTurn]}),'京都');
for(const blocked of [
  {...localTurn,tripOwner:'another trip'},{...localTurn,basedOnBrief:1},{...localTurn,stopped:true},
  {...localTurn,question:'仅在本机看京都'},{...localTurn,question:'其他项目有京都吗'},
  {...localTurn,question:'还有什么好玩的？'},{...localTurn,imageCount:1},
])assert.equal(catalogArea({...manualTrip,turns:[loose,blocked]}),'日本');
assert.equal(catalogArea({...undated,turns:[],seed:'去火星'}),'');
const hirayu=mapCandidates('平湯温泉',[],undefined,5,[byName('平汤温泉')])[0];
assert.equal(hirayu.name,'平汤温泉');
// Start with an idea and a saved map pin. The pending lookup and the
// completed receipt must agree on how many days the traveller just gave.
const later=(question:string)=>({...follow,question,result:undefined,at:'2026-12-28T08:00:00.000Z'});
const pinned={...undated,favorites:[hirayu.key],userPlaces:[hirayu]};
const request=later('从香港往返大阪，11天，需要留几天去京都');
const receipt={requestId:request.id,mode:request.mode,at:request.at,
  shape:{answer:'先去温泉',days:[],area:'日本',sources:[],places:[['p',hirayu.name,hirayu.region,hirayu.kind,'','','',hirayu.point.lon,hirayu.point.lat]],
    profiles:[{...hirayu.profile,id:'p'}]},
  catalog:{outline:{days:Array.from({length:11},(_,i)=>({area:'日本',label:'第 '+(i+1)+' 天',ids:i===0?['p']:[]}))}}} as unknown as NonNullable<StudioTurn['result']>;
const answered={...pinned,turns:[loose,{...request,result:receipt}]};
const blank={...plan,days:Array.from({length:11},()=>newTripDay())};
{
  const old=structuredClone(answered),r=old.turns.at(-1)!.result!;
  Object.assign(r,{noteId:'public-note',revision:7,sourceIds:['public-note@7']});
  r.catalog!.lookup='empty';
  const profile=r.shape.profiles[0];
  delete profile.address;delete profile.mapMarker;delete profile.catalogAt;
  profile.photos=[];
  assert.equal(missingTripCards(old,'public-note')?.places.length,1);
  r.catalog!.lookup='timeout';
  r.catalog!.pendingStops=['other'];
  assert.equal(missingTripCards(old,'public-note'),undefined);
  r.catalog!.pendingStops=['p','unbound'];
  assert.deepEqual(missingTripCards(old,'public-note')?.places.map(p=>p[0]),['p']);
  delete r.catalog!.pendingStops;
  for(const issue of ['denied','limited'] as const){
    r.catalog!.lookup=issue;
    assert.equal(missingTripCards(old,'public-note'),undefined);
    r.catalog!.lookup='hit';
    r.catalog!.partial=issue;
    assert.equal(missingTripCards(old,'public-note'),undefined);
    delete r.catalog!.partial;
  }
  r.catalog!.lookup='empty';
  assert.equal(missingTripCards(old,'another-note'),undefined);
  const view=structuredClone(old),updated=view.turns.at(-1)!.result!;
  updated.shape.profiles[0].photos=[{caption:'温泉',url:'https://example.org/cover.jpg'} as typeof profile.photos[number]];
  const fresh=structuredClone(old),draft=structuredClone(blank);
  applyOutline(draft,outlineWithCards(fresh,old,view),request.id);
  assert.equal(draft.days[0].items[0].images[0]?.name,'温泉');
  assert.deepEqual(fresh,old);
  updated.shape.places[0][2]='别的地区';
  assert.equal(outlineWithCards(fresh,old,view),fresh);
  updated.shape.places[0][2]=r.shape.places[0][2];
  fresh.turns.at(-1)!.result!.shape.answer='已修改';
  assert.equal(outlineWithCards(fresh,old,view),fresh);
  r.sourceIds=[];
  assert.equal(missingTripCards(old,'public-note'),undefined);
}
assert.equal(unappliedOutline({...pinned,turns:[loose,{...request,outline:receipt}]})?.days.length,11);
assert.equal(unappliedOutline(answered)?.days[0].places[0].name,hirayu.name);
{
  const warning={kind:'backtrack',day:0,why:'主线待复核',level:8};
  const failed={...receipt,catalog:undefined,review:{issues:[warning],left:[warning],changed:[],done:false}};
  const blocked={...pinned,turns:[loose,{...request,outline:receipt,result:failed}]};
  const reopened=JSON.parse(JSON.stringify(blocked));
  assert.equal(unappliedOutline(reopened,blank),undefined);
  assert.equal(reopened.turns.at(-1).result.shape.places[0][1],hirayu.name);
  assert.deepEqual(reopened.favorites,pinned.favorites);
}
assert.equal(unappliedOutline(answered,{...blank,days:blank.days.slice(1)}),undefined);
assert.equal(unappliedOutline({...answered,dates:{start:'2027-02-03',days:9}}),undefined);
const manual=structuredClone(blank);
manual.days[3].title='家人见面';
assert.equal(unappliedOutline(answered,manual),undefined);
assert.throws(()=>applyOutline(manual,answered,request.id));
assert.equal(manual.days[3].title,'家人见面');
applyOutline(blank,answered,request.id);
assert.equal(blank.days[0].items[0].title,hirayu.name);
assert.equal(unappliedOutline(answered,blank),undefined);
assert.throws(()=>applyOutline(blank,answered,request.id));
assert.equal(blank.days[0].items.length,1);
for(const q of ['从香港往返大阪，11天，需要留几天去京都','从香港往返大阪，十一天，需要留几天去京都？',
  '香港往返大阪, 11 天, 京都几天？','香港往返大阪\n11天\n京都短停','全程 11 天，京都几天？']){
  const next=later(q);
  const pending={...pinned,turns:[loose,next]};
  assert.equal(outlineScope(pending,next)?.days,11,q);
  assert.equal(tripBrief(pending).days,undefined);
  const done={...follow,question:q};
  const after={...pending,turns:[loose,done]};
  assert.equal(tripBrief(after).days,11,q);
  const edit=later('京都只短暂停留，主要时间在山里玩雪泡温泉');
  assert.equal(outlineScope({...after,turns:[...after.turns,edit]},edit)?.days,11);
  assert.equal(tripBrief({...after,dates:{start:'2027-02-03',days:6}}).days,6);
  assert.equal(tripBrief({...after,trip:{...incomplete,days:8}}).days,8);
  assert.equal(tripBrief({...after,turns:[loose,{...done,stopped:true}]}).days,undefined);
  assert.deepEqual(after.favorites,[hirayu.key]);
}
for(const q of ['京都只留一天，去清水寺','大阪往返，2天去京都','往返大阪，11天够吗？','如果总共11天，怎么排？',
  '往返大阪，11天还是9天','第 2 天去京都','大阪往返，11天后出发','大阪往返，留 1 天买东西']){
  const next=later(q);
  assert.equal(outlineScope({...pinned,turns:[loose,next]},next),undefined,q);
  assert.equal(tripBrief({...pinned,turns:[loose,{...follow,question:q}]}).days,undefined,q);
}
assert.equal(mapCandidates('Hirayu Onsen',[hirayu])[0].key,hirayu.key);
const around=mapCandidates('',[hirayu],hirayu,5,rows);
assert(around.length>0);
assert(around.every((p,i)=>p.key!==hirayu.key&&distanceKm(p,hirayu)<=5&&(!i||distanceKm(p,hirayu)>=distanceKm(around[i-1],hirayu))));
assert.equal(tripShare('https://www.hitou.or.jp.example.org/provider/map?providerId=640'),undefined);
assert.equal(capturePlaces('','https://www.hitou.or.jp/provider/map?providerId=640','',[]).length,0);
const hatago=capturePlaces('','https://www.hitou.or.jp/provider/map?providerId=640','槍見館 ｜ 日本秘湯を守る会',[])[0];
assert.equal(hatago.name,'槍見館');
assert.equal(hatago.point.lat,undefined);
assert.equal(tripShare('https://v.douyin.com/demoOnly/')?.site,'抖音');
assert.equal(tripShare('https://www.xiaohongshu.com/explore/000000000000000000000000')?.site,'小红书');

import {tripPlaceScope,tripSearchArea} from '../src/data/tripPlaceScope';
import {browseQuery} from '../desktop/app/travel-query.mjs';
import {placePreview,canFinishInBackground} from '../src/data/placePreview';
import {atlasPlace} from '../src/data/tripCatalog';
{
  const seed='我想去日本',question='小众温泉';
  const scope={...undated,seed,turns:[{...loose,question:seed}]};
  const area=tripSearchArea(scope);
  assert.equal(area,'日本');
  assert(rows.length>=1413);
  assert.deepEqual(matchTripPlaces('小众温泉',[]),[]);
  assert.deepEqual(mapCandidates('平湯温泉',[]),[]);
  const hits=matchTripPlaces(question,[],false,springs);
  assert.equal(hits.length,6);
  assert.equal(hits[0].name,'福地温泉');
  assert(hits.every(p=>p.region.startsWith('日本')&&p.kind==='温泉'&&p.point.lat&&p.profile.photos.length===1));
  assert.deepEqual(mapCandidates(question,[],undefined,5,springs).map(p=>p.name),hits.map(p=>p.name));
  assert.deepEqual(matchTripPlaces('日本冷门温泉',hits,false,springs).map(p=>p.key),hits.map(p=>p.key));
  assert.equal(atlasPlace(springs[1],hits),hits[1]);
  assert.equal(capturePlaces('这是一个小众温泉的合集','','',[]).length,0);
  const outside=matchTripPlaces('野泽温泉',[],true,rows);
  assert.equal(outside[0].name,'野泽温泉');
  assert.equal(matchTripPlaces('不要去野泽温泉',[],true,rows).length,0);
  assert.equal(browseQuery(question,'英国')?.city,'英国');
  assert.equal(browseQuery('大阪小众温泉','日本')?.city,'大阪');
  assert.equal(browseQuery('京都寺庙','日本')?.city,'京都');
  assert.deepEqual(browseQuery('拍车机位','日本')?.labels,['rail']);
  assert.deepEqual(browseQuery('少走路','日本')?.labels,['shortwalk']);
  assert.equal(atlasPlace({...springs[0],recorded:1},[]),undefined);
  for(const q of ['不要温泉','帮我查今天的温泉票价','实时营业时间','找我上次去过的温泉','写一份日本温泉行业研究报告','小众温泉周边的住宿','把温泉加到第2天','日本温泉怎么去','日本温泉价格','京都和东京的温泉','安静']){
    assert.equal(browseQuery(q,area),undefined,q);
  }
  const next={...later(question),id:'topic'};
  const active={...scope,turns:[...scope.turns,next],activePlanId:'existing',collected:[saved]};
  assert.deepEqual(tripPlaceScope(active,next),{area,question,more:false});
  assert.equal(tripPlaceScope({...active,kind:'note'},next),undefined);
  assert.equal(tripPlaceScope({...active,turns:[next,t]},next),undefined);
  for(const patch of [{basedOnBrief:9},{tripOwner:'other'},{stopped:true},{dismissed:true},{workspace:{}},{imageCount:1},{media:{}},{originalId:'orig'},{reference:{}},{work:{}},{direct:true},{operation:{}},{channel:'research'},{interpret:{scope:'note'}},{question:'/本机 小众温泉'}]){
    const privateTurn={...next,...patch} as StudioTurn;
    assert.equal(tripPlaceScope({...active,turns:[privateTurn]},privateTurn),undefined);
  }
  const choice={...receipt,shape:{...receipt.shape,days:[],legs:[],document:'',profiles:[{...receipt.shape.profiles[0],catalogAt:new Date().toISOString()}]},
    stats:[],sourceIds:['note@3'],noteId:'note',revision:3,requestId:next.id,mode:next.mode,coverOnly:true,
    catalog:{ready:true,search:true,reused:1,saved:0}};
  const event={stage:'checking' as const,preview:choice};
  assert.equal(placePreview(event,next,'note',4),undefined);
  const fast=placePreview(event,next,'note',3);
  assert.equal(fast?.shape.profiles[0].photos[0].url,hirayu.profile.photos[0].url);
  assert(canFinishInBackground({...next,candidates:fast}));
  assert(!canFinishInBackground({...next,candidates:{...choice,catalog:{...choice.catalog,ready:false}}}));
  const browsing={...answered,turns:[...answered.turns,{...next,candidates:choice}]};
  assert.equal(unappliedOutline(browsing)?.id,request.id);
  const expand={...next,id:'more',mode:'ideas' as const,question:'再推荐一些没看过的地点。',expansion:true,updateView:'ideas' as const};
  assert.equal(tripPlaceScope({...browsing,turns:[...browsing.turns,expand]},expand)?.question,question);
  assert.equal(tripPlaceScope({...browsing,turns:[expand]},expand),undefined);
}
console.log('Travel search · full atlas, scoped follow-ups, progressive cards, drafts, expiry and privacy passed');
