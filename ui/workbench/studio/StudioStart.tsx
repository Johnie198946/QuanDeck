import {useWorkspaceChat} from '../../../src/components/chat/context';
import {routesToWorkspace} from '../../../src/data/chat/commands';
import {asksForCard} from '../../../src/data/sentenceProjection';
import {CardButton,SentenceMaker} from '../../../src/components/knowledge/SentenceMaker';
import {PromptButton} from '../../../src/components/ui/ai/PromptButton';
import {PromptField} from '../../../src/components/ui/ai/PromptField';
import {useState,useRef,useId} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {blankNote} from '../../../src/components/knowledge/noteDraft';
import {studioIntents as options} from '../../../src/data/studioIntents';
import {createStudio,submitStudio} from '../../../src/data/studioStore';
import {Radial,toolNames,type WritingTool} from '../worknote/Radial';
import {TripSetup} from './TripSetup';
import {suggestBrief,type TripBrief} from '../../../src/data/tripBrief';
import {travelIntent,type StudioMode} from '../../../src/data/travelStudio';
import {NewScheduleTodo} from '../ScheduleTodoComposer';
import {InkArt} from './InkArt';
import {AddMaterial,type Clip} from './AddMaterial';
import {Projects,type Membership} from '../worknote/Projects';
import {writingDirectory} from '../../../src/data/projections/workWriting';
import {requestWork} from '../../../src/data/workRequest';
import '../worknote/worknote.css';
import './studio.css';
import './composer.css';


