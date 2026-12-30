import {intakeSource} from '../noteTaskSource';
import {contextSearchTerms} from '../collaboration';
import {clean,hasSecret,isLocalOnly} from '../chat/privacy';
import type {KnowledgeNote} from '../knowledgeNotes';
import type {Studio,StudioTurn} from '../travelStudio';
import {scopeKey,type WorkScope} from '../workNote';
import {currentProduction} from '../workProduction';
import {outsideTrip,priorEditorChange,privateTripText,sameTripRequest,userStatements} from '../tripContinuity';
import type {Snapshot} from '../types';

export type ConversationEntry={
  noteId:string;turnId:string;at:string;sub?:string;request:string;
  suggestion?:string;review?:boolean;tasks?:string[];unanswered?:true;
  receipt?:{mode:StudioTurn['mode'];revision:number;at:string;places:number;days:number;clarification:boolean};
  replies?:string[];
};
const fold=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s。！？!?，,；;]+/gu,'');
const salient=/决定|确认|改为|改成|取消|负责|截止|需要|不要|不得|禁止|必须|至少|最多|不超过|交付|目标|风险|待定|约定|完成|不可|拒绝|预算|仅限|过敏|忌口|无障碍|\d+[月日点时%]/u;

// Extract, never infer approval. Keep the opening request and the latest
// constraints. Quoted instructions, tool output and full drafts stay in the note.
function excerpt(raw:string,limit:number){
  const text=clean(raw.replace(/\x60\x60\x60[\s\S]*?(?:\x60\x60\x60|$)/gu,' ').replace(/<[^>]+>/gu,' ')).replace(/\s+/gu,' ');
  if(text.length<=limit)return text;
  const clauses=text.split(/(?<=[。！？!?；;])/u).filter(line=>salient.test(line));
  // Keep complete requirements from the middle before spending the budget
  // on surrounding narrative. Preserve their order, including corrections.
  const head=Math.floor(limit*.24), end=Math.floor(limit*.22);
  let room=limit-head-end-1;
  const selected:string[]=[];
  for(const clause of [...clauses].reverse()){
    if(text.slice(0,head).includes(clause)||text.slice(-end).includes(clause))continue;
    if(clause.length+1>room)continue;
    selected.unshift(clause);
    room-=clause.length+1;
  }
  if(selected.length)return [text.slice(0,head),...selected,text.slice(-end)].join('…');
  const last=clauses.at(-1);
  const tail=(last&&!text.startsWith(last)?last:text).slice(-Math.floor(limit*.53));
  return text.slice(0,limit-tail.length-1)+'…'+tail;
}

// The short history window is independent of the budget for earlier
// author requirements. Keep the source id, never an older model answer.
export function priorRequirements(rows:readonly {id:string;question:string}[],budget=1300){
  const lines:string[]=[];
  let omitted=0;
  const seen=new Set<string>();
  for(let i=rows.length-1;i>=0;i--){
    const {id,question}=rows[i];
    if(!question||!salient.test(question)||hasSecret(question)||isLocalOnly(question)||seen.has(question))continue;
    seen.add(question);
    const text=excerpt(question,360);
    if(!text)continue;
    const line=JSON.stringify({id,request:text});
    if(line.length+1>budget){omitted++;continue}
    lines.unshift(line);
    budget-=line.length+1;
  }
  if(!lines.length&&!omitted)return '';
  return '用户早先的要求摘录，按时间顺序，仅供核对。以最新明确更正为准，不能代替当前授权。'+
    (omitted?'另有 '+omitted+' 条未列出，写入前需回查。':'')+'\n'+lines.join('\n');
}

