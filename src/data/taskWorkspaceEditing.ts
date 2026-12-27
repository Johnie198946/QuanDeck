import {mutateKnowledge} from './knowledgeStore';
import {analysisNoteId} from './projectAnalysisIdentity';
import {guideOwner} from './projectOutcome';
import type {Snapshot} from './types';
import type {BriefNote, BriefPart, BriefSection} from './projections/taskBriefData';
import {workflowKey, workflows, type Workflow} from './projections/taskMethodLinks';

export async function saveBriefPart(project:Pick<Snapshot['project'],'id'|'name'>,owner:string,section:BriefSection,next:Omit<BriefPart,'version'>,expected:number) {
  await mutateKnowledge(lib=>{
    // A newly created project may not have opened its analysis page yet.
    // Create the shared owner on first save, never resurrect a deleted note.
    const note=guideOwner(lib,project) as BriefNote;
    const book=note.projectTaskBriefs??{},current=book[owner]??{};
    if((current[section]?.version??0)!==expected)throw Error('这张卡片已有更新，请取消后重新打开。');
    note.projectTaskBriefs={...book,[owner]:{...current,[section]:{...next,version:expected+1}}};
  },analysisNoteId(project.id));
}

export async function setWorkflow(key:string, value:Workflow|undefined) {
  await mutateKnowledge(library=>{
    if(!value) { if(library.taskWorkflowLinks)delete library.taskWorkflowLinks[key];return; }
    if(!workflows(library).some(entry=>workflowKey(entry)===workflowKey(value)))throw Error('这个工作流已移除，请重新选择。');
    (library.taskWorkflowLinks??={})[key]={kind:value.kind,id:value.id};
  });
}
