import {inputStamp,taskInputs} from './ledgerInputs';
import {workingFields} from './ledgerFields';
import {projectEdition} from './projectOrigins';
import {currentProjectSpec} from './specLineage';
import {deriveTaskHandoffs} from './taskHandoff';
import {fieldNames} from './ledgerFieldNames';
import {hashText} from './contentHash';
import {relayReplyRound,replyIncludesNoteInput} from './relayReply';
import type {Snapshot} from './types';
import type {CollaborationTask,CollaborationContext,CollaborationReview} from './collaboration';
import {memoryExcerpt} from './projectMemoryFacts';

export type VerifiedUse={
  id:string;projectId:string;key:string;revision:number;author:string;at:string;
  outputId:string;hash:string; inputs:{id:string;hash:string}[];reason:string;locator?:string;sources?:string[];
};
export type MappedOutput={
  key:string; id:string; hash:string; kind:'artifact'|'reply'|'output'; at:string; label:string;
  runId?:string; sessionId?:string; roundId?:string; artifactId?:string; submissionId?:string;
  specRevision?:number; sent:string[]; changedInputs?:string[]; pin?:CollaborationContext['projectInputPin'];
  fileIds:string[]; confirmed?:boolean; criteria?:CollaborationReview['criteria'];
  deliveryChecks?:CollaborationReview['deliveryChecks']; reviewId?:string; upstreamIds?:string[];
};

type Source = {type:'project'|'requirement'|'file'|'field'|'metric'|'criterion'|'handoff'|'rule'|'annotation'|'spec'|'goal';id:string;label:string;version?:number;value?:string;inputId?:string;scope?:string};
/** References are issued by the recorded context. The renderer may select
 * individual pins, never supply a new source or infer use from proximity. */
function sourceCheck(s:Snapshot){
  const c=s.collaboration!;
  const fields=new Set(workingFields(s).filter(f=>!f.stale&&!f.replacedBy).map(f=>f.id));
  const decisions=new Map(c.decisions.map(r=>[r.decisionId,r]));
  const rules=new Set([...decisions.values()].filter(d=>d.authority==='confirmed').map(d=>d.decisionId+'@'+d.revision));
  const newest=new Map((c.taskAnnotations??[]).map(a=>[JSON.stringify([a.key,a.author]),a.id]));
  const notes=new Set(newest.values());
  const spec=currentProjectSpec(s);
  const handoffs=new Set(deriveTaskHandoffs(s).filter(r=>r.current&&!r.stale&&c.tasks[r.record.key]?.acceptedArtifactId===r.record.artifactId).map(r=>r.record.id));
  return (row:Source,key:string)=>{
    switch(row.type){
      case 'field':case 'metric':return fields.has(row.id.slice(0,row.id.lastIndexOf('#')));
      case 'rule':return rules.has(row.id);
      case 'annotation':return notes.has(row.id);
      case 'requirement':case 'criterion':return row.version===c.tasks[key]?.specRevision;
      case 'spec':return spec!==undefined && row.id===spec.id+'@'+spec.version;
      case 'project':return row.version===projectEdition(s.project);
      case 'goal':return row.version===(s.project.goalRevision??0);
      case 'handoff':return handoffs.has(row.id);
      default:return true;
    }
  };
}
function boundSources(s:Snapshot,output:MappedOutput,current:ReturnType<typeof sourceCheck>){
  const c=s.collaboration!,sources:Source[]=[];
  const pin=output.pin;
  if(output.specRevision){
    const spec=c.specs.find(item=>item.key===output.key && item.revision===output.specRevision);
    if(spec){
      sources.push({type:'requirement',id:spec.id,label:'任务要求',version:spec.revision});
      spec.criteria.forEach((text,i)=>sources.push({type:'criterion',id:spec.id+'#'+i,
        label:'验收项 '+(i+1),version:spec.revision,value:memoryExcerpt(text,90)}));
    }
  }
  if(pin && pin.projectId===s.project.id && pin.taskKey===output.key){
    if(pin.revision!=null)sources.push({type:'project',id:String(pin.revision),label:'项目资料',version:pin.revision});
    if(pin.specId&&pin.specVersion!=null)sources.push({type:'spec',id:pin.specId+'@'+pin.specVersion,label:'正式规范',version:pin.specVersion});
    if(pin.hasGoal)sources.push({type:'goal',id:String(pin.goalRevision),label:'项目目标',version:pin.goalRevision});
    for(const {id,revision} of pin.rules)sources.push({type:'rule',id:id+'@'+revision,label:'项目条件',version:revision});
    for(const id of pin.fieldIds){
      const info=c.ledgerFields?.find(row=>row.id===id && row.projectId===s.project.id);
      if(!info)continue;
      const prefix=info.inputId?'补充':info.key?'任务':'项目';
      const version=info.revision;
      for(const [key,value] of Object.entries(info.values))sources.push({type:'field',id:id+'#'+key,
        scope:info.key,inputId:info.inputId,label:prefix+' · '+(fieldNames.get(key)??key),version,value:memoryExcerpt(value,90)});
      info.metrics.forEach((m,i)=>sources.push({type:'metric',id:id+'#'+i,scope:info.key,inputId:info.inputId,label:prefix+'指标 · '+m.name,
        version,value:'目标 '+m.target+m.unit+(m.actual?' · 实测 '+m.actual+m.unit:'')}));

    }
    for(const id of pin.annotationIds??[]){
      const row=c.taskAnnotations?.find(r=>r.id===id);
      if(row)sources.push({type:'annotation',id,label:'台账批注',version:row.revision});
    }
    for(const id of pin.fileIds)sources.push({type:'file',id,label:'材料索引'});
    for(const ref of pin.handoffs??[]){
      const a=c.artifacts.find(a=>a.id===ref.artifactId&&a.hash===ref.hash);
      if(a)sources.push({type:'handoff',id:ref.id,label:'上游交接 · '+a.title,version:a.version});
    }
  }
  return sources.map(row=>({...row,current:current(row,output.key),ref:row.type+':'+row.id}));
}

