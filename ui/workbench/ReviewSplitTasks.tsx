import {useState,useMemo,useRef} from 'react';
import type {Snapshot} from '../../src/data/types';
import {splitReviewRows} from '../../src/data/splitReview';
import {Icon} from '../../src/components/ui/Icon';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {OpenCollectionNote} from './ProjectSpaceCollection';

export function ReviewSplitTasks({snapshot,openNote}:{snapshot:Snapshot;openNote:OpenCollectionNote}){
  const {api,toast,refreshProjects}=useWorkdeck();
  const batches=useMemo(()=>{
    const rows=splitReviewRows(snapshot);
    return Array.from(new Set(rows.map(t=>t.breakdownKey)),key=>rows.filter(t=>t.breakdownKey===key));
  },[snapshot]);
  const [selected,setSelected]=useState<string[]>([]);
  const [confirm,setConfirm]=useState<string>();
  const [error,failed]=useState('');
  const [busy,wait]=useState(false);
  const pending=useRef(false);
  async function review(taskIds:string[],decision:'archive'|'keep'){
    if(pending.current)return;
    pending.current=true;wait(true);failed('');
    try {
      const result=await api.updateProjectPlanning?.(snapshot.project.id,{kind:'outline',expectedRevision:snapshot.projectPlanning?.revision??0,
        action:'review',decision,taskIds});
      if(!result?.ok)throw Error(result?.message||'核对失败，请重试。');
      toast((decision==='archive'?'已归档 ':'已保留 ')+taskIds.length+' 项任务');
      setSelected([]);setConfirm(undefined);
    }catch(error){failed(error instanceof Error?error.message:'核对失败。');}
    finally{await refreshProjects().catch(()=>failed('请重新打开项目查看清单。'));wait(false);pending.current=false;}
  }
  return <>{batches.map(tasks=>{
    const first=tasks[0],source=first.inputs![0].noteSource!,key=first.breakdownKey!;
    const ids=tasks.map(t=>t.id);
    const picked=ids.filter(id=>selected.includes(id));
    return <details key={key} className="qsub-review">
      <summary><Icon name="message-question" size={17}/><strong>核对历史拆分 · {tasks.length} 项</strong>
        <small>这些任务由同一次笔记拆分生成，尚未开始</small><Icon name="chevron-down" size={15}/></summary>
      <button type="button" className="qsub-quote" onClick={()=>openNote(source.noteId,source.todoId,source.lineIndex,source.selection?.quote,source.selection)}>
        <Icon name="bookmark" size={14}/><span>{source.selection?.quote||first.inputs![0].text.split('\n子项目')[0]}</span><Icon name="external" size={14}/></button>
      {tasks.map(task=><label key={task.id}><input type="checkbox" disabled={busy} checked={picked.includes(task.id)}
        onChange={e=>{setConfirm(undefined);setSelected(e.target.checked?[...picked,task.id]:picked.filter(id=>id!==task.id));}}/>
        <span>{task.title}</span><small>{snapshot.projectPlanning?.subprojects?.find(g=>g.id===task.subprojectId)?.name} · {task.owner==='agent'?'Agent':'我'}</small></label>)}
      <div className="qsub-tools">
        <button type="button" disabled={busy} onClick={()=>{setConfirm(undefined);setSelected(picked.length===ids.length?[]:ids);}}>{picked.length===ids.length?'取消全选':'全选'}</button>
        {confirm===key?<><span>归档 {picked.length} 项，保留原记录？</span>
          <button disabled={busy} type="button" onClick={()=>setConfirm(undefined)}>返回</button>
          <button type="button" disabled={busy} onClick={()=>void review(picked,'archive')}>确认归档</button></>:
        <><button type="button" disabled={busy||!picked.length} onClick={()=>setConfirm(key)}>归档所选</button>
          <button type="button" className="qsub-primary" disabled={busy||!picked.length} onClick={()=>void review(picked,'keep')}>保留到看板 {picked.length||''}</button></>}
      </div>
      {error&&<p role="alert">{error}</p>}
    </details>;
  })}</>;
}
