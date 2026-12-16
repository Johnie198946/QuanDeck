import {hashText} from './contentHash';
import {inputStamp,taskInputs} from './ledgerInputs';
import {projectProfile} from './projectUnderstanding';
import {projectEdition} from './projectOrigins';
import type {Snapshot} from './types';

import {fieldNames,metricNames,blankMetric,type Metric} from './ledgerFieldNames';
export {fieldGroups,fieldNames,metricNames,blankMetric,type Metric} from './ledgerFieldNames';

export type LedgerFields={
  id:string; projectId:string; key?:string; inputId?:string; revision:number; author:string; at:string;
  basis:string; values:Record<string,string>; metrics:Metric[];
  /** An explicit whole-set replacement. Never assume "latest input wins". */
  supersedesId?:string;
};
const aliases:Record<string,string>={
  背景:'problem',痛点:'problem',受众:'audience',用户:'audience',目标客户:'audience',范围:'inScope',不包含:'outOfScope',
  目标:'outcome',目标效果:'outcome',交付:'deliverable',成果:'deliverable',格式:'format',验收标准:'acceptance',
  截止时间:'due',截止日期:'due',预算:'budget',依赖:'dependency',约束:'constraints',资料来源:'evidence',风险点:'risk',
  新增要求:'change',变更:'change',影响:'impact',保密要求:'privacy',假设:'assumptions',待确认:'followup'
};
const lookup=new Map([...fieldNames].map(([key,label])=>[label,key]));
/** Suggestions are strictly labelled extracts. No inference from output, loose
 * keywords or approximate numbers. Preserve contradictions and input identity. */
