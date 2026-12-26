import type {KnowledgeNote} from '../knowledgeNotes';
import {scopeKey,type WorkReference} from '../workNote';
import {writingExcerpt} from '../projectMemoryFacts';
import {arrangedTasks,inScope,taskReference,type WorkDirectory} from './workWriting';
import {revisionInput,reviewRange} from './documentRevisions';
import {analyzeImpact,contextFor,prominence,type Findings,type Impact,type ImpactEntry,type ImpactInput} from './impactAnalysis';
export type {Impact,ImpactEntry} from './impactAnalysis';

export function changedRefs(note:KnowledgeNote,dir?:WorkDirectory){
  if(!dir)return [];
  const refs=note.studio?.work?.refs??[];
  if(!refs.length)return [];
  const selected=new Set(refs.map(r=>r.key));
  const current=new Map<string,WorkReference>();
  for(const p of dir.projects)for(const r of p.materials)if(selected.has(r.key))current.set(r.key,r);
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

export function currentRefs(selected:WorkReference[],changes:ImpactInput['refs']){
  return selected.map(r=>changes.find(v=>v.ref.key===r.key)?.latest??r);
}

type Draft=Pick<KnowledgeNote,'title'|'body'>;
export function impactInput(note:KnowledgeNote,dir?:WorkDirectory,opened?:number,draft?:Draft):ImpactInput{
  const range=reviewRange(note,opened,!!draft);
  const info=note.studio?.work;
  const refs=changedRefs(note,dir);
  const tasks:ImpactInput['tasks']=[];
  if(info?.owner&&dir){
    const delivered=new Map<string,number>();
    for(const item of Object.values(info.deliveries??{})){
      if(item.done&&!item.cancelled)for(const u of item.updates){
        // A successful set_task_state increments the expected version itself.
        if(u.task&&u.version!==undefined)delivered.set(u.task,Math.max(delivered.get(u.task)??0,u.version+(u.state?1:0)));
      }
    }
    const linked=new Set(arrangedTasks(info,note.id,dir.tasks).map(t=>t.key));
    for(const t of dir.tasks){
      if(!inScope(t,info.owner))continue;
      const version=delivered.get(t.key);
      const changed=version!==undefined&&t.version!==undefined&&t.version>version;
      const connected=version!==undefined||linked.has(t.key);
      if(!connected&&(t.personal||scopeKey(t.owner)!==scopeKey(info.owner)))continue;
      tasks.push({key:t.key,version:t.version,title:t.title,status:t.status,goal:t.goal,deadline:t.deadline,
        changed,connected,progress:changed?writingExcerpt(t.progress.at(-1)?.text,130):undefined});
    }
  }
  return {id:note.id,revision:note.revision,owner:scopeKey(info?.owner),selected:info?.refs,range,
    text:revisionInput(note,range.from,draft),refs,tasks};
}

export function documentImpact(note:KnowledgeNote,dir?:WorkDirectory,opened?:number){
  return analyzeImpact(impactInput(note,dir,opened));
}

export function completedImpact(note:KnowledgeNote,stamp:string){
  return note.studio?.turns?.filter(t=>t.impact?.stamp===stamp&&t.result&&!t.error&&!t.stopped).at(-1);
}

export function canCheck(note:KnowledgeNote,draft?:Draft){
  const work=note.studio?.work;
  return note.studio?.kind!=='travel'&&!!(draft||note.changes?.length||note.history.length||
    note.studio?.generated||work?.refs.length||work?.deliveries);
}

export function impactEntry(note:KnowledgeNote,dir?:WorkDirectory,opened?:number,draft?:Draft,current?:Findings):ImpactEntry{
  if(draft&&draft.body===note.body&&draft.title===note.title)draft=undefined;
  if(!canCheck(note,draft))return 'hidden';
  let saved=draft?undefined:current;
  if(!draft&&!saved&&note.studio?.turns?.some(t=>t.impact?.revision===note.revision))
    saved=documentImpact(note,dir,opened);
  if(saved?.stamp&&completedImpact(note,saved.stamp))return 'reviewed';
  return prominence(saved??analyzeImpact(impactInput(note,dir,opened,draft),true));
}

export const impactQuestion='这次修改后，还有哪些地方需要同步？';
export function impactContext(note:KnowledgeNote,impact:Impact){
  return contextFor(note.title,note.studio?.work?.refs??[],impact);
}