const prompts=['想找一条冬天能拍雪景的铁路线','日本，想慢慢玩三天','分析开户用时变化'];
type Draft={tool?:Exclude<WritingTool,'card'|'calendar'>;intent:number;text:string;clips:Clip[];work?:Membership};
function readDraft(key:string):Draft{
  try{
    const raw=JSON.parse(sessionStorage.getItem(key)||'null');
    if(typeof raw?.text==='string'&&Array.isArray(raw.clips)&&raw.clips.every((m:Clip)=>typeof m?.body==='string'&&typeof m?.title==='string'&&typeof m.url==='string')&&
      Number.isInteger(raw.intent)&&raw.intent>=-1&&raw.intent<options.length)return raw;
  }catch{/* Session storage may be disabled. */}
  return {text:'',intent:-1,clips:[]};
}
export function StudioStart({open,dispatch,onNotes}:{open:(id:string)=>void;onNotes?:()=>void;dispatch?:(text:string)=>void}){
  const compact=!!dispatch;
  const [setup,configure]=useState<TripBrief>();
  const [card,makeCard]=useState(false);
  const key='quandeck.pending-capture.v1.'+(compact?'home':'notes');
  const [draft,update]=useState<Draft>(()=>readDraft(key));
  const {text,intent,clips}=draft;
  const [pending,busy]=useState(false),[adding,attach]=useState(false),[saved,cache]=useState(true);
  const field=useRef<HTMLTextAreaElement>(null),menu=useRef<HTMLDivElement>(null),menuId=useId();
  const lock=useRef(false);
  const {toast,projectSnapshots}=useWorkdeck();
  const [targets,show]=useState<'refs'|'owner'>();
  const work=draft.work||{refs:[]},project=projectSnapshots.find(p=>p.project.id===work.owner?.project);
  const name=project?.projectPlanning?.subprojects?.find(g=>g.id===work.owner?.sub)?.name||project?.project.name;
  const value=text.trim(),travel=intent===2||(intent===-1&&travelIntent(value));
  function edit(patch:Partial<Draft>){
    const next={...draft,...patch};
    update(next);
    try{
      if(next.text||next.clips.length||next.intent!==-1||next.work||next.tool)sessionStorage.setItem(key,JSON.stringify(next));
      else sessionStorage.removeItem(key);
      cache(true);
    }catch{cache(false)}
  }
  const reset=()=>edit({text:'',intent:-1,clips:[],work:undefined,tool:undefined});
  const choose=(i:number)=>{edit({intent:i===intent?-1:i,tool:undefined});menu.current?.hidePopover();field.current?.focus()};
  async function start(mode:StudioMode|'record',i=intent,trip?:TripBrief){
    if(mode!=='record'&&!draft.tool&&(i===2||i===-1&&travel)&&!trip){
      menu.current?.hidePopover();configure(suggestBrief(value));return;
    }
    const question=value||(trip?'想去'+trip.destination+'，'+trip.when+'，'+trip.companions+'。一起看看有哪些玩法。':'');
    if(!question){field.current?.focus();return}
    if(lock.current)return;
    lock.current=true;busy(true);menu.current?.hidePopover();
    try{
      const direct=mode==='record';
      const membership=direct||mode==='note'&&!!(draft.work||draft.tool)?work:undefined;
      const format=options[i]?.kind;
      const note=await createStudio(blankNote(),question,!!trip,direct,
        format==='旅行手册'?undefined:format,clips,undefined,membership,trip);
      reset();
      open(note.id);
      if(!direct){
        const input=membership?requestWork(note,writingDirectory(projectSnapshots,[]),question,draft.tool):undefined;
        void submitStudio(note,mode,question,undefined,input).catch(error=>toast(error.message,'error'));
      }
    }catch(error){if(trip)throw error;toast(error instanceof Error?error.message:'笔记未保存，请重试','error')}
    finally{busy(false);lock.current=false}
  }
  const chat=useWorkspaceChat();
  const together=()=>{
    if(chat&&intent===-1&&!draft.tool&&!draft.work&&!clips.length&&routesToWorkspace(value,'start')){
      chat.ask(value);reset();return;
    }
    return draft.tool?void start('note'):asksForCard(value)?
    makeCard(true):void start(travel?'ideas':'note');
  };
  const payload=[value,...clips.map(c=>[c.url,c.body].filter(Boolean).join('\n'))].filter(Boolean).join('\n');
  return <section className={'qds-start'+(compact?' compact':'')} aria-label="帮你记">
    {!compact&&<h1><span className="qds-quill"><InkArt/></span>今天想记点什么？</h1>}
    <div className="qds-prompt" data-slot="prompt-box">
      {compact&&<button type="button" className="qds-home-notes" aria-label="打开帮你记" onClick={onNotes}><InkArt/>帮你记</button>}
      <div className="qds-capture-tools"><Radial seed={text} pick={tool=>{edit({tool,intent:-1});field.current?.focus()}} card={()=>makeCard(true)}/>
        {draft.tool&&<button className="qds-text" type="button" onClick={()=>edit({tool:undefined})}>{toolNames[draft.tool]}<Icon name="close" size={12}/></button>}
      </div>
      <PromptField hints={intent<0 ? compact?['帮我把想法整理成一篇笔记…','把今天要做的事排进日程…']:['给我一份旅行计划，想慢慢逛几天…','帮我把零散的进展整理成汇报…']:undefined} ref={field} rows={1} maxLength={6000} value={text} aria-label="写下想法" disabled={pending}
        onChange={e=>edit({text:e.target.value})} onKeyDown={e=>{
          if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode!==229){e.preventDefault();if(!e.repeat)together()}
        }}
        placeholder={options[intent]?.placeholder||(compact?'写下想法，或交代一件事…':'写下一闪而过的想法，或告诉我你想做什么…')}/>
      <div className="qds-actions">
        <button type="button" className="qds-action qds-attach" onClick={()=>attach(true)} aria-label="添加素材" title="添加素材">
          <Icon name={compact?'attachment':'plus'} size={compact?17:19}/></button>
        {!compact&&<><button type="button" className="qds-action qds-put" popoverTarget={menuId}>
          <Icon name="grid" size={15}/>
          {options[intent]?.kind||'生成'}<Icon name="chevron-down" size={13}/></button>
          <div className="qds-output-picker" id={menuId} ref={menu} popover="auto">
            {options.map(({kind},i)=><button type="button" key={kind} onClick={()=>value?void start(i===2?'ideas':'write',i):choose(i)}>
              <InkArt index={i+1}/>{i===2?'规划旅行':(value?'生成':'')+kind}</button>)}
          </div></>}
        {!saved&&<span role="status">暂存本页</span>}
        {compact&&<><NewScheduleTodo seed={payload} zone={Intl.DateTimeFormat().resolvedOptions().timeZone}
          onSaved={()=>{reset();toast('已加入日程')}}/>
          <button className="qds-action" onClick={()=>dispatch(payload)} type="button"><Icon name="plane" size={15}/>发任务</button></>}
        {!compact&&<CardButton open={()=>makeCard(true)} disabled={pending}/>}
        <button type="button" className="qds-action qds-direct" disabled={pending} onClick={()=>void start('record')}>
          <Icon name="pencil" size={15}/>{compact?'记下':'直接记下'}</button>
        <PromptButton type="button" className="qr-primary-action" disabled={pending} onClick={together}
          glyph={compact?'enter':'send'} size={compact?14:18}>{pending?'正在记下':draft.tool?toolNames[draft.tool]:'一起梳理'}</PromptButton>
      </div>
    </div>
    {!compact&&<div className="qdw-setup"><button type="button" onClick={()=>show('owner')} aria-label={'所属项目'+(name?' · '+name:'')}>
      <Icon name="folder" size={15}/><span>{name||'选择所属项目'}</span><Icon name="chevron-down" size={12}/></button>
      <button type="button" onClick={()=>show('refs')}><Icon name="attachment" size={14}/>参考项目{work.refs.length?' · '+work.refs.length:''}</button></div>}
    {targets&&<div className="qd-writing"><Projects current={work} references={targets==='refs'} close={()=>show(undefined)} save={work=>edit({work})}/></div>}
    {!!clips.length&&<div className="qds-attached">{clips.map(c=><button type="button" key={c.id} title={'移除 '+c.title}
      onClick={()=>edit({clips:clips.filter(v=>v.id!==c.id)})}>{c.title}<Icon name="close" size={13}/></button>)}</div>}
    {!compact&&<><nav className="qds-start-options" aria-label="笔记类型">
      {options.map(({label,hint},i)=><button type="button" key={label} aria-pressed={i===intent}
        onClick={()=>choose(i)}><InkArt index={i+1}/><span><b>{label}</b><small>{hint}</small></span><Icon name="diagonal-arrow" size={15}/></button>)}
    </nav>
    <div className="qds-inspire-prompt">试试看{prompts.map(s=><button type="button" key={s} onClick={()=>{edit({text:s,intent:-1});field.current?.focus()}}>{s}<Icon name="diagonal-arrow" size={13}/></button>)}</div></>}
    {setup&&<TripSetup initial={setup} close={()=>configure(undefined)} save={trip=>start('ideas',2,trip)}/>}
    {card&&<SentenceMaker initial={value} autoStart={!!value} example={travel?'day':'measure'}
      context={[...work.refs.map(r=>r.text),...clips.map(c=>[c.title,c.url,c.body].filter(Boolean).join('\n'))].join('\n\n').slice(0,4000)}
      close={()=>makeCard(false)} insert={async fields=>{
        if(lock.current)throw Error('笔记正在保存。');
        lock.current=true;busy(true);
        try{
          const note=await createStudio(blankNote(),fields.text,travel,true,undefined,clips,fields,work);
          reset();open(note.id);
        }finally{busy(false);lock.current=false}
      }}/>}
    {adding&&<AddMaterial existing={clips} close={()=>attach(false)} save={clip=>{edit({clips:[...clips,clip]});attach(false)}}/>}
  </section>;
}
