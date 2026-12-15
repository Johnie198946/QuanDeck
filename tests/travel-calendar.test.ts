import assert from 'node:assert/strict';
import type {ChatNote} from '../src/data/projectChatRecords';
import {emptyTripPlan,newTripItem} from '../src/data/tripPlan';
import {placeCalendarVisit} from '../src/data/tripSchedule';
import {bindOutcomeDays,readTravelOutcome,travelContext} from '../src/data/travelOutcome';
import {guideCalendarVisits,incompleteCalendarDays} from '../src/data/travelCalendar';

function owner():ChatNote {
  const at='2026-12-08T00:00:00Z';
  return {id:'itinerary',title:'两日行程',body:'',createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[]};
}
const empty={destination:'',activities:'',food:'',stay:'',transport:''};
const step=(time:string,activity:string)=>({time,activity,from:'',to:'',transit:'',cost:'',note:'',navigation:'',booking:''});
function generate(note:ChatNote,startDate='2027-02-04',morning='10:00'){
  const {travel}=readTravelOutcome({startDate,dayCount:2,highlights:empty,suggestions:[],days:[
    {...empty,day:1,destination:'海港',steps:[step(morning,'参观灯塔'),step('23:30–01:00','乘夜船')]},
    {...empty,day:2,destination:'温泉小镇',steps:[]},
  ]},travelContext(note),[]);
  return bindOutcomeDays(note,note.title,travel);
}

const note=owner();
const travel=generate(note);
const plan=note.projectTripPlan!;
assert.equal(plan.schedule?.startDate,'2027-02-04');
assert.equal(plan.schedule?.dayCount,undefined,'calendar suggestions must not enable automatic wishlist placement');
assert.deepEqual(plan.days.map(day=>day.items),[[],[]]);
assert.deepEqual(travel.days.map(day=>day.dayId),plan.days.map(day=>day.id));
const original=structuredClone(plan);
const rows=guideCalendarVisits(plan,travel);
assert.equal(rows.length,3);
const night=rows.find(row=>row.item.title.includes('乘夜船'))!;
assert.equal(night.index,0);
assert.equal(night.start,'23:30');
assert.equal(night.minutes,90);
assert.deepEqual(night.item.visitTime,{start:'23:30',minutes:90});
const morning=rows.find(row=>row.item.title.includes('参观灯塔'))!;
assert.equal(morning.start,'10:00');
assert.equal(morning.minutes,undefined);
assert.equal(morning.item.visitTime,undefined,'a start time alone does not supply a duration');
const reminder=rows.find(row=>row.index===1)!;
assert.match(reminder.item.title,/温泉小镇/);
assert.equal(reminder.start,undefined);
assert.equal(reminder.item.visitTime,undefined);
assert.equal(new Set(rows.map(row=>row.item.id)).size,3);
assert.deepEqual(guideCalendarVisits(plan,generate(note)),rows);
assert.deepEqual(note.projectTripPlan,original,'re-reading or regenerating a guide does not mutate visits or bump revisions');
assert.deepEqual(guideCalendarVisits(plan),[]);

const changed=generate(note,'2027-02-04','11:30–12:15');
const updated=guideCalendarVisits(note.projectTripPlan!,changed);
const moved=updated.find(row=>row.item.title.includes('参观灯塔'))!;
assert.equal(moved.item.id,morning.item.id);
assert.deepEqual(moved.item.visitTime,{start:'11:30',minutes:45});
assert.equal(updated.length,3);

const manual=placeCalendarVisit(plan,'2027-02-05',{...morning.item,visitTime:{start:'13:00',minutes:40}});
assert.equal(manual.days[1].items[0].id,morning.item.id);
assert.deepEqual(manual.days[1].items[0].visitTime,{start:'13:00',minutes:40});
assert.ok(!guideCalendarVisits(manual,changed).some(row=>row.item.title.includes('参观灯塔')));
const sameTitle=placeCalendarVisit(plan,'2027-02-04',{...newTripItem(night.item.title),visitTime:{start:'21:00',minutes:30}});
assert.ok(!guideCalendarVisits(sameTitle,travel).some(row=>row.item.title.includes('乘夜船')));

const undated=owner();
generate(undated,'');
assert.equal(undated.projectTripPlan?.schedule?.startDate,undefined);
const custom=owner();
custom.projectTripPlan=emptyTripPlan(custom.title);
custom.projectTripPlan.schedule={startDate:'2027-03-01',automaticIds:[],heldIdeaIds:['held']};
custom.projectTripPlan.days[0].items=[newTripItem('自己安排的餐厅')];
const visit=structuredClone(custom.projectTripPlan.days[0]);
generate(custom);
assert.equal(custom.projectTripPlan.schedule?.startDate,'2027-03-01');
assert.deepEqual(custom.projectTripPlan.schedule?.heldIdeaIds,['held']);
assert.deepEqual(custom.projectTripPlan.days[0],visit);
custom.projectTripPlan.schedule={automaticIds:[],heldIdeaIds:[],dateSource:'cleared'};
generate(custom);
assert.equal(custom.projectTripPlan.schedule?.startDate,undefined,'respect an explicitly cleared departure date');
assert.equal(custom.projectTripPlan.schedule?.dateSource,'cleared');
console.log('Travel calendar suggestions preserve manual dates, deduplicate visits and handle partial and overnight times.');

const walk={...step('10:00–10:40','湖边散步'),timing:'estimated'};
const lunch={...step('12:15–13:00','预约午饭'),timing:'provided'};
const guide={dayCount:1,startDate:'2027-02-04',highlights:empty,suggestions:[],
  days:[{...empty,day:1,activities:'散步',steps:[walk,lunch]}]};
const answer={template:'travel',travel:guide};
assert.deepEqual(incompleteCalendarDays(answer),[]);
for(const steps of [[],[step('上午','湖边散步')],[{...walk,time:'10:00'}],[{...walk,time:'10:00–10:00'}]]){
  assert.deepEqual(incompleteCalendarDays({...answer,travel:{days:[{...guide.days[0],steps}]}}),[1]);
}
const timed=readTravelOutcome(guide,undefined).travel;
const blocks=guideCalendarVisits(emptyTripPlan('步行路线'),timed);
assert.equal(blocks[0].minutes,40);
assert.equal(blocks[0].estimated,true);
assert.equal(blocks[1].minutes,45);
assert.ok(!blocks[1].estimated);
assert.match(timed.days[0].text,/预估 40 分钟/);