/** Scope public text to the exact execution. The drawer and the ledger use
 * the same identities. Reading a running task need not hash all of its files
 * or rebuild the project's provenance graph for every progress update. */
export function* taskExecutionTurns(s:Snapshot,only?:string) {
  const c=s.collaboration;
  const confirmations=new Set((c?.events??[]).filter(e=>e.type==='relay_reply_confirmed').map(e=>JSON.stringify([e.taskKey,e.detail])));
  for(const session of Object.values(s.sessions)){
    if(!session.taskId||session.linkedAsHistory)continue;
    for(const turn of [session,...session.previousTurns??[]]){
      const rt=turn.runtime;
      if(!rt?.runId||rt.purpose!=='execution'||rt.projectId!==s.project.id||session.taskId!==rt.taskId||
          turn.dispatchPhase!=='acknowledged')continue;
      const key=rt.workItemId?rt.taskId+'::'+rt.workItemId:rt.taskId;
      if(only && key!==only)continue;
      if(!rt.workItemId && !s.tasks[rt.taskId]?.sessionIds.includes(session.id))continue;
      if(rt.workItemId){
        const tree=s.orchestrations?.[rt.taskId];
        if(!tree?.items[rt.workItemId]?.attemptIds.some(id=>tree.attempts[id]?.workItemId===rt.workItemId &&
          tree.attempts[id]?.sessionId===session.id))continue;
      }
      const binding=rt.collaboration?.runId;
      const run=binding?c?.runs[binding]:undefined;
      if(run && (run.key!==key || run.sessionId && run.sessionId!==session.id))continue;
      const runId=rt.runId;
      const replies=[];
      const final=turn===session?relayReplyRound(session)?.id:!rt.request&&!rt.controlPending&&!Object.keys(rt.requests??{}).length&&rt.finalReplyId;
      if(rt.relay)for(const round of session.rounds){
        const identity=JSON.stringify([session.id,rt.runId,round.id]);
        const confirmed=confirmations.has(JSON.stringify([key,identity]))||rt.confirmedReplyId===round.id;
        if(!round.reply.trim()||!confirmed && round.id!==final && !rt.publicReplyIds?.includes(round.id))continue;
        const id='reply:'+identity;
        replies.push({id,round,confirmed});
      }
      yield {session,rt,runId,key,binding,run,replies};
    }
  }
}

