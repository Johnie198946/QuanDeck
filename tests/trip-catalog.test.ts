import assert from 'node:assert/strict';
import {matchTripPlaces} from '../src/data/tripCatalog';
import {linkOriginal,newOriginal} from '../src/data/tripMaterials';
import {outlineScope,applyOutline,unappliedOutline} from '../src/data/tripOutline';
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
const picks=matchTripPlaces('先去清水寺，随后逛道顿堀。清水寺只去一次。',[],true);
assert.deepEqual(picks.map(p=>p.name),['清水寺','道顿堀']);
assert.ok(picks.every(p=>p.point.openSource&&p.point.lat&&p.profile.photos.length===1));
const saved=newOriginal({body:'清水寺和道顿堀'});
s.collected=[saved];
for(const p of picks)linkOriginal(s,saved.id,p,[]);
assert.equal(saved.placeKeys?.length,2);
assert.equal(s.userPlaces?.length,2);
assert.equal(matchTripPlaces('清水寺',picks,true)[0].key,picks[0].key);
assert.equal(matchTripPlaces('https://ja.wikipedia.org/wiki/%E6%B8%85%E6%B0%B4%E5%AF%BA',[],true)[0].name,'清水寺');
assert.equal(matchTripPlaces('https://example.org/a?private=清水寺',[],true).length,0);
assert.equal(matchTripPlaces('不去清水寺',[],true).length,0);
assert.equal(matchTripPlaces('温泉',[],true).length,0);
assert(matchTripPlaces('温泉',[]).length>1);
const incomplete=openBrief({destination:'日本',when:'过年 · 11 天',companions:'',days:11});
assert.equal(incomplete.companions,'稍后决定');
assert.equal(incomplete.start,undefined);
assert.throws(()=>openBrief({...incomplete,days:66}));
const follow={...t,id:'q2',mode:'consult' as const,question:'京都短停，2027 年春节前后（2 月）',
  result:{requestId:'q2',mode:'consult'} as StudioTurn['result']};
assert.equal(tripBrief({...s,trip:incomplete,turns:[t,follow]}).when,'2027年春节前后（2月）');
assert.equal(tripBrief({...s,trip:incomplete,turns:[t,{...follow,question:'如果2027年春节去呢？'}]}).when,incomplete.when);
const article='https://en.wikipedia.org/wiki/Shinhotaka_Ropeway';
const [rope]=matchTripPlaces(article+'?from=京都#清水寺',[],true);
assert.equal(rope.name,'新穗高空中缆车');
assert.deepEqual(matchTripPlaces('Shinhotaka Ropeway',[rope],true).map(p=>p.key),[rope.key]);
assert.equal(matchTripPlaces('https://en.wikipedia.org.example.org/wiki/Shinhotaka_Ropeway',[],true).length,0);
assert.equal(matchTripPlaces('https://example.org@en.wikipedia.org/wiki/Shinhotaka_Ropeway',[],true).length,0);
assert.deepEqual(matchTripPlaces('Osaka Castle  大阪城\nKiyomizu-dera 清水寺\nArima Onsen 有马温泉',[],true).map(p=>p.name),['大阪城','清水寺','有马温泉']);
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
console.log('Travel atlas · scope, repeat visits, exact local material matches and plan guard passed');

import {mapCandidates,distanceKm,capturePlaces,tripShare} from '../src/data/tripCatalog';
const loose={...t,question:'我想过年去日本玩'};
const undated={...s,seed:loose.question,turns:[loose],collected:[],trip:undefined};
assert.equal(outlineScope(undated,loose)?.discovery,true);
const hirayu=mapCandidates('平湯温泉',[])[0];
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
assert.equal(unappliedOutline({...pinned,turns:[loose,{...request,outline:receipt}]})?.days.length,11);
assert.equal(unappliedOutline(answered)?.days[0].places[0].name,hirayu.name);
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
const around=mapCandidates('',[hirayu],hirayu,5);
assert(around.length>0);
assert(around.every((p,i)=>p.key!==hirayu.key&&distanceKm(p,hirayu)<=5&&(!i||distanceKm(p,hirayu)>=distanceKm(around[i-1],hirayu))));
assert.equal(tripShare('https://www.hitou.or.jp.example.org/provider/map?providerId=640'),undefined);
const hatago=capturePlaces('','https://www.hitou.or.jp/provider/map?providerId=640','',[])[0];
assert.equal(hatago.name,'槍見館');
assert.equal(hatago.point.lat,undefined);
assert.equal(tripShare('https://v.douyin.com/demoOnly/')?.site,'抖音');
assert.equal(tripShare('https://www.xiaohongshu.com/explore/000000000000000000000000')?.site,'小红书');
