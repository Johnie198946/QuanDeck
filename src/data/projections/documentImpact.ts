import {noteChanges,type KnowledgeNote} from '../knowledgeNotes';
import {readingTextChanges} from '../noteTextEdits';
import {readableDocument,documentSpans} from '../documentText';
import {taskReference,type WorkDirectory} from './workWriting';
import {writingExcerpt} from '../projectMemoryFacts';
import {scopeKey,type WorkReference} from '../workNote';

type RevisionPair={before:string;after:string};
function visible(body:string){
  const safe=documentSpans(body).map(s=>s.code&&!s.card?'':body.slice(s.start,s.end)).join('');
  return readableDocument(safe).replace(/(?:file|data|blob|attachment):[^\s)]+/gi,'');
}
function excerpt(text:string,n=168){return text.replace(/\s+/g,' ').trim().slice(0,n)}
// Reconstruct one editing visit from the same splices the note history displays.
// Do not apply coordinates to a later version if the text no longer matches.
export function priorBody(note:KnowledgeNote){
  const changes=noteChanges(note);
  const last=changes.at(-1);
  if(!last)return;
  let i=changes.length-1;
  while(i>0&&(last.editVisit?changes[i-1].editVisit===last.editVisit:changes[i-1].at===last.at))i--;
  const edits=readingTextChanges(changes.slice(i)).filter(d=>d.field==='正文');
  if(!edits.length)return;
  let body=note.body;
  for(const edit of edits.reverse()){
    const pos=edit.offset;
    if(pos===undefined||body.slice(pos,pos+edit.after.length)!==edit.after)return;
    body=body.slice(0,pos)+edit.before+body.slice(pos+edit.after.length);
  }
  return body;
}
export function latestRevision(note:KnowledgeNote):RevisionPair|undefined{
  const old=priorBody(note)??note.studio?.generated?.body??note.history.at(-1)?.body;
  if(old===undefined||old===note.body)return;
  const a=visible(old),b=visible(note.body);
  if(a===b)return;
  let at=0;
  while(at<a.length&&a[at]===b[at])at++;
  const start=Math.max(0,at-55,a.lastIndexOf('\n',at-1)+1);
  // Keep neighbouring text out of a single-line edit: the next section
  // often still contains the exact figure we want to flag.
  let end=0;
  while(end<a.length-at&&end<b.length-at&&a[a.length-end-1]===b[b.length-end-1])end++;
  const span=(s:string)=>{
    const stop=s.indexOf('\n',s.length-end);
    return excerpt(s.slice(start,stop<0?undefined:stop));
  };
  return {before:span(a),after:span(b)};
}
// Exact previous values are candidates for review, never a global find/replace.
const measurable=/\d+(?:[-.:/]\d+)*(?:\s*(?:万元|亿元|元|小时|分钟|人次|人|家|名|个|项|天|日|月|年|场|笔|组|台|%|％|万|亿|次|GB|TB|ms|USD|JPY))?/gi;
const measureHits=(v:string)=>Array.from(v.matchAll(measurable),m=>({value:m[0].replace(/\s+/g,''),at:m.index!}));
const measures=(v:string)=>measureHits(v).map(m=>m.value);
function reduced(before:string,after:string){
  const counts=new Map<string,number>();
  for(const value of measures(after))counts.set(value,(counts.get(value)||0)+1);
  return measures(before).filter(value=>{
    const n=counts.get(value)||0;
    if(n){counts.set(value,n-1);return false}
    return value.length>=2;
  });
}
export function changedRefs(note:KnowledgeNote,dir?:WorkDirectory){
  if(!dir)return [];
  const refs=note.studio?.work?.refs??[];
  if(!refs.length)return [];
  const current=new Map(dir.projects.flatMap(p=>p.materials.map(r=>[r.key,r] as const)));
  // The default directory only presents the latest item. A newer update
  // doesn't invalidate an explicitly cited older piece of evidence.
  const missing=new Set(refs.filter(r=>!current.has(r.key)).map(r=>r.key));
  if(missing.size)for(const task of dir.tasks)for(const point of task.progress){
    const key=JSON.stringify([scopeKey(task.owner),point.id]);
    if(missing.has(key))current.set(key,taskReference(task,point));
  }
  return refs.flatMap(ref=>{
    const latest=current.get(ref.key);
    return latest?.text===ref.text&&latest.label===ref.label&&latest.title===ref.title?[]:[{ref,latest}];
  });
}
export function documentImpact(note:KnowledgeNote,dir?:WorkDirectory){
  const diff=latestRevision(note);
  const refs=changedRefs(note,dir);
  const pairs=[...diff?[diff]:[],...refs.flatMap(({ref,latest})=>latest?[{before:ref.text,after:latest.text}]:[])];
  const obsolete=new Set(pairs.flatMap(d=>reduced(d.before,d.after)));
  let section='正文';
  const related=visible(note.body).split(/\r?\n/).flatMap((line,i)=>{
    if(/^#{1,6}\s+/.test(line))section=line.replace(/^#+\s+/,'').slice(0,42);
    const hits=measureHits(line).filter(h=>obsolete.has(h.value));
    if(!hits.length)return [];
    const offset=hits[0].at,matches=hits.map(h=>h.value);
    return [{section,line:i+1,text:excerpt(line.slice(Math.max(0,offset-54))),matches}];
  });
  const info=note.studio?.work;
  const own=scopeKey(info?.owner);
  const updatedTasks=(dir?.tasks||[]).filter(t=>own&&scopeKey(t.owner)===own&&
    (measures(t.goal+' '+t.title).some(v=>obsolete.has(v))||
      Object.values(info?.deliveries||{}).some(d=>d.done&&!d.cancelled&&d.updates.some(u=>u.task===t.key&&u.version!==t.version))));
  return {diff,refs,related,updatedTasks};
}
export function revisionQuestion(note:KnowledgeNote,dir?:WorkDirectory,selection=false){
  const {diff,related,updatedTasks}=documentImpact(note,dir);
  const change=diff&&(
    !diff.before?'我新增了「'+diff.after+'」。':
    !diff.after?'我删除了「'+diff.before+'」。':
    '我把「'+diff.before+'」改为「'+diff.after+'」。'
  );
  if(selection)return [change,'请只修订选中的这段话，给我一段可替换的正文。保留原始依据，尚未发生的事请标明待确认。'].filter(Boolean).join('\n');
  const sections=[...new Set(related.map(row=>'「'+row.section+'」'))].slice(0,6);
  return [
    change,
    sections.length&&sections.join('、')+'里可能还保留了旧数值。',
    updatedTasks.length&&'请一并核对这些关联任务。\n'+updatedTasks.slice(0,6).map(t=>
      '· '+[t.title,t.status,writingExcerpt(t.progress.at(-1)?.text,85)].filter(Boolean).join(' · ')).join('\n'),
    note.studio?.work?.refs.length&&'以当前选定的参考资料为准。',
    '帮我检查这次修改会影响哪些数据、表格、结论和后续任务。请注明对应小节和原因，给出修订建议。保留原文和来源，待核实的地方单独说明，先别更改任务状态。'
  ].filter(Boolean).join('\n').slice(0,4300);
}
export function currentRefs(selected:WorkReference[],changes:ReturnType<typeof changedRefs>){
  return selected.map(r=>changes.find(v=>v.ref.key===r.key)?.latest??r);
}
