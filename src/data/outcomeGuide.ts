import {analysisNoteId} from './projectAnalysisIdentity';
import {briefingInstructions,isCompleteBriefing} from './leadershipBriefing';
import {briefingPreferences} from './briefingPreferences';
import type {KnowledgeLibrary} from './knowledgeNotes';
import type {Snapshot} from './types';
import {getProjectSpaceCollection,projectTripNote} from './projections/projectSpaceCollection';
import {taskResultEntries} from './resultPresentation';
import {businessTasks} from './businessTasks';
import {declaredOutcomeTemplate, isOutcomeNoteTemplate, projectOutcomeTemplate, type OutcomeNoteTemplate} from './outcomeNoteTemplate';
import {taskKey} from './collaboration';
import {hashText} from './contentHash';

type GuideSource = {id:string;title:string;status:string;at:string;materialId?:string;taskId?:string;itemId?:string};
export type OutcomeGuide = {
  id:string; at:string; template:OutcomeNoteTemplate; title:string; body:string;
  sources:GuideSource[];
  sourceKey?:string;
  briefingPreferences?:ReturnType<typeof briefingPreferences>;
};

export const outcomeGuideFormats = {
  notebook: {label:'通用笔记', sections:'成果概览、按主题整理的成果、待核对事项、后续行动'},
  travel: {label:'旅行攻略', sections:'行程概览、每日行程、交通与住宿、备选地点与待核实事项。缺少日期时用路线或主题分组，保留未排期的地点'},
  briefing: {label:'阶段性业务汇报', sections:briefingInstructions()},
  research: {label:'研究笔记', sections:'研究问题、证据与发现、结论、限制与后续验证'},
} satisfies Record<OutcomeNoteTemplate,{label:string;sections:string}>;

export function outcomeGuideSources(snapshot:Snapshot,library:KnowledgeLibrary) {
  const collection=getProjectSpaceCollection(library,snapshot.project.id,snapshot);
  const tasks=businessTasks(snapshot).filter(task=>!snapshot.collaboration?.tasks[task.id]?.archived);
  const template=projectOutcomeTemplate(snapshot.project,tasks,collection,!!projectTripNote(library,snapshot.project.id)?.projectTripPlan);
  const fixedTemplate=declaredOutcomeTemplate(snapshot.project,tasks) ?? (template === 'travel' ? template : undefined);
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
  const sources=[...materials,...results].map((row,i)=>({...row,id:'S'+(i+1),title:row.title.slice(0,160),
    body:row.body.length>1600 ? row.body.slice(0,1150)+'\n[中段略]\n'+row.body.slice(-420) : row.body}));
  const ownerId=analysisNoteId(snapshot.project.id);
  const stored=library.notes.find(note=>note.id===ownerId && !note.archivedAt)?.projectBriefing;
  const {audience,innovation}=briefingPreferences(snapshot.project,stored);
  const briefing=!fixedTemplate || fixedTemplate==='briefing' ? briefingInstructions(audience,innovation) : undefined;
  const sourceKey=hashText(JSON.stringify(['outcome-v1',snapshot.project.id,snapshot.project.name,snapshot.project.description,template,fixedTemplate,materials,results,...(briefing?[briefing]:[])]));
  return {template,fixedTemplate,sources,sourceKey,briefing,preferences:{audience,innovation}};
}

export function readOutcomeGuide(output:unknown, id:string, input:ReturnType<typeof outcomeGuideSources>):OutcomeGuide {
  const value=output as {template?:unknown;title?:unknown;body?:unknown;sourceIds?:unknown} | undefined;
  if ((value?.template !== undefined && !isOutcomeNoteTemplate(value.template)) ||
    (input.fixedTemplate && value?.template !== undefined && value.template !== input.fixedTemplate) ||
    typeof value?.title!=='string' || !value.title.trim() || value.title.length>160 ||
    typeof value.body!=='string' || !value.body.trim() || value.body.length>24000 || !Array.isArray(value.sourceIds) ||
    !value.sourceIds.length || value.sourceIds.some(id=>typeof id!=='string' || !input.sources.some(source=>source.id===id))) {
    throw Error('Agent 没有按格式返回成果笔记及有效来源，请重试。');
  }
  if((input.fixedTemplate ?? value.template)==='briefing' && !isCompleteBriefing(value.body)){
    throw Error('Agent 未返回完整的六部分汇报，已保留原文。请重新整理。');
  }
  const used=new Set(value.sourceIds);
  const template=input.fixedTemplate ?? (isOutcomeNoteTemplate(value.template) ? value.template : input.template);
  return {id,sourceKey:input.sourceKey,at:new Date().toISOString(),template,title:value.title.trim(),body:value.body.trim(),
    ...(template==='briefing'?{briefingPreferences:input.preferences}:{}),
    sources:input.sources.filter(source=>used.has(source.id)).map(({body:_,...source})=>source)};
}
