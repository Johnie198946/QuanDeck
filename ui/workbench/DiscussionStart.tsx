import {useContext,useLayoutEffect,useRef,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {ChatAgent,useChatConnection} from '../../src/components/chat/ChatAgent';
import {ReplyAgent} from '../../src/components/ui/ReplyAgent';
import type {ProjectChatTurn} from '../../src/data/projectChatRecords';
import type {ProjectBranch} from '../../src/data/projections/projectBranches';
import {planningTask} from '../../src/data/projectPlanning';
import {DiscussionContext,taskFor} from './projectDiscussion';
import {ProjectSpacePlanning} from './ProjectSpacePlanning';

export function DiscussionStart({branches,choose,disabled}:{branches:ProjectBranch[];choose:(text:string)=>void;disabled:boolean}){
  const chat=useContext(DiscussionContext)!;
  const connection=useChatConnection();
  const {view,resources,target,total,done,appointments}=chat;
  const branch=taskFor(branches,target.scope);
  const row=resources.find(r=>r.key===target.resourceKey);
  const [planning,plan]=useState(false);
  const timeline=view==='agenda'||view==='timeline';
  const finished=branch?.tone==='done';
  const focus=branches.find(b=>b.tone==='warning'||b.tone==='interrupted');
  const scheduled=branch&&planningTask(branch.row.snapshot,branch.taskId,branch.itemId);
  const other=resources.find(r=>r.key===target.compareKey);
  const headline=target.passage?'这段原文怎么理解？':other?'两份资料说法一致吗？':branch?finished?'这项成果经得起核对吗？':'这项任务还差什么？':
    row?'这份资料能说明什么？':timeline?'哪些安排可能冲突？':
    view==='documents'?'从哪份资料开始？':focus?'先看需要关注的任务？':total>0&&done===total?'项目可以收尾了吗？':'下一步，先做什么？';
  const context=target.passage?target.passage.title:other?[row?.title,other.title].join('  /  '):branch?[branch.taskStatus||branch.status,branch.title].join(' · '):row?row.title:timeline?
    appointments+' 项日程 · '+(total-done)+' 项任务未完成':view==='documents'?resources.length+' 份资料与成果':
    [total+' 项任务',done+' 项已完成',resources.length?resources.length+' 份资料与成果':''].filter(Boolean).join(' · ');
  const prompts=target.passage?[
    ['解释这一段','请用简短的话解释所选原文，保留原有条件和限制。'],
    ['核对关键数字','请逐个核对这段原文里的数字、单位和适用范围。哪些还缺少证据？'],
  ]:other?[
    ['逐项比较','请逐项对照这两份资料，列出一致之处和冲突之处，注明每一条的原文出处。'],
    ['核对数字和单位','两份资料里的数字可以直接比较吗？请核对计量单位、规格和时间。'],
  ]:branch?[
    ['对照验收标准','请逐条对照这项任务的验收标准和已有成果，列出能确认的部分和缺少的证据。'],
    ['检查资料来源','这项任务用了哪些资料？请区分原始输入和已经核实的结论，标出还需要核对的地方。'],
  ]:row?[
    ['提取关键事实','请从这份资料中提取关键事实，逐条给出原文依据。没有正文时请明确说明。'],
    ['查找分歧','对照项目里已有的记录，这份资料有哪些不同的说法？哪些还不能确定？'],
  ]:timeline?[
    ['检查时间冲突','结合当前项目的任务排期和已知依赖，哪些安排可能冲突？缺少日期的请单列。'],
    ['梳理先后顺序','只看这个项目，哪些任务必须先做，哪些可以同时进行？请给出依据。'],
  ]:view==='documents'?[
    ['梳理交付物','项目已有的成果分别对应哪些任务？还有哪些交付物缺少依据？'],
    ['检查信息缺口','请根据项目记录，列出需要补充的资料和核对方法。'],
  ]:[
    [done===total&&total?'检查收尾条件':'找出下一步',done===total&&total?'请对照项目目标、成果和验收标准，哪些任务还缺少可以核对的依据？':'结合当前任务进展和依赖，建议我先做哪一件事？请说明原因。'],
    ['梳理项目进展','项目有哪些已完成的任务、需要我决定的事和可能延期的工作？'],
  ];
  return <section className="qdt-start" aria-label="建议问题">
    <ChatAgent><ReplyAgent pending size={34} connection={connection}/></ChatAgent>
    <h2>{headline}</h2><p>{context}</p>
    <div>{prompts.map(([label,text])=><button type="button" key={label} disabled={disabled} onClick={()=>choose(text)}>
      {label}<Icon name="diagonal-arrow" size={14}/></button>)}</div>
    {!branch&&!row&&focus&&!timeline&&view!=='documents'&&<button type="button" className="qdt-lead" onClick={()=>chat.select({scope:{taskId:focus.taskId,itemId:focus.itemId}})}>
      <Icon name="check-square" size={15}/><span>{focus.title}</span><Icon name="chevron-right" size={14}/></button>}
    {branch&&!finished&&!branch.task.manualClosure&&<button type="button" className="qdt-lead" onClick={()=>plan(true)}>
      <Icon name="calendar" size={15}/>{scheduled?.end?'预览排期调整':'安排任务日期'}<Icon name="chevron-right" size={14}/></button>}
    {planning&&branch&&<ProjectSpacePlanning branch={branch} onClose={()=>plan(false)} onSaved={()=>{plan(false);chat.showTimeline()}}/>}
  </section>;
}

export function DiscussionHistory({turns,branches,close}:{turns:ProjectChatTurn[];branches:ProjectBranch[];close:()=>void}){
  const chat=useContext(DiscussionContext)!;
  const [query,search]=useState('');
  const searchField=useRef<HTMLInputElement>(null);
  const rows=turns.filter(t=>t.status!=='guide').reverse().filter(t=>
    [t.question,t.reply?.text,taskFor(branches,t.scope)?.title].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  useLayoutEffect(()=>{searchField.current?.focus();},[]);
  return <section className="qdt-history" aria-label="对话历史" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();close()}}}>
    <header><h2>对话历史</h2><button type="button" aria-label="关闭历史" onClick={close}><Icon name="close" size={16}/></button></header>
    <input ref={searchField} type="search" aria-label="搜索对话" placeholder="搜索问题、回答或任务" value={query} onChange={e=>search(e.target.value)}/>
    {rows.length?<ol>{rows.map(t=><li key={t.id}><button type="button" onClick={()=>{close();chat.select({turnId:t.id,scope:t.scope,resourceKey:t.resourceKey,compareKey:t.compareKey})}}>
      <small>{t.at.slice(0,10)} · {taskFor(branches,t.scope)?.title||chat.resources.find(r=>r.key===t.resourceKey)?.title||'整个项目'}</small>
      <strong>{t.question}</strong></button></li>)}</ol>:<p>{query?'没有匹配的对话':'还没有提问记录'}</p>}
  </section>;
}
