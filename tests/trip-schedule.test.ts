import assert from 'node:assert/strict';
import {applyTripSource,emptyTripPlan,type TripItem} from '../src/data/tripPlan';
import {extendTripDates,respectManualTripEdits,schedulePendingIdeas,setTripLength} from '../src/data/tripSchedule';

const make=(id:string,label:string,lat:number,lon:number,body:string):TripItem=>({
  id,title:label,body,images:[],place:{label,lat,lon},
});
const first=make('1','河岸南门',34,135,'建议停留 2 小时');
const nearby=make('2','河岸花园',34.01,135.01,'建议停留 1.5～2 小时');
const far=make('3','北部雪原',36.7,140,'建议停留 3 小时');
const full=make('4','森林徒步',36.73,140,'单独留一天');
const pending={...emptyTripPlan('合成旅行'),ideas:[first,nearby,far,full]};
assert.equal(schedulePendingIdeas(pending),pending,'collect freely before duration is specified');
const two=setTripLength(pending,2);
assert.deepEqual(two.days.map(day=>day.items.map(item=>item.id)),[['1','2'],['3']]);
assert.deepEqual(two.ideas.map(i=>i.id),['4'],'overflow remains available');
assert.equal(schedulePendingIdeas(two),two);
const longer=setTripLength(two,3);
assert.deepEqual(longer.days[2].items.map(i=>i.id),['4']);
const back=respectManualTripEdits(longer,{...longer,ideas:[first],days:longer.days.map(day=>({...day,items:day.items.filter(i=>i.id!==first.id)}))});
assert.equal(schedulePendingIdeas(back),back,'returning a place to wishlist is respected');
const onlyOne=setTripLength(back,1);
assert(onlyOne.ideas.some(i=>i.id===first.id));
const unscheduled=setTripLength(longer,undefined);
assert.deepEqual(new Set(unscheduled.ideas.map(i=>i.id)),new Set(['1','2','3','4']));
assert.equal(unscheduled.days.flatMap(d=>d.items).length,0);
const manual={...two,days:[two.days[0],{...two.days[1],items:[far,full]}]};
const shrunk=setTripLength(manual,1);
assert(shrunk.schedule?.heldIdeaIds.includes(full.id),'a manual item from a removed day is kept available');
assert.equal(new Set([...shrunk.ideas,...shrunk.days.flatMap(d=>d.items)].map(i=>i.id)).size,4);
assert.throws(()=>setTripLength(two,0));
assert.throws(()=>setTripLength(two,100));
assert.throws(()=>applyTripSource(two,{id:'long-trip',title:'行程',text:'Day 999 · 山间步道',images:[]},'days'),/99/);
assert.equal(setTripLength(two,99).days.length,99);
console.log('Trip schedule retained candidate priority, grouped nearby visits, respected day capacity, and preserved manual placements.');


const paired=setTripLength({...emptyTripPlan('改动'),ideas:[first,nearby]},2);
const manualEdit=respectManualTripEdits(paired,{...paired,days:paired.days.map((day,i)=>i?day:
  {...day,items:day.items.map(item=>item.id===first.id?{...item,body:'单独留一天'}:item)})});
assert.deepEqual(schedulePendingIdeas(manualEdit).days.map(day=>day.items.map(i=>i.id)),[['1'],['2']]);
const paused=setTripLength(paired,undefined);
const reversed={...paused,ideas:[...paused.ideas].reverse()};
assert.deepEqual(setTripLength(reversed,2).days[0].items.map(i=>i.id),['2','1']);
const named={...paired,days:paired.days.map((day,i)=>i?{...day,title:'沿溪栈道'}:day)};
const restored=setTripLength(setTripLength(named,1),2);
assert.equal(restored.days[1].title,'沿溪栈道');
assert.equal(restored.days[1].id,named.days[1].id);

// Adding a flight before and after the trip keeps every existing visit on its calendar date.
const anchored={...named,schedule:{...named.schedule!,startDate:'2027-01-05',savedDayTitles:[{index:2,id:'later',title:'海边散步'}]}};
const extended=extendTripDates(anchored,'2027-01-03','2027-01-08');
assert.equal(extended.schedule?.startDate,'2027-01-03');
assert.equal(extended.schedule?.dayCount,6);
assert.deepEqual(extended.days.slice(2,4),anchored.days);
assert.equal(extended.days[4].id,'later');
assert.deepEqual(extended.schedule?.automaticIds,anchored.schedule.automaticIds);
assert.equal(extendTripDates(anchored,'2027-01-05','2027-01-06'),anchored);
assert.throws(()=>extendTripDates(anchored,'2027-01-01','2027-06-01'));
