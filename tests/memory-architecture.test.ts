import assert from 'node:assert/strict';
import {toolLabels, type Tool} from '../src/data/chat/catalog';
import {operationNames,type TripOperation} from '../src/data/tripOperations';
import {blankNote,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {readKnowledge} from '../src/data/knowledgeStore';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {scopeKey} from '../src/data/workNote';
import {itineraryBrief} from '../src/data/itineraryDraft';
import {privateTripText,tripOwner} from '../src/data/tripContinuity';
import {studioContext,type StudioMode,type StudioTurn} from '../src/data/travelStudio';
import {createStudio,editStudio,linkStudioProject,setStudioPlan,submitStudio} from '../src/data/studioStore';
import {conversationInputs,projectConversations} from '../src/data/projections/conversationMemory';
import {projectDiscussionRecords,projectDispatchRecords} from '../src/data/projectRelayMemory';
import {newTripItem} from '../src/data/tripPlan';
import {saveNoteAction} from '../src/state/chatActions';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {mutateKnowledge} from '../src/data/knowledgeStore';
import {beginChatTurn,updateChatTurn} from '../ui/workbench/projectChatStore';
import {beginDiscovery,readDiscovery,visitDiscovery} from '../src/data/discoveryStore';
import {studioFlightInput} from '../src/data/studioFlights';
import {suggestBrief,tripBrief} from '../src/data/tripBrief';
import {requestPlacePhotos} from '../src/data/placePhotoMatchStore';
import {postRows,type PhotoMatchInput,type PhotoMatchReceipt} from '../src/data/placePhotoMatch';

// Inventory for review, never used to dispatch or grant access. Every added
// surface must identify its source of truth before passing the memory gate.
const owners={
  view:['home','schedule','tasks','board','gantt','outcomes','recap','reports','monitor','search','ideas',
    'notes','experiences','viewNote','projects','memory','materials','planning','outcome','taskDetail','inbox'],
  agenda:['addSchedule','editSchedule','finishSchedule','undoSchedule'],
  notebook:['note','deleteNote','append','rename','star','unstar','collect','card'],
  travel:['flights','travel','tripDates','tripIdea'],
  project:['project','editProject','discussion','pin','unpin'],
  task:['task','scheduleTask','dispatch','progress'],
  settings:['profile','agents','toolkit','permissions','library','maps','notifications','data'],
} satisfies Record<string,Tool[]>;
assert.deepEqual(Object.values(owners).flat().sort(),Object.keys(toolLabels).sort());
const modes={note:'note',write:'draft',ideas:'recommendation',consult:'consultation',plan:'plan',explore:'places',
  pictures:'media',flights:'quote'} satisfies Record<StudioMode,string>;
const operations={adjust:'proposal',option:'preview',review:'check',transport:'check',facts:'evidence',photos:'media'} satisfies Record<TripOperation['kind'],string>;
assert.deepEqual(Object.keys(operations).sort(),Object.keys(operationNames).sort());

const db=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>db.get(k)??null,
  setItem:(k:string,v:string)=>db.set(k,v),removeItem:(k:string)=>db.delete(k)}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});
let saved:string|null=null;
const host={
  readKnowledge:async()=>saved,
  compareKnowledge:async(old:string|null,next:string)=>{if(saved!==old)return false;saved=next;return true},
  composeStudio:async(input:{noteId:string;requestId:string})=>{
    const note=await reload(input.noteId),row=note.studio!.turns.find(t=>t.id===input.requestId)!;
    assert.ok(row&&!row.result&&!row.error&&row.memoryInput);
    assert.equal(row.memoryScope,scopeKey(owner));
    assert.equal(row.question,request);
    assert.ok(records(note).conversations?.find(t=>t.turnId===row.id)?.unanswered);
    entered=true;
    throw Error('合成的连接中断');
  }
};
Object.assign(window,{quandeckDesktop:host});
const api=new LocalWorkdeckDataSource();
const owner={project:'research'},work={owner,refs:[]};
const snapshot=createEmptySnapshot({id:owner.project,name:'海湾调研'});
const reload=async(id:string)=>(await readKnowledge()).notes.find(n=>n.id===id)!;
const records=(n:KnowledgeNote)=>projectDiscussionRecords(owner.project,[n],snapshot);
const request='登记必须使用纸笔，并且不收集邮箱';
let entered=false;
function projections(n:KnowledgeNote){
  const copy=structuredClone(snapshot),record=records(n);
  copy.project.notebookMemory=record;
  return {record,relay:projectDispatchRecords(copy),context:studioContext(n,'consult',undefined,'后面的安排'),
    draft:itineraryBrief(n)};
}
function present(n:KnowledgeNote,values:string[],expect=true){
  for(const [key,obj] of Object.entries(projections(n)))for(const value of values)
    assert.equal(JSON.stringify(obj).includes(value),expect,key+' / '+value);
}
let sequence=0;
function turn(question:string,extra:Partial<StudioTurn>={}):StudioTurn{
  const at=new Date(Date.UTC(2031,1,1,0,sequence++)).toISOString();
  return {mode:'note',id:'t'+sequence,question,at,memoryScope:scopeKey(owner),
    result:{shape:{answer:'尚未确认的建议',places:[],days:[],flights:[],sources:[]}} as StudioTurn['result'],...extra};
}

