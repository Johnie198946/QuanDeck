import assert from 'node:assert/strict';
import {emptyKnowledge,type KnowledgeNote,type KnowledgeLibrary} from '../src/data/knowledgeNotes';
import {newTripDay,newTripItem,newRide,type TripItem} from '../src/data/tripPlan';
import {newStudio,submitStudio,acceptAlternative,undoScheduleEdit,scheduleItem} from '../src/data/studioStore';
import {changeProposal,operationContext,optionRequest,singleStopRequest,tripOperationContext,writtenOptions,type TripChange} from '../src/data/tripOperations';
import {readAlternatives,previewAlternative,type DayAlternative} from '../src/data/tripAlternatives';
import {priorEditorChange,tripTurns} from '../src/data/tripContinuity';
import {visitDetour} from '../src/data/visitLinks';
import {dayChoices,previousAdjustment,reviewDay,rescheduleDay} from '../src/data/dayReflow';
import {studioRoute} from '../src/data/studioIntents';
import type {StudioTurn,StudioRequest,StudioResult,StudioDecision} from '../src/data/travelStudio';

const at='2031-04-01T10:20:30Z',date='2031-06-01';
const point=(title:string,start:string,minutes:number):TripItem=>({...newTripItem(title),visitTime:{start,minutes},
  journey:{mode:'visit',from:'',to:title,fare:'',turn:'seed',end:'',backup:'',basis:'plan',sources:[]}});
function trip():KnowledgeNote{
  const car={...newRide(),title:'去集市',visitTime:{start:'12:05',minutes:30}};
  Object.assign(car.journey!,{mode:'car',from:'塔',to:'集市'});
  return {id:'trip',title:'海湾',body:'海湾',revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
    studio:{...newStudio('海湾',true),briefRevision:2,trip:{destination:'海湾',days:2,start:date,when:'六月',companions:'朋友'}},
    projectTripPlan:{title:'海湾行程',revision:3,ideas:[],schedule:{startDate:date,dayCount:2,automaticIds:[],heldIdeaIds:[]},
      days:[{...newTripDay('海港'),items:[{...point('塔','11:00',50),timeLocked:true},car,point('集市','12:40',90),
        {...point('看日落','16:20',90),confirmedBooking:true}]},{...newTripDay('新区'),items:[{...point('桥','09:00',60),body:'私人备注'}]}]}};
}
const action:TripChange={kind:'adjust',target:'海风小馆',date,start:'13:00',minutes:60,add:true};
const question='把海风小馆加到第一天13:00到14:00';
const receipt=(id:string):StudioResult=>({mode:'consult',noteId:'trip',requestId:id,sourceIds:['trip@1'],revision:1,at,raw:'',stats:[],
  shape:{answer:'自行选择',title:'',start:'',area:'',document:'',assumptions:[],check:[],places:[],profiles:[],sources:[],days:[],legs:[],flights:[],tables:[]}});
const turn=(id:string):StudioTurn=>({id,mode:'consult',at,question,basedOnPlan:3,basedOnBrief:2,result:receipt(id)});
const legacy={...turn('old'),basedOnPlan:undefined,question:'我想把 '+date+' 的「海风小馆」改到 13:00–14:00。12:40 集市 至 14:10，与「海风小馆」冲突。 请核对当天所有衔接，保留已订和锁定的安排，给我可选方案和能查到的班次来源。'};
legacy.result!.shape.check=['方案A｜午饭后逛集市，改到14:20。','方案 B：午饭推到14:30。','两案保留塔和看日落。'];
const alternative:DayAlternative={day:1,title:'先吃午饭，晚点逛集市',changes:[
  {row:2,start:'12:05',end:'12:40',ride:['car','塔','海风小馆']},{visit:'海风小馆',start:'13:00',end:'14:00'},
  {ride:['walk','海风小馆','集市'],start:'14:00',end:'14:20'},{row:3,start:'14:20',end:'15:50'}]};
const review={...turn('draft'),operation:{kind:'review' as const,day:1}};
review.result!.alternatives=[alternative];

