import type {KnowledgeLibrary} from './knowledgeNotes';
import type {Snapshot} from './types';
import {getProjectSpaceCollection,projectTripNote} from './projections/projectSpaceCollection';
import {taskResultEntries} from './resultPresentation';
import {businessTasks} from './businessTasks';
import {projectOutcomeTemplate, type OutcomeNoteTemplate} from './outcomeNoteTemplate';
import {taskKey} from './collaboration';

type GuideSource = {id:string;title:string;status:string;at:string;materialId?:string;taskId?:string;itemId?:string};
export type OutcomeGuideDraft = {
  id:string; at:string; template:OutcomeNoteTemplate; title:string; body:string;
  sources:GuideSource[];
};

export function outcomeGuideSources(snapshot:Snapshot,library:KnowledgeLibrary) {
  const collection=getProjectSpaceCollection(library,snapshot.project.id,snapshot);
  const tasks=businessTasks(snapshot).filter(task=>!snapshot.collaboration?.tasks[task.id]?.archived);
  const template=projectOutcomeTemplate(snapshot.project,tasks,collection,!!projectTripNote(library,snapshot.project.id)?.projectTripPlan);
  const materials=collection.filter(item=>item.text.trim()).slice(0,12).map(item=>({
    id:'M'+item.id,title:item.title,status:'收藏资料',at:item.at,materialId:item.id,body:item.text,
  }));
  const results=tasks.flatMap(task=>{
    const seen=new Set<string>();
    return taskResultEntries(snapshot,task.id,null).flatMap(({record,status})=>{
      const key=taskKey(task.id,record.itemId);
      if(seen.has(key) || snapshot.collaboration?.tasks[key]?.archived || !record.text.trim())return [];
      seen.add(key);
      return [{id:'R'+record.id,title:record.title || task.title,status,at:record.at,taskId:task.id,itemId:record.itemId,body:record.text}];
    });
  }).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,16);
  return {template,sources:[...materials,...results].map((row,i)=>({...row,id:'S'+(i+1),title:row.title.slice(0,250),body:row.body.slice(0,3200)}))};
}

export function readOutcomeGuide(output:unknown, id:string, input:ReturnType<typeof outcomeGuideSources>):OutcomeGuideDraft {
  const value=output as {title?:unknown;body?:unknown;sourceIds?:unknown} | undefined;
  if(typeof value?.title!=='string' || !value.title.trim() || value.title.length>160 ||
    typeof value.body!=='string' || !value.body.trim() || value.body.length>24000 || !Array.isArray(value.sourceIds) ||
    !value.sourceIds.length || value.sourceIds.some(id=>typeof id!=='string' || !input.sources.some(source=>source.id===id))) {
    throw Error('Agent 没有按格式返回成果笔记及有效来源，请重试。');
  }
  const used=new Set(value.sourceIds);
  return {id,at:new Date().toISOString(),template:input.template,title:value.title.trim(),body:value.body.trim(),
    sources:input.sources.filter(source=>used.has(source.id)).map(({body:_,...source})=>source)};
}
