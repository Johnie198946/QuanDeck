import type {Snapshot,TaskDraft} from './types';
import type {ProjectSetup} from './projectStorage';
import {projectGoal} from './projectGoal';
import {projectProfile} from './projectUnderstanding';

/** Store the user's selection only. The surrounding paragraph, the rest of the
 * notebook, unselected suggestions and original binary bytes stay out. */
export type CreationQuote = {
  noteId:string; title:string; text:string; line:number; offset?:number;
  todoId?:string; bodyHash?:string; answerId?:string;
};
export type ProjectEdition = {
  revision:number; at:string|null; reason:'created'|'legacy-observation'|'updated';
  name:string; owner:string|null; deadline:string|null; goalRevision:number;
};
export type CreationRecord = {
  projectId:string;
  quote?:CreationQuote;
  original:string|null;
  source:'selection'|'human'|'missing';
  context:string|null; supplement:string|null;
  tasks:Pick<TaskDraft,'key'|'title'|'expected'|'deps'|'owner'|'phase'|'parentKey'|'agentId'>[];
  fileIds:string[];
  editions:ProjectEdition[];
};

function edition(project:Snapshot['project'],revision:number,reason:ProjectEdition['reason'],at?:string):ProjectEdition{
  return {revision,at:at??null,reason,name:project.name,owner:project.ownerName||null,
    deadline:project.deadline||null,goalRevision:project.goalRevision??0};
}

function readQuote(source:CreationQuote) {
  if(typeof source.noteId!=='string'||!source.noteId.trim()||source.noteId.length>512||
    typeof source.title!=='string'||source.title.length>2000||
    typeof source.text!=='string'||!source.text.trim()||source.text.length>500000||
    !Number.isSafeInteger(source.line)||source.line<0)
    throw Error('来源选段无效，请重新选择笔记内容。');
  const ref=(s?:string)=>typeof s==='string'&&s.trim()&&s.length<=512?s:undefined;
  return {noteId:source.noteId,title:source.title,text:source.text,line:source.line,
    offset:Number.isSafeInteger(source.offset)&&source.offset!>=0?source.offset:undefined,
    todoId:ref(source.todoId),bodyHash:ref(source.bodyHash),answerId:ref(source.answerId)};
}

export function sealProjectCreation(project:Snapshot['project'],setup?:ProjectSetup,tasks:TaskDraft[]=[]):CreationRecord {
  const split=setup?.backgroundParts;
  const background=setup?.background?.trim()||'';
  if(split && (typeof split.context!=='string'||typeof split.supplement!=='string'||
    [split.context.trim(),split.supplement.trim()].filter(Boolean).join('\n\n')!==background))
    throw Error('建项背景已变化，请核对后再保存。');
  return {projectId:project.id,editions:[edition(project,0,'created',project.createdAt)],
    original:project.description?.trim()||null,source:projectGoal(project).source,
    context:split?split.context.trim()||null:background||null,supplement:split?.supplement.trim()||null,
    ...(setup?.origin && {quote:readQuote(setup.origin)}),
    tasks:tasks.filter(t=>t.include).map(({key,title,expected,owner,phase,parentKey,agentId,deps})=>
      ({key,title,expected,owner,phase,parentKey,agentId,deps:[...deps]})),
    fileIds:project.attachments?.map(file=>file.id)??[]};
}

function legacyRecord(project:Snapshot['project']):CreationRecord {
  const first=project.goalHistory?.find(item=>item.revision===0);
  const original=first?.text??(!project.goalRevision?project.description:undefined);
  return {projectId:project.id,original:original||null,
    source:projectGoal({description:original,goalSource:first?first.source:project.goalSource}).source,
    context:null,supplement:null,tasks:[],fileIds:[],editions:[edition(project,0,'legacy-observation')]};
}

/** Never attribute unversioned old owner, deadline or background to creation. */
export function recordProjectEdit(before:Snapshot['project'],after:Snapshot['project']){
  if(before.name===after.name && before.ownerName===after.ownerName && before.deadline===after.deadline &&
    before.goalRevision===after.goalRevision)return;
  const record=before.creationRecord?.projectId===before.id?before.creationRecord:legacyRecord(before);
  after.creationRecord={...record,editions:[...record.editions,edition(after,record.editions.length,'updated',new Date().toISOString())]};
}

export function projectEdition(project:Snapshot['project']){
  const last=project.creationRecord?.projectId===project.id?project.creationRecord.editions.at(-1):undefined;
  return last && last.reason!=='legacy-observation'?last.revision:null;
}

export function projectOrigins(snapshot:Snapshot){
  const p=snapshot.project;
  const record=p.creationRecord?.projectId===p.id?p.creationRecord:legacyRecord(p);
  const captured=record.editions[0]?.reason==='created';
  const profile=projectProfile(snapshot);
  const origin=record.quote;
  const combined=[record.context,record.supplement].filter(Boolean).join('\n\n');
  const originalParts=captured && !!combined && profile.background===combined;
  // Old dispatches copied the selected Markdown into the description. A title,
  // a fuzzy match or chronological proximity never authorizes a material link.
  const matches=(!origin && record.source!=='selection')?[]:Object.values(snapshot.tasks).flatMap(task=>
    (task.inputs??[]).flatMap(input=>{
      const src=input.noteSource;
      const quote=src?.selection?.quote?.trim();
      if(!src||!quote||quote!==(origin?.text??record.original)?.trim()||
        (origin && (src.noteId!==origin.noteId||src.lineIndex!==origin.line||
          origin.offset!==undefined&&src.selection?.offset!==origin.offset)))return [];
      return [{taskId:task.id,inputId:input.id,noteId:src.noteId,line:src.lineIndex,
        offset:src.selection?.offset,bodyHash:src.selection?.originalBodyHash,todoId:src.todoId,
        answerId:src.answerRef?.id,at:input.at,fileIds:input.attachments?.map(f=>f.id)??[]}];
    }));
  const match=matches.length===1?matches[0]:undefined;
  const source=origin??(match && record.original?{noteId:match.noteId,title:'',text:record.original,
    line:match.line,offset:match.offset,bodyHash:match.bodyHash,todoId:match.todoId,answerId:match.answerId}:null);
  return {
    projectId:p.id,createdAt:p.createdAt??null,revision:projectEdition(p),
    origin:{captured,original:record.original,source:record.source,context:record.context,supplement:record.supplement,
      quote:source,relation:origin?'recorded':match?'exact-selection':matches.length>1?'ambiguous':'unknown',
      relatedInput:match??null,tasks:record.tasks,fileIds:record.fileIds},
    editions:record.editions,
    current:{name:p.name,owner:p.ownerName||null,deadline:p.deadline||null,goal:profile.goal||null,
      reference:profile.reference||null,goalRevision:profile.revision,background:originalParts?record.context:profile.background||null,
      supplement:originalParts?record.supplement:null,
      fileIds:p.attachments?.map(file=>file.id)??[]},
    previousGoals:p.goalHistory??[],understanding:p.understanding??null
  };
}