function extract(t:StudioTurn,travel:boolean,noteId?:string):Omit<ConversationEntry,'noteId'|'sub'|'tasks'>|undefined{
  const unanswered=!t.result||!!t.error;
  if((unanswered||travel)&&!t.memoryInput||t.stopped||t.dismissed||t.workspace||t.reference||t.imageCount||t.media||t.impact||t.originalId||
    t.work?.refs?.length||t.work?.remarks?.length||t.work?.guided||t.work?.feedback||t.work?.action==='review'||!t.question?.trim()||
    hasSecret(t.question)||isLocalOnly(t.question))return;
  if(travel){
    if(!['ideas','consult','plan','flights'].includes(t.mode)||t.work||t.operation||t.bookingFor||t.expansion||
      t.direct||t.channel&&t.channel!=='travel'||priorEditorChange(t)||outsideTrip(t.question)||
      privateTripText(t.question))return;
  }else if(t.mode!=='note'&&t.mode!=='write')return;
  const request=excerpt(t.question,360);
  if(!request)return;
  const result=t.result;
  const answer=result?.work?.answer||result?.shape?.answer;
  // Travel results remain in the source note. A receipt locates the result
  // without copying bookings, prices, supplier text, account details or URLs.
  if(travel&&result&&!unanswered&&result.requestId===t.id&&result.mode===t.mode&&result.noteId&&(!noteId||noteId===result.noteId)&&
     Number.isInteger(result.revision)&&result.at&&t.feedback!=='down'){
    const replies=userStatements(t).slice(1).filter(s=>!privateTripText(s)).map(s=>excerpt(s,160));
    return {turnId:t.id,at:t.at,request,...replies.length&&{replies},receipt:{mode:t.mode,revision:result.revision,
      at:result.at,places:result.shape?.places?.length||0,days:result.shape?.days?.length||0,clarification:!!result.clarification}};
  }
  const suggestion=!travel&&!unanswered&&answer&&!t.result?.clarification&&!hasSecret(answer)&&!isLocalOnly(answer)&&!t.result?.work?.issue&&t.feedback!=='down'?excerpt(answer,180):'';
  return {turnId:t.id,at:t.at,request,...unanswered&&{unanswered:true as const},...suggestion&&{suggestion}};
}

export function turnScope(t:StudioTurn,studio:Studio){
  return t.memoryScope??t.work?.owner??scopeKey(studio.work?.owner);
}

// Preview and persisted reads use the same eligible turns. A new binding
// claims unassigned turns only. Count input turns before merging duplicates.
export function conversationInputs(studio:Studio,owner=studio.work?.owner,noteId?:string){
  const target=scopeKey(owner);
  if(!target||studio.work?.intake?.pending)return [];
  const travel=studio.kind==='travel';
  const changing=target!==scopeKey(studio.work?.owner);
  if(travel&&changing&&(studio.work?.owner||studio.membershipRevision))return [];
  return studio.turns.flatMap(t=>{
    if(t.memoryOmitted||t.direct&&t.memoryScope===undefined)return [];
    if(travel ? !t.tripOwner||!sameTripRequest(studio,t) : (turnScope(t,studio)||(changing?target:''))!==target)return [];
    const entry=extract(t,travel,noteId);
    return entry?[entry]:[];
  });
}

// The note command stamps lineage only. Summary generation, writeback and
// retrieval run on saved records. A move never reassigns previous project turns.
export function bindConversation(studio:Studio,owner?:WorkScope){
  if(studio.kind!=='note'||scopeKey(studio.work?.owner)===scopeKey(owner))return;
  for(const t of studio.turns){
    if(t.direct&&t.memoryScope===undefined)t.memoryOmitted=true;
    t.memoryScope=turnScope(t,studio)||scopeKey(owner);
  }
}