const n=trip(),plan=n.projectTripPlan!,day=plan.days[0],market=day.items[2];
n.studio!.turns.push(legacy,review);
{
  const edited=structuredClone(n);
  const [stop,,other]=edited.projectTripPlan!.days[0].items;
  stop.userEdited=true;
  other.travelerNote='从东门进';
  const context=tripOperationContext(edited,review);
  assert.match(context,/#1 [^\n]*手动安排/);
  assert.match(context,/#3 [^\n]*旅行者备注「从东门进」/);
  assert.doesNotMatch(context,/#3 [^\n]*手动安排/);
}
const times=changeProposal(n,action);
assert.ok(times.choices);
assert.deepEqual(times.choices.map(c=>c.start),['13:00','14:20']);
assert.equal(times.choices[0].insertBefore,market.id);
assert.equal(times.choices[0].shifts[0].to,'14:10');
assert.equal(times.choices[1].shifts.length,0);
for(const choice of times.choices){
  const actual=structuredClone(plan);
  rescheduleDay(actual,times.item,0,choice.start,choice.minutes,false,true,choice);
  const items=actual.days[0].items;
  assert.equal(items.length,5);
  assert.deepEqual(items[0],day.items[0]);assert.deepEqual(items.at(-1),day.items.at(-1));
  assert.equal(items.find(t=>t.id===market.id)?.visitTime?.start,choice.insertBefore?'14:10':'12:40');
  if(choice.insertBefore){
    const detour=visitDetour(items[1],items[2],items[3]);
    assert.match(detour!,/仍到「集市」.*海风小馆/);
    assert.ok(reviewDay(plan,times.item,0,'13:00',60,true,choice).notes.includes(detour!));
  }
}
const locked=structuredClone(plan);
locked.days[0].items[2].timeLocked=true;
assert.ok(dayChoices(locked,times.item,0,'13:00',60).every(v=>v.start!=='13:00'));
assert.throws(()=>rescheduleDay(locked,times.item,0,'13:00',60,false,true,{insertBefore:market.id}),/变化/);
assert.ok(reviewDay(plan,times.item,0,'13:00',60,true,{insertBefore:day.items[1].id}).issues.length);
assert.match(changeProposal(n,{kind:'adjust',target:'塔',start:'10:00'}).answer,/已锁定/);
assert.match(changeProposal(n,{kind:'adjust',target:'看日落',start:'17:00'}).answer,/已预订/);
assert.match(changeProposal(n,{kind:'adjust',target:'桥',shift:-600}).answer,/超出/);
assert.match(changeProposal(n,{...action,day:2}).answer,/不在/);
assert.match(changeProposal(n,{...action,target:'新广场',add:false}).answer,/找不到/);
assert.match(changeProposal(n,{...action,target:'未提及的名称'},question).answer,/具体地点名称/);
const dup=structuredClone(n);dup.projectTripPlan!.days[1].items.push(point('集市','11:00',30));
assert.match(changeProposal(dup,{kind:'adjust',target:'集市',shift:15}).answer,/同名/);
assert.equal(changeProposal(dup,{kind:'adjust',day:1,target:'集市',shift:15}).choices?.[0].start,'12:55');
for(const text of ['我收藏的这些够了吗？怎么安排合理一点','帮我安排第一天行程','按我的收藏排两天行程']){
  assert.equal(singleStopRequest(text),false);
  assert.equal(studioRoute(text,n.studio).mode,'plan');
}
assert.equal(studioRoute(question,n.studio).mode,'consult');
assert.equal(singleStopRequest('查上次旅行把午餐改到几点'),false);
assert.equal(singleStopRequest('帮我查航班机票下午三点的安排'),false);
const projection=(q:string)=>operationContext(n,{...turn('start'),question:q,interpret:{scope:'trip',itinerary:true}})!;
assert.doesNotMatch(projection(question),/私人备注|新区|古桥/);
assert.match(projection('第二天把桥提前20分钟'),/新区/);
assert.doesNotMatch(projection('第 2 天把桥提前20分钟'),/海港|私人备注|集市/);
assert.match(projection('把第一天的海风小馆加到第二天13:00'),/海港[\s\S]*新区/);
for(const kind of ['facts','photos'] as const){
  const details=tripOperationContext(n,{...turn('place'),operation:{kind,placeOnly:true}});
  assert.doesNotMatch(details,/海港|新区|集市|日落/);
  assert.match(details,/2031-06-01/);
}
assert.deepEqual(writtenOptions(legacy).map(o=>o.label),['方案A','方案B']);
assert.equal(priorEditorChange(legacy)?.start,'13:00');
assert.equal(priorEditorChange({...legacy,resolved:true}),undefined);
assert.equal(priorEditorChange({...legacy,question:legacy.question+'查班次'}),undefined);
const op=optionRequest(n,legacy,1)!;
assert.equal(op.day,1);
const selected={...turn('select'),operation:op};
assert.match(tripOperationContext(n,selected),/方案B 午饭推到14:30/);
assert.doesNotMatch(tripOperationContext(n,selected),/方案A|班次来源|私人备注|新区/);
assert.throws(()=>tripOperationContext(n,{...selected,operation:{...op,source:'invalid'}}),/变化/);
const perOption=structuredClone(n);
perOption.studio!.turns[0].result!.shape.legs=[
  ['12:05','12:40','car','方案A · 乘车','塔','午饭','','','','plan','',''],
  ['14:10','14:25','walk','方案 B · 步行','集市','店','','','','plan','',''],
  ['16:10','16:20','walk','共用信息','店','码头','','','','plan','','']];
assert.match(tripOperationContext(perOption,selected),/14:10 14:25 walk/);
assert.doesNotMatch(tripOperationContext(perOption,selected),/12:05 12:40 car|16:10 16:20 walk/);
assert.deepEqual(tripTurns(n.studio!),[]);
assert.deepEqual(readAlternatives([alternative]),[alternative]);
for(const edit of [{row:2,delete:true},{row:3,visit:'覆盖旧地点'},{row:-1},{ride:['flight','海湾','山城']},{visit:'另一个地点',end:'25:90'}]){
  assert.deepEqual(readAlternatives([{...alternative,changes:[{start:'13:00',end:'14:00',...edit}]}]),[]);
}
const original=structuredClone(n);
const preview=previewAlternative(n,review.id,0);
assert.equal(preview.lines.length,4);
assert.equal(preview.target.items[1].journey?.to,'海风小馆');
assert.equal(preview.target.items[3].journey?.mode,'walk');
assert.deepEqual(preview.target.items.at(-1),day.items.at(-1));
assert.deepEqual(n,original);
for(const [row,reason] of [[1,/已锁定/],[4,/已预订/],[3,/已有安排/]] as const){
  const bad=structuredClone(n);
  bad.studio!.turns[1].result!.alternatives![0].changes=[{row,start:'11:15',end:'12:00'}];
  assert.throws(()=>previewAlternative(bad,'draft',0),reason);
}
const moved=structuredClone(n);
moved.projectTripPlan!.revision++;
assert.throws(()=>previewAlternative(moved,'draft',0),/变化/);
assert.equal(optionRequest(moved,review,0),undefined);

let raw=JSON.stringify({...emptyKnowledge(),notes:[n]});
const read=()=>(JSON.parse(raw) as KnowledgeLibrary).notes[0];
const requests:StudioRequest[]=[];
let reply:(input:StudioRequest)=>StudioDecision|StudioResult;
const bridge={readKnowledge:async()=>raw,compareKnowledge:async(a:string,b:string)=>{if(raw!==a)return false;raw=b;return true},
  onNoteAnswerProgress:()=>()=>{},composeStudio:async(request:StudioRequest)=>{requests.push(request);return reply(request)}};
Object.defineProperty(globalThis,'window',{value:Object.assign(new EventTarget(),{quandeckDesktop:bridge})});
async function run(){
  reply=q=>({requestId:q.requestId,revision:q.revision,noteId:q.noteId,sourceIds:['trip@1'],route:'consult',draft:false,reuse:false,
    operation:action,raw:'synthetic selection',stats:[{provider:'codex',model:'fixture',conversation:'fixture',requestId:'a',policy:'fixture'}]});
  await submitStudio(read(),'consult',question,undefined,undefined,{interpret:{scope:'trip'}});
  assert.equal(requests.length,1);assert.equal(requests[0].interpret?.itinerary,true);
  assert.doesNotMatch(requests[0].context!,/旧地点|班次来源|补图|私人备注/);
  const edit=read().studio!.turns.at(-1)!;
  assert.deepEqual(edit.operation,action);assert.equal(edit.result?.stats.length,1);
  assert.equal(edit.result?.raw,'synthetic selection');
  assert.deepEqual(read().projectTripPlan,n.projectTripPlan);
  await submitStudio(read(),'consult','重新预填',undefined,undefined,{operation:action});
  assert.equal(requests.length,1);
  assert.equal(read().studio!.turns.at(-1)?.result?.stats.length,0);
  await assert.rejects(submitStudio(read(),'note','文本',undefined,undefined,{direct:true,operation:action}),/旅行/);
  const base=read();
  const altered=read();
  altered.studio!.turns[1].result!.alternatives![0].changes[1].visit='另一家午餐店';
  raw=JSON.stringify({...emptyKnowledge(),notes:[altered]});
  await assert.rejects(acceptAlternative(base,'draft',0),/重新预览/);
  assert.deepEqual(read().projectTripPlan,base.projectTripPlan);
  raw=JSON.stringify({...emptyKnowledge(),notes:[base]});
  await acceptAlternative(base,'draft',0);
  assert.deepEqual(read().projectTripPlan!.days[1],plan.days[1]);
  assert.equal(read().projectTripPlan!.days[0].items.length,6);
  assert.equal(read().projectTripPlan!.revision,4);
  await assert.rejects(acceptAlternative(base,'draft',0),/更新/);
  await assert.rejects(acceptAlternative(read(),'draft',0),/变化/);
  const undo=previousAdjustment(read())!;
  assert.deepEqual(undo.projectTripPlan!.days,plan.days);
  await undoScheduleEdit(read(),undo);
  assert.deepEqual(read().projectTripPlan!.days,plan.days);
  assert.equal(read().studio!.turns.length,4);
  await scheduleItem(read(),times.item,0,'13:00',60,undefined,false,{keepOrder:true,insertBefore:market.id});
  assert.equal(read().projectTripPlan!.days[0].items[3].visitTime?.start,'14:10');
  const before=read().projectTripPlan;
  reply=q=>q.interpret?{requestId:q.requestId,revision:q.revision,noteId:q.noteId,sourceIds:['trip@1'],stats:[],route:'consult',draft:false,reuse:false}:
    {...receipt(q.requestId),revision:q.revision};
  await submitStudio(read(),'consult','把第一天的集市延后十分钟',undefined,undefined,{interpret:{scope:'trip'}});
  assert.equal(requests.at(-1)?.operation?.kind,'review');
  assert.deepEqual(read().projectTripPlan,before);
  console.log('Trip operations: one semantic request, local slot choice, isolated historical alternatives, atomic day proposals, locks, stale edits and undo passed');
}
run().catch(e=>{console.error(e);process.exitCode=1});
