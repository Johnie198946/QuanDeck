import assert from 'node:assert/strict';
import {emptyKnowledge,type KnowledgeNote,type KnowledgeLibrary} from '../src/data/knowledgeNotes';
import {newTripDay,type TripPlan} from '../src/data/tripPlan';
import {studioContext,studioPlaces,placeItem,type StudioResult} from '../src/data/travelStudio';
import {newStudio,publishGuide,scheduleItem,setStopNote,removeItem,undoScheduleEdit,collectTripOriginal,archiveTripOriginal} from '../src/data/studioStore';
import {previousAdjustment} from '../src/data/dayReflow';
import {selectedPlace,gapBefore,editContext} from '../src/data/tripEdits';
import {matchOriginal,newOriginal,recognitionContext} from '../src/data/tripMaterials';
import {betweenVisits} from '../src/data/maps/studioRoute';
import {itineraryBrief} from '../src/data/itineraryDraft';
import {savedTripOutline} from '../src/data/tripChatContext';
import {preserveStops} from '../src/data/tripBrief';
import {exportStudio} from '../src/data/studioExport';

const at='2031-04-01T10:20:30Z',date='2031-06-01';
const point=selectedPlace({label:'江心寺',lat:11.21,lon:84.71,address:'古港',url:'https://example.org/temporary'},'海湾',[],'online');
const branch=selectedPlace({label:point.name,address:'新城',placeId:'NewTown'},'海湾',[point],'online');
const earlier=placeItem(selectedPlace({label:'西门',placeId:'WestGate'},'海湾',[],'online'));
earlier.visitTime={start:'09:00',minutes:60};
const later=placeItem(branch);
later.visitTime={start:'14:00',minutes:60};
const item=placeItem(point);
assert.equal(gapBefore(earlier,later)?.start,'11:30');
assert.notEqual(branch.key,point.key);
assert.equal(selectedPlace(point.point,'海湾',[point,branch],'online').key,point.key);
assert.doesNotMatch(JSON.stringify(point),/temporary/);
assert.equal(selectedPlace({label:'私有定位',lat:12,lon:46},'',[],'direct').added?.lookup,false);
const url=new URL(betweenVisits(earlier,item)!);
assert.equal(url.searchParams.get('origin_place_id'),'WestGate');
assert.equal(url.searchParams.get('destination'),'11.21,84.71');
assert.equal(betweenVisits(item,item),undefined);
assert.equal(betweenVisits(undefined,item),undefined);
assert.equal(matchOriginal(newOriginal({body:point.name}),[point,branch],'海湾'),undefined);
assert.ok(!matchOriginal(newOriginal({body:'https://www.google.com/maps/place/Tower/@13,14,15z'}),[],'海湾'));
const link='https://www.google.com/maps/place/Bay+Park/@13,14,15z/data=!3d12.01!4d15.95';
assert.equal(matchOriginal(newOriginal({body:link}),[],'海湾')?.point.lat,12.01);
assert.throws(()=>recognitionContext(newOriginal({body:'用自己的原文'}),'a'.repeat(4801),false));
const plan:TripPlan={title:'海湾行程',revision:3,ideas:[],schedule:{startDate:date,dayCount:1,automaticIds:[],heldIdeaIds:[]},
  days:[{...newTripDay('海港'),items:[earlier]}]};
const note:KnowledgeNote={id:'trip',title:'海湾',body:'海湾',revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
  studio:{...newStudio('海湾',true),briefRevision:2,trip:{destination:'海湾',days:1,start:date,when:'六月',companions:'朋友'}},
  projectTripPlan:plan};
let raw=JSON.stringify({...emptyKnowledge(),notes:[note]});
const read=()=>(JSON.parse(raw) as KnowledgeLibrary).notes[0];
const places=()=>studioPlaces(read().studio!);
const current=()=>read().projectTripPlan!.days[0].items.find(t=>t.id===item.id);
const bridge={readKnowledge:async()=>raw,compareKnowledge:async(a:string,b:string)=>{if(raw!==a)return false;raw=b;return true}};
Object.defineProperty(globalThis,'window',{value:Object.assign(new EventTarget(),{quandeckDesktop:bridge})});
async function run(){
  await scheduleItem(read(),item,0,'11:30',60,undefined,false,{keepOrder:false},point);
  assert.equal(current()?.visitTime?.start,'11:30');
  assert.equal(places().length,1);
  await publishGuide(read(),true);
  const before=read();
  const text='留意最后一班渡船';
  await setStopNote(read(),item.id,text);
  await assert.rejects(setStopNote(before,item.id,'旧窗口'),/行程已更新/);
  assert.ok(read().body.includes(text));
  for(const format of ['csv','html','md'] as const)assert.ok(exportStudio(read(),format).includes(text),format);
  for(const body of [studioContext(read(),'consult'),studioContext(read(),'ideas'),itineraryBrief(read())?.notes,
    savedTripOutline(read().projectTripPlan),editContext(read().projectTripPlan)]){
    assert.ok(body?.includes(text),body);
    assert.ok(body?.includes('11:30'),body);
  }
  const suggestion={shape:{days:[]}} as unknown as StudioResult;
  const proposed={...placeItem(point),journey:{...item.journey!,placeKey:undefined,turn:'plan'},map:undefined};
  const copy=(items:typeof item[])=>{
    const revised={...plan,days:[{...plan.days[0],items:structuredClone(items)}]};
    preserveStops(read().projectTripPlan,suggestion,revised);
    return revised.days[0].items[0];
  };
  assert.equal(copy([proposed]).travelerNote,text);
  assert.equal(copy([proposed]).map?.from.lat,11.21);
  assert.equal(copy([later]).travelerNote,undefined);
  assert.equal(copy([proposed,proposed]).travelerNote,undefined);
  await setStopNote(read(),item.id,'请来电 1234567890');
  assert.doesNotMatch(studioContext(read(),'consult'),/1234567890/);
  await setStopNote(read(),item.id,'');
  assert.ok(!current()?.travelerNote&&!read().body.includes('1234567890'));
  await setStopNote(read(),item.id,text);
  await removeItem(read(),item.id);
  assert.ok(!current()&&!places().length);
  assert.doesNotMatch(studioContext(read(),'consult'),/江心寺|渡船/);
  await undoScheduleEdit(read(),previousAdjustment(read())!);
  assert.equal(current()?.travelerNote,text);
  assert.equal(places()[0].point.lon,84.71);
  const body=read().body;
  const original=await collectTripOriginal(note.id,{body:link});
  const source=original.studio!.collected![0];
  assert.equal(source.body,link);
  assert.equal(places().length,2);
  assert.doesNotMatch(studioContext(read(),'consult'),/Bay Park|12\.01|15\.95/);
  for(const format of ['csv','html','md'] as const){
    const output=exportStudio(read(),format);
    assert.doesNotMatch(output,/Bay Park/);
    assert.match(output,/origin_place_id=WestGate/);
  }
  await assert.rejects(collectTripOriginal(note.id,{body:link}),/已在素材/);
  await archiveTripOriginal(note.id,source.id,true);
  assert.equal(places().length,1);
  await archiveTripOriginal(note.id,source.id,false);
  assert.equal(places().length,2);
  assert.equal(read().body,body);
  console.log('Trip edits, map identity, replan, privacy, undo, collection and linked exports passed.');
}
run().catch(error=>{console.error(error);process.exitCode=1});
