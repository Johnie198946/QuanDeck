import {createResultReader} from './resultPresentation';
import {businessTasks} from './businessTasks';
import {relayReplyRound} from './relayReply';
import type {Snapshot} from './types';

export interface MarkdownResult {
  projectId:string;project:string;group?:string;taskId:string;itemId?:string;
  task:string;title:string;status:string;body:string;at:string;
}

/** Export the same public text people can read on the task. Internal planning,
 * prompts, tool events, unfinished streams and filesystem paths are excluded. */
export function markdownResults(snapshot:Snapshot,onlyTask?:string,onlyItem?:string,since=0):MarkdownResult[] {
  if(snapshot.project.deletedAt)return [];
  const records:MarkdownResult[]=[];
  const tasks=new Map(businessTasks(snapshot).filter(task=>(!onlyTask||task.id===onlyTask)&&
    !snapshot.collaboration?.tasks[task.id]?.archived).map(task=>[task.id,task]));
  if(!tasks.size)return records;
  const groups=new Map(snapshot.projectPlanning?.subprojects?.map(group=>[group.id,group.name]));
  const eligible=(at:string)=>!!onlyTask || Date.parse(at)>=since;
  const info=(id:string)=>{
    const task=tasks.get(id)!;
    return {projectId:snapshot.project.id,project:snapshot.project.name,taskId:id,task:task.title,group:task.subprojectId?groups.get(task.subprojectId):undefined};
  };
  const possible=new Set<string>();
  if(onlyTask)possible.add(onlyTask);
  for(const output of Object.values(snapshot.outputs??{}))if(eligible(output.updatedAt))possible.add(output.taskId);
  for(const entry of snapshot.collaboration?.submissions??[]){
    const id=snapshot.collaboration?.tasks[entry.key]?.taskId;
    if(id&&eligible(entry.at))possible.add(id);
  }
  for(const session of Object.values(snapshot.sessions)){
    const rt=session.runtime,id=session.taskId;
    if(!id || !tasks.has(id) || session.linkedAsHistory || (rt?.purpose && rt.purpose!=='execution'))continue;
    if(!rt?.relay){
      if(session.rounds.some(round=>eligible(round.at)))possible.add(id);
      continue;
    }
    if(rt.projectId!==snapshot.project.id || rt.taskId!==id || (onlyItem && rt.workItemId!==onlyItem))continue;
    const publicIds=new Set(rt.publicReplyIds??[]);
    const final=relayReplyRound(session);
    if(final)publicIds.add(final.id);
    for(const reply of session.rounds){
      if(!publicIds.has(reply.id)||!reply.reply.trim()||!eligible(reply.at))continue;
      records.push({...info(id),itemId:rt.workItemId,at:reply.at,title:session.title,body:reply.reply,
        status:reply.id===rt.confirmedReplyId?'已确认':'任务回复'});
    }
  }
  const resultReader=createResultReader(snapshot);
  for(const id of possible){
    if(!tasks.has(id))continue;
    for(const {record,status} of resultReader.entries(id,onlyItem??null)){
      if((onlyItem && record.itemId!==onlyItem)||!eligible(record.at))continue;
      const links=(record.links??[]).filter(link=>/^https?:\/\//iu.test(link.url)).map(link=>'- '+link.label+' <'+link.url+'>');
      const body=[record.text.trim(),links.join('\n')].filter(Boolean).join('\n\n');
      if(!body)continue;
      records.push({...info(id),title:record.title,status,at:record.at,body,itemId:record.itemId});
    }
  }
  return records;
}
