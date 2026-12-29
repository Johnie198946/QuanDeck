import { readableCriteria, type TaskRequirements } from './projections/taskRequirements';
import {blankMetric,fieldNames,metricNames,type Metric} from './ledgerFieldNames';
import {labelledInputs,type workingFields} from './ledgerFields';
import {hashText} from './contentHash';
import type {projectOrigins} from './projectOrigins';

import type {ApprovedOutline} from './projectOutlines';

type Origin=ReturnType<typeof projectOrigins>;
type RecordTask={
  key:string;outlineId?:string;title:string;specId:string;specRevision:number;goal?:string;criteria:string[];background?:string;
  authoredCriteria?:string[];criterionNotes?:TaskRequirements['criterionNotes'];
  delivery?:string;due?:string;dependencies:string[];reviewRequired?:boolean;
  inputs?:{id:string;text:string;selection?:{text:string};sourceAnswer?:unknown}[]
};
type Source={id:string;text?:string|null;reference?:boolean};
type Candidate={field:string;value:string;sourceId:string;reference?:boolean};
type Reviewed=ReturnType<typeof workingFields>;
type Entry={
  projectId:string;key?:string;inputId?:string;basis:string;
  values:Record<string,string>;metrics:Metric[];sources:Record<string,string[]>;
  candidates:Candidate[];conflicts:string[];metricConflicts:string[];
};
const metricKeys=Object.entries(metricNames) as [keyof Metric,string][];
const metricLabel=new Map(metricKeys.map(([key,name])=>[name,key]));
const clean=(s?:string|null)=>s?.trim().replace(/!\[[^\]]*\]\(attachment:[^)]+\)/gi,'').trim();
const uncertain=(value:string)=>/[?？]|可能|是否|考虑|待定|例如|或者|建议|假如|如果|假设|比如|据说|不确定|待查|待确认|待核实|尚未明确|未指定|^待补充$|^TBD$/iu.test(value);
function measured(line:string){
  if(!/^(?:[-*•]\s*)?指标\s*[:：]/.test(line.trim()))return;
  const row=blankMetric();
  const parts=line.trim().replace(/^[-*•]\s*/,'').split(/[|｜；;]/);
  for(const part of parts){
    const pair=/^\s*([^:：]{1,8})[:：]\s*(.+)$/.exec(part);
    const key=pair&&metricLabel.get(pair[1].trim());
    if(!key||!pair||row[key]||pair[2].trim().length>(key==='evidence'?500:120))return;
    row[key]=pair[2].trim();
  }
  if(row.name&&row.target&&!Object.values(row).some(uncertain))return row;
}

