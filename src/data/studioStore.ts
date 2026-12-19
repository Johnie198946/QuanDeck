import {cardMarkdown,sentenceBlock,type SentenceFields} from './sentenceCards';
import {readPaper,stampPaper} from './workPaper';
import {makeOffer,type WorkInput} from './workRequest';
import type {WorkInfo} from './workNote';
import {publicImageLink} from './outcomePictures';
import {desktopHost} from '../integration/desktop';
import {watchNoteProgress} from '../integration/assistantQuestions';
import {mutateKnowledge} from './knowledgeStore';
import {updateNote,type KnowledgeNote} from './knowledgeNotes';
import {newTripDay,type TripPlan,type TripItem} from './tripPlan';
import {scheduleEntry,rideConflict,invalidateService} from './studioSchedule';
import {checkedService} from './studioBudget';
import {clockMinutes,manualBody,documentAppendix,studioContext,planFromResult,planResult,travelIntent,
  type Studio,type StudioTurn,type StudioMode,type StudioProgress,type StudioResult} from './travelStudio';

export const newStudio=(seed:string,travel:boolean):Studio=>({
  kind:travel?'travel':'note',seed,turns:[],favorites:[],clips:[]
});
const now=()=>new Date().toISOString();
const gone='原笔记已移除，请返回笔记库。';
type Job={id:string;progress:StudioProgress;cancelled?:boolean};
const running=new Map<string,Job>();
const listeners=new Set<()=>void>();
export const watchStudio=(cb:()=>void)=>{listeners.add(cb);return ()=>{listeners.delete(cb)}};
export const studioJob=(noteId:string)=>running.get(noteId);
function announce(id:string,job?:Job){
  if(job)running.set(id,job);else running.delete(id);
  for(const cb of listeners)cb();
}
export async function stopStudio(noteId:string){
  const job=running.get(noteId);
  if(!job)return;
  announce(noteId,{...job,cancelled:true});
  await desktopHost()?.stopAssistant?.(job.id);
}
export async function createStudio(blank:KnowledgeNote,text:string,travel:boolean,record=false,format?:Studio['format'],clips:Studio['clips']=[],card?:SentenceFields,work?:WorkInfo){
  const seed=text.trim();
  if(!seed||seed.length>6000)throw Error('请输入 1 至 6000 字。');
  const first=seed.split('\n')[0].trim();
  // Promote only a standalone title. Keep the complete input in studio.seed.
  const series=seed.split(/\r?\n/);
  const titleLine=record&&!card&&series.length>1&&first.length<=60&&
    (/^#\s+\S/.test(first)||(!/[。！？；…：:,.，!?]$/.test(first)&&/(?:策划|计划|策略|备忘|分析|报告|汇报|笔记|方案|复盘|记录|纪要|手册|提案|总结|大纲|行程|清单|进展|提纲|安排|规范|设计|日程)$/.test(first)));
  const name=card?.design?.title&&(!seed.includes('\n')||first.length>36)?card.design.title:titleLine?first.replace(/^#\s+/,''):first;
  const initial=titleLine?series.slice(1).join('\n').replace(/^\n+/,''):seed;
  const body=record?[card?cardMarkdown(sentenceBlock(card)):initial,...clips.map(c=>[c.title,c.url,c.body].filter(Boolean).join('\n'))].join('\n\n'):seed;
  if(body.length>50000)throw Error('卡片和素材超过笔记长度，请缩短后再试。');
  const draft=record?{manual:true,fromExisting:true}:{};
  const note:KnowledgeNote={...blank,body,title:name.slice(0,titleLine?60:36),studio:{...newStudio(seed,travel&&!work),format,clips,...draft,
    ...record||work?{work:work||{refs:[]}}:{}}};
  if(note.studio?.work)stampPaper(note.studio.work,readPaper(note),note.revision);
  await mutateKnowledge(library=>{
    if(library.notes.some(n=>n.id===note.id)||library.deletedNoteIds?.includes(note.id))throw Error('笔记已创建。');
    library.notes.unshift(note);
  });
  return note;
}
type StudioEdit=(note:KnowledgeNote,studio:Studio)=>void;
export async function editStudio(id:string,edit:StudioEdit){
  const saved=await mutateKnowledge(lib=>{
    const note=lib.notes.find(n=>n.id===id&&!n.archivedAt);
    if(!note||!note.studio)throw Error(gone);
    edit(note,note.studio);note.updatedAt=now();
  },id);
  return saved.notes.find(n=>n.id===id)!;
}
export async function startFromNote(note:KnowledgeNote,travel:boolean){
  await mutateKnowledge(lib=>{
    const current=lib.notes.find(n=>n.id===note.id&&!n.archivedAt);
    if(!current)throw Error(gone);
    if(current.revision!==note.revision)throw Error('正文已有更新，请先保存并重试。');
    current.studio??={...newStudio(current.body||current.title,travel),manual:true,fromExisting:true,...!travel&&{work:{refs:[]}}};
    if(current.studio.work)stampPaper(current.studio.work,readPaper(current),current.revision);
  },note.id);
}
function saveText(note:KnowledgeNote,title:string,body:string){
  Object.assign(note,updateNote(note,{title,body},now()));
}
function saveLinked(note:KnowledgeNote,studio:Studio,title:string,base:string,extra=documentAppendix(studio)){
  const body=[base,extra].filter(Boolean).join('\n\n');
  saveText(note,title,body);
  studio.generated={title:note.title,body,...extra&&{appendixSize:extra.length}};
}
export function writeStudioAppendix(note:KnowledgeNote,extra:string){
  return editStudio(note.id,(current,studio)=>{
    const plan=current.projectTripPlan;
    if(!plan||!studio.activePlanId||!canSync(current)||current.revision!==note.revision||
      plan.revision!==note.projectTripPlan?.revision||studio.activePlanId!==note.studio?.activePlanId)
      throw Error('行程或正文已有修改，请核对后重试。');
    // Leave the saved itinerary byte-for-byte intact, including older versions.
    const old=documentAppendix(studio);
    const base=old?current.body.slice(0,-old.length).replace(/\n\n$/,''):current.body;
    saveLinked(current,studio,current.title,base,extra.trimEnd());
  });
}
// Edit the plan projection, leaving the source reply and unsynced prose intact.
// Validate the target field, so tabbing from one field to the next never loses
// the second change to a save of the first one.
export type PaperField='title'|'preface'|{day:string};
export function writePaperField(note:KnowledgeNote,field:PaperField,was:string,value:string){
  const next=field==='preface'?value.trim():value.replace(/[\r\n]+/g,' ').trim();
  return editStudio(note.id,(current,s)=>{
    const plan=current.projectTripPlan,linked=!!plan&&!!s.activePlanId&&canSync(current);
    const result=planResult(s),day=typeof field==='object'?plan?.days.find(d=>d.id===field.day):undefined;
    const initial=field==='title'?current.title:field==='preface'?(plan?.preface??result?.shape.answer):day?.title;
    if(initial!==was||note.studio?.activePlanId!==s.activePlanId||field!=='title'&&!linked)
      throw Error('原文已更新，你的输入仍在这里。请先核对原文。');
    if(!next&&field==='title')throw Error('请写下笔记标题。');
    if(next===initial)return;
    if(linked){
      if(field==='title')plan.title=next;
      else if(field==='preface')plan.preface=next;
      else if(day)day.title=next;
      plan.revision++;
      saveLinked(current,s,plan.title,manualBody(plan,result));
    }else{
      saveText(current,next,current.body);
      s.manual=true;
    }
  });
}
export function writeStudioText(note:KnowledgeNote,title:string,body:string,resume=false){
  if(note.title!==title&&note.body===body)return writePaperField(note,'title',note.title,title);
  return editStudio(note.id,(current,studio)=>{
    if(current.revision!==note.revision)throw Error('另一处刚修改了正文。已保留你的编辑，请核对当前版本。');
    saveText(current,title,body);
    studio.manual=!(resume&&(studio.generated?studio.generated.body===current.body&&studio.generated.title===current.title:current.body===studio.seed));
  });
}
function installDraft(note:KnowledgeNote,studio:Studio,turn:StudioTurn){
  const result=turn.result;
  if(!result)return;
  const s=result.shape;
  const travel=turn.mode==='plan';
  if(travel?(!s.days.length||s.days.some(d=>!d.events.length)||result.review?.left.some(q=>q.level>=40)):!s.document)return;
  if(turn.applied)throw Error('该版本已经用过，请从当前稿继续修改。');
  turn.previous={title:note.title,body:note.body,manual:studio.manual||!canSync(note),
    ...studio.generated?.appendixSize&&{appendixSize:studio.generated.appendixSize}};
  if(travel){
    turn.priorPlan=note.projectTripPlan;
    note.projectTripPlan=planFromResult(result,note.projectTripPlan,studio);
    turn.planRevision=note.projectTripPlan.revision;
    studio.activePlanId=turn.id;
    studio.dates=undefined;
  }
  const body=travel?manualBody(note.projectTripPlan!,result):s.document;
  const title=s.title||note.title;
  saveLinked(note,studio,title,body,travel&&!turn.previous.manual?documentAppendix(studio):'');
  studio.manual=false;turn.applied=true;
}
export function applyDraft(note:KnowledgeNote,id:string) {
  return editStudio(note.id,(current,studio)=>{
    if(current.revision!==note.revision||current.projectTripPlan?.revision!==note.projectTripPlan?.revision)throw Error('原稿刚刚更新，请先核对。');
    const turn=studio.turns.find(t=>t.id===id);
    if(turn)installDraft(current,studio,turn);
  });
}
export function undoDraft(note:KnowledgeNote){
  return editStudio(note.id,(current,studio)=>{
    const turn=[...studio.turns].reverse().find(t=>t.applied);
    if(!turn?.previous||current.revision!==note.revision||current.body!==studio.generated?.body||current.title!==studio.generated?.title)
      throw Error('成稿后正文已经更改，请在原稿中核对。');
    if(documentAppendix(studio)!==documentAppendix({ ...studio,generated:turn.previous }))
      throw Error('手册已有新内容，已保留你添加的标题和卡片。');
    if(turn.mode==='plan'){
      if(current.projectTripPlan?.revision!==turn.planRevision)throw Error('日程已有手动修改，已保留最新安排。');
      const rev=current.projectTripPlan?.revision??0;
      current.projectTripPlan=turn.priorPlan&&{...turn.priorPlan,revision:rev+1};
      const restored=[...studio.turns].reverse().find(t=>t.id!==turn.id&&t.mode==='plan'&&t.applied);
      studio.activePlanId=restored?.id;
      if(restored&&turn.priorPlan?.revision===restored.planRevision)restored.planRevision=rev+1;
    }
    saveText(current,turn.previous.title,turn.previous.body);
    turn.applied=false;studio.generated=turn.previous;
    studio.manual=turn.previous.manual;
  });
}
export function setFavorite(id:string,key:string,value:boolean){
  return editStudio(id,(_,s)=>{
    if(value&&!s.favorites.includes(key))s.favorites.push(key);
    if(!value)s.favorites=s.favorites.filter(k=>k!==key);
  });
}
export const canSync=(note:KnowledgeNote)=>!!note.studio&&!note.studio.manual&&(
  note.studio.generated?note.studio.generated.body===note.body&&note.studio.generated.title===note.title:note.body===note.studio.seed);
export function setStudioPlan(note:KnowledgeNote,change:(plan:TripPlan)=>void,dates?:{start:string;days:number}){
  const version=note.projectTripPlan?.revision??0;
  return editStudio(note.id,(current,s)=>{
    if((current.projectTripPlan?.revision??0)!==version)throw Error('行程已更新，请在最新日程上修改。');
    const pick=dates||s.dates;
    const count=pick?.days??1;
    if(!Number.isInteger(count)||count<1||count>60)throw Error('请设置 1 至 60 天的日期。');
    const plan=current.projectTripPlan??{title:note.title,ideas:[],days:Array.from({length:count},()=>newTripDay()),
      schedule:{startDate:pick?.start,dayCount:count,automaticIds:[],heldIdeaIds:[]},revision:0};
    change(plan);
    if(dates){
      if(!/^\d{4}-\d\d-\d\d$/.test(dates.start)||!Number.isFinite(Date.parse(dates.start+'T12:00Z'))||new Date(dates.start+'T12:00Z').toISOString().slice(0,10)!==dates.start)throw Error('请选择有效的出发日期。');
      const changed=plan.schedule?.startDate!==dates.start;
      plan.schedule={...plan.schedule,startDate:dates.start,dayCount:count,automaticIds:[],heldIdeaIds:[]};
      if(plan.days.slice(count).some(d=>d.items.length))throw Error('缩短后会移除已有安排，请先把这些项目移至保留的日期。');
      plan.days=Array.from({length:count},(_,i)=>plan.days[i]||newTripDay());
      if(changed)for(const d of plan.days)delete d.routeCard;
      if(changed)for(const item of plan.days.flatMap(d=>d.items)){
        invalidateService(item);
      }
      s.dates=dates;
    }
    plan.revision=version+1;
    current.projectTripPlan=plan;
    if(!s.activePlanId)return;
    if(!canSync(current)){s.manual=true;return}
    saveLinked(current,s,current.title,manualBody(plan,planResult(s)));
  });
}
export function scheduleItem(note:KnowledgeNote,item:TripItem,day:number,start:string,duration:number,dates?:{start:string;days:number},explicitFare=false){
  return setStudioPlan(note,plan=>scheduleEntry(plan,item,day,start,duration,explicitFare),dates);
}

export function replaceRide(note:KnowledgeNote,id:string,day:number,dep:string,arr:string){
  return setStudioPlan(note,plan=>{
    const d=plan.days[day],item=d?.items.find(row=>row.id===id);
    const j=item?.journey;
    if(!item||!j||!note.studio)throw Error('找不到这段车程。');
    const check=checkedService(item,day,plan,planResult(note.studio));
    const selected=check?.options.find(v=>v.dep===dep&&v.arr===arr);
    if(!selected||!check)throw Error('日期或线路已变化，请重新查询。');
    if(check.selected?.dep===dep&&check.selected.arr===arr)throw Error('这班车已在行程中。');
    const warning=rideConflict(d,item,selected);
    if(warning)throw Error(warning);
    item.visitTime={start:dep,minutes:clockMinutes(arr)-clockMinutes(dep)};
    j.end=arr;j.basis='reference';j.chosenService=true;delete j.personalFare;
    const name=selected.train||selected.line||'参考班次';
    j.fare=selected.fare?'JPY '+selected.fare.toLocaleString('en-US')+' / 人 · 单程 '+(selected.seat||''):'票价待查';
    const later=check.options.find(x=>x.dep>dep);
    j.backup=later?'后续参考 '+later.dep+'–'+later.arr+(rideConflict(d,item,later)?'，后续安排需调整':''):'后续班次待查';
    j.sources=[['ride','班次原页',selected.url]];
    if(selected.tariff&&selected.tariff!==selected.url)j.sources.push(['cost','票价来源',selected.tariff]);
    if(!j.customTitle)item.title=name+' · '+j.from+' → '+j.to;
    if(!j.customDetail)item.body=[name,selected.platform&&'出发站台 '+selected.platform,selected.out&&'到达站台 '+selected.out,
      '按出行日查到的参考，临行前核对运行公告。'].filter(Boolean).join(' · ');
    if(item.map?.legs?.length===1){
      const leg=item.map.legs[0];
      leg.label=item.title;
      // Different operators can serve the same two stations via different routes.
      if(leg.railway&&selected.line&&!selected.line.includes(leg.railway.line))delete leg.railway;
    }
    delete d.routeCard;
  });
}
export function removeItem(note:KnowledgeNote,id:string){
  return setStudioPlan(note,plan=>{
    const day=plan.days.find(d=>d.items.some(t=>t.id===id));
    if(!day)throw Error('该项目已移出行程。');
    day.items=day.items.filter(t=>t.id!==id);
    delete day.routeCard;
  });
}

// A provider may return a photo page or a hotlink that is not an image.
// As in the project photo picker, keep only decoded, full-size display links.
// Binary data, signed URLs and temporary map references never enter the note.
export async function verifyStudioPictures(result:StudioResult,stopped:()=>boolean,probe=decodePhoto) {
  const jobs=result.shape.profiles.flatMap(profile=>{
    const urls=new Set(profile.photos.map(p=>p.url));
    const tasks=(profile.candidates??[]).filter(c=>{
      if(!publicImageLink(c.url)||!publicImageLink(c.page)||urls.has(c.url))return false;
      urls.add(c.url);return true;
    }).map(c=>({profile,c}));
    delete profile.candidates;
    return tasks;
  });
  const flags=await probeStudioLinks(jobs.map(({c})=>[c.url,c.page]),stopped,probe);
  if(!stopped())jobs.forEach(({profile,c},i)=>{
    if(flags[i]&&profile.photos.length<8)profile.photos.push(c);
  });
}
export async function probeStudioLinks(links:[string,string][],stopped:()=>boolean,probe=decodePhoto) {
  const flags=Array<boolean|null>(links.length).fill(null);
  const end=Date.now()+25000;
  let index=0;
  async function next(){
    while(index<links.length&&!stopped()&&Date.now()<end){
      const i=index++;
      const [src,page]=links[i];
      const url=publicImageLink(src);
      if(!url||!publicImageLink(page)||src===page){flags[i]=false;continue}
      try{flags[i]=await probe(url)}catch{flags[i]=false}
    }
  }
  await Promise.all(Array.from({length:Math.min(links.length,8)},next));
  return flags;
}
function decodePhoto(url:string):Promise<boolean> {
  return new Promise(resolve=>{
    const image=new Image();
    const timer=setTimeout(()=>finish(false),7800);
    function finish(ok:boolean){
      clearTimeout(timer);image.onerror=null;image.onload=null;
      if(!ok)image.removeAttribute('src');
      resolve(ok);
    }
    image.referrerPolicy='no-referrer';
    image.onload=()=>finish(image.naturalWidth>=200&&image.naturalHeight>=120);
    image.onerror=()=>finish(false);
    image.src=url;
  });
}

// Requests live outside React so switching tabs, opening another note and Activity
// remounts can never submit a second run or deliver to the selected note by mistake.
export async function submitStudio(note:KnowledgeNote,mode:StudioMode,question:string,pictures?:string[],work?:WorkInput){
  const id=note.id,requestId=crypto.randomUUID(),host=desktopHost();
  const user=question.trim();
  if(!user||user.length>6000)throw Error('请输入 1 至 6000 字。');
  if(running.has(id))throw Error('这篇笔记还有一条回复正在生成。');
  announce(id,{id:requestId,progress:{stage:'searching'}});
  const initial:StudioTurn={id:requestId,mode,question:user,at:now(),imageCount:pictures?.length,work:work?.selection};
  const stopped=()=>!!running.get(id)?.cancelled;
  let active=false;
  const off=host&&watchNoteProgress(host,requestId,e=>{
    const job=running.get(id);
    if(job?.id===requestId&&e.noteId===id&&e.studio)announce(id,{...job,progress:{...job.progress,...e.studio}});
  });
  try{
    const saved=await editStudio(id,(current,s)=>{
      if(current.revision!==note.revision)throw Error('正文已更新，请从最新版本继续。');
      if(work&&(!s.work||JSON.stringify(s.work.owner)!==JSON.stringify(work.scope)||JSON.stringify(s.work.refs.map(r=>r.key))!==JSON.stringify(work.selection.refs)))throw Error('项目或参考资料已经改变，请核对后重新发送。');
      if(!work&&(['consult','explore','plan','pictures'].includes(mode)||travelIntent(user)))s.kind='travel';
      s.turns.push({...initial});
    });
    active=true;
    if(!host?.composeStudio)throw Error('请在新版 QuanDeck 桌面端连接 Agent 后重试。');
    if(stopped())throw Error('已停止');
    const result:StudioResult=await host.composeStudio({mode,question:user,noteId:id,revision:saved.revision,
      requestId,context:work?.context??studioContext(saved),pictures,work:work&&{action:work.selection.action}},links=>probeStudioLinks(links,stopped));
    if(stopped())throw Error('已停止');
    if(result.noteId!==id||result.revision!==saved.revision||result.requestId!==requestId||result.mode!==mode||
      !result.sourceIds.includes(id+'@'+saved.revision))throw Error('回复没有匹配到这篇笔记，请重试。');
    await verifyStudioPictures(result,stopped);
    await editStudio(id,(current,s)=>{
      const turn=s.turns.find(t=>t.id===requestId);
      if(!turn||turn.result||stopped())throw Error('本次整理已停止。');
      turn.result=result;
      if(work&&turn.work&&s.work){
        if(result.work){
          const offer=makeOffer(work,result.work,turn.id);
          if(offer){turn.work.offer=offer;s.work.pending=turn.id;}
          delete turn.work.base;
          result.work.blocks=[];
        }
        return;
      }
      if(current.revision===saved.revision&&current.projectTripPlan?.revision===saved.projectTripPlan?.revision&&
        canSync(current)&&(mode==='plan'||mode==='write'&&!documentAppendix(s))&&(!current.projectTripPlan||
          !s.activePlanId&&!current.projectTripPlan.days.some(d=>d.items.length)||
          s.turns.find(t=>t.id===s.activePlanId)?.planRevision===current.projectTripPlan.revision))installDraft(current,s,turn);
    });
  }catch(ex){
    if(!active)throw ex;
    const cancelled=stopped();
    const message=ex instanceof Error?ex.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,''):'未收到回复。';
    await editStudio(id,(_,s)=>{
      const t=s.turns.find(v=>v.id===requestId);
      if(t&&!t.result){t.error=cancelled?'已停止，原话已保留。':message.slice(0,320);t.stopped=cancelled}
    });
  }finally{off?.();announce(id)}
}
