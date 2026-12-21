import assert from 'node:assert/strict';
import {emptyKnowledge,type KnowledgeLibrary,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {projectTripNote} from '../src/data/projections/projectSpaceCollection';
import {itineraryBrief,resumablePlan} from '../src/data/itineraryDraft';
import {checkProposal,nextProposal} from '../src/data/tripBrief';
import {fillingItinerary,newStudio,publishGuide,submitStudio,undoFilledItinerary} from '../src/data/studioStore';
import {dateNotice,guideHeader,planResult,type StudioProgress,type StudioRequest,type StudioResult} from '../src/data/travelStudio';
import {newTripDay,newTripItem,type TripPlan} from '../src/data/tripPlan';

// Exercise the actual note writer, including a lost compare-and-swap, using
// a synthetic desktop bridge. Nothing here opens the user's knowledge store.
const at='2030-11-02T00:00:00Z',start='2031-01-01',seed='海湾四日游';
function trip():KnowledgeNote{
  return {id:'trip',title:seed,body:seed,revision:1,createdAt:at,updatedAt:at,
    attachments:[],history:[],expansions:[],studio:{...newStudio(seed,true),
      trip:{destination:'海湾',days:4,when:'元旦',start,companions:'朋友'},
      work:{owner:{project:'bay'},refs:[]}}};
}
function emptyPlan():TripPlan{
  return {title:'海湾',preface:'喜欢散步',ideas:[newTripItem('码头')],hiddenSourceIds:['old'],revision:6,
    days:Array.from({length:4},()=>newTripDay()),schedule:{startDate:start,dayCount:4,automaticIds:[],heldIdeaIds:[]}};
}
let raw:string,input:StudioRequest,finish:(r:StudioResult)=>void,fail:(e:Error)=>void;
let competingEdit:((n:KnowledgeNote)=>void)|undefined;
let progress:(event:{noteId:string;requestId:string;studio:StudioProgress})=>void;
const library=():KnowledgeLibrary=>JSON.parse(raw);
const read=()=>library().notes[0];
const turn=()=>read().studio!.turns.at(-1)!;
function externalChange(change:(n:KnowledgeNote)=>void){
  const lib=library();change(lib.notes[0]);raw=JSON.stringify(lib);
}
const bridge={
  readKnowledge:async()=>raw,
  compareKnowledge:async(before:string,after:string)=>{
    if(competingEdit){externalChange(competingEdit);competingEdit=undefined}
    if(raw!==before)return false;
    raw=after;
    return true;
  },
  onNoteAnswerProgress:(cb:typeof progress)=>{progress=cb;return ()=>{}},
  composeStudio:(req:StudioRequest)=>new Promise<StudioResult>((resolve,reject)=>{
    input=req;finish=resolve;fail=reject;
  }),
};
Object.defineProperty(globalThis,'window',{value:Object.assign(new EventTarget(),{quandeckDesktop:bridge})});
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function receipt(n:number):StudioResult{
  const {noteId,requestId,revision}=input;
  return {mode:'plan',requestId,noteId,revision,sourceIds:[noteId+'@'+revision],at,stats:[],raw:'',
    planning:{total:4,selected:0,sourced:0,scheduled:0,fixed:0,area:'海湾',companions:'朋友',
      sample:false,flexible:false,route:'running',costs:'waiting',sources:'skipped'},
    shape:{title:'逐日安排',area:'海湾',answer:'按日期游览',start,assumptions:[],check:[],document:'',
      places:[],profiles:[],sources:[],legs:[],tables:[],flights:[],days:Array.from({length:n},(_,i)=>({
        name:'河湾 '+i,base:'市区',tip:'',food:'',
        events:[['09:00','10:30','visit','公园 '+i,'','','散步','','','plan','','']],
      }))}};
}
async function send(preview:StudioResult){
  progress({noteId:input.noteId,requestId:input.requestId,studio:{stage:'searching',preview}});
  await flush();
}
async function begin(note=trip(),question='按收藏生成行程',others:KnowledgeNote[]=[]){
  raw=JSON.stringify({...emptyKnowledge(),notes:[note,...others]});
  const task=submitStudio(read(),'plan',question);
  await flush();
  assert.equal(input.requestId,turn().id);
  return {complete:async(r=receipt(4))=>{finish(r);await task},interrupt:async()=>{fail(Error('中断'));await task}};
}

async function run(){
  const initial=trip();
  initial.projectTripPlan=emptyPlan();
  const first=await begin(initial);
  const mismatch=receipt(1);mismatch.sourceIds=['another@1'];
  await send(mismatch);
  assert.equal(turn().candidates,undefined);
  const overlapping=receipt(1);
  overlapping.shape.days[0].events.push([...overlapping.shape.days[0].events[0]]);
  await send(overlapping);
  const shifted=receipt(1);shifted.shape.start='2031-01-02';
  await send(shifted);
  const wrongLength=receipt(1);wrongLength.planning!.total=3;
  await send(wrongLength);
  assert.deepEqual(read().projectTripPlan,initial.projectTripPlan);
  await send(receipt(1));
  const one=read().projectTripPlan!;
  assert.equal(turn().filledDays,1);
  assert.deepEqual(one.days.map(d=>d.items.length),[1,0,0,0]);
  assert.deepEqual(one.days.map(d=>d.id),initial.projectTripPlan.days.map(d=>d.id));
  assert.equal(one.preface,initial.projectTripPlan.preface);
  assert.deepEqual(one.ideas,initial.projectTripPlan.ideas);
  const draft=planResult(read().studio!)!;
  assert.equal(dateNotice(one,draft),'');
  assert.equal(guideHeader(one,draft).notice,'');
  assert.ok(dateNotice({...one,schedule:{...one.schedule!,startDate:'2031-01-02'}},draft));
  assert.ok(dateNotice({...one,days:one.days.slice(0,1)},draft));
  assert.ok(dateNotice(one,{...draft,planning:undefined}));
  assert.equal(fillingItinerary(read()),true);
  await assert.rejects(publishGuide(read()),/编排/);
  assert.deepEqual(projectTripNote(library(),'bay')?.projectTripPlan,one);
  assert.equal(nextProposal(read().studio!),undefined);
  await send(receipt(1));
  const changed=receipt(2);changed.shape.days[0].events[0][3]='换个地方';
  await send(changed);
  assert.deepEqual(read().projectTripPlan,one);
  assert.equal(turn().candidates!.shape.days.length,1);
  await send(receipt(2));
  await send(receipt(1));
  assert.equal(turn().filledDays,2);
  assert.equal(turn().candidates!.shape.days.length,2);
  assert.equal(read().projectTripPlan!.revision,one.revision+1);
  await send(receipt(4));
  await send(receipt(2));
  await first.complete();
  const full=read().projectTripPlan!;
  assert.equal(full.revision,one.revision+2);
  assert.deepEqual(full.days[0],one.days[0]);
  assert.deepEqual(full.days.map(d=>d.items.length),[1,1,1,1]);
  assert.equal(turn().result!.planning!.corrections,undefined);
  assert.deepEqual(turn().priorPlan,initial.projectTripPlan);
  await undoFilledItinerary(read());
  assert.deepEqual(read().projectTripPlan,{...initial.projectTripPlan,revision:full.revision+1});

  const undone=await begin();
  await send(receipt(1));
  await undoFilledItinerary(read());
  await send(receipt(2));
  await undone.complete();
  assert.equal(read().projectTripPlan,undefined);
  assert.equal(turn().applied,false);
  assert.equal(turn().fillItinerary,false);

  const consult=await begin(trip(),'只给我建议，别改行程');
  await send(receipt(1));
  assert.equal(nextProposal(read().studio!),undefined);
  assert.match(checkProposal(read().studio!,undefined,{...turn(),result:receipt(1)}),/全部排好/);
  await consult.complete();
  assert.equal(read().projectTripPlan,undefined);
  assert.equal(nextProposal(read().studio!)?.id,input.requestId);

  const interrupted=await begin();
  await send(receipt(1));
  await interrupted.interrupt();
  const paused=read(),id=input.requestId;
  assert.ok(resumablePlan(read(),input.requestId));
  assert.equal(itineraryBrief(read(),undefined,input.requestId)?.resumeDays?.length,1);
  for(const change of [
    (n:KnowledgeNote)=>{n.studio!.work!.owner.project='other'},
    (n:KnowledgeNote)=>{n.studio!.briefRevision=1},
    (n:KnowledgeNote)=>{n.studio!.favorites=['new']},
    (n:KnowledgeNote)=>{n.projectTripPlan!.revision++},
    (n:KnowledgeNote)=>{n.body+='补充'},
  ]){
    const clone=structuredClone(paused);change(clone);
    assert.equal(resumablePlan(clone,id),undefined);
    const pending=await begin();
    await send(receipt(1));
    externalChange(change);
    const edited=read().projectTripPlan;
    await pending.complete();
    assert.deepEqual(read().projectTripPlan,edited);
  }
  const collision=await begin();
  await send(receipt(1));
  const personal={...newTripItem('手动加的午餐'),timeLocked:true};
  competingEdit=n=>{n.projectTripPlan!.days[1].items=[personal];n.projectTripPlan!.revision++};
  await send(receipt(4));
  await collision.complete();
  assert.deepEqual(read().projectTripPlan!.days[1].items,[personal]);
  assert.equal(turn().filledDays,1);
  assert.equal(turn().result?.shape.days.length,4);
  assert.equal(planResult(read().studio!),undefined);
  await assert.rejects(undoFilledItinerary(read()),/已有变动/);

  const booked=trip();
  booked.projectTripPlan=emptyPlan();
  booked.projectTripPlan.days[3].items=[{...newTripItem('已订酒店'),confirmedBooking:true}];
  const existing=await begin(booked);
  await send(receipt(1));
  await existing.complete();
  assert.deepEqual(read().projectTripPlan,booked.projectTripPlan);
  const legacy={...booked,studio:undefined,id:analysisNoteId('bay')};
  const sibling=await begin(trip(),'帮我排行程',[legacy]);
  await send(receipt(1));
  await sibling.complete();
  assert.equal(read().projectTripPlan,undefined);
  assert.deepEqual(projectTripNote(library(),'bay')?.projectTripPlan,booked.projectTripPlan);
  console.log('Trip writeback: ordered days, retry, scope, stale writes, manual edits, legacy plans, preview and undo passed');
}
run().catch(error=>{console.error(error);process.exitCode=1});
