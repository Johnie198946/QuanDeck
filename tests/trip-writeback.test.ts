import assert from 'node:assert/strict';
import {emptyKnowledge,type KnowledgeLibrary,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {projectTripNote} from '../src/data/projections/projectSpaceCollection';
import {dayMapRoute,tripMapOverview} from '../src/data/maps/studioRoute';
import {itineraryBrief,resumablePlan} from '../src/data/itineraryDraft';
import {checkProposal,nextProposal,tripBrief} from '../src/data/tripBrief';
import {acceptItinerary,fillingItinerary,linkedGuide,newStudio,publishGuide,scheduleItem,setStopNote,submitStudio,undoDraft,undoFilledItinerary,writeStudioAppendix,writeStudioText} from '../src/data/studioStore';
import {dateNotice,guideHeader,placeItem,planResult,studioPlaces,type StudioProgress,type StudioRequest,type StudioResult} from '../src/data/travelStudio';
import {retainedDays} from '../src/data/tripRevisions';
import {selectedPlace} from '../src/data/tripEdits';
import {tripOperationContext} from '../src/data/tripOperations';
import {exportStudio,journalReadingCopy} from '../src/data/studioExport';
import {setJournalLayout} from '../src/data/studioStore';
import {journalLayouts} from '../src/data/travelJournal';
import {pendingItinerary} from '../src/data/projections/pendingItinerary';
import {sectionStart} from '../src/data/tripPlanScope';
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

async function verifyJournal(){
  const source=trip();
  source.studio!.trip!.days=11;
  const create=async(question:string)=>{
    const {complete}=await begin(source,question);
    const result=receipt(11);
    result.planning!.total=11;
    result.shape.days.forEach((day,i)=>{
      day.events=Array.from({length:i===7?14:13},(_,j)=>{
        const hour=String(7+j).padStart(2,'0');
        return [hour+':00',hour+':40','visit','彩湾小院 '+(i+1)+'-'+(j+1),'','','散步','','','plan','','','','海湾'];
      });
    });
    await complete(result);
  };
  await create('先看看行程建议，暂不写入行程');
  assert(!read().projectTripPlan);
  const first=read(),before=raw;
  const projection=pendingItinerary(first)!;
  assert(projection);
  assert.equal(projection.plan.days.length,11);
  assert.equal(projection.plan.days.flatMap(d=>d.items).length,144);
  assert.equal(projection.issue,'');
  assert.equal(projection.plan.mapLocalOnly,true);
  assert.deepEqual(pendingItinerary(read())!.plan,projection.plan);
  const html=journalReadingCopy(read(),projection);
  assert.match(html,/旅行手记 · 草案/);
  assert.match(html,/彩湾小院 8-14/);
  assert.equal((html.match(/<section id="day\d+-item\d+"/g)||[]).length,144);
  assert.doesNotMatch(exportStudio(read(),'html'),/彩湾小院/);
  assert.equal(raw,before);
  for(const change of ['scope','source','missingSource','owner','revision','brief','plan','selection','cancel','partial','undo','removed','request','error','work','channel']){
    const note=read(),s=note.studio!,t=s.turns.at(-1)!,r=t.result!;
    if(change==='scope')r.noteId='foreign';
    if(change==='owner')s.membershipRevision=2;
    if(change==='source')r.sourceIds=[];
    if(change==='missingSource')Reflect.deleteProperty(r,'sourceIds');
    if(change==='channel')t.channel='research';
    if(change==='revision')note.revision++;
    if(change==='brief')s.briefRevision=1;
    if(change==='plan')note.projectTripPlan=emptyPlan();
    if(change==='selection')s.favorites.push('other');
    if(change==='cancel')t.stopped=true;
    if(change==='partial')r.shape.days.pop();
    if(change==='undo')t.previous={title:seed,body:seed};
    if(change==='removed')t.dismissed=true;
    if(change==='request')r.requestId='other';
    if(change==='error')t.error='未完成';
    if(change==='work')t.memoryOmitted=true;
    assert.equal(pendingItinerary(note),undefined,change);
  }
  const overlap=read();
  overlap.studio!.turns.at(-1)!.result!.shape.days[3].events[1][0]='07:05';
  assert.match(pendingItinerary(overlap)!.issue,/重叠/);
  const legacy=read();
  delete legacy.studio!.turns.at(-1)!.result!.planning;
  assert.equal(pendingItinerary(legacy)!.plan.days.length,11);
  externalChange(n=>{n.studio!.turns.at(-1)!.result!.sourceIds=[]});
  await assert.rejects(acceptItinerary(first,projection.turn.id),/来源/);
  assert.equal(read().projectTripPlan,undefined);
  raw=before;
  externalChange(n=>{
    const r=n.studio!.turns.at(-1)!.result!;
    delete r.planning;
    r.shape.days[0].events[0][3]='后来更新的地点';
  });
  await assert.rejects(acceptItinerary(legacy,projection.turn.id),/更新/);
  assert.equal(read().projectTripPlan,undefined);
  raw=before;
  const ideas=read(),draft=ideas.studio!.turns.at(-1)!;
  draft.result!.shape.places=[['p1','海湾步道','海湾','步道','散步','','海湾步道',null,null,'',''],
    ['p2','未选择的沙滩','海湾','海滨','踏浪','','白沙滩',null,null,'','']];
  draft.result!.shape.profiles=['p1','p2'].map(id=>({id,address:'港口 '+id,intro:'海滨',history:'',play:'散步',
    season:'春',fee:'',transport:'',hours:'',booking:'',tips:'',photos:[],links:[],sources:''}));
  const [wish]=studioPlaces(ideas.studio!);
  ideas.studio!.favorites=[wish.key];
  const beforePlanning=journalReadingCopy(ideas);
  assert.match(beforePlanning,/<nav class="wishlist" id="contents"><b>想去清单<\/b>/);
  assert.equal(beforePlanning.match(/id="contents"/g)?.length,1);
  assert.match(beforePlanning,/<a class="field-menu" href="#chapters"/);
  assert.doesNotMatch(beforePlanning,/<nav[^>]*><b>地点指南<\/b>/);
  assert.match(beforePlanning,/海湾步道/);
  assert.doesNotMatch(beforePlanning,/未选择的沙滩|彩湾小院/);
  assert.doesNotMatch(exportStudio(ideas,'html'),/未选择的沙滩|彩湾小院/);
  await setJournalLayout(first,'island');
  assert.equal(read().studio!.journalLayout,'island');
  assert.equal(read().revision,first.revision);
  assert.equal(read().projectTripPlan,undefined);
  await assert.rejects(setJournalLayout(first,'zen'),/已更改/);
  const picked=await acceptItinerary(read(),projection.turn.id);
  assert.equal(picked.projectTripPlan!.days.flatMap(d=>d.items).length,144);
  assert.equal(pendingItinerary(picked),undefined);
  const item=picked.projectTripPlan!.days[2].items[9];
  await setStopNote(picked,item.id,'重点，记得带画册');
  const snapshot=read();
  for(const {id} of journalLayouts){
    const next=await setJournalLayout(read(),id);
    assert.equal(read().studio!.journalLayout,id);
    assert.deepEqual(next.projectTripPlan,snapshot.projectTripPlan);
    assert.equal(next.revision,first.revision);
    const paper=exportStudio(next,'html',new Map());
    assert.ok(paper.includes('data-layout="'+id+'"'));
    assert.ok(paper.includes('href="#day2-item9">彩湾小院 3-10</a>'));
    assert.match(paper,/重点，记得带画册/);
    assert.match(paper,/今日重点/);
    assert.doesNotMatch(paper,/旅行手记 · 草案|<script/);
  }
  await create('请按现有条件排好行程');
  const full=read();
  assert.equal(full.projectTripPlan!.days.flatMap(d=>d.items).length,144);
  await undoFilledItinerary(full);
  assert(!read().projectTripPlan);
  assert(!pendingItinerary(read()));
}

async function run(){
  await verifyJournal();
  // A city suggestion and an explicitly dated slice are both compact.
  // The wider calendar remains intact even after a complete receipt.
  const cityNote=trip();
  const savedTemple=selectedPlace({label:'山间院'},'日本·京都',[],'local');
  const otherCity=selectedPlace({label:'海滨楼'},'日本·大阪',[],'local');
  cityNote.studio!.userPlaces=[otherCity,savedTemple];
  cityNote.studio!.favorites=[otherCity.key,savedTemple.key];
  cityNote.studio!.trip!.destination='日本';
  const direct=await begin(cityNote,'请给我安排大阪的日程');
  const window=input.planBrief!.section!;
  assert.equal(window.area,'大阪');
  assert.equal(turn().fillItinerary,true);
  const directDraft=receipt(window.days);
  Object.assign(directDraft.planning!,{total:window.days,selected:1,area:'大阪',section:window});
  directDraft.shape.start=sectionStart(window);
  directDraft.shape.places=input.planBrief!.places;
  directDraft.shape.days[0].events[0][7]='p1';
  directDraft.shape.days[0].events[0][3]='海滨楼';
  await direct.complete(directDraft);
  const localPlan=read().projectTripPlan!;
  assert.equal(localPlan.days.length,4);
  assert.equal(localPlan.schedule?.startDate,start);
  assert.equal(localPlan.schedule?.dayCount,4);
  assert.equal(localPlan.days[window.first-1].items[0].title,'海滨楼');
  assert.equal(localPlan.days.flatMap(d=>d.items).length,window.days);
  await undoFilledItinerary(read());
  assert(!read().projectTripPlan&&!pendingItinerary(read()));
  const local=await begin(cityNote,'先排京都两天');
  const part=input.planBrief!.section!;
  assert.equal(part.area,'京都');
  assert.equal(part.days,2);
  assert.equal(part.tripDays,4);
  assert.equal(part.suggested,true);
  assert.equal(turn().fillItinerary,false);
  assert.deepEqual(turn().planSection,part);
  assert.deepEqual(input.planBrief!.places.map(p=>p[1]),['山间院']);
  const city=receipt(2);
  Object.assign(city.planning!,{total:2,selected:1,area:'京都',section:part,phase:'daily'});
  city.shape.days[0].name='山间赏花';
  city.shape.days[0].events[0][3]='山间院';
  await send(city);await local.complete(city);
  assert.equal(read().projectTripPlan,undefined);
  assert.equal(tripBrief(read().studio!).days,4);
  assert.equal(checkProposal(read().studio!,undefined,turn()),'');
  const proposalNote=read();
  const draftDays=pendingItinerary(proposalNote)!.plan.days;
  assert.equal(draftDays.length,4);
  assert.equal(draftDays[part.first-1].items[0].title,'山间院');
  const whole=await begin(proposalNote,'再排整体行程');
  assert.equal(input.planBrief!.section,undefined);
  assert.equal(input.planBrief!.connect,undefined);
  assert.equal(input.planBrief!.trip.days,4);
  assert.equal(input.planBrief!.sections?.[0].days[0][0],'山间赏花');
  assert.deepEqual(input.planBrief!.places.map(p=>p[1]),['海滨楼','山间院']);
  await whole.complete();
  const stitch=await begin(read(),'全部安排都确认了，串起来，尽量不走回头路');
  assert.equal(input.planBrief!.connect,true);
  await stitch.complete();
  const omitted=structuredClone(proposalNote);
  omitted.studio!.turns[0].memoryOmitted=true;
  const privatePlan=await begin(omitted,'再排整体行程');
  assert.equal(input.planBrief!.sections,undefined);
  await privatePlan.complete();
  const anchored=trip();
  anchored.projectTripPlan=emptyPlan();
  const fixed=anchored.projectTripPlan.days[0];
  fixed.items.push({...newTripItem('已订演出'),timeLocked:true,visitTime:{start:'13:30',minutes:60},travelerNote:'从西侧进'});
  anchored.projectTripPlan.days[3].title='保留的最后一天';
  const span=await begin(anchored,'第2到3天，帮我排京都行程');
  const section=input.planBrief!.section!;
  assert.equal(section.first,2);
  assert.equal(section.days,2);
  const fragment=receipt(2);
  Object.assign(fragment.planning!,{total:2,selected:0,area:'京都',section});
  fragment.shape.start='2031-01-02';
  fragment.shape.days[0].events[0][3]='第二天的小院';
  fragment.shape.days[0].events[0][5]='山间院';
  fragment.shape.days[0].events[0].push('','京都');
  const ticket={key:'a',category:'ticket' as const,day:fragment.shape.start,i:0,k:0,label:'第二天的小院',unit:'person' as const,
    low:12,high:12,currency:'JPY',source:'https://example.org/courtyard',note:'入场'};
  fragment.budget={prices:[ticket],passes:[],missing:[]};
  await span.complete(fragment);
  assert.deepEqual(read().projectTripPlan,anchored.projectTripPlan);
  const replaced=structuredClone(turn());
  replaced.result!.planning!.section!.first=1;
  assert.match(checkProposal(read().studio!,read().projectTripPlan,replaced),/范围/);
  const sliced=await acceptItinerary(read(),turn().id);
  assert.deepEqual(sliced.projectTripPlan!.days[0],fixed);
  assert.deepEqual(sliced.projectTripPlan!.days[3],anchored.projectTripPlan.days[3]);
  assert.deepEqual(sliced.projectTripPlan!.schedule,anchored.projectTripPlan.schedule);
  assert.equal(sliced.projectTripPlan!.days[1].items[0].title,'第二天的小院');
  assert.deepEqual(sliced.projectTripPlan!.days[1].items[0].journey!.original,[1,0]);
  const hubs=tripMapOverview(sliced.projectTripPlan!.days)?.itinerary?.nodes;
  assert.deepEqual(hubs?.filter(h=>h.label==='京都').map(h=>h.day),[1]);
  assert.equal(planResult(sliced.studio!)!.budget!.prices[0].i,1);
  assert.equal(planResult(sliced.studio!)!.shape.days.length,4);
  const savedSection=read();
  const follow=await begin(savedSection,'再排整体，保留已经排好的日子');
  assert.deepEqual(input.planBrief!.kept,[2,3]);
  assert.equal(input.planBrief!.scheduled[0][7],'锁定');
  assert.equal(input.planBrief!.scheduled[1][0],2);
  assert.equal(input.planBrief!.scheduled[1][4],'第二天的小院');
  assert.equal(input.planBrief!.sections,undefined);
  await follow.complete();
  assert.deepEqual(read().projectTripPlan,savedSection.projectTripPlan);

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