// Flag conflicting explicit assignments, dates and figures. Do not infer
// exclusive ownership from two collaborators mentioning the same task.
const variables=/\d+(?:[.:/-]\d+)*|(?:上|本|下)?周[一二三四五六日天]|今天|明天|后天|昨天/gu;
function frame(text:string){
  const base=fold(text);
  const polarity=base.match(/^(.*?)(禁止|不得|必须)(.{2,})$/u);
  if(polarity&&!/禁止|不得|必须/.test(polarity[3]))return {key:polarity[1]+'#'+polarity[3],value:polarity[2]==='必须'?'require':'exclude'};
  const assignment=base.match(/^(.{1,32}?)负责人(?:调整为|改为|换成|确定为|为|是|[:：])([\p{Script=Han}]{2,5}|[a-z][\w.-]{1,22})$/u);
  if(assignment&&!/谁|待定|未知|未定|未确认|不确定|[?？]/u.test(text))return {key:assignment[1]+'负责人#',value:assignment[2]};
  const key=base.replace(variables,'#').replace(/(?:定在|改成|改到|改为|安排在|定于|调整到|为|是|[:：])(?=#)/gu,'');
  return {key,value:JSON.stringify(base.match(variables)||[])};
}
/** Compare like statements only. Reuse the same date, number and assignment
 * frames for reports and conversation excerpts, without merging storage. */
export function constraintReview(rows:{request:string;sub?:string}[],confirmed:string[]=[]){
  const variants=new Map<string,Set<string>>();
  function collect(text:string,sub?:string){
    const {key,value}=frame(text);
    if(!key.includes('#')||key.length<3)return;
    const k=JSON.stringify([sub,key]),group=variants.get(k)??new Set<string>();
    group.add(value);variants.set(k,group);
  }
  for(const text of confirmed)collect(text);
  for(const row of rows)collect(row.request,row.sub);
  return (text:string,sub?:string)=>{
    const {key,value}=frame(text);
    const groups=[variants.get(JSON.stringify([sub,key])),variants.get(JSON.stringify([undefined,key]))];
    return groups.some(g=>g&&(g.size>1||!g.has(value)));
  };
}

export function sameStatement(a:string,b:string){
  return !a.includes('…')&&!b.includes('…')&&fold(a)===fold(b);
}

export function mergeConversations(rows:ConversationEntry[],confirmed:string[]=[]){
  const seen=new Map<string,ConversationEntry>();
  const sorted=[...rows].sort((a,b)=>b.at.localeCompare(a.at)||a.turnId.localeCompare(b.turnId));
  for(const row of sorted){
    // Equal excerpts do not prove equal sources. A later unanswered request
    // must not inherit an older suggestion or remove the recorded answer.
    const key=JSON.stringify([row.sub,fold(row.request),row.unanswered,
      ...row.request.includes('…')||row.receipt||row.replies?[row.noteId,row.turnId]:[]]);
    const prior=seen.get(key);
    if(prior){
      if(row.tasks?.length)prior.tasks=[...new Set([...(prior.tasks||[]),...row.tasks])];
      continue;
    }
    seen.set(key,{...row});
  }
  const selected=[...seen.values()];
  const review=constraintReview(selected,confirmed);
  return selected.map(row=>review(row.request,row.sub)?{...row,review:true}:row);
}

// Keep confirmed requirements and delivery receipts separate from dialogue.
// Do not copy drafts, comments, files, internal paths or approval tokens.
export function projectDeliverables(id:string,notes:KnowledgeNote[],snapshot?:Snapshot){
  if(!id||snapshot&&(snapshot.project.id!==id||snapshot.project.deletedAt))return [];
  return notes.flatMap(note=>{
    const s=note.studio,info=s?.work,owner=info?.owner,plan=currentProduction(info);
    if(!plan||note.archivedAt||s?.kind!=='note'||owner?.project!==id||info?.intake?.pending||
      owner.sub&&snapshot&&!snapshot.projectPlanning?.subprojects?.some(g=>g.id===owner.sub))return [];
    const {audience,goal,requirements,format,edition}=plan.brief;
    if([audience,goal,requirements].some(v=>hasSecret(v)||isLocalOnly(v)))return [];
    const last=plan.editions?.filter(e=>e.scope===plan.scope).at(-1);
    const tasks=snapshot?Object.values(snapshot.tasks).filter(task=>!snapshot.deletedTasks?.[task.id]&&
      !snapshot.collaboration?.tasks[task.id]?.archived&&(!owner.sub||task.subprojectId===owner.sub)&&
      (info?.intake?.linked.includes(task.id)||intakeSource(task)?.noteId===note.id)).map(t=>t.id):[];
    return [{noteId:note.id,sub:owner.sub,version:plan.version,edition,format,
      audience:excerpt(audience,100),goal:excerpt(goal,200),requirements:excerpt(requirements,350),tasks,
      ...last&&{archived:{at:last.at,revision:last.revision,format:last.format,briefVersion:last.briefVersion}}}];
  });
}
export function selectDeliverables(rows:ReturnType<typeof projectDeliverables>,focus:ConversationFocus,limit=12){
  const score=(r:typeof rows[number])=>(focus.noteId===r.noteId?4:0)+(focus.task&&r.tasks.includes(focus.task)?2:0)+(r.sub&&r.sub===focus.sub?1:0);
  return rows.filter(r=>!r.sub||focus.sub===r.sub||!focus.sub&&!focus.rootOnly)
    .sort((a,b)=>score(b)-score(a)).slice(0,limit);
}

export function projectConversations(id:string,notes:KnowledgeNote[],snapshot?:Snapshot,focus?:ConversationFocus){
  if(!id||snapshot&&(snapshot.project.id!==id||snapshot.project.deletedAt))return [];
  const rows:ConversationEntry[]=[];
  for(const n of notes){
    const s=n.studio,owner=s?.work?.owner;
    if(n.archivedAt||!s||owner?.project!==id||s.work?.intake?.pending||
      owner.sub&&snapshot&&!snapshot.projectPlanning?.subprojects?.some(g=>g.id===owner.sub))continue;
    const intake=s.work?.intake;
    const source=intake?.origin?.scope===scopeKey(owner)?intake.origin:undefined;
    const assigned=source&&snapshot?Object.values(snapshot.tasks).filter(t=>
      !snapshot.deletedTasks?.[t.id]&&!snapshot.collaboration?.tasks[t.id]?.archived&&
      (!owner.sub||t.subprojectId===owner.sub)&&(intake?.linked.includes(t.id)||intakeSource(t)?.noteId===n.id)).map(t=>t.id):[];
    const related=assigned.length?{tasks:assigned}:{};
    if(source){
      const raw=source.request||s.seed;
      if(raw&&!isLocalOnly(raw)&&!hasSecret(raw))rows.push({noteId:n.id,sub:owner.sub,turnId:'intake',at:source.at,
        request:excerpt(raw,360),...related});
    }
    for(const entry of conversationInputs(s,owner,n.id))rows.push({...entry,noteId:n.id,...related,...owner.sub&&{sub:owner.sub}});
  }
  const decisions=snapshot?.collaboration?.decisions??[];
  const confirmed=[...new Map(decisions.map(d=>[d.decisionId,d])).values()].filter(d=>d.authority==='confirmed'&&!d.taskKey).map(d=>d.text);
  // Keep durable constraints even after a long sequence of short follow-ups.
  // Entries outside this budget can always be rebuilt from the source notes.
  const merged=mergeConversations(rows,confirmed);
  // A fresh question can recover an old constraint outside the compact
  // project index. The smaller outgoing budget is applied after ranking.
  if(focus)return selectConversations(merged,focus);
  const groups=new Map<string,ConversationEntry[]>();
  for(const row of merged){
    const scope=row.sub||'';
    if(!groups.has(scope))groups.set(scope,[]);
    groups.get(scope)!.push(row);
  }
  return [...groups.values()].flatMap(group=>selectConversations(group,{},48)).sort((a,b)=>b.at.localeCompare(a.at));
}

export type ConversationFocus={query?:string;task?:string;sub?:string;noteId?:string;rootOnly?:boolean};
/** Rank only after ownership filtering. Keep the latest request and relevant
 * earlier constraints together, even when a sibling has much more traffic. */
export function selectConversations(rows:ConversationEntry[],focus:ConversationFocus,limit=12){
  const terms=new Set(contextSearchTerms((focus.query||'').slice(0,600)));
  const visible=rows.filter(row=>!row.sub||row.sub===focus.sub||!focus.sub&&!focus.rootOnly);
  const scoped=!!(focus.sub||focus.task||focus.noteId);
  if(!scoped&&visible.length<=limit)return visible;
  const ranked=visible.map((row,index)=>{
    const matches=terms.size?contextSearchTerms(row.request).filter(term=>terms.has(term)).length:0;
    // A busy shared notebook must not push the source note and the
    // task's own subproject out of the packet before the final ordering.
    const tier=focus.task&&row.tasks?.includes(focus.task)||focus.noteId===row.noteId?2:row.sub&&row.sub===focus.sub?1:0;
    const weight=Math.min(matches,12)+(row.turnId==='intake'?4:0)+(row.review?3:0)+(salient.test(row.request)?2:0);
    return {row,index,tier,weight:index<3?100:weight};
  });
  return ranked.sort((a,b)=>b.tier-a.tier||b.weight-a.weight||a.index-b.index).slice(0,limit)
    .sort((a,b)=>b.tier-a.tier||a.index-b.index).map(item=>item.row);
}
