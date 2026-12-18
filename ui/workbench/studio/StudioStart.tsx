import {useState,useRef} from 'react';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {blankNote} from '../../../src/components/knowledge/noteDraft';
import {createStudio,submitStudio} from '../../../src/data/studioStore';
import {travelIntent,planIntent,type StudioMode} from '../../../src/data/travelStudio';
import {NewScheduleTodo} from '../ScheduleTodoComposer';
import './studio.css';

const options:{label:string;hint:string;icon:IconName;placeholder:string}[]=[
  {label:'记下灵感',hint:'从一句话开始',icon:'pencil',placeholder:'写下一闪而过的想法…'},
  {label:'做研究报告',hint:'从数据到结论',icon:'chart',placeholder:'你在研究什么？已有哪些数据或资料？'},
  {label:'规划旅行',hint:'从想法到出发',icon:'map',placeholder:'想到哪里，想怎么玩？时间、兴趣或一张照片里的地点都可以…'},
  {label:'准备工作汇报',hint:'从进展到下一步',icon:'table',placeholder:'告诉我做了什么、进展和需要协调的事…'}
];
export function StudioStart({open,dispatch}:{open:(id:string)=>void;dispatch?:(text:string)=>void}){
  const [intent,pick]=useState(-1),[text,change]=useState(''),[pending,busy]=useState(false);
  const field=useRef<HTMLTextAreaElement>(null);
  const lock=useRef(false);
  const {toast}=useWorkdeck();
  const value=text.trim(),travel=intent===2||(intent===-1&&travelIntent(value));
  const compact=!!dispatch;
  async function start(mode:StudioMode|'record'){
    if(!value){field.current?.focus();return}
    if(lock.current)return;
    busy(true);lock.current=true;
    try{
      const saved=await createStudio(blankNote(),value,travel,mode==='record',intent===1?'研究报告':intent===3?'工作汇报':intent===0?'灵感笔记':undefined);
      change('');pick(-1);
      if(mode!=='record')void submitStudio(saved,mode,value).catch(error=>toast(error.message,'error'));
      open(saved.id);
    }catch(error){toast(error instanceof Error?error.message:'笔记未保存，请重试','error')}
    finally{busy(false);lock.current=false}
  }
  const together=()=>void start(travel?(planIntent(value)?'plan':'consult'):'note');
  return <section className={'qds-start'+(compact?' compact':'')} aria-label="帮你记">
    {!compact&&<h2><span className="qds-quill"><Icon name="pencil" size={30}/></span>今天想记点什么？</h2>}
    <div className="qds-prompt">
      {compact&&<b><Icon name="pencil" size={17}/>帮你记</b>}
      <textarea ref={field} rows={compact?1:2} maxLength={6000} value={text} aria-label="写下想法"
        onChange={e=>change(e.target.value)} onKeyDown={e=>{
          if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing){e.preventDefault();together()}
        }}
        placeholder={options[intent]?.placeholder||(compact?'写下想法，或交代一件事…':'写下一闪而过的想法，或告诉我你想做什么…')}/>
      <div className="qds-actions">
        {compact?<><NewScheduleTodo seed={value} zone={Intl.DateTimeFormat().resolvedOptions().timeZone}
          onSaved={()=>{change('');toast('已加入日程')}}/>
          <button className="qds-action" onClick={()=>dispatch(value)} type="button"><Icon name="send" size={15}/>发任务</button></>:
        <button className="qds-action qds-put" disabled={pending} type="button" onClick={()=>void start(travel?'plan':'write')}>
          <Icon name={travel?'map':'box'} size={16}/>{travel?'生成旅行手册':intent>0?'生成'+(intent===1?'研究报告':'工作汇报'):'整理成文档'}</button>}
        <button type="button" className="qds-action" disabled={pending} onClick={()=>void start('record')}>
          <Icon name="pencil" size={14}/>{compact?'记下':'直接记下'}</button>
        <button type="button" className="qr-primary-action" disabled={pending} onClick={together}>
          {pending?'正在记下':'一起梳理'}<span className="qds-up"><Icon name="arrow-right" size={15}/></span>
        </button>
      </div>
    </div>
    {!compact&&<nav className="qds-options" aria-label="笔记类型">
      {options.map(({label,hint,icon},i)=><button type="button" key={label} aria-pressed={i===intent}
        onClick={()=>{pick(i===intent?-1:i);field.current?.focus()}}><Icon name={icon} size={24}/><span><b>{label}</b><small>{hint}</small></span><Icon name="external" size={12}/></button>)}
    </nav>}
  </section>;
}
