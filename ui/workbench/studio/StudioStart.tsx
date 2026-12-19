import {useState,useRef,useId,useLayoutEffect} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {blankNote} from '../../../src/components/knowledge/noteDraft';
import {createStudio,submitStudio} from '../../../src/data/studioStore';
import {travelIntent,planIntent,type StudioMode} from '../../../src/data/travelStudio';
import {NewScheduleTodo} from '../ScheduleTodoComposer';
import {InkArt} from './InkArt';
import {AddMaterial,type Clip} from './AddMaterial';
import './studio.css';
import './composer.css';

const options=[
  {label:'记下灵感',hint:'从一张白纸开始',kind:'灵感笔记',placeholder:'写下一闪而过的想法…'},
  {label:'做研究报告',hint:'从数据到结论',kind:'研究报告',placeholder:'你在研究什么？已有哪些数据或资料？'},
  {label:'规划旅行',hint:'从想法到出发',kind:'旅行手册',placeholder:'想到哪里，想怎么玩？时间、兴趣或一张照片里的地点都可以…'},
  {label:'准备工作汇报',hint:'从进展到下一步',kind:'工作汇报',placeholder:'告诉我做了什么、进展和需要协调的事…'}
] as const;
const prompts=['想找一条冬天能拍雪景的铁路线','日本，想慢慢玩三天','分析开户用时变化'];
type Draft={intent:number;text:string;clips:Clip[]};
function readDraft(key:string):Draft{
  try{
    const raw=JSON.parse(sessionStorage.getItem(key)||'null');
    if(typeof raw?.text==='string'&&Array.isArray(raw.clips)&&raw.clips.every((m:Clip)=>typeof m?.body==='string'&&typeof m?.title==='string'&&typeof m.url==='string')&&
      Number.isInteger(raw.intent)&&raw.intent>=-1&&raw.intent<options.length)return raw;
  }catch{/* Session storage may be disabled. */}
  return {text:'',intent:-1,clips:[]};
}
export function StudioStart({open,dispatch}:{open:(id:string)=>void;dispatch?:(text:string)=>void}){
  const compact=!!dispatch;
  const key='quandeck.pending-capture.v1.'+(compact?'home':'notes');
  const [draft,update]=useState<Draft>(()=>readDraft(key));
  const {text,intent,clips}=draft;
  const [pending,busy]=useState(false),[adding,attach]=useState(false),[saved,cache]=useState(true);
  const field=useRef<HTMLTextAreaElement>(null),menu=useRef<HTMLDivElement>(null),menuId=useId();
  const lock=useRef(false);
  const {toast}=useWorkdeck();
  const value=text.trim(),travel=intent===2||(intent===-1&&travelIntent(value));
  function edit(patch:Partial<Draft>){
    const next={...draft,...patch};
    update(next);
    try{
      if(next.text||next.clips.length||next.intent!==-1)sessionStorage.setItem(key,JSON.stringify(next));
      else sessionStorage.removeItem(key);
      cache(true);
    }catch{cache(false)}
  }
  const reset=()=>edit({text:'',intent:-1,clips:[]});
  const choose=(i:number)=>{edit({intent:i===intent?-1:i});menu.current?.hidePopover();field.current?.focus()};
  useLayoutEffect(()=>{
    const box=field.current;
    if(box){box.style.height='0px';box.style.height=box.scrollHeight+'px'}
  },[text,compact]);
  async function start(mode:StudioMode|'record',i=intent){
    if(!value){field.current?.focus();return}
    if(lock.current)return;
    lock.current=true;busy(true);menu.current?.hidePopover();
    try{
      const note=await createStudio(blankNote(),value,i===2||i===-1&&travel,mode==='record',
        i===1?'研究报告':i===3?'工作汇报':i===0?'灵感笔记':undefined,clips);
      reset();
      if(mode!=='record')void submitStudio(note,mode,value).catch(error=>toast(error.message,'error'));
      open(note.id);
    }catch(error){toast(error instanceof Error?error.message:'笔记未保存，请重试','error')}
    finally{busy(false);lock.current=false}
  }
  const together=()=>void start(travel?(planIntent(value)?'plan':'consult'):'note');
  const payload=[value,...clips.map(c=>[c.url,c.body].filter(Boolean).join('\n'))].filter(Boolean).join('\n');
  return <section className={'qds-start'+(compact?' compact':'')} aria-label="帮你记">
    {!compact&&<h1><span className="qds-quill"><InkArt/></span>今天想记点什么？</h1>}
    <div className="qds-prompt">
      {compact&&<b><InkArt/>帮你记</b>}
      <textarea ref={field} rows={1} maxLength={6000} value={text} aria-label="写下想法" disabled={pending}
        onChange={e=>edit({text:e.target.value})} onKeyDown={e=>{
          if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing){e.preventDefault();together()}
        }}
        placeholder={options[intent]?.placeholder||(compact?'写下想法，或交代一件事…':'写下一闪而过的想法，或告诉我你想做什么…')}/>
      <div className="qds-actions">
        <button type="button" className="qds-action qds-attach" onClick={()=>attach(true)} aria-label="添加素材" title="添加素材">
          <Icon name={compact?'attachment':'plus'} size={compact?17:19}/></button>
        {!compact&&<><button type="button" className="qds-action qds-put" popoverTarget={menuId}>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><path d="M3 3h5v5H3zm9 0h5v5h-5zM3 12h5v5H3zm9 0h5v5h-5z"/></svg>
          {options[intent]?.kind||'生成'}<Icon name="chevron-down" size={12}/></button>
          <div className="qds-output-picker" id={menuId} ref={menu} popover="auto">
            {options.map(({kind},i)=><button type="button" key={kind} onClick={()=>value?void start(i===2?'plan':'write',i):choose(i)}>
              <InkArt index={i+1}/>{value?'生成':''}{kind}</button>)}
          </div></>}
        <span className="qds-local-draft">{saved?'本机草稿':'暂存本页'}</span>
        {compact&&<><NewScheduleTodo seed={payload} zone={Intl.DateTimeFormat().resolvedOptions().timeZone}
          onSaved={()=>{reset();toast('已加入日程')}}/>
          <button className="qds-action" onClick={()=>dispatch(payload)} type="button"><Icon name="send" size={15}/>发任务</button></>}
        <button type="button" className="qds-action qds-direct" disabled={pending} onClick={()=>void start('record')}>
          <Icon name="pencil" size={15}/>{compact?'记下':'直接记下'}</button>
        <button type="button" className="qr-primary-action" disabled={pending} onClick={together}>
          {pending?'正在记下':'一起梳理'}<span className="qds-up"><Icon name="arrow-right" size={16}/></span>
        </button>
      </div>
    </div>
    {!!clips.length&&<div className="qds-attached">{clips.map(c=><button type="button" key={c.id} title={'移除 '+c.title}
      onClick={()=>edit({clips:clips.filter(v=>v.id!==c.id)})}>{c.title}<Icon name="close" size={13}/></button>)}</div>}
    {!compact&&<><nav className="qds-options" aria-label="笔记类型">
      {options.map(({label,hint},i)=><button type="button" key={label} aria-pressed={i===intent}
        onClick={()=>choose(i)}><InkArt index={i+1}/><span><b>{label}</b><small>{hint}</small></span><Icon name="arrow-right" size={16}/></button>)}
    </nav>
    <div className="qds-inspire-prompt">试试看{prompts.map(s=><button type="button" key={s} onClick={()=>{edit({text:s,intent:-1});field.current?.focus()}}>{s}<Icon name="arrow-right" size={13}/></button>)}</div></>}
    {adding&&<AddMaterial existing={clips} close={()=>attach(false)} save={clip=>{edit({clips:[...clips,clip]});attach(false)}}/>}
  </section>;
}
