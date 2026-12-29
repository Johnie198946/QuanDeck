import {clean} from '../../src/data/chat/privacy';
import {createContext} from 'react';
import {taskKey} from '../../src/data/collaboration';
import {planningTask} from '../../src/data/projectPlanning';
import type {ProjectChatTurn,ChatScope,ProjectReference} from '../../src/data/projectChatRecords';
import type {ProjectBranch} from '../../src/data/projections/projectBranches';
import type {ResourceIndex} from '../../src/data/projections/projectResources';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import {branchFacts} from './projectChatBranch';

export type Panel = {kind:'references'|'decision';turn:ProjectChatTurn;index?:number};
export type Focus = {compareKey?:string;passage?:ProjectReference;origin?:boolean;scope?:ChatScope; resourceKey?:string; turnId?:string};
export type Discussion = {
  active:boolean;
  target:Focus;
  view:string;
  viewTitle:string;
  resources:ResourceIndex['rows'];
  total:number;
  done:number;
  appointments:number;
  select:(target:Focus)=>void;
  showResource:(key:string)=>void;
  showOverview:(logId:string)=>void;
  showTimeline:()=>void;
  close:()=>void;
};
export const DiscussionContext=createContext<Discussion|null>(null);
export type SourceData = Pick<Discussion,'resources'> & {snapshot:Snapshot; branches:ProjectBranch[];notes:KnowledgeNote[]};
export type ContextItem=Pick<ProjectReference,'key'|'kind'|'title'> & {text:string};

export function taskFor(branches:ProjectBranch[],scope?:ChatScope) {
  return scope && branches.find(b=>b.taskId===scope.taskId && b.itemId===scope.itemId);
}
export const sameScope=(a?:ChatScope,b?:ChatScope)=>a?.taskId===b?.taskId && a?.itemId===b?.itemId;
export const decisionId=(turnId:string)=>'dialogue-'+turnId;
export function sourceTurn(logId:string){
  return logId.startsWith('dialogue-') ? logId.slice('dialogue-'.length) : undefined;
}

function readResource(row:ResourceIndex['rows'][number],data:SourceData){
  if(row.kind==='notes'){
    const note=data.notes.find(n=>n.id===row.document.id&&!n.archivedAt);
    const skip=new Set(note?.todos?.map(t=>t.lineIndex));
    return note?.body?.split('\n').filter((_,i)=>!skip.has(i)).join('\n').trim() || row.document.sub || row.title;
  }
  if(row.kind==='materials')return [row.item.text,...row.item.files?.map(f=>f.name)??[]].filter(Boolean).join('\n') || row.title;
  const result=row.result;
  if(result.kind==='delivery'){
    const record=taskFor(data.branches,result)?.row.results.find(e=>e.record.id===result.resultId)?.record;
    if(record?.text)return record.text;
  }
  return [result.description || result.title,...result.fileNames??[]].join('\n');
}

