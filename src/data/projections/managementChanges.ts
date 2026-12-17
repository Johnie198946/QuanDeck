import {hashText} from '../contentHash';

type Kind='材料'|'交付'|'任务'|'跟进'|'概况';
type Source={id?:string;materialId?:string;taskId?:string;itemId?:string;logId?:string;title:string;status:string;at:string;body:string};
export interface ManagementRevision {
  key:string;
  digest:string;
}
export interface ManagementChange {
  kind:Kind;
  change:'新增'|'更新';
  sourceId:string;
}
export interface ManagementDelta {
  changed:ManagementChange[];
  removed:number;
}

/** Compare source objects, never the temporary S-numbers assigned to the
 * current organization. Persist only hashes. Removed titles stay private. */
export function managementRevisions(rows:Source[],previous?:ManagementRevision[]){
  const prior=new Map(previous?.map(row=>[row.key,row.digest]));
  const changed:ManagementChange[]=[];
  const basis=rows.map((row,index)=>{
    const kind:Kind=row.materialId?'材料':row.logId?'跟进':row.id?.startsWith('R')?'交付':row.taskId||row.id?'任务':'概况';
    const key=hashText(JSON.stringify([kind,row.materialId??row.logId??row.taskId??row.id,row.itemId]));
    const digest=hashText(JSON.stringify(row));
    const last=prior.get(key);
    if(previous&&last!==digest)changed.push({kind,change:last?'更新':'新增',sourceId:'S'+(index+1)});
    prior.delete(key);
    return {key,digest};
  });
  const delta=previous&&(changed.length||prior.size)?{changed,removed:prior.size}:undefined;
  return {basis,delta};
}