async function photoMatching(){
  const note=await createStudio(blankNote(),'海湾四天',true,false,undefined,[],undefined,work);
  const rows=postRows([{fields:{name:'蓝亭'},subject:{labels:['蓝亭'],area:'东河'}}],[],'https://example.org/demo',[]);
  const source={matchKey:'temporary-storage-key',photoIds:['picture-1']};
  let next:(request:PhotoMatchInput)=>Promise<PhotoMatchReceipt>,stopped='';
  Object.assign(host,{matchPlacePhotos:(r:PhotoMatchInput)=>next(r),stopAssistant:async(id:string)=>{stopped=id}});
  const match=(n:KnowledgeNote,abort=new AbortController())=>requestPlacePhotos(n,'place',rows,{},source,'demo',abort.signal);
  const response=(r:PhotoMatchInput):PhotoMatchReceipt=>({requestId:r.requestId,
    matches:[{photo:'picture-1',place:rows[0].id,cue:'sign',reason:'可见蓝亭牌匾',confidence:95}]});
  next=async r=>{
    const record=(await reload(note.id)).studio!.photoMatching!.at(-1)!;
    assert.equal(record.status,'pending');
    assert.equal(record.requestId,r.requestId);
    assert.deepEqual(Object.keys(r).sort(),['matchKey','noteId','requestId']);
    return response(r);
  };
  await match(note);
  const done=await reload(note.id);
  assert.equal(done.studio!.photoMatching![0].status,'ready');
  assert.equal(done.studio!.turns.length,0);
  assert.equal(done.attachments.length,0);
  assert.equal(done.projectTripPlan,undefined);
  assert.doesNotMatch(JSON.stringify(done),/temporary-storage-key|蓝亭/);
  present(done,['智能配图','picture-1',rows[0].id],false);
  const own=postRows([{fields:{name:'竹亭'},subject:{labels:['竹亭'],area:'东河'}}],[],'https://example.org/demo',[]);
  const mixed=[...own,...rows],manual={[own[0].id]:['picture-2']};
  const gallery={...source,photoIds:['picture-2','picture-1']};
  let runs=0;
  next=async r=>{
    runs++;
    const record=(await reload(note.id)).studio!.photoMatching!.at(-1)!;
    assert.deepEqual(record.places,[rows[0].id]);
    assert.deepEqual(record.photos,['picture-1']);
    assert.equal(record.entry,'guide');
    assert.doesNotMatch(JSON.stringify(record),/picture-2|竹亭/);
    return response(r);
  };
  const signal=new AbortController().signal;
  await requestPlacePhotos(done,'guide',mixed,{manual},gallery,'demo',signal);
  for(const chosen of [{...manual,[rows[0].id]:[]},{[rows[0].id]:gallery.photoIds}]){
    await assert.rejects(requestPlacePhotos(done,'guide',mixed,{manual:chosen},gallery,'demo',signal),/没有需要/);
  }
  assert.equal(runs,1);
  assert.equal((await reload(note.id)).studio!.photoMatching!.length,2);
  const controller=new AbortController();
  let late!:()=>void;
  next=r=>new Promise(resolve=>{late=()=>resolve(response(r));controller.abort()});
  await assert.rejects(match(done,controller),/abort/i);
  const stoppedRecord=(await reload(note.id)).studio!.photoMatching!.at(-1)!;
  assert.equal(stopped,stoppedRecord.requestId);
  assert.equal(stoppedRecord.status,'stopped');
  late();await Promise.resolve();
  assert.equal((await reload(note.id)).studio!.photoMatching!.at(-1)!.status,'stopped');
  next=async r=>{
    await editStudio(note.id,(_,s)=>{s.briefRevision=(s.briefRevision??0)+1});
    return response(r);
  };
  await assert.rejects(match(done),/变化/);
  assert.equal((await reload(note.id)).studio!.photoMatching!.at(-1)!.status,'failed');
  const preview=beginDiscovery('海岸这几天怎么玩');
  const leave=visitDiscovery(preview.id,()=>{})!;
  next=async r=>{
    assert.equal(r.temporary?.requestId,r.requestId);
    assert.equal(readDiscovery(preview.id)?.studio?.photoMatching?.at(-1)?.status,'pending');
    return response(r);
  };
  await match(preview);
  assert.equal(readDiscovery(preview.id)?.studio?.photoMatching?.at(-1)?.status,'ready');
  leave();await Promise.resolve();
  assert.equal(readDiscovery(preview.id),undefined);
  assert.equal(await reload(preview.id),undefined);
}
async function check(){
  await photoMatching();
  assert.equal(privateTripText('2032-09-16出发，2032-10-01返回'),false);
  assert.equal(privateTripText('2032-09-16出发 010-12345678'),true);
  assert.equal(privateTripText('2032-02-31'),true);
  const fields={destination:'大阪',when:'秋季',companions:'带着外婆',start:'2032-09-16',days:3};
  const known=[fields.destination,fields.companions,fields.start];
  const created=await createStudio(blankNote(),'去日本',true,false,undefined,[],undefined,work,fields);
  const first=await reload(created.id);
  assert.equal(first.studio!.turns.length,0);
  present(first,known);
  const idea='旧城水门广场',call={tool:'tripIdea' as const,noteId:first.id};
  await saveNoteAction(api,call,first,idea);
  const second=await reload(first.id);
  present(second,[...known,idea]);
  await assert.rejects(saveNoteAction(api,call,first,'迟到的写入'),/修改|变化/);
  const stop='海边藏书室';
  await setStudioPlan(second,plan=>{
    plan.days[1].items.push({...newTripItem(stop),visitTime:{start:'14:15',minutes:60},timeLocked:true,confirmedBooking:true});
  });
  const manual=await reload(first.id);
  present(manual,[...known,idea,stop,'14:15']);
  present(manual,['迟到的写入'],false);
  assert.deepEqual(records(manual).projectPlan?.inputs?.fixed,[{day:2,itemId:manual.projectTripPlan!.days[1].items[0].id,
    title:stop,start:'14:15',minutes:60,locked:true,booked:true}]);
  await assert.rejects(linkStudioProject(second,{owner:{project:'next'},refs:[]}),/行程已变化/);
  assert.match(JSON.stringify(projections(manual).relay),/"locked":true,"booked":true/);
  assert.equal(itineraryBrief(manual)?.scheduled[0][7],'已确认且锁定');
  await setStudioPlan(manual,plan=>{plan.ideas=[];plan.days[1].items=[]});
  const removed=await reload(first.id);
  present(removed,[idea,stop],false);
  assert.equal(records(removed).projectPlan?.inputs?.fixed,undefined);
  assert.equal(entered,false,'manual actions must not need an agent');

  const long='说明。'.repeat(130);
  const note=await createStudio(blankNote(),'资料整理',false,false,undefined,[],undefined,work);
  const conflicting=await editStudio(note.id,(_,s)=>{
    for(const value of ['禁止移动外框','必须移动外框'])s.turns.push(turn(long+value+'。'+long+'需要核对。'));
  });
  const rows=projectConversations(owner.project,[conflicting]);
  assert.equal(rows.length,2);
  assert.ok(rows.every(r=>r.review&&r.request.includes('移动外框')&&r.request.length<=360));
  const personal=await createStudio(blankNote(),'仅存原文不进项目摘要',false,true,undefined,[],undefined,work);
  assert.ok((await reload(personal.id)).body.includes('仅存原文'));
  assert.ok(!JSON.stringify(records(personal)).includes('仅存原文'));
  const job=await createStudio(blankNote(),'入场流程',false,false,undefined,[],undefined,work);
  await submitStudio(job,'note',request).catch(()=>{});
  assert.ok(entered);
  const failed=await reload(job.id),s=failed.studio!,latest=s.turns.at(-1)!;
  assert.ok(latest.error&&latest.memoryInput&&!latest.result);
  assert.equal(records(failed).conversations?.[0]?.unanswered,true);
  assert.equal(records(failed).conversations?.[0]?.suggestion,undefined);
  const next=turn('继续上一条',{result:undefined});
  s.turns.push(next);
  assert.match(studioContext(failed,'note',undefined,next.question),/未答.*必须使用纸笔/);
  latest.dismissed=true;
  assert.ok(!studioContext(failed,'note',undefined,next.question).includes(request));
  assert.ok(!JSON.stringify(records(failed)).includes(request));

  const standalone=await createStudio(blankNote(),'旅行计划',true);
  const accepted=await editStudio(standalone.id,(_,studio)=>{
    const meta={mode:'ideas' as const,tripOwner:tripOwner(studio),memoryInput:true as const,basedOnBrief:0,memoryScope:undefined};
    studio.turns.push(turn('住宿每晚最多四百',meta),turn('私人选段',{...meta,memoryOmitted:true}),
      turn('护照号码留空',meta),turn('排除旧版本',{...meta,basedOnBrief:2}),turn('已撤回',{...meta,dismissed:true}),
      turn('2032-09-16出发',meta),turn('2032-10-01回来，010-12345678',meta));
  });
  assert.equal(conversationInputs(accepted.studio!,owner).length,2);
  const linked=await linkStudioProject(accepted,work);
  assert.deepEqual(records(linked).conversations?.map(r=>r.request).sort(),['住宿每晚最多四百','2032-09-16出发'].sort());
  const moved=await linkStudioProject(linked,{owner:{project:'other'},refs:[]});
  assert.equal(projectConversations('other',[moved]).length,0);
  assert.equal(records(moved).conversations,undefined);
  await beforeProjectAgent();
  await temporary();
  await crossCapability();
  console.log('Memory contract passed · '+Object.keys(toolLabels).length+' tools, '+Object.keys(modes).length+
    ' studio modes, manual input, withdrawal, stale writes, failed admission, first association and isolation');
}

