import {analysisNoteId} from './projectAnalysisIdentity';
import type { KnowledgeLibrary, KnowledgeNote } from './knowledgeNotes';
import type { ProjectChatTurn } from './projectChatRecords';
import { hashText } from './contentHash';
import { insertInspiration, emptyInspirationBoard } from './inspirationCanvas';
import { createWorkflowCard } from './canvasCards';
import { activeMethodBoard } from './methodBoards';

export interface IntakeStep { title:string; action:string; output:string }
export interface IntakeReport {
  background:string; acceptancePlan:string; deliverable?:string; criteria:string[]; steps:IntakeStep[]; conclusion:string;
}
export interface IntakeRecord {
  status:'working'|'failed'|'ready'; at:string; attempt:string; error?:string; report?:IntakeReport;
  activity?:string[]; taskTitle?:string; existingCriteria?:string[]; sessionId?:string; boardId?:string; files?:{name:string;status:string}[];
}
interface IntakeNote extends KnowledgeNote {
  projectTaskIntakes?:Record<string,IntakeRecord>; projectAnalysisChat?:ProjectChatTurn[];
}
type Library=KnowledgeLibrary & {taskWorkflowLinks?:Record<string,{kind:string;id:string}>};
function intakeNote(library:KnowledgeLibrary, project:string) {
  return library.notes.find(n=>n.id===analysisNoteId(project) && !n.archivedAt) as IntakeNote|undefined;
}
export function noteTaskIntake(library:KnowledgeLibrary,project:string,task:string) {
  return intakeNote(library,project)?.projectTaskIntakes?.[task];
}
/** One knowledge-store update writes the report, linked board and chat conclusion together. */
export function recordNoteTaskIntake(library:Library,project:string,name:string,task:string,title:string,record:IntakeRecord,connectionId?:string) {
  const id=analysisNoteId(project);
  let note=intakeNote(library,project);
  if(!note) {
    if(library.deletedNoteIds?.includes(id)||library.notes.some(n=>n.id===id))throw Error('原项目分析已移除。');
    note={id,title:name+' · 项目分析',body:'',revision:1,createdAt:record.at,updatedAt:record.at,attachments:[],expansions:[],history:[]};
    library.notes.push(note);
  }
  const entries=note.projectTaskIntakes??={};
  if(entries[task]?.status==='ready' || record.status!=='working' && entries[task]?.attempt!==record.attempt)return false;
  record.taskTitle=title;
  entries[task]=record;
  if(record.status!=='ready'||!record.report)return true;
  const flow='intake-'+hashText(JSON.stringify([project,task])), board=emptyInspirationBoard();
  const {steps,conclusion}=record.report;
  const input=flow+'-input';
  insertInspiration(board,input,{origin:'manual',title:'任务背景',detail:record.report.background});
  let previous=input;
  let outgoing='任务背景';
  for(const [index,step] of steps.entries()){
    const node=createWorkflowCard(board,'method',flow+'-'+index,step.title);
    node.methodCall={tool:'custom',query:step.action,steps:[step.action],output:step.output,origin:'',destination:''};
    board.links.push({id:node.noteId+'-in',from:previous,to:node.noteId,label:outgoing,detail:step.action,reverseDetail:''});
    previous=node.noteId;
    outgoing=step.output;
  }
  const criteria=[...new Set([...record.report.criteria,...(record.existingCriteria??[])])];
  let expectation=[record.report.deliverable,record.report.acceptancePlan,...criteria].filter(Boolean).join('\n');
  for(let index=0;expectation.length;index++){
    let end=expectation.length;
    if(end>2000){
      const newline=expectation.lastIndexOf('\n',2000);
      end=newline>0?newline:2000;
      if(/[\uD800-\uDBFF]/u.test(expectation[end-1]))end--;
    }
    const result=createWorkflowCard(board,'result',flow+'-result-'+index,index?'验收结果 '+(index+1):'验收结果');
    result.resultCard!.expectation=expectation.slice(0,end);
    expectation=expectation.slice(end).replace(/^\n/u,'');
    board.links.push({id:result.noteId+'-in',from:previous,to:result.noteId,label:outgoing,detail:'核对验收标准',reverseDetail:''});
  }
  const active=activeMethodBoard(library);
  const identity={id:flow,title:title.slice(0,76)+' · 方法'};
  if(!active || !library.inspirationCanvas){
    library.inspirationCanvas=board;
    library.inspirationBoards={active:identity,others:library.inspirationBoards?.others??[]};
  }else{
    const collection=library.inspirationBoards??={active:{id:active.id,title:active.title},others:[]};
    collection.others.push({...identity,board});
  }
  record.boardId=flow;
  (library.taskWorkflowLinks??={})[JSON.stringify([project,task,null])]??={kind:'board',id:flow};
  (note.projectAnalysisChat??=[]).push({id:flow,attempt:record.attempt,at:record.at,question:'分析笔记任务「'+title+'」',scope:{taskId:task},status:'answered',activity:record.activity,
    reply:{text:conclusion,source:'desktop',sourceConnectionId:connectionId,taskIds:[task]}});
  return true;
}
