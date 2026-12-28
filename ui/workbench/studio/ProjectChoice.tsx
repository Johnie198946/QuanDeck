import {useImperativeHandle,useRef,useState,type Ref} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {readDiscovery} from '../../../src/data/discoveryStore';
import {closeProposal,confirmProposal,pendingProject,ProjectAwaitingLink,refreshProposal} from '../../../src/data/studioProjectChoice';
import {projectAnswer,type ProjectAnswer} from '../../../src/data/projections/studioProjects';
import {Projects,message,type Membership} from '../worknote/Projects';
import type {FormatSource} from './FormatPane';

export type ProjectReply={receive:(value:string,sent:()=>void)=>boolean};
type Props={ref:Ref<ProjectReply>;note:KnowledgeNote;busy:boolean;composing:boolean;flush:FormatSource['flush'];openNote:(id:string,guide?:string)=>void;focus:()=>void};

export function ProjectChoice({ref,note,busy,composing,flush,openNote,focus}:Props){
  const {api,toast,refreshProjects,projectSnapshots}=useWorkdeck();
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
  const {matches,total,unavailable}=prompt;
  const question=!matches.length?prompt.trip?'把这次旅行放进「帮你管」吗？':'要新建项目继续跟进吗？':
    total>1?'想继续哪一个？':matches[0].legacy?'要打开这份旅行攻略吗？':matches[0].resume?'要接着这份旅行计划聊吗？':matches[0].task?'是这个任务吗？':
    matches[0].scope.sub?'是这个子项目吗？':'是同一个项目吗？';
  return <section className="qds-project-choice" role="group" aria-label="确认项目归属">
    <strong>{unavailable?'暂时无法读取项目':question}</strong>
    {matches.map((item,index)=><div className="qds-match" key={item.stamp+(item.resume||'')}>
      <span><Icon name="folder" size={14}/>{total>1&&(index+1)+' · '}{item.path}{item.date&&' · '+item.date}{item.checkDates&&' · 请核对日期'}</span>
      <div className="qds-actions">
        <button className="qds-action" type="button" disabled={disabled} onClick={()=>void resolve({kind:item.resume?'open':'bind',index})}>
          {item.resume?'继续原计划':item.task?'关联任务':item.scope.sub?'关联子项目':'关联项目'}</button>
        <button className="qds-text" type="button" disabled={disabled} onClick={()=>void resolve({kind:'reference',index})}>仅引用</button>
      </div>
    </div>)}
    {total>matches.length&&<small>共 {total} 项，已列出前 {matches.length} 项。可补充项目名称缩小范围。</small>}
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
      note.studio?.kind==='travel'?'可以继续聊，行程会保存在这篇笔记中。':'关联后，项目可引用这篇笔记的会话摘要。'}</small>}
    {reference!==undefined&&matches[reference]&&<div className="qd-writing">
      <Projects current={{refs:[]}} references initialScope={matches[reference].scope} skip={note.id} close={()=>browse(undefined)}
        save={refs=>resolve({kind:'reference',index:reference},undefined,refs)}/>
    </div>}
  </section>;
}
