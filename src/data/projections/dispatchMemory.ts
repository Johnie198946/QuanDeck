import { taskKey, type CollaborationContext } from '../collaboration';
import { workStateNames, writingExcerpt } from '../projectMemoryFacts';
import { hashText } from '../contentHash';
import type { projectDispatchRecords } from '../projectRelayMemory';
import { isTaskExecution } from '../sessionHistory';
import { isDefaultAcceptanceCriterion, type TaskBriefFields } from '../taskBriefFields';
import type { Session, Snapshot } from '../types';
import { requirementText } from './taskRequirements';

type Packet=ReturnType<typeof projectDispatchRecords>;
type Pin=NonNullable<CollaborationContext['projectInputPin']>;
type Group={label:string;items:string[];count:number};
export type DispatchMemory={version?:2;sub?:string;subCount:number;cardCount:number;groups:Group[]};

/** Extend the new run's receipt from the same public rounds used by the bridge.
 * The index's latest reply is usually one of those rounds. List it only once. */
export function recordHandoffReplies(memory:DispatchMemory,history:{执行者:string;公开回复:{内容:string}[]}[]) {
  const replies=history.flatMap(row=>row.公开回复.flatMap(r=>{
    const text=requirementText(r.内容);
    if(!text)return [];
    return [{text,agent:requirementText(row.执行者)}];
  }));
  if(!replies.length)return;
  memory.groups=memory.groups.filter(g=>g.label!=='公开回复'||
    !replies.some(r=>r.text.startsWith(g.items[0].replace(/…$/u,''))));
  memory.groups.push({label:'接手前的公开回复',count:replies.length,items:replies.slice(0,32).map(({text,agent})=>
    [agent,text.length>160?text.slice(0,159).replace(/[\uD800-\uDBFF]$/u,'')+'…':text].filter(Boolean).join(' · '))});
}

/** Summarize only the outbound records. These rows are never execution inputs.
 * No file paths, tool activity, private chat history or unfiltered prompt. */
export function dispatchMemory({ledger,blackboard}:Packet,inline?:TaskBriefFields):DispatchMemory|undefined {
  const focus=blackboard.focus;
  const task=focus&&ledger.tasks.find(t=>t.key===focus.key);
  if(!task || !('specId' in task) || task.scope!=='task')return;
  const sub=task.subproject;
  const groups:Group[]=[];
  const add=(label:string,values:(string|undefined)[],max=160)=>{
    const rows=values.map(requirementText).filter(Boolean);
    if(rows.length)groups.push({label,count:rows.length,items:rows.slice(0,32).map(text=>
      text.length<=max?text:text.slice(0,max-1).replace(/[\uD800-\uDBFF]$/u,'')+'…')});
  };
  // Old packets have the title/state index but no history excerpts.
  // Resolve only the material actually carried by this dispatch.
  const accepted=new Map(ledger.artifacts?.filter(a=>a.authority==='accepted').map(a=>[a.key,a]));
  const handoffs=new Map(ledger.handoffs?.map(h=>[h.artifactId,h.content.summary]));
  const prior=ledger.tasks.flatMap(row=>{
    if(row.key===task.taskId||row.key===task.key||row.state==='archived'||row.state==='cancelled')return [];
    const manual='manuallyCompleted' in row&&row.manuallyCompleted;
    if(!manual&&(!('taskId' in row)||row.taskId!==row.key||row.subproject&&row.subproject.id!==sub?.id))return [];
    const title=writingExcerpt(row.title,96);
    if(!title)return [];
    const history='history' in row?row.history:undefined;
    const progress=history?.progress??('progress' in row?row.progress?.[0]:undefined);
    const reply=history?.reply??('publicReply' in row?row.publicReply:undefined);
    const result=accepted.get(row.key);
    const summary=result&&writingExcerpt(handoffs.get(result.id)||result.summary,200);
    const update=progress&&writingExcerpt(progress.text,200);
    const answer=writingExcerpt(reply?.excerpt,240,'details');
    const text=[
      title+' · '+(manual?'已手动完成':workStateNames[row.state]||row.state),
      summary&&'成果摘要　'+summary,
      update&&update!==answer&&'进展　'+update,
      answer&&(reply?.confirmed?'已确认回复　':'待确认回复　')+answer,
    ].filter(Boolean).join('\n');
    const at=Math.max(...[progress?.at,reply?.at,result?.at].map(v=>Date.parse(v||'')||0));
    return [{text,at}];
  });
  add('项目历史任务',prior.sort((a,b)=>b.at-a.at).map(row=>row.text),800);
  add('已确认经验',ledger.lessons?.map(row=>[row.situation,row.action,row.outcome,row.limitation]
    .map(text=>writingExcerpt(text,120)).filter(Boolean).join(' · '))??[],500);
  const cards=task.criterionNotes??[];
  add('验收说明',cards.map(c=>[c.title||c.original,c.summary,c.detail,c.tags?.join(' · ')].filter(Boolean).join('\n')),4200);
  add('验收标准',[...new Set([...(inline?.criteria??[]),...task.authoredCriteria??task.criteria??[]])]
    .filter(c=>!isDefaultAcceptanceCriterion(c)&&!cards.some(card=>card.original===c)));
  add('验收方案',[inline?.plan??task.approach]);
  add('预期成果',[inline?.deliverable??task.delivery]);
  add('任务背景',[inline?.background??task.background]);
  const {notebook}=ledger;
  const notes=[
    ...(notebook.conversations??[]).map(r=>({...r,text:[
      (r.unanswered?'未答 · ':r.review?'待核对 · ':'')+r.request,
      ...r.replies?.map(text=>'补充　'+text)??[],
      r.suggestion&&'当时的建议　'+r.suggestion,
    ].filter(Boolean).join('\n')})),
    ...(notebook.deliverables??[]).map(r=>({...r,text:[r.goal,r.requirements,r.format].filter(Boolean).join(' · ')})),
  ];
  const linked=(row:typeof notes[number])=>row.tasks?.includes(task.taskId)||task.inputs?.some(i=>i.sourceNoteId===row.noteId);
  const same=(row:typeof notes[number])=>!!sub&&row.sub===sub.id;
  add('关联笔记',notes.filter(linked).map(row=>row.text),600);
  add('子项目资料',notes.filter(r=>same(r)&&!linked(r)).map(row=>row.text),600);
  add('项目公共资料',notes.filter(r=>!r.sub&&!linked(r)).map(row=>row.text),600);
  add('项目目标',[ledger.project.goal]);
  add('生效规范',[ledger.projectSpec?.title]);
  add('已确认决定',blackboard.confirmedDecisions?.map(row=>row.text)??[]);
  add('进展记录',task.progress?.map(row=>row.text)??[]);
  add('公开回复',[task.publicReply?.excerpt]);
  add('项目讨论',notebook.chat?.map(row=>{
    const answer=writingExcerpt(row.answer,200);
    return [row.question,answer&&'当时的答复　'+answer].filter(Boolean).join('\n');
  })??[],400);
  add('笔记摘录',notebook.quotes?.map(row=>row.title||row.text)??[]);
  add('批注',ledger.annotations?.map(row=>row.text)??[]);
  add('已验收成果',ledger.artifacts?.filter(a=>a.authority==='accepted').map(row=>row.title)??[]);
  add('附件索引',ledger.files?.filter(f=>f.evidence==='registered-attachment').map(row=>row.name)??[]);
  return {version:2,sub:requirementText(sub?.name)||undefined,subCount:notes.filter(same).length,cardCount:cards.length,groups};
}