export function labelledInputs(items:readonly {id:string;text?:string|null}[]){
  const rows:{field:string;value:string;sourceId:string}[]=[];
  const seen=new Set<string>();
  for(const item of items){
    let fence='';
    for(const raw of (item.text??'').split(/\r?\n/)){
      const mark=/^\s*(```|~~~)/.exec(raw)?.[1];
      if(mark){fence=fence===mark?'':fence||mark;continue;}
      if(fence)continue;
      const pair=/^\s*(?:[-*•]\s*)?(?:\*\*)?([\u3400-\u9fff]{2,10})(?:\*\*)?\s*[：:]\s*(?:\*\*)?(.{1,1000})$/.exec(raw);
      if(!pair)continue;
      const key=lookup.get(pair[1])??(Object.prototype.hasOwnProperty.call(aliases,pair[1])?aliases[pair[1]]:undefined);
      const value=pair[2].trim();
      if(!key||!value)continue;
      const id=JSON.stringify([key,value,item.id]);
      if(!seen.has(id))rows.push({field:key,value,sourceId:item.id});
      seen.add(id);
    }
  }
  return rows;
}

// Recheck the affected scope only. A later input never rewrites the reasons
// or values attached to an earlier input, even when both concern one field.
export function fieldBasis(s:Snapshot,key?:string,inputId?:string){
  const c=s.collaboration, row=key?c?.tasks[key]:undefined;
  const inputs=row?taskInputs(s,row):[];
  const p=s.project, profile=projectProfile(s);
  const input=inputId?inputs.find(i=>i.id===inputId):undefined;
  if(inputId && !input)throw Error('任务补充已移除或不属于当前任务。');
  return hashText(JSON.stringify([p.id,projectEdition(p),p.name,p.ownerName,p.deadline,profile,
    p.attachments?.map(f=>[f.id,f.sha256]),key,row?.specRevision,inputId,
    input?inputStamp(input):inputs.map(inputStamp)]));
}
export function currentFields(s:Snapshot,key?:string,inputId?:string){
  const rows=s.collaboration?.ledgerFields??[];
  for(let i=rows.length-1;i>=0;i--)if(rows[i].projectId===s.project.id && rows[i].key===key && rows[i].inputId===inputId)return rows[i];
}
export function workingFields(s:Snapshot){
  const byScope=new Map<string,LedgerFields>();
  for(const row of s.collaboration?.ledgerFields??[]){
    if(row.projectId!==s.project.id || row.key && !s.collaboration?.tasks[row.key]) continue;
    const scope=JSON.stringify([row.key,row.inputId]);
    const latest=byScope.get(scope);
    if(!latest||latest.revision<row.revision)byScope.set(scope,row);
  }
  const latest=[...byScope.values()];
  const replaced=new Map<string,string>();
  for(const row of latest){
    if(!row.inputId||!row.key||!row.supersedesId)continue;
    const prior=latest.find(item=>item.key===row.key&&item.id===row.supersedesId&&item.inputId&&item.inputId!==row.inputId);
    if(prior)replaced.set(prior.id,row.id);
  }
  return latest.map(row=>{
    const task=row.key && s.collaboration?.tasks[row.key];
    const missing=!!row.inputId && (!task||!taskInputs(s,task).some(i=>i.id===row.inputId));
    // A changed successor must not silently reactivate a superseded budget.
    const unresolved=!!row.supersedesId&&replaced.get(row.supersedesId)!==row.id;
    return {...row,replacedBy:replaced.get(row.id),stale:missing||unresolved||row.basis!==fieldBasis(s,row.key,row.inputId)};
  });
}
export function checkReplacement(s:Snapshot,key:string|undefined,inputId:string|undefined,
    supersedesId:unknown,reason?:string) {
  if(!key||!inputId){
    if(supersedesId!=null)throw Error('只能替代同一任务较早输入中的字段。');
    return;
  }
  const rows=workingFields(s).filter(row=>row.key===key);
  const current=rows.find(row=>row.inputId===inputId);
  if(current?.replacedBy)throw Error('本组字段已被替代，请修订后续输入。');
  if(supersedesId==null){
    if(current?.supersedesId&&!reason)throw Error('恢复旧版前请填写变更原因。');
    return;
  }
  const prior=rows.find(row=>row.id===supersedesId);
  const inputs=taskInputs(s,s.collaboration!.tasks[key]);
  const previous=inputs.find(i=>i.id===prior?.inputId);
  const next=inputs.find(i=>i.id===inputId);
  if(!prior || prior.replacedBy && prior.replacedBy!==current?.id || !previous || !next ||
      inputs.indexOf(previous)>=inputs.indexOf(next) || !(Date.parse(previous.at)<=Date.parse(next.at)))
    throw Error('被替代的记录已变化或不属于本任务的较早输入。');
  if(!reason)throw Error('替代整组字段前，请在补充与变更里填写变更原因。');
  return prior.id;
}
function checked(value:unknown,n:number){
  if(typeof value!=='string'||value.length>n)throw Error('字段格式或长度超出限制。');
  return value.trim();
}
export function readFieldDraft(data:Record<string,unknown>){
  const values:Record<string,string>={};
  if(!data.values || typeof data.values!=='object'||Array.isArray(data.values)||!Array.isArray(data.metrics)||data.metrics.length>40)
    throw Error('请检查项目字段，指标最多 40 项。');
  for(const [key,value] of Object.entries(data.values)){
    if(!fieldNames.has(key))throw Error('遇到未知的台账字段，请刷新后重试。');
    const text=checked(value,1000);
    if(text)values[key]=text;
  }
  const metrics=data.metrics.map(metric=>{
    if(!metric||typeof metric!=='object'||Array.isArray(metric)||Object.keys(metric).some(key=>!Object.prototype.hasOwnProperty.call(metricNames,key)))
      throw Error('指标字段无效。');
    const row=blankMetric();
    for(const key of Object.keys(row) as (keyof Metric)[])row[key]=checked(metric[key]??'',key==='evidence'?500:120);
    if(!row.name || !row.target)throw Error('每项指标须填写名称和目标值。');
    return row;
  });
  if(new Set(metrics.map(m=>m.name)).size!==metrics.length)throw Error('请用不同名称区分指标。');
  return {values,metrics};
}
