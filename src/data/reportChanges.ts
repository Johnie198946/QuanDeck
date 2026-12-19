import {hashText} from './contentHash';
import type {ReportFact} from './workReport';

// Keep only change tokens next to the existing fact IDs. A removed note must
// not surface again through a copied label or excerpt in the change notice.
export function factStamp(f:ReportFact){
  return hashText(JSON.stringify([f.date,f.title,f.detail,f.kind,f.projectName,f.subprojectName,
    f.taskTitle,f.version,f.output,f.delivery,f.discarded,f.goal,f.nextSteps,f.unresolved])).slice(0,20);
}
export function reportChanges(ids:string[],stamps:string[]|undefined,live:ReportFact[],support:ReportFact[]=[]){
  const versions=new Map(ids.map((id,i)=>[id,stamps?.[i]]));
  const index=new Map([...support,...live].map(row=>[row.id,row]));
  const added=live.filter(row=>!versions.has(row.id));
  const removed=ids.filter(id=>!index.has(id)).length;
  const changed=ids.flatMap(id=>{
    const row=index.get(id),stamp=versions.get(id);
    return row&&stamp&&factStamp(row)!==stamp?[row]:[];
  });
  return {added,changed,removed,total:added.length+changed.length+removed};
}
