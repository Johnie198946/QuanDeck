import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {itineraryText,manualBody,planFromResult,studioContext,type JourneyRow,type StudioResult} from '../src/data/travelStudio';
import {exportStudio} from '../src/data/studioExport';
import {currentReminder,withTripReminders} from '../src/data/tripReminders';

const at='2026-12-20T10:00:00Z',start='2027-02-10';
const first='按14:00左右抵达第1航站楼假设；航班、航站楼和实际列车确定后整体调整。';
const other='商场14:00开始营业，末班车15:10出发。';
const last='仅以09:00左右抵达第1航站楼为示例；值机截止以航司为准。';
const leg=(a:string,b:string,mode:JourneyRow[2],title:string,from:string,to:string):JourneyRow=>
  [a,b,mode,title,from,to,'','','','plan','',''];
const source:StudioResult={mode:'plan',requestId:'a',noteId:'n',revision:1,at,sourceIds:[],stats:[],raw:'',
  shape:{title:'过境',start,area:'日本',answer:'',document:'',assumptions:[],check:[],tables:[],legs:[],flights:[],
    sources:[],places:[],profiles:[],days:[
      {name:'入境',food:'',base:'',tip:first+other,events:[leg('14:00','15:20','visit','入境与取行李','T1','T1')]},
      {name:'转车',food:'',base:'',tip:'西岸实际换乘间隔为30分钟。建议预留30分钟。',events:[
        leg('10:00','11:00','train','出发','东岸駅','西岸駅'),leg('11:00','11:15','visit','午饭','西岸駅','西岸駅'),
        leg('11:30','12:15','train','下一班','西岸駅','南岸駅')]},
      {name:'出境',food:'',base:'',tip:last,events:[
        leg('08:00','09:00','train','机场快线','上野','机场站'),leg('09:00','09:20','walk','走到柜台','机场站','第1航站楼')]}
    ]}};
const plan=planFromResult(source);
{
  const day=structuredClone(plan.days[0]);
  const tip='10:30–13:30 完全留空，自行安排，建议于13:30前抵达码头。参观时请穿长裤。';
  day.advice!.tip=tip;
  const stop=day.items[0];
  stop.visitTime={start:'11:30',minutes:60};
  assert.equal(currentReminder(day,0,source),tip);
  stop.userEdited=true;
  assert.equal(currentReminder(day,0,source),'建议于13:30前抵达码头。参观时请穿长裤。');
  assert.equal(day.advice!.tip,tip);
  day.advice!.tip='10:30–13:30 留空。';
  assert.equal(withTripReminders({...plan,days:[day]},source).days[0].advice?.tip,'');
  day.advice!.tip='10:30–13:30 营业。';
  assert.equal(currentReminder(day,0,source),day.advice!.tip);
  day.advice!.tip=tip;
  for(const start of ['09:30','13:30']){
    stop.visitTime.start=start;
    assert.equal(currentReminder(day,0,source),tip);
  }
}
const note=blankNote('n');
note.title=source.shape.title;
note.projectTripPlan=plan;
const appendix='我的原话\n\n提醒 · '+first+other;
note.body=manualBody(plan,source)+'\n\n'+appendix;
note.studio={kind:'travel',seed:'',activePlanId:'a',favorites:[],clips:[],
  turns:[{id:'a',at,question:'试排',mode:'plan',result:source}],
  generated:{body:note.body,title:note.title,appendixSize:appendix.length}};
const original=structuredClone(plan);
assert.equal(withTripReminders(plan,source),plan);
const [entry,transfer,exit]=plan.days;
entry.items[0].visitTime!.start='15:10';
transfer.items[2].visitTime!.start='11:42';
exit.items[0].visitTime!.minutes=44;
const view=withTripReminders(plan,source);
assert.equal(view.days[0].advice?.tip,first.replace('14:00','15:10')+other);
assert.equal(view.days[1].advice?.tip,'西岸计划换乘间隔为 42 分钟。建议预留30分钟。');
assert.equal(view.days[2].advice?.tip,'预计 08:44 抵达机场站，09:00–09:20 步行至第1航站楼；值机截止以航司为准。');
assert.equal(withTripReminders(view,source),view);
const snapshot=JSON.stringify(note);
for(const output of [manualBody(plan,source),itineraryText(note),...(['csv','md','html'] as const).map(f=>exportStudio(note,f))]){
  assert.match(output,/按15:10左右抵达/);
  assert.match(output,/商场14:00开始营业，末班车15:10出发/);
  assert.match(output,/预计 08:44 抵达机场站，09:00–09:20 步行至第1航站楼/);
  assert.match(output,/42 分钟。建议预留30分钟/);
}
assert.equal(itineraryText(note),manualBody(plan,source)+'\n\n'+appendix);
const separate=studioContext(note,'write','research','分析纸张市场');
assert.doesNotMatch(separate,/航站楼|入境与取行李|14:00|15:10|08:44/);
const connected=studioContext(note,'write','research','根据这份行程分析转车风险');
assert.match(connected,/按15:10左右抵达/);
assert.match(connected,/预计 08:44 抵达机场站/);
assert.equal(snapshot,JSON.stringify(note));
assert.equal(entry.advice?.tip,first+other);
assert.equal(currentReminder(entry,0,undefined),first+other);
const olderBody=note.body;
note.body+='\n我还想在上野多留一小时';
assert.equal(itineraryText(note),note.body);
note.body=olderBody;
note.studio.planning=true;
assert.equal(itineraryText(note),note.body);
note.studio.planning=false;
note.studio.manual=true;
assert.equal(itineraryText(note),note.body);
entry.advice!.tip='我写的：'+first;
assert.equal(currentReminder(entry,0,source),entry.advice?.tip);
assert.equal(currentReminder(original.days[0],0,source),first+other);
assert.equal(currentReminder(original.days[0],0,{...source,requestId:'other'}),first+other);
assert.equal(withTripReminders(original,source),original);
transfer.items.pop();
assert.equal(currentReminder(transfer,1,source),'西岸换乘时间需重新核对。建议预留30分钟。');
console.log('Generated arrival, last mile and interchange reminders agree across exports and preserve the source.');