function collectOutputs(s:Snapshot,only?:string){
  const c=s.collaboration,records=new Map<string,MappedOutput>();
  if(!c)return [];
  const packages=new Map(c.contextPackages.map(row=>[row.id,row]));
  function pin(key:string,runId?:string){
    const run=runId?c?.runs[runId]:undefined;
    const pack=run?.contextPackageId?packages.get(run.contextPackageId):undefined;
    if(run?.key===key && pack?.key===key && (!pack.runId || pack.runId===runId) &&
      pack.projectInputPin?.projectId===s.project.id && (!pack.projectInputPin.taskKey||pack.projectInputPin.taskKey===key))
      return pack.projectInputPin;
  }
  const sentByRun=new Map<string,((at:string)=>string[])>();
  const contextByRun=new Map<string,(at:string)=>CollaborationContext['projectInputPin']>();
  for(const {key,rt,runId,session,binding,run,replies} of taskExecutionTurns(s,only)){
    if(!c.tasks[key])continue;
    const own=(ref:CollaborationContext['projectInputPin'])=>ref?.projectId===s.project.id&&ref.taskKey===key?ref:undefined;
    const original=own(rt.projectInputPin)??pin(key,binding);
    const deliveries=Object.values(rt.controlDeliveries??{}).filter(r=>r.status==='sent'&&own(r.projectInputPin))
      .sort((a,b)=>Date.parse(b.sentAt??b.at)-Date.parse(a.sentAt??a.at));
    // A failed or later follow-up cannot change the provenance of an earlier reply.
    const asOf=(at:string)=>deliveries.find(r=>Date.parse(r.sentAt??r.at)<=Date.parse(at))?.projectInputPin??original;
    contextByRun.set(JSON.stringify([key,runId]),asOf);
    if(binding&&run)contextByRun.set(JSON.stringify([key,binding]),asOf);
    const inputs=taskInputs(s,c.tasks[key]);
    const sent=(at:string)=>inputs.filter(i=>Date.parse(i.at)<=Date.parse(at)&&replyIncludesNoteInput(rt,i.id,at)).map(i=>i.id);
    sentByRun.set(JSON.stringify([key,runId]),sent);
    if(binding && run)sentByRun.set(JSON.stringify([key,binding]),sent);
    for(const {id,round,confirmed} of replies){
      const context=asOf(round.at);
      records.set(id,{id,kind:'reply',key,at:round.at,hash:hashText(round.reply),label:memoryExcerpt(round.reply,150),
        confirmed,sessionId:session.id,roundId:round.id,runId,fileIds:[],sent:sent(round.at),
        specRevision:context?.taskRevision??(run?.key===key?run.specRevision:undefined),pin:context});
    }
  }
  const reviews=new Map(c.reviews.map(item=>[item.submissionId,item]));
  const submissions=new Map(c.submissions.map(item=>[item.artifactId,item]));
  const outputIds=new Set<string>();
  for(const a of c.artifacts){
    if(only && a.key!==only||!c.tasks[a.key])continue;
    if(a.outputId)outputIds.add(a.outputId);
    const sub=submissions.get(a.id);
    const submission=sub?.key===a.key?sub:undefined;
    const review=submission && reviews.get(submission.id);
    const runId=submission?.runId;
    const id='artifact:'+a.id;
    const context=contextByRun.get(JSON.stringify([a.key,runId]))?.(a.createdAt)??pin(a.key,runId);
    const sent=sentByRun.get(JSON.stringify([a.key,runId]))?.(a.createdAt)??[];
    const inPack=new Set(context?.taskKey===a.key?context?.inputIds:[]);
    const scoped=taskInputs(s,c.tasks[a.key]).filter(i=>inPack.has(i.id) && Date.parse(i.at)<=Date.parse(a.createdAt));
    records.set(id,{id,hash:a.hash,key:a.key,kind:'artifact',artifactId:a.id,at:a.createdAt,runId,
      label:a.title,specRevision:submission?.specRevision,submissionId:submission?.id,pin:context,upstreamIds:a.sourceIds,
      sent:[...new Set([...sent,...scoped.map(i=>i.id)])],fileIds:a.attachments?.map(f=>f.id)??[],
      ...(review && review.key===a.key && {reviewId:review.id,criteria:review.criteria,deliveryChecks:review.deliveryChecks})});
  }
  for(const item of Object.values(s.outputs??{})){
    const key=item.workItemId?item.taskId+'::'+item.workItemId:item.taskId;
    if(item.status!=='published' || !key || only && key!==only||!c.tasks[key]||outputIds.has(item.id))continue;
    const id='output:'+item.id;
    records.set(id,{kind:'output',id,key,at:item.updatedAt,label:item.title,hash:hashText(JSON.stringify([item.title,item.body,item.links,item.attachments?.map(f=>[f.id,f.name,f.size,f.type,f.sha256])])),
      sent:[],fileIds:item.attachments?.map(f=>f.id)??[]});
  }
  return [...records.values()].sort((a,b)=>b.at.localeCompare(a.at));
}

