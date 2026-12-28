import {useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from '../../src/components/ui/Icon';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {useOutlineReview} from '../../src/components/projects/OutlineReview';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {Snapshot} from '../../src/data/types';
import type {subprojectOverview} from '../../src/data/projections/subprojects';
import './project-scope.css';

type Groups=ReturnType<typeof subprojectOverview>['groups'];

export function NewSubproject({snapshot,enter,close}:{snapshot:Snapshot;enter:(id:string)=>void;close:()=>void}){
  const {api,refreshProjects}=useWorkdeck();
  const [name,write]=useState('');
  const [error,fail]=useState('');
  const [busy,save]=useState(false);
  const pending=useRef(false);
  async function submit(){
    if(!name.trim()||pending.current)return;
    pending.current=true;save(true);fail('');
    try{
      const result=await api.updateProjectPlanning?.(snapshot.project.id,{
        kind:'subproject',action:'add',name:name.trim(),expectedRevision:snapshot.projectPlanning?.revision??0,
      });
      if(!result?.ok)throw Error(result?.message||'无法创建子项目，请重试。');
      // Select the ID returned by this transaction, even if another editor
      // has renamed the group or the stored display name was normalized.
      await refreshProjects();
      if(!result.subprojectId)throw Error('子项目已保存，请在项目中重新选择。');
      enter(result.subprojectId);
    }catch(e){fail(e instanceof Error?e.message:'创建失败，请重试。');}
    finally{pending.current=false;save(false);}
  }
  return createPortal(<ConfirmDialog title="新建子项目" subject={snapshot.project.name} className="qscope-dialog"
    text="子项目有自己的任务和日程，与主项目共用一份项目记忆。" confirmLabel="创建并进入"
    onConfirm={()=>void submit()} onClose={close} error={error} busy={busy} confirmDisabled={!name.trim()}>
    <input aria-label="子项目名称" autoFocus placeholder="子项目名称" maxLength={80} value={name} disabled={busy}
      onChange={e=>{write(e.target.value);fail('');}}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void submit();}}}/>
  </ConfirmDialog>,document.body);
}

export function ScopeActions({snapshot,create}:{snapshot:Snapshot;create:()=>void}){
  const {start}=useOutlineReview();
  const id=useId(),tray=useRef<HTMLDivElement>(null);
  function run(action:()=>void){
    tray.current?.hidePopover();
    action();
  }
  return <>
    <button type="button" className="qscope-trigger" popoverTarget={id} aria-label="子项目操作" aria-controls={id}>
      <Icon name="folder" size={15}/>子项目<Icon name="chevron-down" size={13}/>
    </button>
    <div ref={tray} className="qscope-popup" popover="auto" id={id} onBeforeToggle={event=>{
      if(event.newState!=='open')return;
      const rect=event.currentTarget.previousElementSibling!.getBoundingClientRect();
      const style=event.currentTarget.style;
      style.top=Math.max(8,Math.min(rect.bottom+6,window.innerHeight-124))+'px';
      style.left=Math.max(8,Math.min(rect.left,window.innerWidth-202))+'px';
    }}>
      <button type="button" onClick={()=>run(create)}><Icon name="plus" size={16}/>新建子项目</button>
      <button type="button" onClick={()=>run(()=>start(snapshot))}><Icon name="ask-ai" size={16}/>让 AI 拆分项目</button>
    </div>
  </>;
}

export function ScopeSelect({groups,selected,select}:{groups:Groups;selected?:string;select:(id?:string)=>void}){
  if(!groups.length)return null;
  return <label className="qscope-select">
    <Icon name="folder" size={15}/><span>{groups.find(group=>group.id===selected)?.name||'全部子项目'}</span>
    <Icon name="chevron-down" size={13}/>
    <select aria-label="筛选子项目" value={selected??''} onChange={e=>select(e.target.value||undefined)}>
      <option value="">整个项目</option>
      {groups.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
    </select>
  </label>;
}
