import {mutateKnowledge} from './knowledgeStore';
import {analysisNoteId} from './projectAnalysisIdentity';
import type {BriefNote, BriefPart, BriefSection} from './projections/taskBriefData';
import {workflowKey, workflows, type Workflow} from './projections/taskMethodLinks';

export async function saveBriefPart(project:string,owner:string,section:BriefSection,next:Omit<BriefPart,'version'>,expected:number) {
  await mutateKnowledge(lib=>{
    const note=lib.notes.find(n=>n.id===analysisNoteId(project) && !n.archivedAt) as BriefNote|undefined;
    if(!note)throw Error('项目分析笔记已移除，请重新打开项目。');
    const book=note.projectTaskBriefs??{},current=book[owner]??{};
    if((current[section]?.version??0)!==expected)throw Error('这张卡片已有更新，请取消后重新打开。');
    note.projectTaskBriefs={...book,[owner]:{...current,[section]:{...next,version:expected+1}}};
  });
}

export async function setWorkflow(key:string, value:Workflow|undefined) {
  await mutateKnowledge(library=>{
    if(!value) { if(library.taskWorkflowLinks)delete library.taskWorkflowLinks[key];return; }
    if(!workflows(library).some(entry=>workflowKey(entry)===workflowKey(value)))throw Error('这个工作流已移除，请重新选择。');
    (library.taskWorkflowLinks??={})[key]={kind:value.kind,id:value.id};
  });
}