// Limited to declarative, explicit wording. Keep units, negation and
// conditions. No fuzzy numbers, inferred deadlines, or generated answers.
function clauses(text:string){
  const rows:[string,string][]=[];
  for(const raw of text.split(/[。；;！\n]/u)){
    const value=raw.trim().replace(/^[-*•]\s*/,'');
    if(!value||value.length>240||uncertain(value))continue;
    for(const [field,re] of [
      ['outOfScope',/^(?:本次)?(?:不包括|不涉及|不改(?!善|进)动?|不包含|不做|排除)/u],
      ['inScope',/^(?:本次)?(?:只做|仅限|仅针对|只包括|范围是|仅包括|只针对)/u],
      ['audience',/^(?:主要)?(?:面向|服务于|目标用户是)/u],
      ['budget',/^(?:总)?预算(?:上限|不得超过|不超过|控制在|最多|为|低于)[^。]*\d/u],
      ['acceptance',/^(?:最终)?(?:验收看|以.+为准|验收要求|验收时|验收标准是)/u],
      ['constraints',/^(?:务必|必须|不得|禁止|至少|最多|需要保证|不能超过)/u],
      ['deliverable',/^(?:本次)?(?:需交付|请交付|需提供|最终交付|交付物是|应提交)/u],
      ['outcome',/^(?:本次)?(?:我的目标是|目标是|我要完成|希望达到)/u],
      ['milestone',/^(?:月底|本周[一二三四五六日]|下周[一二三四五六日]|\d{1,2}月\d{1,2}[日号])(?:前|进行)?(?:评审|演示|验收|交付)/u],
    ] as const)if(re.test(value)){rows.push([field,value]);break;}
  }
  return rows;
}
function extract(source:Source){
  const candidates:Candidate[]=labelledInputs([source]).filter(row=>!uncertain(row.value)).map(row=>({...row,reference:source.reference}));
  const metrics:Metric[]=[];
  let fence='';
  for(const raw of (source.text??'').split(/\r?\n/)){
    const mark=/^\s*(```|~~~)/.exec(raw)?.[1];
    if(mark){fence=fence===mark?'':fence||mark;continue;}
    if(fence||/^\s*(?:>|<|\|)/.test(raw))continue;
    const metric=measured(raw);
    if(metric&&!source.reference)metrics.push(metric);
    else if(!/[:：]/u.test(raw))for(const [field,value] of clauses(raw))
      candidates.push({field,value,sourceId:source.id,reference:source.reference});
  }
  return {candidates,metrics};
}

/** The register is a projection of retained, versioned evidence, never a
 * second mutable source. Effective human revisions always own their scope. */
export function autoLedger(origins:Origin,tasks:RecordTask[],reviewed:Reviewed,plans:ApprovedOutline[]=[]){
  const {projectId,current}=origins;
  const scopes:Entry[]=[];
  const names=new Map(tasks.map(task=>[task.key,task.title]));
  const prior=new Set(reviewed.map(row=>JSON.stringify([row.key,row.inputId])));
  function record(sources:Source[],native:Record<string,string|null|undefined>,basis:unknown,key?:string,inputId?:string){
    if(prior.has(JSON.stringify([key,inputId])))return;
    const fields=new Map<string,Map<string,Set<string>>>();
    const metricValues=new Map<string,Map<string,Metric>>();
    const candidates:Candidate[]=[];
    function add(item:Candidate){
      const value=clean(item.value);
      if(!value||value.length>1000||!fieldNames.has(item.field))return;
      candidates.push({...item,value});
      if(item.reference)return;
      const group=fields.get(item.field)??new Map<string,Set<string>>();
      const ids=group.get(value)??new Set<string>();
      ids.add(item.sourceId);group.set(value,ids);fields.set(item.field,group);
    }
    for(const source of sources){
      const found=extract(source);
      for(const entry of found.candidates)add(entry);
      for(const metric of found.metrics){
        const matches=metricValues.get(metric.name)??new Map<string,Metric>();
        matches.set(JSON.stringify(metric),metric);metricValues.set(metric.name,matches);
      }
    }
    for(const [field,value] of Object.entries(native)){
      if(!value||uncertain(value)||/^\s*(?:>|<|\|)|```|~~~/m.test(value))continue;
      // Fallback prose is useful only when it is not itself a form.
      if(['outcome','problem','change'].includes(field)&&
        (fields.has(field)||/[:：\n]|```|~~~|^\s*>|!\[/.test(value)))continue;
      add({field,value,sourceId:'record:'+field});
    }
    const row:Entry={projectId,key,inputId,basis:hashText(JSON.stringify([projectId,key,inputId,basis,candidates,[...metricValues.values()].map(group=>[...group.keys()])])),
      values:{},metrics:[],sources:{},candidates,conflicts:[],metricConflicts:[]};
    for(const [field,group] of fields){
      if(group.size!==1){row.conflicts.push(field);continue;}
      const [[value,ids]]=[...group];
      row.values[field]=value;
      row.sources[field]=[...ids];
    }
    for(const [name,values] of metricValues){
      if(values.size!==1)row.metricConflicts.push(name);
      else if(row.metrics.length<40)row.metrics.push([...values.values()][0]);
    }
    if(candidates.length||metricValues.size)scopes.push(row);
  }
  // A confirmed answer follows the tasks it created. Only an exact, current
  // creation quote permits using it as project-wide background.
  const approved=new Map(plans.filter(plan=>plan.projectId===projectId).map(plan=>[plan.id,plan]));
  const answers=(plan?:ApprovedOutline)=>plan?.history.map(({answer},i)=>({id:'answer:'+plan.id+':'+i,text:answer}))??[];
  const quote=origins.origin.quote;
  const active=new Set(tasks.filter(t=>!t.reviewRequired).map(t=>t.outlineId));
  const initial=quote&&!quote.answerId?[...approved.values()].filter(plan=>active.has(plan.id)&&
    plan.sourceNoteId===quote.noteId&&plan.sourceLine===quote.line&&plan.text.trim()===quote.text.trim()&&
    plan.goalRevision===current.goalRevision).flatMap(answers):[];
  record([...initial,{id:'current-goal',text:current.goal},{id:'current-background',text:current.background},
    {id:'supplement',text:current.supplement},{id:'reference',text:current.reference,reference:true}],
    {outcome:current.goal,problem:current.background,due:current.deadline,change:current.supplement},
    [origins.revision,current.goalRevision]);
  for(const task of tasks){
    if(task.reviewRequired)continue;
    record([...answers(task.outlineId?approved.get(task.outlineId):undefined),{id:'goal',text:task.goal},{id:'background',text:task.background}],
      {outcome:task.goal||task.title,problem:task.background,acceptance:readableCriteria(task).join(' / '),deliverable:task.delivery,
        due:task.due,dependency:task.dependencies.map(id=>names.get(id)).filter(Boolean).join('、')},
      [task.specId,task.specRevision],task.key);
    for(const [i,input] of (task.inputs??[]).entries()){
      const text=input.selection?.text||input.text;
      // A receipt quote or arbitrary pasted selection is a reference only.
      const reference=!!input.sourceAnswer||!!input.selection;
      record([{id:input.id,text,reference}],{change:i>0&&!reference?text:undefined},input.id,task.key,input.id);
    }
  }
  return scopes;
}
