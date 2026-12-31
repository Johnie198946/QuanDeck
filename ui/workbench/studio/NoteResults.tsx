import {Icon} from '../../../src/components/ui/Icon';
import {workTaskKey} from '../../../src/data/projections/noteWorkThreads';
import {useSidebar} from './StudioInspector';
import './note-results.css';

// Open the actual thread and follow its latest public version. Only a
// deliberate choice of a historical turn should pin the reader in the past.
export function NoteResults(){
  const side=useSidebar();
  const activity=side?.activity;
  if(!side||!activity)return null;
  const results=activity.groups.flatMap(({rows})=>rows.flatMap(row=>{
    const latest=row.latest;
    if(!latest)return [];
    return [{title:row.heading??row.title,
      unread:!side.note.readReceiptIds?.includes(latest.id)&&activity.rows.some(r=>r.latest?.id===latest.id&&r.unread),
      id:'receipt:'+latest.id,at:latest.at,files:row.files?.length??0}];
  })).sort((a,b)=>b.at.localeCompare(a.at));
  const running=activity.rows.filter(r=>!r.latest&&!r.done&&r.live).map(r=>({
    id:workTaskKey(r.scope.project,r.task.id),title:r.title+' · '+r.status,unread:!!r.live?.pending,files:0,at:r.at,
  })).sort((a,b)=>b.at.localeCompare(a.at));
  const rows=[...results,...running];
  if(!rows.length)return null;
  const unread=rows.filter(r=>r.unread);
  const next=results.find(r=>r.unread)??results[0]??unread[0]??rows[0];
  const label=results.length?'结果':'进度';
  const count=results.length||running.length;
  return <div className="qnr-results" data-unread={unread.length||undefined}>
    <button type="button" className="qds-text" aria-label={'查看本篇'+label+' · '+count} title={'打开'+(unread.length?'未读':'最新')+label+' · '+next.title}
      onClick={()=>side.work({id:next.id})}><Icon name="inbox" size={15}/>{label} <span>{count}</span></button>
    {rows.length>1&&<label title="选择任务结果"><Icon name="chevron-down" size={13}/>
      <select aria-label="选择任务结果" value="" onChange={e=>side.work({id:e.currentTarget.value})}>
        <option disabled value="">本篇任务</option>
        {rows.map(row=><option key={row.id} value={row.id}>{row.unread?'● ':''}{row.title}{row.files?' · '+row.files+' 个附件':''}</option>)}
      </select>
    </label>}
  </div>;
}
