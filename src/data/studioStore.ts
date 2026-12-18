import {publicImageLink} from './outcomePictures';
import {desktopHost} from '../integration/desktop';
import {watchNoteProgress} from '../integration/assistantQuestions';
import {mutateKnowledge} from './knowledgeStore';
import {updateNote,type KnowledgeNote} from './knowledgeNotes';
import {newTripDay,type TripPlan,type TripItem} from './tripPlan';
import {scheduleEntry} from './studioSchedule';
import {manualBody,studioContext,planFromResult,planResult,travelIntent,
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
export async function createStudio(blank:KnowledgeNote,text:string,travel:boolean,record=false,format?:Studio['format']){
  const seed=text.trim();
  if(!seed||seed.length>6000)throw Error('请输入 1 至 6000 字。');
  const note:KnowledgeNote={...blank,body:seed,title:seed.split('\n')[0].slice(0,36),...(!record&&{studio:{...newStudio(seed,travel),format}})};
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
    current.studio??={...newStudio(current.body||current.title,travel),manual:true,fromExisting:true};
  },note.id);
}
function saveText(note:KnowledgeNote,title:string,body:string){
  Object.assign(note,updateNote(note,{title,body},now()));
}
export function writeStudioText(note:KnowledgeNote,title:string,body:string){
  return editStudio(note.id,(current,studio)=>{
    if(current.revision!==note.revision)throw Error('另一处刚修改了正文。已保留你的编辑，请核对当前版本。');
    saveText(current,title,body);
    studio.manual=true;
  });
}
function installDraft(note:KnowledgeNote,studio:Studio,turn:StudioTurn){
  const result=turn.result;
  if(!result)return;
  const s=result.shape;
  const travel=turn.mode==='plan';
  if(travel?(!s.days.length||s.days.some(d=>!d.events.length)||result.review?.left.some(q=>q.level>=40)):!s.document)return;
  if(turn.applied)throw Error('该版本已经用过，请从当前稿继续修改。');
  turn.previous={title:note.title,body:note.body,manual:studio.manual||!canSync(note)};
  if(travel){
    turn.priorPlan=note.projectTripPlan;
    note.projectTripPlan=planFromResult(result,note.projectTripPlan,studio);
    turn.planRevision=note.projectTripPlan.revision;
    studio.activePlanId=turn.id;
    studio.dates=undefined;
  }
  const body=travel?manualBody(note.projectTripPlan!,result):s.document;
  const title=s.title||note.title;
  saveText(note,title,body);
  studio.generated={title,body};studio.manual=false;turn.applied=true;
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
        if(item.journey){item.journey.basis='plan';delete item.journey.original}
      }
      s.dates=dates;
    }
    plan.revision=version+1;
    current.projectTripPlan=plan;
    if(!s.activePlanId)return;
    if(!canSync(current)){s.manual=true;return}
    const body=manualBody(plan,planResult(s));
    saveText(current,current.title,body);
    s.generated={title:current.title,body};
  });
}
export function scheduleItem(note:KnowledgeNote,item:TripItem,day:number,start:string,duration:number,dates?:{start:string;days:number}){
  return setStudioPlan(note,plan=>scheduleEntry(plan,item,day,start,duration),dates);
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
export async function submitStudio(note:KnowledgeNote,mode:StudioMode,question:string,pictures?:string[]){
  const id=note.id,requestId=crypto.randomUUID(),host=desktopHost();
  const user=question.trim();
  if(!user||user.length>6000)throw Error('请输入 1 至 6000 字。');
  if(running.has(id))throw Error('这篇笔记还有一条回复正在生成。');
  announce(id,{id:requestId,progress:{stage:'searching'}});
  const initial:StudioTurn={id:requestId,mode,question:user,at:now(),imageCount:pictures?.length};
  const stopped=()=>!!running.get(id)?.cancelled;
  let active=false;
  const off=host&&watchNoteProgress(host,requestId,e=>{
    const job=running.get(id);
    if(job?.id===requestId&&e.noteId===id&&e.studio)announce(id,{...job,progress:{...job.progress,...e.studio}});
  });
  try{
    const saved=await editStudio(id,(current,s)=>{
      if(current.revision!==note.revision)throw Error('正文已更新，请从最新版本继续。');
      if(['consult','explore','plan','pictures'].includes(mode)||travelIntent(user))s.kind='travel';
      s.turns.push({...initial});
    });
    active=true;
    if(!host?.composeStudio)throw Error('请在新版 QuanDeck 桌面端连接 Agent 后重试。');
    if(stopped())throw Error('已停止');
    const result:StudioResult=await host.composeStudio({mode,question:user,noteId:id,revision:saved.revision,
      requestId,context:studioContext(saved),pictures},links=>probeStudioLinks(links,stopped));
    if(stopped())throw Error('已停止');
    if(result.noteId!==id||result.revision!==saved.revision||result.requestId!==requestId||result.mode!==mode||
      !result.sourceIds.includes(id+'@'+saved.revision))throw Error('回复没有匹配到这篇笔记，请重试。');
    await verifyStudioPictures(result,stopped);
    await editStudio(id,(current,s)=>{
      const turn=s.turns.find(t=>t.id===requestId);
      if(!turn||turn.result||stopped())throw Error('本次整理已停止。');
      turn.result=result;
      if(current.revision===saved.revision&&current.projectTripPlan?.revision===saved.projectTripPlan?.revision&&
        canSync(current)&&(mode==='write'||mode==='plan'&&(!current.projectTripPlan?.days.some(d=>d.items.length)||
          s.turns.find(t=>t.id===s.activePlanId)?.planRevision===current.projectTripPlan?.revision)))installDraft(current,s,turn);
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