/** Delivery proves transmission only. Claiming it actually informed a result
 * requires an explicit human link pinned to both sides, even for old projects. */
export function taskOutputMap(s:Snapshot,only?:string){
  const chosen=new Map<string,VerifiedUse>();
  for(const row of s.collaboration?.verifiedUses??[]){
    if(row.projectId===s.project.id)chosen.set(JSON.stringify([row.key,row.outputId]),row);
  }
  const outputs=collectOutputs(s,only);
  const check=outputs.length?sourceCheck(s):()=>false;
  return outputs.map(output=>{
    const manual=chosen.get(JSON.stringify([output.key,output.id]));
    const sources=boundSources(s,output,check);
    const current=new Map(taskInputs(s,s.collaboration!.tasks[output.key]).map(i=>[i.id,i]));
    const changedInputs=(output.pin?.inputPins??[]).filter(ref=>{
      const input=current.get(ref.id);
      return !input || inputStamp(input)!==ref.hash;
    }).map(ref=>ref.id);
    // The new text must never be labelled as an input sent in an older run.
    output.sent=output.sent.filter(id=>!changedInputs.includes(id));
    const stale=!!manual && (manual.hash!==output.hash ||
      manual.sources?.some(ref=>!sources.some(source=>source.ref===ref && source.current)) ||
      manual.inputs.some(ref=>{
      const input=current?.get(ref.id);
      return !input || inputStamp(input)!==ref.hash;
    }));
    return {...output,sources,changedInputs,manual,stale,
      usedSources:manual&&!stale?manual.sources??[]:[],used:manual&&!stale?manual.inputs.map(r=>r.id):[]};
  });
}

export function verifyTaskUse(s:Snapshot,t:CollaborationTask,p:Record<string,unknown>){
  const output=taskOutputMap(s,t.key).find(row=>row.id===p.outputId);
  if(!output||output.hash!==p.hash||p.expectedRevision!==(output.manual?.revision??0))throw Error('输出或映射已更新，请重新核对。');
  if(!Array.isArray(p.inputs)||p.inputs.length>500||typeof p.reason!=='string'||!p.reason.trim()||p.reason.length>500)
    throw Error('请说明核对依据，最多 500 字。');
  const sources=p.sources??[];
  if(!Array.isArray(sources)||sources.length>output.sources.length||new Set(sources).size!==sources.length ||
    sources.some(ref=>typeof ref!=='string'||!output.sources.some(item=>item.ref===ref && item.current)))
    throw Error('来源已变更或不属于这次交付，请重新核对。');
  if(p.locator!==undefined&&(typeof p.locator!=='string'||p.locator.length>200))throw Error('输出位置最多 200 字。');
  const available=new Map(taskInputs(s,t).map(i=>[i.id,i]));
  const seen=new Set<string>();
  const inputs=p.inputs.map(pin=>{
    const item=available.get(pin?.id);
    if(!item||output.changedInputs.includes(item.id)||seen.has(item.id)||inputStamp(item)!==pin?.hash||!(Date.parse(item.at)<=Date.parse(output.at)))
      throw Error('请核对输入的归属、内容和时间，输出之后的输入不能作为依据。');
    seen.add(item.id);
    return {id:item.id,hash:inputStamp(item)};
  });
  return {inputs,sources:[...sources],...(typeof p.locator==='string' && p.locator.trim() && {locator:p.locator.trim()}),
    outputId:output.id,hash:output.hash,reason:p.reason.trim(),revision:(output.manual?.revision??0)+1};
}
