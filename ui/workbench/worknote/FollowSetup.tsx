import {useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {desktopHost} from '../../../src/integration/desktop';
import {TaskAgentPicker} from '../../../src/components/projects/TaskAgentPicker';
import {useConfiguredAgents,configuredAgentIdentity} from '../../../src/integration/configuredAgents';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {FollowIntent} from '../../../src/data/requestRouting';
import {dateInZone} from '../../../src/data/timeline';
import {readPaper} from '../../../src/data/workPaper';
import {followScope,locateTarget,validateSetup,nextWeekly,type FollowSetup,type FollowTarget,type FollowTrigger,type NoteFollow} from '../../../src/data/noteFollow';
import {ReviewDatePicker} from '../ReviewDatePicker';
import {I} from './common';
import {FollowDialog} from './FollowDialog';


export type FollowStart={target?:FollowTarget;intent?:FollowIntent;saved?:()=>void};
export const dateLabel=(n:number)=>new Date(n).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
export const followMessage=(e:unknown)=>(e instanceof Error?e.message:'跟进未保存，请重试。').replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'');
export const followHost=()=>{
 const host=desktopHost();
 if(!host?.changeNoteFollow)throw Error('请在最新版桌面客户端中开启跟进。');
 return host.changeNoteFollow;
};
export function enableFollow(note:KnowledgeNote,setup:FollowSetup){
 return followHost()({action:'create',noteId:note.id,revision:note.revision,scope:followScope(note),setup});
}
const presets={change:'有新材料',condition:'等材料到齐',weekly:'每周交付'};
const days='日一二三四五六';
function suggested(kind:FollowTrigger['kind'],target:FollowTarget){
 if(kind==='weekly')return '整理本周进展和遇到的问题，起草一份工作汇报，列出下周要做的事。';
 if(kind==='condition')return '';
 return target.kind==='matrix'?'核对这张表，只列出有新依据、需要更新的行。':
   target.kind==='quote'?'核对这段话，根据新材料提出修改建议。':'核对新材料与笔记的差异，整理需要补充的内容。';
}
export function FollowSetupDialog({note,start={},close,save,fresh=false,editing}:{
 note:KnowledgeNote;start?:FollowStart;close:()=>void;save:(setup:FollowSetup)=>Promise<void>;fresh?:boolean;editing?:NoteFollow;
}){
 const {snap,projectSnapshots}=useWorkdeck();
 const {reusableProfiles}=useConfiguredAgents(snap.agents);
 const agents=reusableProfiles.flatMap(p=>{
   const a=configuredAgentIdentity(p.tool,p);
   return p.connectionId?[{agentId:a.id,connectionId:p.connectionId,name:a.name}]:[];
 });
 const available=Object.assign(new Map(agents.map(a=>[a.agentId,a.name])),{
   identities:reusableProfiles.map(p=>configuredAgentIdentity(p.tool,p))
 });
 const {intent}=start;
 const owner=note.studio?.work?.owner;
 const project=[snap,...projectSnapshots].find(s=>s.project.id===owner?.project&&!s.project.deletedAt);
 const sub=project?.projectPlanning?.subprojects?.find(g=>g.id===owner?.sub);
 const options=useMemo(()=>{
   const rows:{target:FollowTarget;title:string}[]=[{target:{kind:'note'},title:'整篇笔记'}];
   if(start.target?.kind==='quote')rows.push({target:start.target,title:'选段 · '+start.target.selection.quote.slice(0,56)});
   for(const b of readPaper(note).blocks)if(b.type==='matrix')rows.push({target:{kind:'matrix',id:b.id},title:'表格 · '+b.text});
   const original=start.target;
   if(original?.kind==='matrix'&&!rows.some(o=>o.target.kind==='matrix'&&o.target.id===original.id))
     rows.push({target:original,title:'原表格已变更，请重新选择'});
   return rows;
 },[note,start.target]);
 const [index,pick]=useState(()=>Math.max(0,start.target?options.findIndex(o=>JSON.stringify(o.target)===JSON.stringify(start.target)):intent?.table&&options.length===2?1:0));
 const initial=intent?.trigger;
 const [kind,select]=useState<FollowTrigger['kind']>(initial?.kind??'change');
 const [keywords,type]=useState(initial?.kind==='condition'?initial.keywords:'');
 const [day,weekday]=useState(initial?.kind==='weekly'?initial.day:5);
 const [time,setTime]=useState(initial?.kind==='weekly'?initial.time:'16:00');
 const [include,setInclude]=useState(initial?.kind==='weekly'&&initial.project);
 const [agentId,chooseAgent]=useState(editing?.agent.agentId||agents.find(a=>a.agentId===snap.defaultAgent)?.agentId||agents[0]?.agentId||'');
 const [until,limit]=useState<string|undefined>(editing?.until),[calendar,display]=useState(false);
 const anchor=useRef<HTMLButtonElement>(null),lock=useRef(false);
 const [custom,change]=useState<string|undefined>(intent?.goal);
 const [error,warn]=useState(''),[saving,wait]=useState(false);
 const target=options[kind==='weekly'?0:index].target;
 const trigger:FollowTrigger=kind==='condition'?{kind,keywords}:kind==='weekly'?{kind,day,time,project:include}:{kind};
 const goal=custom??suggested(kind,target);
 const today=dateInZone(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone);
 const agent=agents.find(a=>a.agentId===agentId);
 const welcome=editing?'保存更改':fresh?'保存笔记并开启跟进':'确认跟进';
 const canRun=!!desktopHost()?.changeNoteFollow&&!!agent;
 const location=useMemo(()=>{
   try{return locateTarget(note,target)}catch{return undefined}
 },[note,target]);
 const table=location?.matrix?location:undefined;
 async function submit(){
   if(!agent||lock.current)return;
   wait(true);lock.current=true;warn('');
   try{await save(validateSetup(note,{target,goal,trigger,agent,until:kind==='condition'?undefined:until},Date.now()));start.saved?.()}
   catch(e){warn(followMessage(e))}
   finally{lock.current=false;wait(false)}
 }
 return createPortal(<div className="qd-writing qfollow">
  <FollowDialog kind="setup" title={editing?'修改跟进':'设置跟进'} busy={saving} close={()=>{if(!lock.current)close()}} cancel foot={<>
   {error&&<p role="alert">{error}</p>}
   <button type="button" className="primary" disabled={saving||!canRun||!location||!goal.trim()||kind==='condition'&&!keywords.trim()||kind==='weekly'&&!time}
     onClick={()=>void submit()}>{saving?'正在保存…':welcome}</button>
  </>}>
   <div className="qf-form">
    <div className="qf-modes" data-mode={kind} role="group" aria-label="何时执行">{(Object.keys(presets) as FollowTrigger['kind'][]).map(k=>
      <button key={k} type="button" aria-pressed={kind===k} onClick={()=>{select(k);warn('')}}>
       <I n={k==='weekly'?'calendar':k==='change'?'refresh':'inbox'} size={16}/>{presets[k]}
      </button>)}</div>
    <div className="qf-trigger" key={kind}>
     {trigger.kind==='change'&&<p>笔记有新材料时，自动核对并提出修改建议。</p>}
     {trigger.kind==='condition'&&<label className="qf-field">等什么材料
      <input value={keywords} onChange={e=>type(e.target.value)} maxLength={80} placeholder="例如，财务报价"/>
      <small>关键词用空格分开，同一条新材料全部匹配后执行一次。</small>
     </label>}
     {trigger.kind==='weekly'&&<div className="qf-line qf-time">
      <select aria-label="每周几" value={day} onChange={e=>weekday(Number(e.target.value))}>
       {[1,2,3,4,5,6,0].map(n=><option key={n} value={n}>每周{days[n]}</option>)}
      </select>
      <input type="time" aria-label="交付时间" value={time} onChange={e=>setTime(e.target.value)}/>
      {time&&<small>首次 {dateLabel(nextWeekly(trigger,Date.now()))}（本机时间）</small>}
     </div>}
    </div>
    <label className="qf-field">希望 Agent 做什么
     <textarea aria-label="跟进要求" rows={3} maxLength={800} value={goal} onChange={e=>change(e.target.value)}
       placeholder="例如，按新增报价重算 ROI，写清公式和假设。"/>
    </label>
    <div className="qf-settings">
     <div className="qf-setting">
      <span><I n={table?'table':target.kind==='quote'?'paragraph':'document'}/>跟进对象</span>
      {!fresh&&kind!=='weekly'&&options.length>1?<label className="qf-select">
       <select aria-label="跟进对象" value={index} onChange={e=>pick(Number(e.target.value))}>
        {options.map((o,i)=><option key={i} value={i}>{o.title}</option>)}
       </select><I n="chevron-down" size={13}/>
      </label>:<span className="qf-note">{fresh?'新笔记':note.title||'整篇笔记'}</span>}
     </div>
     {!location&&<p role="alert">原位置已改变，请重新选择跟进对象。</p>}
     {table&&<div className="qf-target" key={table.stamp}><span>{table.rows[0].join('　/　')}</span><small>{table.rows.length-1} 行</small></div>}
     {target.kind==='quote'&&<blockquote>{target.selection.quote}</blockquote>}
     {kind==='weekly'&&!!owner&&!!project&&<label className="qf-choice">
       <input type="checkbox" checked={include} onChange={e=>setInclude(e.target.checked)}/>
       同时汇总「{project.project.name}{sub&&' / '+sub.name}」的本周任务与进展
     </label>}
     <div className="qf-setting">
      <span><I n="user"/>执行 Agent</span>
      <TaskAgentPicker available={available} label="执行 Agent" value={agentId} change={chooseAgent} busy={saving}/>
     </div>
     {kind!=='condition'&&<div className="qf-setting">
      <span><I n="calendar"/>结束日期</span>
      <button ref={anchor} type="button" className="qf-date" onClick={()=>display(true)} aria-haspopup="dialog">
       {until?'截至 '+until:'手动结束'}<I n="chevron-down" size={13}/>
      </button>
      {calendar&&anchor.current&&<ReviewDatePicker anchor={anchor.current} title="跟进截止日期" value={until||today} min={today} today={today}
        onApply={s=>limit(s)} onClear={()=>limit(undefined)} onClose={()=>display(false)}/>}
     </div>}
    </div>
    <div className="qf-scope">
     <p><I n="check-circle" size={15}/>修改需你确认{target.kind==='note'?'，采纳后追加到文末':''}。桌面端重开后会补查。</p>
     <p>{fresh?'新笔记':note.title||'当前笔记'} · {target.kind==='note'?'正文、补充材料和图片摘录':(target.kind==='matrix'?'这张表':'这个选段')+'和新增的正文、补充材料及图片摘录'}</p>
     {kind==='weekly'&&<p>{!project&&'汇总项目进展需先关联项目。'}无可用材料时跳过本次。</p>}
     {editing&&<p>更换条件或对象后，从保存时算起。{editing.paused&&'保存后仍为暂停状态。'}</p>}
    </div>
    {!canRun&&<p role="alert">{!desktopHost()?.changeNoteFollow?'请在最新版桌面客户端中开启跟进。':'请先在设置中连接一个 Agent。'}</p>}
   </div>
  </FollowDialog>
 </div>,document.body);
}
