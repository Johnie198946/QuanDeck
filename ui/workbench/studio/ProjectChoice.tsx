import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {useId,useImperativeHandle,useRef,useState,type Ref} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {airplanePath} from '../../../src/data/maps/transportShapes';
import {ProjectFolder} from '../ProjectFolder';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {readDiscovery} from '../../../src/data/discoveryStore';
import {closeProposal,confirmProposal,pendingProject,ProjectAwaitingLink,refreshProposal} from '../../../src/data/studioProjectChoice';
import {projectAnswer,type ProjectAnswer,type ProjectProposal} from '../../../src/data/projections/studioProjects';
import {Projects,message,type Membership} from '../worknote/Projects';
import type {FormatSource} from './FormatPane';
import './project-choice.css';

// The landscape is decorative. It never implies a recommended destination or route.
const arc='M14 51C43 25 86 51 86 31C86 18 62 26 77 36S135 29 170 16';
function TripHorizon(){
  return <div className="qds-choice-horizon" aria-hidden="true">
    <svg viewBox="0 0 208 74" fill="none">
      <circle cx="136" cy="39" r="21" fill="var(--qd-violet)" opacity=".23"/>
      <path d="M0 74 61 54 75 57 104 42 113 45 131 33 158 49 183 42 208 51V74Z" fill="var(--qr-sienna)" opacity=".19"/>
      <path d="m119 41 12-8 14 8-8-2-3 3-4-4-5 3-1-2Z" fill="var(--qr-paper)"/>
      <path d="M22 74 70 63 91 65 127 54 144 57 174 43 184 45 208 31V74Z" fill="var(--qd-violet)" opacity=".25"/>
      <path d="M76 74Q145 71 165 64T208 52V74Z" fill="var(--qd-blue-deep)" opacity=".46"/>
      <path d="M108 74Q165 65 152 63T164 56Q146 60 158 63T139 74" fill="var(--qr-paper)"/>
      <path className="qds-choice-trail" d={arc}
        stroke="var(--qr-copper)" strokeWidth="1.25" strokeLinecap="round" strokeDasharray="2 4"/>
      <g className="qds-choice-jet" style={{offsetPath:'path("'+arc+'L182 12")'}}>
        <path d={airplanePath} transform="translate(-11 -11) scale(.92)" fill="var(--qr-copper)" stroke="var(--qr-copper)"/>
      </g>
    </svg>
  </div>;
}

function proposalTitle({unavailable,matches,trip,total}:ProjectProposal){
  if(unavailable)return '暂时无法读取项目';
  const [first]=matches;
  if(!first)return trip?'把这次旅行放进「帮你管」吗？':'要新建项目继续跟进吗？';
  if(trip&&matches.some(m=>m.resume)&&matches.some(m=>!m.resume))return '继续原计划，还是关联项目？';
  if(total>1)return '想继续哪一个？';
  if(first.legacy)return '要打开这份旅行攻略吗？';
  if(first.resume)return '要接着这份旅行计划聊吗？';
  if(first.task)return '是这个任务吗？';
  return first.scope.sub?'是这个子项目吗？':'是同一个项目吗？';
}

export type ProjectReply={receive:(value:string,sent:()=>void)=>boolean};
type Props={ref:Ref<ProjectReply>;note:KnowledgeNote;busy:boolean;composing:boolean;flush:FormatSource['flush'];openNote:(id:string,guide?:string)=>void;focus:()=>void};