// Older sessions have the immutable index hash but no display summary.
// Ignore lookalike text in user content. Never reconstruct it from today's notebook.
function historicalMemory(prompt:string,pin:Pin) {
  if(!prompt||!pin.indexHash)return;
  const lines=prompt.split('\n');
  for(let i=0;i+3<lines.length;i++){
    if(!lines[i].startsWith('项目台账（')||!lines[i+2].startsWith('协作黑板（')||
      hashText(lines.slice(i,i+4).join('\n'))!==pin.indexHash)continue;
    try {
      const ledger=JSON.parse(lines[i+1]),blackboard=JSON.parse(lines[i+3]);
      if(ledger.project?.id===pin.projectId&&blackboard.focus?.key===pin.taskKey)return dispatchMemory({ledger,blackboard});
    } catch {return;}
  }
}

// Preserve the inline brief and handoff groups of an earlier receipt. Update
// the display only if the original four lines still match the immutable pin.
function originalMemory(prompt:string,pin:Pin){
  const saved=pin.memoryReceipt;
  if(saved?.version===2)return saved;
  const verified=historicalMemory(prompt,pin);
  if(!verified||!saved)return saved??verified;
  const labels=['项目历史任务','已确认经验','关联笔记','子项目资料','项目公共资料','项目讨论'];
  const additions=verified.groups.filter(group=>labels.includes(group.label));
  return {...saved,groups:[...additions,...saved.groups.filter(group=>!additions.some(a=>a.label===group.label))]};
}

/** A locally prepared prompt, rejected dispatch or failed retry is not proof of sending. */
export function sentTaskMemory(snapshot:Snapshot,taskId:string,itemId:string|undefined,session?:Session) {
  const rt=session?.runtime;
  if(!session||!rt?.runId||session.origin!=='dispatch'||session.dispatchPhase!=='acknowledged'||
    !isTaskExecution(snapshot,session,taskId,itemId)||!snapshot.tasks[taskId]?.sessionIds.includes(session.id))return;
  const key=taskKey(taskId,itemId);
  const binding=rt.collaboration;
  const pack=binding&&snapshot.collaboration?.contextPackages.find(p=>p.id===binding.contextPackageId&&
    p.key===key&&p.runId===binding.runId);
  const pin=rt.projectInputPin??pack?.projectInputPin;
  const owned=(p?:Pin)=>!!p?.indexHash&&p.projectId===snapshot.project.id&&p.taskKey===key;
  if(!pin||!owned(pin))return;
  const original=originalMemory(rt.context?.prompt,pin);
  const latest=Object.values(rt.controlDeliveries??{}).filter(d=>d.status==='sent'&&owned(d.projectInputPin))
    .sort((a,b)=>Date.parse(b.sentAt||b.at)-Date.parse(a.sentAt||a.at))[0];
  return {handoff:!!rt.predecessorSessionId,original,at:rt.acceptedAt||session.startedAt||rt.context?.capturedAt,
    latest:latest&&{at:latest.sentAt||latest.at,receipt:latest.projectInputPin?.memoryReceipt}};
}