// Resolve only in this project's visible index. Do not read an arbitrary note,
// a file path, a hidden task, or an unrelated conversation via a saved key.
export function sourceFiles(data:SourceData,target:Focus){
  const branch=taskFor(data.branches,target.scope);
  const task=branch?.item??branch?.task;
  const row=data.resources.find(r=>r.key===target.resourceKey);
  const files=task?[...task.attachments??[],...task.inputs?.flatMap(i=>i.attachments??[])??[]]:
    row?.kind==='materials'&&row.item.projectFile?row.item.files??[]:[];
  return Array.from(new Map(files.map(f=>[f.id,f])).values()).map(file=>({
    file,key:JSON.stringify([file.id,file.name,file.size,file.sha256??''])
  }));
}
export function discussionSources(data:SourceData,target:Focus):ContextItem[] {
  const {snapshot,branches,resources}=data;
  const sources:ContextItem[]=[];
  const add=(kind:ContextItem['kind'],key:string,title:string,text?:string)=>{
    if(text?.trim())sources.push({kind,key,title:clean(title),text:clean(text.trim())});
  };
  const passage=target.passage;
  if(passage?.kind==='attachment'&&sourceFiles(data,target).some(f=>f.key===passage.key)){
    add('attachment',passage.key,passage.title,passage.excerpt);
  }
  if(target.resourceKey){
    for(const key of new Set([target.resourceKey,target.compareKey])){
      const row=resources.find(r=>r.key===key);
      if(row)add('resource',row.key,row.title,readResource(row,data));
    }
    return sources;
  }
  if(target.scope){
    const branch=taskFor(branches,target.scope);
    if(!branch)return [];
    const facts=branchFacts(snapshot,branches,branch,data.notes);
    const plan=planningTask(snapshot,branch.taskId,branch.itemId);
    const records=branch.row.results.filter(e=>(e.record.itemId??undefined)===branch.itemId);
    const key=taskKey(branch.taskId,branch.itemId);
    for(const {record} of records.slice(0,3))add('delivery','result:'+record.id,record.title||'任务成果',record.text);
    add('criteria','criteria:'+key,'验收标准',[...facts.验收标准,facts.验收方案&&'验收方案：'+facts.验收方案,
      facts.预期成果&&'预期成果：'+facts.预期成果].filter(Boolean).join('\n'));
    add('goal','goal:'+key,'任务目标',[facts.目标,facts.任务背景].filter(Boolean).join('\n'));
    add('input','input:'+key,'关联资料',facts.资料.join('\n'));
    add('progress','progress:'+key,'任务进展',[facts.状态,...facts.最近记录].join('\n'));
    if(plan.start||plan.end)add('schedule','plan:'+key,'当前排期',[plan.start||'未定',plan.end||'未定'].join(' 至 '));
    return sources;
  }
  const roots=branches.filter(b=>!b.itemId);
  const due=roots.flatMap(b=>{
    const plan=planningTask(snapshot,b.taskId);
    return plan.start||plan.end?[b.title+' · '+[plan.start||'未定',plan.end||'未定'].join(' 至 ')]:[];
  });
  add('schedule','schedule','任务排期',due.join('\n'));
  if(roots.length)add('project','tasks','项目任务',roots.map(b=>b.title+' · '+b.status).join('\n'));
  return sources;
}

const terms=(text:string)=>text.match(/[\p{Script=Han}]{2,}|[\p{L}\d]+(?:[.\-][\p{L}\d]+)*/gu)??[];
function matches(text:string,question:string) {
  const value=text.toLocaleLowerCase();
  return terms(question).filter(t=>t.length>1&&value.includes(t.toLocaleLowerCase())).sort((a,b)=>b.length-a.length);
}
export function captureReferences(sources:ContextItem[],question:string):ProjectReference[]{
  // Substrings stay verbatim so an unchanged passage remains valid after
  // unrelated edits, including insertions before the highlighted text.
  const ranked=sources.map((row,index)=>{
    const hits=matches(row.title+' '+row.text,question);
    const titleOverlap=Array.from(row.title).some((_,i)=>i>0&&question.includes(row.title.slice(i-1,i+1)));
    return {row,index,hits,score:(titleOverlap?5:0)+hits.length};
  });
  return ranked.sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,5).map(({row,hits})=>{
    const {kind,key,title,text}=row;
    const limit=kind==='resource'||kind==='attachment'?2400:800;
    const start=hits.length?text.toLocaleLowerCase().indexOf(hits[0].toLocaleLowerCase()):0;
    const offset=Math.max(0,start-Math.round(limit/4));
    return {kind,key,title:title.slice(0,160),offset,excerpt:text.slice(offset,offset+limit),...(text.length>limit&&{clipped:true})};
  });
}
export function checkReference(ref:ProjectReference,now:ContextItem[]){
  const source=now.find(s=>s.key===ref.key&&s.kind===ref.kind);
  if(!source)return {state:'missing' as const};
  const offset=source.text.startsWith(ref.excerpt,ref.offset)?ref.offset:source.text.indexOf(ref.excerpt);
  const valid=ref.clipped ? offset>=0 : source.text===ref.excerpt;
  return {state:valid?'same' as const:'changed' as const,source,offset};
}
export function changedReferences(turn:ProjectChatTurn,data:SourceData) {
  if(!turn.references?.length)return [];
  const now=discussionSources(data,turn);
  return turn.references.filter(ref=>checkReference(ref,now).state!=='same');
}
export function sourceContext(references?:ProjectReference[]) {
  return references?.map(ref=>({资料:ref.title,摘录:ref.excerpt,部分内容:ref.clipped}));
}