export function ProjectChoice({ref,note,busy,composing,flush,openNote,focus}:Props){
  const {api,toast,refreshProjects,projectSnapshots}=useWorkdeck();
  const groupId=useId();
  const prompt=pendingProject(note);
  const [creating,create]=useState(false),[name,rename]=useState(prompt?.name||'');
  const [reference,browse]=useState<number>();
  const [error,warn]=useState(''),[pending,wait]=useState(false);
  const lock=useRef(false);
  const turn=note.studio?.turns.at(-1);
  const [created,remember]=useState('');
  const existing=prompt&&turn&&projectSnapshots.find(p=>p.project.id==='project-'+turn.id&&!p.project.deletedAt);
  const awaiting=created||existing?.project.name;
  const disabled=busy||pending;

  async function resolve(action:ProjectAnswer|{kind:'save'}|{kind:'refresh'},sent?:()=>void,refs?:Membership){
    if(lock.current||disabled||!prompt)return;
    warn('');
    if(composing&&!sent&&action.kind!=='dismiss'&&action.kind!=='refresh'){
      warn('输入框里还有内容，请先发送或清空再关联。');focus();return;
    }
    if(action.kind==='choose'){warn('请按名称或序号选择一个候选。');return}
    if(action.kind==='create'){
      if(awaiting){warn('这个项目已创建，可直接继续关联。');return}
      create(true);sent?.();return
    }
    if(action.kind==='reference'&&!refs){browse(action.index);sent?.();return}
    lock.current=true;wait(true);
    try{
      const current=await flush();
      if(!current||current.id!==note.id||current.studio?.turns.at(-1)?.id!==turn?.id||
         JSON.stringify(pendingProject(current))!==JSON.stringify(prompt))throw Error('笔记已更新，请重新核对。');
      if(action.kind==='refresh'){
        const saved=await refreshProposal(api,current);
        create(false);rename(pendingProject(saved)?.name||'');
      }else if(action.kind==='dismiss'){
        await closeProposal(current,'dismissed');
        toast(readDiscovery(note.id)?'暂不关联项目':'已保留为个人笔记',{noteId:note.id});focus();
      }else if(action.kind==='save'||'index' in action){
        const result=await confirmProposal(api,current,action.kind==='save'?{kind:'create',name:awaiting||name}:
          action.kind==='reference'&&refs?{kind:'reference',index:action.index,membership:refs}:
          {kind:'select',index:action.index});
        if(result.open)openNote(result.open,result.guide);
        else{
          toast(refs?'已引用所选材料，保留个人笔记':action.kind==='save'?awaiting?'已关联现有项目':'已创建并关联项目':'已关联「'+prompt.matches[action.index].path+'」',{noteId:note.id});
          if(action.kind==='save')void refreshProjects().catch(()=>toast('项目已保存，请重新打开查看。','error'));
          focus();
        }
      }
      sent?.();
    }catch(e){
      if(refs)throw e;
      if(e instanceof ProjectAwaitingLink){
        remember(e.projectName);create(false);
        void refreshProjects().catch(()=>{ /* The original request id remains valid. */ });
      }
      warn(message(e));
    }finally{lock.current=false;wait(false)}
  }
  useImperativeHandle(ref,()=>({receive(value,sent){
    if(!prompt)return false;
    if(lock.current)return true;
    const decision=projectAnswer(value,prompt);
    if(!decision)return false;
    // An answer to a question about dates, options or party size belongs to
    // the Agent unless it identifies the project unambiguously.
    if((turn?.dialogue||turn?.result?.clarification||/[?？]\s*$/u.test(turn?.result?.shape.answer||''))&&
       /^(?:是的?|对|确认|没错|不是|不用|[1-5一二三四五两])[，,。！!\s]*$/u.test(value))return false;
    void resolve(decision,sent);
    return true;
  }}));
  if(!prompt)return null;
  const {matches,total,unavailable,trip}=prompt;
  return <section className="qds-project-choice" role="group" aria-label="确认项目归属" aria-busy={pending}>
    <div className="qds-choice-head">
      <strong>{proposalTitle(prompt)}</strong>
      {trip&&!unavailable&&<>
        <span><Icon name={placeIcon(undefined,trip.destination||'')} size={14}/>{[trip.destination,trip.when].filter(Boolean).join(' · ')}</span>
        <TripHorizon/>
      </>}
    </div>
    {matches.map((item,index)=>{
      const id=groupId+'-'+index;
      const project=projectSnapshots.find(s=>s.project.id===item.scope.project)?.project;
      return <div className="qds-match" data-folder-preview="" key={item.stamp+(item.resume||'')}
        role="group" aria-labelledby={id} style={{animationDelay:index*55+'ms'}}>
        <span className="qds-choice-folder">
          <ProjectFolder id={item.scope.project} color={project?.color}/>
          {total>1&&<b>{index+1}</b>}
        </span>
        <div className="qds-choice-detail" id={id}>
          <div><strong>{item.path}</strong>
            {item.checkDates&&<span><Icon name="alert" size={12}/>请核对日期</span>}
          </div>
          {item.date&&<small><Icon name="calendar" size={13}/>{item.date}</small>}
        </div>
        <div className="qds-actions">
          <button className={item.resume?'qr-primary-action':'qds-action'} type="button" disabled={disabled}
            aria-describedby={id} onClick={()=>void resolve({kind:item.resume?'open':'bind',index})}>
            {item.resume?'继续原计划':item.task?'关联任务':item.scope.sub?'关联子项目':'关联项目'}
            <Icon name={item.resume?'diagonal-arrow':'arrow-right'} size={14}/>
          </button>
          <button className="qds-text" type="button" disabled={disabled} aria-describedby={id}
            onClick={()=>void resolve({kind:'reference',index})}>仅引用</button>
        </div>
      </div>;
    })}
    {total>matches.length&&<small className="qds-choice-limit">共 {total} 项，已列出前 {matches.length} 项。可补充项目名称缩小范围。</small>}
    <div className="qds-choice-end">
      {awaiting&&!unavailable?<div className="qds-actions">
        <button type="button" className="qds-action" disabled={disabled} onClick={()=>void resolve({kind:'save'})}>继续关联「{awaiting}」</button>
        <button type="button" className="qds-text" disabled={disabled} onClick={()=>void resolve({kind:'dismiss'})}>暂不关联</button>
      </div>:creating&&!unavailable?<form onSubmit={e=>{e.preventDefault();void resolve({kind:'save'})}}>
        <input aria-label="新项目名称" maxLength={80} autoFocus value={name} placeholder="输入新项目名称" disabled={disabled}
          onChange={e=>rename(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();create(false);focus()}}}/>
        <div className="qds-actions"><button type="submit" className="qds-action" disabled={disabled||!name.trim()}>创建并关联</button>
          <button type="button" className="qds-text" disabled={disabled} onClick={()=>{create(false);focus()}}>返回</button></div>
      </form>:<div className="qds-actions">
        {!unavailable&&<button type="button" disabled={disabled} className={matches.length?'qds-text':'qds-action'} onClick={()=>void resolve({kind:'create'})}><Icon name="plus" size={14}/>新建项目</button>}
        <button type="button" disabled={disabled} className="qds-text" onClick={()=>void resolve({kind:'dismiss'})}>暂不关联</button>
      </div>}
      {(unavailable||error)&&<div>{error&&<small role="alert">{error}</small>}
        <button type="button" disabled={disabled} className="qds-text" onClick={()=>void resolve({kind:'refresh'})}>重新查找</button></div>}
      {!unavailable&&<small>{readDiscovery(note.id)?'离开后清空。继续聊、收藏地点或关联项目时会保存为笔记。':
        note.studio?.kind==='travel'?'不关联也能继续聊，行程保存在当前笔记。':'关联后，项目可引用这篇笔记的会话摘要。'}</small>}
    </div>
    {reference!==undefined&&matches[reference]&&<div className="qd-writing">
      <Projects current={{refs:[]}} references initialScope={matches[reference].scope} skip={note.id} close={()=>browse(undefined)}
        save={refs=>resolve({kind:'reference',index:reference},undefined,refs)}/>
    </div>}
  </section>;
}