async function beforeProjectAgent(){
  const id=analysisNoteId(owner.project);
  await mutateKnowledge(library=>{library.notes.push(blankNote(id))});
  const saved={id:'request',attempt:'attempt',at:'2031-01-01T00:00:00Z',status:'working' as const,question:'交付必须含附录'};
  await beginChatTurn(owner.project,saved);
  const outgoing=async()=>projectionsForChat(await reload(id));
  function projectionsForChat(note:KnowledgeNote){
    const copy=structuredClone(snapshot);
    copy.project.notebookMemory=records(note);
    return projectDispatchRecords(copy).ledger.notebook.chat??[];
  }
  assert.equal((await outgoing())[0].unanswered,true);
  await updateChatTurn(owner.project,saved.id,saved.attempt,{status:'failed',partial:'错误情况下的半句输出'});
  const failed=await outgoing();
  assert.equal(failed[0].question,saved.question);
  assert.doesNotMatch(JSON.stringify(failed),/半句输出/);
  await beginChatTurn(owner.project,{...saved,attempt:'again'},saved);
  await assert.rejects(updateChatTurn(owner.project,saved.id,saved.attempt,{status:'answered'}),/另一个窗口/);
  await updateChatTurn(owner.project,saved.id,'again',{status:'answered',reply:{source:'desktop',text:'建议'}});
  await beginChatTurn(owner.project,{...saved,id:'private',attempt:'private-1',question:'仅本机 私人资料'});
  await beginChatTurn(owner.project,{...saved,id:'cancelled',attempt:'cancelled-1'});
  await updateChatTurn(owner.project,'cancelled','cancelled-1',{status:'stopped'});
  const answered=await outgoing();
  assert.equal(answered.length,1);
  assert.equal(answered[0].answer,'建议');
  assert.equal(answered[0].unanswered,undefined);
}

