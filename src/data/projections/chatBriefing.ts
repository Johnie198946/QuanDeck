import type {Citation,Query,Reading} from '../chat/catalog';
import type {WorkspaceData} from './chatSources';

type Read=(data:WorkspaceData,q:Query,limit:number,offset:number,ids:(order:string[])=>void)=>Reading;

/** Each section contributes a ranked queue. Merge the lightweight identifiers across
 * pages first so an overlapping record never uses two slots or two checkbox keys. */
export function readBriefing(data:WorkspaceData,query:Query,limit:number,offset:number,read:Read):Reading{
  const queues:string[][]=[];
  const parts=(query.parts||[]).map((part,i)=>{
    queues[i]=[];
    return read(data,{...part,projectIds:query.projectIds||part.projectIds,notes:query.notes||part.notes,focus:query.focus},
      limit+offset,0,ids=>{queues[i]=ids});
  });
  const agenda=parts.some(p=>p.query.kind==='summary');
  const weight=(part:Reading)=>part.query.kind==='summary'?5:agenda&&part.query.kind==='travel'?2:1;
  const order=parts.flatMap((p,i)=>Array<number>(weight(p)).fill(i));
  const seen=new Set<string>(),page=new Set<string>();
  const indexes=parts.map(()=>0);
  while(queues.some((queue,i)=>indexes[i]<queue.length)){
    for(const i of order){
      const ids=queues[i];
      while(indexes[i]<ids.length&&seen.has(ids[indexes[i]]))indexes[i]++;
      if(indexes[i]>=ids.length)continue;
      const id=ids[indexes[i]++];
      if(seen.size>=offset&&page.size<limit)page.add(id);
      seen.add(id);
    }
  }
  const unique=new Map<string,Citation>();
  const selected=parts.map(p=>{
    const matches=p.matches.filter(m=>page.has(m.id)).map(m=>{
      if(!unique.has(m.id))unique.set(m.id,m);
      return unique.get(m.id)!;
    });
    return {...p,matches};
  });
  const warnings=[...new Set(parts.flatMap(p=>p.warnings))].filter(message=>
    !query.focus?.every(id=>unique.has(id))||!message.startsWith('部分所选来源'));
  const summary=selected.map(p=>p.summary+' 本页 '+p.matches.length+' 条。').join('\n');
  return {query,matches:[...unique.values()],parts:selected,total:seen.size,summary,warnings};
}
