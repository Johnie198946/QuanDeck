import { methodBoards, type MethodBoard } from '../../src/data/methodBoards';
import type { KnowledgeLibrary } from '../../src/data/knowledgeNotes';
import type { Task, WorkItem } from '../../src/data/types';
import { mutateKnowledge } from '../../src/data/knowledgeStore';

type Reference = { kind:'board'|'template'|'builtin'; id:string };
export type Workflow = {id:string;title:string;summary?:string} & (
  {kind:'board'|'template';entry:MethodBoard} | {kind:'builtin';entry?:never}
);


export function workflows(library:KnowledgeLibrary):Workflow[] {
  const boards=methodBoards(library).map(entry=>({kind:'board' as const,id:entry.id,title:entry.title,entry}));
  const templates=(library.methodTemplates??[]).map(entry=>({kind:'template' as const,id:entry.id,title:entry.title,summary:entry.summary,entry}));
  return [...boards,...templates,{kind:'builtin',id:'japan-travel',title:'日本行前规划',summary:'旅行偏好、酒店和逐日安排'}];
}

export const workflowKey=(entry:Reference)=>JSON.stringify([entry.kind,entry.id]);
export const workflowTaskKey=(projectId:string,task:Task,item?:WorkItem)=>JSON.stringify([projectId,task.id,item?.id??null]);

export function linkedWorkflows(library:KnowledgeLibrary, list:Workflow[], key:string, source:Task|WorkItem) {
  const explicit=library.taskWorkflowLinks?.[key];
  const picked=explicit && list.find(entry=>workflowKey(entry)===workflowKey(explicit));
  // The dispatch dialog stores scoped link and endpoint IDs. Titles alone can match another canvas.
  const steps=(source.inputs??[]).flatMap(input=>input.noteLogic??[]);
  const inferred=list.filter(entry=>entry.entry?.board.links.some(link=>{
    const scoped=(id:string)=>entry.id==='default'?id:entry.id+':'+id;
    return steps.some(step=>step.id===scoped(link.id) && step.from===scoped(link.from) && step.to===scoped(link.to));
  }));
  return {explicit,picked,items:[...(picked?[picked]:[]),...inferred.filter(entry=>entry!==picked)]};
}

export async function setWorkflow(key:string, value:Workflow|undefined) {
  await mutateKnowledge(library=>{
    if(!value) { if(library.taskWorkflowLinks)delete library.taskWorkflowLinks[key];return; }
    if(!workflows(library).some(entry=>workflowKey(entry)===workflowKey(value)))throw Error('这个工作流已移除，请重新选择。');
    (library.taskWorkflowLinks??={})[key]={kind:value.kind,id:value.id};
  });
}
