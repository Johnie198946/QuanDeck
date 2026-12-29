import type { Snapshot } from '../../src/data/types';
import type { ResultRecord } from '../../src/data/results';
import { taskDeliveries, legacyDeliveryAgent, type TaskDelivery } from '../../src/data/projections/projectTaskDeliveries';

export interface TaskReport {
  delivery:TaskDelivery; record:ResultRecord; author:string; agentId?:string; tool?:string;
  state:string; version?:number; sourceTitles:string[];
}

export function selectedTaskReport(reports:TaskReport[], id?:string) {
  return reports.find(({delivery,record})=>id && [delivery.id,record.id,record.outputId,record.artifactId].includes(id)) ?? reports[0];
}

/** Conversation turns remain in the activity feed. A report needs its own registered output or submission. */
export function projectSpaceTaskReports(snapshot:Snapshot,taskId:string,itemId?:string):TaskReport[] {
  const ledger=snapshot.collaboration;
  return taskDeliveries(snapshot,taskId,itemId).flatMap(delivery=>{
    const art=delivery.artifact;
    const result=delivery.result?.record;
    if(!art && !result?.outputId && !result?.artifactId)return [];
    const submission=art && ledger?.submissions.find(row=>row.artifactId===art.id && row.key===art.key);
    const submittedRun=submission?.runId || art?.runId;
    const sessionId=delivery.result?.sessionId || (submittedRun && ledger?.runs[submittedRun]?.sessionId);
    const agentId=result?.agentId || (sessionId ? snapshot.sessions[sessionId]?.agentId : undefined) || (result?.origin==='agent' ? legacyDeliveryAgent(snapshot,taskId,itemId) : undefined);
    const human=result?.origin==='human' || !!submission && !submittedRun;
    const author=human?'我':snapshot.agents.find(agent=>agent.id===agentId)?.name || agentId || 'Agent';
    const record:ResultRecord=result ?? {id:delivery.id,title:delivery.title,text:art?.body??'',at:delivery.at,
      outputId:art?.outputId,artifactId:art?.id,itemId,attachments:art?.attachments,links:art?.links};
    const links=[...(record.links??[])];
    const sourceTitles:string[]=[];
    for(const ref of art?.sourceRefs??[]){
      if(!ref.uri || links.some(link=>link.url===ref.uri))continue;
      if(/^https?:\/\//i.test(ref.uri))links.push({label:ref.title,url:ref.uri});
      else if(ref.title)sourceTitles.push(ref.title);
    }
    for(const id of art?.sourceIds??[]){
      if(art?.sourceRefs?.some(ref=>ref.id===id))continue;
      const source=ledger?.artifacts.find(row=>row.id===id);
      if(source)sourceTitles.push(source.title);
    }
    return [{delivery,record:{...record,links},author,agentId:human?undefined:agentId,tool:!human&&sessionId?snapshot.sessions[sessionId]?.runtime?.connection?.tool:undefined,sourceTitles:[...new Set(sourceTitles)],
      state:delivery.status==='已确认'?'已验收':delivery.status,version:art?.version}];
  });
}
