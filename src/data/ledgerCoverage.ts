import {fieldNames} from './ledgerFieldNames';
import type {taskOutputMap} from './ledgerMappings';
import type {workingFields} from './ledgerFields';
import {memoryExcerpt} from './projectMemoryFacts';

type Evidence=ReturnType<typeof taskOutputMap>[number];
type Source=Evidence['sources'][number];
type Trace=Source & {availableTo:string[];usedBy:string[];unselectedBy:string[];pendingFor:string[];reviewFor:string[]};

/** A reverse index of the actual versioned references. A current requirement
 * without any outgoing edge is visible too. No timestamp-based joins. */
export function sourceCoverage(task:{key:string;specId:string;specRevision:number;criteria:string[]},
    groups:ReturnType<typeof workingFields>,outputs:Evidence[]){
  const rows=new Map<string,Trace>();
  function register(source:Source){
    const known=rows.get(source.ref);
    if(known)return known;
    const row:Trace={...source,availableTo:[],usedBy:[],unselectedBy:[],pendingFor:[],reviewFor:[]};
    rows.set(source.ref,row);
    return row;
  }
  for(const output of outputs){
    for(const source of output.sources){
      const row=register(source);
      row.availableTo.push(output.id);
      if(output.usedSources.includes(source.ref))row.usedBy.push(output.id);
      else if(output.stale && output.manual?.sources?.includes(source.ref))row.reviewFor.push(output.id);
      else if(output.manual && !output.stale)row.unselectedBy.push(output.id);
      else row.pendingFor.push(output.id);
    }
  }
  // Even a manual task without an attachment, note or reply has a requirement.
  // A current requirement with no run has no outgoing edges.
  register({type:'requirement',id:task.specId,ref:'requirement:'+task.specId,current:true,
    label:'任务要求',version:task.specRevision});
  task.criteria.forEach((text,i)=>{
    const id=task.specId+'#'+i;
    register({type:'criterion',id,ref:'criterion:'+id,current:true,version:task.specRevision,
      label:'验收项 '+(i+1),value:memoryExcerpt(text,90)});
  });
  for(const group of groups){
    if(group.stale || group.replacedBy || group.key && group.key!==task.key)continue;
    const prefix=group.inputId?'补充':group.key?'任务':'项目';
    const scope={scope:group.key,inputId:group.inputId,current:true,version:group.revision};
    for(const [key,value] of Object.entries(group.values)){
      const id=group.id+'#'+key;
      register({...scope,id,ref:'field:'+id,type:'field',label:prefix+' · '+fieldNames.get(key),value:memoryExcerpt(value,90)});
    }
    group.metrics.forEach((metric,i)=>{
      const id=group.id+'#'+i;
      register({...scope,id,ref:'metric:'+id,type:'metric',label:prefix+'指标 · '+metric.name,value:'目标 '+metric.target+metric.unit});
    });
  }
  return [...rows.values()].sort((a,b)=>Number(b.current)-Number(a.current));
}
