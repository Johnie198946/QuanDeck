import type {KnowledgeNote} from '../knowledgeNotes';
import {localFile,markdownFileReferences} from '../projectFilePath';
import type {NoteReferenceOutput} from '../noteReferenceOutputs';
import {hashText} from '../contentHash';
import {isCommentReceipt, projectNoteReceipts, type NoteReceipt, type ReceiptAnchor} from '../noteReceipts';
import {receiptNarrative} from '../receiptNarrative';
import {isDiscarded} from '../taskClosure';
import {reviewableArtifact} from '../taskCloseout';
import {personalTask} from './subprojects';
import {projectTaskStatuses} from './taskStatus';
import {progressSummary,taskForTodo,type ProgressPoint} from './projectProgress';
import {taskDisplayTitle} from '../taskDisplayTitle';
import {noteRequirement} from '../noteRequirement';
import {TASK_TITLE_LIMIT} from '../taskTitlePolicy';
import type {Snapshot} from '../types';
import type {ProjectCollectionItem} from './projectSpaceCollection';

export function scheduleNoteDate(id:string) {
  return /^schedule-note-(\d{4}-\d\d-\d\d)-.+/.exec(id)?.[1];
}

export interface WorkDocument {name:string; path:string; runId:string}
export interface WorkText extends ProjectCollectionItem {document?:WorkDocument}
export interface NoteWorkRow {
  taskId:string;
  title:string;
  heading?:string;
  status:string;
  personal?:boolean;
  progress?:ProgressPoint;
  taskNext?:ProgressPoint;
  done:boolean;
  attention:boolean;
  reviewArtifact?:string;
  anchor:ReceiptAnchor;
  latest?:NoteReceipt;
  request?:NoteReceipt;
  replies:number;
  files?:WorkDocument[];
  material?:ProjectCollectionItem;
}

export interface NoteWorkGroup {
  snapshot:Snapshot;
  rows:NoteWorkRow[];
}

function runDocuments(row:NoteReceipt) {
  const runId=row.replyTurn?.runId;
  if(!runId)return;
  const files=new Map<string,WorkDocument>();
  for(const {label,address,image} of markdownFileReferences(row.text)){
    if(image||!localFile(address)||!(/\.(html?|md|txt|pdf|docx|xlsx|pptx|csv)$/i.test(address)))continue;
    const name=label&&!label.includes('/')&&!label.includes('\\')?label:address.split(/[\\/]/).at(-1)!;
    files.set(address,{name,path:address,runId});
  }
  return [...files.values()];
}

const workTextPrefix='note-work:';

// Only expand a mechanically shortened creation title. A rename or an
// independently generated title wins, and handoffs still use the stored name.
function readableHeading(task:Snapshot['tasks'][string],title:string) {
  if(!task.originalTitle||task.titleRevision||task.title!==title||!title.endsWith('…'))return;
  const heading=noteRequirement(task.originalTitle).title.replace(/\s+/gu,' ').trim();
  const chars=Array.from(heading);
  if(chars.length>TASK_TITLE_LIMIT&&chars.slice(0,TASK_TITLE_LIMIT-1).join('').trimEnd()+'…'===title)return heading;
}

// A document is an explicit alternative to the reply. Never read its bytes
// while projecting a note. Only a native, run-scoped preview can supply them.
export function workDocuments(row:NoteWorkRow):WorkText[]{
  const item=row.material;
  if(!item)return [];
  return (row.files??[]).filter(file=>/\.(md|txt)$/i.test(file.path)).map(document=>({
    ...item,document,title:document.name,text:'',
    id:workTextPrefix+JSON.stringify([item.noteId,item.id,hashText(JSON.stringify([document.runId,document.path]))]),
  }));
}


// Use the same visible text as the receipt reader. Never promote a progress
// message, quoted file path, or task goal to a file or accepted deliverable.
export function receiptMaterial(note:KnowledgeNote, row:NoteReceipt, title:string):ProjectCollectionItem|undefined {
  const text=note.receiptEdits?.[row.id] ?? receiptNarrative(row.entry?.record.text ?? row.text).body;
  if(!text.trim())return;
  return {
    id:workTextPrefix+JSON.stringify([note.id,row.id,row.at,hashText(text)]),
    source:'result',sourceId:row.id,noteId:note.id,taskId:row.taskId,title,text,at:row.at,
  };
}

/** A calendar check, a public reply and a task closeout are three independent facts.
 * In particular a paragraph below a reminder need not belong to that reminder. */