async function temporary(){
  const lost=beginDiscovery('海边有什么去处');
  let stopped=0;
  const release=visitDiscovery(lost.id,()=>stopped++)!;
  release();
  await Promise.resolve();
  assert.equal(stopped,1);
  assert.equal(readDiscovery(lost.id),undefined);
  assert.equal(await reload(lost.id),undefined);
  const preview=beginDiscovery('古镇有什么去处');
  const leave=visitDiscovery(preview.id,()=>stopped++)!;
  const ready=await editStudio(preview.id,(note,studio)=>{
    const row=turn(studio.seed,{mode:'ideas',dialogue:true,memoryScope:undefined,memoryInput:true,tripOwner:tripOwner(studio)});
    Object.assign(row.result!,{revision:note.revision,noteId:note.id,requestId:row.id,at:row.at,mode:row.mode,
      answers:[{question:'吃什么',answer:'不吃海鲜'},{question:'备注',answer:'仅本机 私有'}],raw:'未经处理的内容'});
    studio.turns.push(row);
  },true);
  assert.equal(await reload(ready.id),undefined);
  await linkStudioProject(ready,work);
  leave();
  await Promise.resolve();
  assert.equal(stopped,1);
  const kept=await reload(ready.id),rows=records(kept).conversations!;
  assert.equal(rows.length,1);
  assert.equal(rows[0].receipt?.mode,'ideas');
  assert.deepEqual(rows[0].replies,['不吃海鲜']);
  assert.doesNotMatch(JSON.stringify(rows),/未经处理|私有/);
  assert.equal(readDiscovery(ready.id),undefined);
}

