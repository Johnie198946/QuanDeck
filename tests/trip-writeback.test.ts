import assert from 'node:assert/strict';
import {emptyKnowledge,type KnowledgeLibrary,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {projectTripNote} from '../src/data/projections/projectSpaceCollection';
import {dayMapRoute,tripMapOverview} from '../src/data/maps/studioRoute';
import {itineraryBrief,resumablePlan} from '../src/data/itineraryDraft';
import {checkProposal,nextProposal} from '../src/data/tripBrief';
import {acceptItinerary,fillingItinerary,linkedGuide,newStudio,publishGuide,scheduleItem,setStopNote,submitStudio,undoDraft,undoFilledItinerary,writeStudioAppendix,writeStudioText} from '../src/data/studioStore';
import {dateNotice,guideHeader,placeItem,planResult,type StudioProgress,type StudioRequest,type StudioResult} from '../src/data/travelStudio';
import {retainedDays} from '../src/data/tripRevisions';
import {selectedPlace} from '../src/data/tripEdits';
import {tripOperationContext} from '../src/data/tripOperations';
import {exportStudio} from '../src/data/studioExport';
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
  // The second operation belongs to the same authored request, and must
  // wait for a complete reply even when every day has just been previewed.
  const mixed='先不用推荐，帮我大概定一下行程，香港大阪往返，下班就走。然后看一下机票';
  const parent=await begin(trip(),mixed);
  const firstRequest=input.requestId;
  await send(receipt(1));
  assert.equal(input.mode,'plan');
  assert.equal(turn().filledDays,1);
  await send(receipt(4));
  assert.equal(input.mode,'plan');
  const answered=parent.complete();
  await flush();
  assert.equal(String(input.mode),'flights');
  assert.equal(input.flight?.afterPlan,firstRequest);
  assert.equal(input.flight?.afterWork,true);
  assert.equal(input.question,'看一下机票');
  assert.deepEqual(input.flight?.from,['HKG']);
  assert.ok(input.flight?.to.includes('KIX'));
  assert.equal(input.flight?.returnDate,'2031-01-04');
  assert.equal(read().projectTripPlan?.days.length,4);
  assert.equal(read().studio?.turns.length,2);
  finish({...receipt(0),mode:'flights',planning:undefined});
  await answered;
  assert.equal(read().studio?.turns.at(-2)?.result?.shape.days.length,4);
  assert.equal(turn().result?.mode,'flights');
  for(const q of ['帮我大概定一下行程，先不查机票','先按收藏排行程，然后不要查航班']){
    const only=await begin(trip(),q);
    await only.complete();
    assert.equal(read().studio?.turns.length,1);
  }
  const cut=await begin(trip(),mixed);
  await send(receipt(1));
  await cut.interrupt();
  assert.equal(read().studio?.turns.length,1);
  const blocked=await begin(trip(),mixed);
  const conflict=receipt(4);
  conflict.review={issues:[],changed:[],done:true,left:[{day:1,kind:'change',level:42,why:'固定班次还差 20 分钟。请查实可行接驳。'}]};
  await blocked.complete(conflict);
  assert.equal(read().studio?.turns.length,1);
  assert.equal(read().projectTripPlan,undefined);
  assert.doesNotMatch(checkProposal(read().studio!,undefined,turn()),/请查实|请先请|请核对/);
  const superseded=await begin(trip(),mixed);
  await send(receipt(1));
  externalChange(n=>{n.projectTripPlan!.revision++});
  await superseded.complete();
  assert.equal(read().studio?.turns.length,1);
  // A partial revision must not rely on the new draft reproducing unchanged
  // rows, coordinates or user notes. Quote #0 must still come from day one's
  // original receipt, even when the second reply also prices a row #0.
  const original=await begin();
  const initialReceipt=receipt(4);
  const cost={key:'park',category:'ticket' as const,day:start,i:0,k:0,label:'公园 0',unit:'person' as const,
    low:12,high:12,currency:'THB',source:'https://example.org/park',note:'入场'};
  initialReceipt.budget={prices:[cost],passes:[],missing:[]};
  await original.complete(initialReceipt);
  const pin=selectedPlace({label:'湖心岛',lat:11.21,lon:84.71,address:'老城南岸'},'海湾',[],'online');
  await scheduleItem(read(),placeItem(pin),0,'11:30',60,undefined,false,{keepOrder:false},pin);
  await setStopNote(read(),read().projectTripPlan!.days[0].items[0].id,'记得带伞');
  await publishGuide(read());
  await writeStudioAppendix(read(),'明信片清单');
  const previous=read(),before=previous.projectTripPlan!;
  const scope=(question:string)=>[...retainedDays(before,{...turn(),question})];
  assert.deepEqual(scope('帮我调整后面的行程，只改第二天。第一天完全不动。'),[0,2,3]);
  assert.deepEqual(scope('只调整 D2'),[0,2,3]);
  assert.deepEqual(scope('第 1 天保持不变，后面重排'),[0]);
  for(const q of ['只改第二天和第三天','不只改第二天','“只改第二天”怎么翻译','重新生成四天行程'])
    assert.deepEqual(scope(q),[]);
  const request='只改第二天。请重新生成四天的行程。';
  const revision=await begin(previous,request);
  assert.equal(input.question,request);
  assert.deepEqual(input.planBrief!.scheduled.slice(0,2).map(r=>r[7]),['原行程','手排']);
  assert.match(input.planBrief!.notes,/11:30.*湖心岛.*手动安排/);
  assert.match(input.planBrief!.notes,/公园 0.*记得带伞/);
  const update=receipt(4);
  update.shape.days[0].events[0][3]='不该写进来的站点';
  update.shape.days[1].events[0][3]='灯塔';
  update.budget={prices:[{...cost,low:999,high:999}],passes:[],missing:[]};
  await revision.complete(update);
  assert.deepEqual(read().projectTripPlan,before);
  const pendingDraft=read();
  const chosen=await acceptItinerary(read(),turn().id);
  assert.ok(linkedGuide(chosen));
  assert.deepEqual(chosen.projectTripPlan!.days[0],before.days[0]);
  assert.deepEqual(chosen.projectTripPlan!.days.slice(2),before.days.slice(2));
  assert.equal(chosen.projectTripPlan!.days[1].items[0].title,'灯塔');
  assert.equal(chosen.studio?.userPlaces?.[0].added?.hidden,undefined);
  assert.equal(chosen.studio?.userPlaces?.[0].point.lat,11.21);
  assert.equal(chosen.studio?.generated?.body,chosen.body);
  assert.equal(chosen.body.split('明信片清单').length,2);
  assert.match(chosen.body,/THB 12/);
  assert.doesNotMatch(chosen.body,/999|公园 1|不该写进来/);
  const context=tripOperationContext(chosen,{...turn(),mode:'consult',basedOnPlan:chosen.projectTripPlan!.revision,operation:{kind:'review'}});
  assert.match(context,/11:30.*湖心岛.*手动安排/);
  const addressQuery=(note:KnowledgeNote,question='手动加的那一站的地址是什么？')=>tripOperationContext(note,
    {...turn(),question,mode:'consult',basedOnPlan:note.projectTripPlan!.revision,operation:{kind:'review'}});
  assert.doesNotMatch(context,/老城南岸/);
  assert.match(addressQuery(chosen),/11:30.*湖心岛.*所选地点地址「老城南岸」/);
  assert.doesNotMatch(addressQuery(chosen),/11\.21|84\.71|map:/);
  assert.doesNotMatch(addressQuery(chosen,'只说时间，不要提供地址'),/老城南岸/);
  for(const reason of ['hidden','personal','pasted','replaced','missing','sensitive']){
    const isolated=structuredClone(chosen);
    const place=isolated.studio!.userPlaces![0];
    const point=isolated.projectTripPlan!.days[0].items[1].map!.from!;
    if(reason==='hidden')place.added!.hidden=true;
    if(reason==='personal')point.personalPin=true;
    if(reason==='pasted')place.added!.lookup=false;
    if(reason==='replaced')point.address='海湾北岸';
    if(reason==='missing')isolated.studio!.userPlaces=[];
    if(reason==='sensitive')place.point.address=point.address='老城南岸 13912345678';
    assert.doesNotMatch(addressQuery(isolated),/老城南岸|海湾北岸|13912345678/,reason);
  }
  for(const text of [context,chosen.body,exportStudio(chosen,'md'),exportStudio(chosen,'html'),exportStudio(chosen,'csv')]){
    for(const token of ['记得带伞','湖心岛','11:30','灯塔'])assert.ok(text.includes(token),token);
    assert.doesNotMatch(text,/公园 1|不该写进来/);
  }
  await undoDraft(chosen);
  assert.equal(read().body,previous.body);
  assert.deepEqual(read().projectTripPlan!.days,before.days);
  raw=JSON.stringify({...emptyKnowledge(),notes:[pendingDraft]});
  await writeStudioText(read(),read().title,'独立编辑的攻略');
  const separate=await acceptItinerary(read(),turn().id);
  assert.equal(separate.body,'独立编辑的攻略');
  assert.equal(linkedGuide(separate),false);
  assert.equal(separate.projectTripPlan!.days[1].items[0].title,'灯塔');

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

  const routes=await begin(trip(),'请输出海湾四天旅行路线图');
  const r=receipt(4);
  for(const [i,d] of r.shape.days.entries()){
    d.events=[['08:00','08:55','bus','接驳','海湾站','河湾公园'+i,'时间待核','','','plan','','','海湾','河湾'],
      ['09:00','10:00','visit','看展','','河湾公园'+i,'散步','','','plan','','','','河湾']];
  }
  await routes.complete(r);
  assert.equal(turn().fillItinerary,true);
  const routePlan=read().projectTripPlan!;
  assert.deepEqual(routePlan.days.map(d=>d.items.length),[2,2,2,2]);
  assert.equal(dayMapRoute(routePlan.days[2].items)?.legs?.[0]?.transitMode,'BUS');
  assert.deepEqual(tripMapOverview(routePlan.days)?.itinerary?.nodes?.map(n=>n.label),Array(4).fill(['海湾','河湾']).flat());
  await undoFilledItinerary(read());
  assert.equal(read().projectTripPlan,undefined);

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