export function noteWorkGroups(note:KnowledgeNote, projects:Snapshot[], anchors:ReceiptAnchor[]):NoteWorkGroup[] {
  if(note.archivedAt)return [];
  const byProject=new Map<string,Map<string,ReceiptAnchor[]>>();
  for(const anchor of anchors){
    if(anchor.noteId!==note.id)continue;
    for(const {projectId,taskId} of anchor.sources??[]){
      let tasks=byProject.get(projectId);
      if(!tasks)byProject.set(projectId,tasks=new Map());
      const sources=tasks.get(taskId)??[];
      sources.push(anchor);
      tasks.set(taskId,sources);
    }
  }
  const snapshots=new Map(projects.map(p=>[p.project.id,p]));
  const groups:NoteWorkGroup[]=[];
  const lookup=note.todos?.length?taskForTodo(projects,undefined,[note]):undefined;
  for(const [projectId,tasks] of byProject){
    const snapshot=snapshots.get(projectId);
    if(!snapshot||snapshot.project.deletedAt)continue;
    const states=projectTaskStatuses(snapshot,{notes:[note],lookup});
    const updates=states.updates();
    const rows:NoteWorkRow[]=[];
    for(const [taskId,sources] of tasks){
      const task=snapshot.tasks[taskId],view=states.get(taskId);
      const ledger=snapshot.collaboration?.tasks[taskId];
      if(!task||!view||ledger?.archived||isDiscarded(task.manualClosure)||
          (ledger?.status==='cancelled'&&!task.manualClosure))continue;
      const title=taskDisplayTitle(task,[]);
      const replies=new Set<string>();
      let latest:NoteReceipt|undefined,request:NoteReceipt|undefined,anchor=sources[0];
      for(const source of sources)for(const row of source.receipts){
        if(row.projectId!==projectId||row.taskId!==taskId)continue;
        if(row.kind==='提醒'&&(row.requestSessionId||row.blockedSessionId))request=row;
        if(row.itemId||row.replyTurn?.discarded||
            row.silent||!isCommentReceipt(row))continue;
        replies.add(row.id);
        if(latest&&latest.at>=row.at)continue;
        latest=row;
        anchor=source;
      }
      const {state}=view;
      const {root,children,done}=state;
      const attention=!done&&(!!request||[root,...children].some(item=>item.pending||item.returned||item.needsUpdate||
        (item.query&&!item.query.confirmed)||item.relay?.state==='reply_pending'||item.relay?.state==='parallel_blocked'||
        snapshot.collaboration?.tasks[item.key]?.status==='blocked'||snapshot.collaboration?.tasks[item.key]?.status==='failed'));
      const {progress,taskNext}=progressSummary(updates.get(taskId));
      const personal=personalTask(snapshot,task,state);
      const status=!done&&request?.blockedSessionId?'受阻':view.label;
      rows.push({taskId,title,heading:readableHeading(task,title),anchor,latest,request:done?undefined:request,replies:replies.size,done,attention,personal,progress,taskNext,
        status,reviewArtifact:reviewableArtifact(state),
        files:latest&&runDocuments(latest),material:latest&&receiptMaterial(note,latest,title)});
    }
    rows.sort((a,b)=>Number(b.attention)-Number(a.attention)||Number(a.done)-Number(b.done)||
      a.anchor.lineIndex-b.anchor.lineIndex);
    if(rows.length)groups.push({snapshot,rows});
  }
  return groups.sort((a,b)=>Number(b.rows[0].attention)-Number(a.rows[0].attention)||
    a.rows[0].anchor.lineIndex-b.rows[0].anchor.lineIndex);
}

// Only sibling tasks on the exact same passage are candidates. Adjacent
// reminders, unrelated follow-ups and the request itself are never inferred.
export function samePassageResults(rows:NoteWorkRow[],target:NoteWorkRow){
  if(!target.attention||target.done)return [];
  return rows.flatMap(row=>row.done&&row.taskId!==target.taskId&&row.anchor.key===target.anchor.key&&
    row.anchor.noteId===target.anchor.noteId&&row.material?[row.material]:[]);
}

export type WorkReference=NoteReferenceOutput & {document?:WorkDocument};

export type WorkReferencePin={id:string;hash:string;fileHash?:string};
function referenceKind(row:NoteWorkRow){return row.latest?.kind==='成果'?'output':'reply';}

// The new task keeps the same note passage. Only selected texts are sent,
// and a run document must still match the bytes the writer chose.
export function pinWorkText(row:NoteWorkRow,item:WorkText):WorkReferencePin {
  return {id:referenceKind(row)+':'+item.id,hash:hashText(item.document?'':item.text),
    ...(item.document&&{fileHash:hashText(item.text)})};
}

export function workReferences(project:Snapshot,notes:KnowledgeNote[],noteId:string):WorkReference[]{
  const note=notes.find(row=>row.id===noteId&&!row.archivedAt);
  if(!note||project.project.deletedAt)return [];
  const anchors=projectNoteReceipts([project],[note]).get(noteId)??[];
  return noteWorkGroups(note,[project],anchors).flatMap(group=>group.rows.flatMap(row=>{
    const items:WorkText[]=row.material?[row.material,...workDocuments(row)]:[];
    const kind=referenceKind(row);
    return items.map(item=>({kind,id:kind+':'+item.id,source:project.project.name+' · '+row.status,title:item.title,
      at:item.at,body:item.text,hash:hashText(item.text),document:item.document}));
  }));
}

// Re-read the exact note and project on handoff. The same receipt ID may
// acquire a user edit, or a newer reply may replace it while the dialog is open.
export function currentWorkTexts(snapshot:Snapshot, notes:KnowledgeNote[], ids:readonly string[]):WorkText[]{
  const needed=new Set<string>();
  for(const id of ids)if(id.startsWith(workTextPrefix)){
    try{
      const [noteId]=JSON.parse(id.slice(workTextPrefix.length));
      if(typeof noteId==='string')needed.add(noteId);
    }catch{ /* Invalid references cannot match a current item. */ }
  }
  if(!needed.size)return [];
  const scope=notes.filter(n=>needed.has(n.id)&&!n.archivedAt);
  const anchors=projectNoteReceipts([snapshot],scope);
  return scope.flatMap(note=>noteWorkGroups(note,[snapshot],anchors.get(note.id)??[])
    .flatMap(group=>group.rows.flatMap(row=>row.material?[row.material,...workDocuments(row)]:[])))
    .filter(item=>ids.includes(item.id));
}