async function crossCapability(){
  const seed='想去日本，计划28年春节，请三天年假凑够至少12天，上海大阪往返，奈良留两天，想泡温泉';
  const note=await createStudio(blankNote(),seed,true,false,undefined,[],undefined,work);
  const studio=note.studio!;
  const add=(text:string,mode:StudioMode='ideas',extra:Partial<StudioTurn>={})=>{
    const row=turn(text,{mode,memoryInput:true,tripOwner:tripOwner(studio),memoryScope:undefined,basedOnBrief:0,...extra});
    studio.turns.push(row);
    return row;
  };
  add(seed);
  add('必须避开花生，同行人过敏');
  for(let i=0;i<19;i++)add('第'+i+'批建议，还有哪些当地玩法');
  const q='放假前一晚出发，最后一天下午回来，晚上留给我休息。先看看飞机';
  const search=(query:string)=>studioFlightInput(note,query,'current',new Date('2027-01-02T08:00:00Z'));
  const current=search(q);
  assert.deepEqual(current.flight.from,['PVG','SHA']);
  assert.deepEqual(current.flight.to,['KIX','ITM']);
  assert.equal(current.flight.round,true);
  assert.equal(current.flight.returnDate,undefined);
  assert.match(current.context,/28年春节.*至少12/);
  assert.match(current.context,/上海大阪往返/);
  assert.doesNotMatch(current.context,/花生|温泉|玩法/);
  assert.equal(suggestBrief('请三天年假，奈良留两天').days,undefined);
  assert.equal(tripBrief(studio).days,12);
  add(q,'flights',{flight:current.flight});
  add('查餐厅和营业时间','consult',{dialogue:true,result:undefined});
  const short=studioContext(note,'consult',undefined,'查餐厅和营业时间');
  for(const body of [short,itineraryBrief(note)!.notes])assert.match(body,/花生[\s\S]*过敏[\s\S]*下午回来/);
  add('这次改成广州大阪往返');
  add('在河边找酒店');
  assert.deepEqual(search('再查机票').flight.from,['CAN']);
  add('改为北京大阪往返','consult',{memoryOmitted:true});
  assert.deepEqual(search('再查机票').flight.from,['CAN']);
  assert.deepEqual(search('先查深圳大阪往返机票').flight.from,['SZX']);
  assert.deepEqual(search('不要从广州出发，改从深圳出发').flight.from,['SZX']);
  add('我不从广州出发了');
  add('再帮我查找餐厅');
  assert.deepEqual(search('先看飞机').flight.from,[]);
  assert.deepEqual(search('先看飞机').flight.to,['KIX','ITM']);
  add('改从广州出发');
  add('从广州出发，往返机票','flights',{flight:search('查票').flight});
  studio.work={owner:{project:'other'},refs:[]};
  studio.membershipRevision=1;
  assert.deepEqual(search('查机票').flight.from,[]);
  assert.doesNotMatch(search('查机票').context,/广州|上海|大阪/);
  assert.doesNotMatch(itineraryBrief(note)!.notes,/广州|上海|大阪/);
  assert.doesNotMatch(studioContext(note,'consult',undefined,'查营业时间'),/广州|上海|大阪|花生/);
}
check().catch(error=>{console.error(error);process.exitCode=1});
