import {asksForCard} from '../../../src/data/sentenceProjection';
import {CardButton,SentenceMaker} from '../../../src/components/knowledge/SentenceMaker';
import {PromptButton} from '../../../src/components/ui/ai/PromptButton';
import {PromptField} from '../../../src/components/ui/ai/PromptField';
import {useState,useRef,useId} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {writingSources} from '../../../src/state/workspaceChat';
import {useWorkspaceRequest} from '../../../src/components/chat/WorkspaceAssistant';
import {isLocalOnly,workspaceIntent} from '../../../src/data/chat/commands';
import {hasSecret} from '../../../src/data/chat/privacy';
import {blankNote} from '../../../src/components/knowledge/noteDraft';
import {plainStudioChat,startsTrip,studioIntent,studioIntents as options,studioRoute} from '../../../src/data/studioIntents';
import {channelEdition,channelSwitch,isChannel,type ChatChannel} from '../../../src/data/chat/channels';
import {ChannelPicker} from './ChannelPicker';
import {ensureTripProject} from '../../../src/data/tripProject';
import {createStudio,submitStudio} from '../../../src/data/studioStore';
import {FoldActions} from '../../../src/components/ui/FoldActions';
import {WritingTools,toolNames,type WritingTool} from '../worknote/WritingTools';
import {Organize,type OutputType} from '../worknote/Organize';
import {isTripFlightSearch} from '../../../src/data/studioFlights';
import {TripSetup} from './TripSetup';
import {suggestBrief,type TripBrief} from '../../../src/data/tripBrief';
import type {StudioMode} from '../../../src/data/travelStudio';
import {NewScheduleTodo} from '../ScheduleTodoComposer';
import {InkArt} from './InkArt';
import {AddMaterial,type Clip} from './AddMaterial';
import {Projects,type Membership} from '../worknote/Projects';
import {writingDirectory} from '../../../src/data/projections/workWriting';
import {requestWork} from '../../../src/data/workRequest';
import '../worknote/worknote.css';
import './studio.css';
import './composer.css';

const organized=options.flatMap(({output},i)=>output?[i]:[]);
const prompts=['想找一条冬天能拍雪景的铁路线','日本，想慢慢玩三天','分析开户用时变化'];
type Draft={tool?:WritingTool;direct?:boolean;channel?:ChatChannel;intent:number;text:string;clips:Clip[];work?:Membership};
function readDraft(key:string):Draft{
  try{
    const raw=JSON.parse(sessionStorage.getItem(key)||'null');
    if(typeof raw?.text==='string'&&Array.isArray(raw.clips)&&raw.clips.every((m:Clip)=>typeof m?.body==='string'&&typeof m?.title==='string'&&typeof m.url==='string')&&
      (raw.channel===undefined||isChannel(raw.channel))&&
      Number.isInteger(raw.intent)&&raw.intent>=-1&&raw.intent<options.length)return raw;
  }catch{/* Session storage may be disabled. */}
  return {text:'',intent:-1,clips:[]};
}
export function StudioStart({open,dispatch,onNotes}:{open:(id:string)=>void;onNotes?:()=>void;dispatch?:(text:string,projectId?:string)=>void}){
  const compact=!!dispatch;
  const [output,chooseOutput]=useState<OutputType>();
  const [setup,configure]=useState<TripBrief>();
  const [card,makeCard]=useState(false);
  const key='quandeck.pending-capture.v1.'+(compact?'home':'notes');
  const [draft,update]=useState<Draft>(()=>readDraft(key));
  const {text,intent,clips}=draft;
  const [pending,busy]=useState(false),[adding,attach]=useState(false),[saved,cache]=useState(true);
  const field=useRef<HTMLTextAreaElement>(null),menu=useRef<HTMLDivElement>(null),menuId=useId();
  const lock=useRef(false);
  const {api,toast,projectSnapshots,refreshProjects}=useWorkdeck();
  const prepare=useWorkspaceRequest();
  const [targets,show]=useState<'refs'|'owner'>();
  const work=draft.work||{refs:[]},project=projectSnapshots.find(p=>p.project.id===work.owner?.project);
  const name=project?.projectPlanning?.subprojects?.find(g=>g.id===work.owner?.sub)?.name||project?.project.name;
  const value=text.trim(),auto=studioRoute(value);
  const route=auto&&draft.channel?studioRoute(value,undefined,draft.channel):auto;
  const raw=!compact&&draft.direct===true&&intent===-1&&!draft.tool&&!clips.length;
  const travel=intent===2||!raw&&(intent===-1&&route?.channel==='travel'&&(compact||startsTrip(value,draft.channel)));
  function edit(patch:Partial<Draft>){
    const next={...draft,...patch};
    update(next);
    try{
      if(next.text||next.direct||next.clips.length||next.intent!==-1||next.work||next.tool||next.channel)sessionStorage.setItem(key,JSON.stringify(next));
      else sessionStorage.removeItem(key);
      cache(true);
    }catch{cache(false)}
  }
  const reset=()=>edit({text:'',intent:-1,clips:[],work:undefined,tool:undefined,channel:undefined,direct:undefined});
  const choose=(i:number)=>{edit({intent:i===intent?-1:i,tool:undefined,channel:undefined,direct:undefined});menu.current?.hidePopover();field.current?.focus()};
  async function start(mode:StudioMode|'record',i=intent,trip?:TripBrief,selection?:Membership,idea?:string){
    const prompt=(idea??value).trim();
    const sending=(!compact||travel)&&mode!=='record';
    if(sending&&hasSecret(prompt)){toast('内容可能包含凭据，请先移除后再发送。','error');return}
    const lookup=(!raw||isLocalOnly(prompt))&&!compact&&sending&&workspaceIntent(prompt,'note',false,undefined,false,draft.channel);
    const reading=lookup&&(lookup.localOnly||i===-1&&!draft.tool&&!trip&&mode!=='write');
    const kind=options[i]?.output;
    if(!reading&&mode!=='record'&&!draft.tool&&kind&&kind!=='travel'){
      menu.current?.hidePopover();chooseOutput(kind);return;
    }
    const naturalTrip=!reading&&compact&&i===-1&&travel&&!draft.tool&&!trip&&mode!=='record';
    if(!naturalTrip&&!reading&&mode!=='record'&&!draft.tool&&(i===2||i===-1&&travel)&&!trip){
      menu.current?.hidePopover();configure(suggestBrief(value));return;
    }
    const question=prompt||(trip?'想去'+trip.destination+'，'+trip.when+'，'+trip.companions+'。一起看看有哪些玩法。':'');
    if(!question){field.current?.focus();return}
    if(lock.current)return;
    lock.current=true;busy(true);menu.current?.hidePopover();
    try{
      if(reading){
        const note=await createStudio(blankNote(),question,false,false,undefined,clips,undefined,draft.work);
        const workspace=prepare({area:'note',origin:{noteId:note.id,projectId:draft.work?.owner?.project},text:question,channel:draft.channel,localOnly:lookup.localOnly});
        if(workspace)void submitStudio(note,'note',question,undefined,undefined,{workspace,channel:draft.channel}).catch(e=>toast(e.message,'error'));
        reset();open(note.id);return;
      }
      const direct=mode==='record';
      const plain=!direct&&!trip&&!selection&&!compact&&i===-1&&!draft.tool&&!clips.length&&
        (raw||!draft.work&&!draft.channel&&plainStudioChat(question,undefined,route)&&!writingSources(api,question,undefined));
      if(plain){
        const note=await createStudio(blankNote(),question,false,false,undefined,clips,undefined,draft.work);
        void submitStudio(note,'note',text,undefined,undefined,{direct:true}).catch(e=>toast(e.message,'error'));
        reset();open(note.id);
        return;
      }
      // Reuse the editor's existing edition flow. An automatic draft needs no new project.
      // The compact capture has no channel picker. Let the same Agent handle
      // an undecided first message. An explicit trip keeps its direct first batch.
      const undecided=!naturalTrip&&!route?.channel&&!clips.length;
      const interpret=(!compact||undecided)&&!direct&&!trip&&i===-1&&!draft.tool&&route?
        studioIntent(question,undefined,route,draft.channel):undefined;
      const edition=!interpret&&i===-1&&mode==='write'&&!draft.tool?channelEdition(route?.channel):undefined;
      const membership=naturalTrip?draft.work:selection??(direct||edition||(mode==='note'||interpret)&&!!(draft.work||draft.tool)?work:undefined);
      const format=options[i]?.kind??((!compact||naturalTrip)&&!direct&&!draft.tool&&!interpret?route?.format:undefined);
      let note=await createStudio(blankNote(),question,!!trip||naturalTrip,direct||!!edition,
        format==='旅行手册'?undefined:format,clips,undefined,membership,trip);
      if(naturalTrip){
        try{note=await ensureTripProject(note,api,refreshProjects)}
        catch{toast('暂未关联项目，本次仅使用这篇旅行笔记。','error')}
      }
      reset();
      open(note.id);
      if(!direct){
        const dir=membership&&!trip&&!naturalTrip?writingDirectory(projectSnapshots,[]):undefined;
        const input=dir?requestWork(note,dir,question,edition??draft.tool):undefined;
        const channel=(!compact||naturalTrip)&&i===-1&&!draft.tool?route?.channel:undefined;
        const flight=(trip||naturalTrip)&&mode==='ideas'&&note.studio&&isTripFlightSearch(note.studio,question);
        const sources=compact?undefined:writingSources(api,question,membership?.owner?.project);
        void submitStudio(note,flight?'flights':edition?'note':mode,question,undefined,input,{channel,sources,interpret,
          prepareWork:dir?(action,channel,reuse)=>requestWork(note,dir,question,action,undefined,undefined,undefined,undefined,
            {channel,decision:{reuse}}):undefined,
          onFirstTrip:interpret&&!membership?async saved=>{
            try{await ensureTripProject(saved,api,refreshProjects)}
            catch{toast('暂未关联项目，可在旅行条件中选择。','error')}
          }:undefined}).catch(error=>toast(error.message,'error'));
      }
    }catch(error){if(trip)throw error;toast(error instanceof Error?error.message:'笔记未保存，请重试','error')}
    finally{busy(false);lock.current=false}
  }
  const together=()=>{
    if(raw)return void start('note');
    const next=!compact&&intent===-1&&!draft.tool&&channelSwitch(value);
    if(next){edit({text:'',channel:next==='auto'?undefined:next});field.current?.focus();return}
    return intent>0?void start(intent===2?'ideas':'note'):draft.tool?void start('note'):asksForCard(value)?
    makeCard(true):void start(travel?route?.mode==='plan'?'plan':'ideas':!compact&&intent===-1&&route?route.mode:'note');
  };
  const payload=[value,...clips.map(c=>[c.url,c.body].filter(Boolean).join('\n'))].filter(Boolean).join('\n');
  return <section className={'qds-start'+(compact?' compact':'')} aria-label="帮你记">
    {!compact&&<h1><span className="qds-quill"><InkArt/></span>今天想记点什么？</h1>}
    <div className="qds-prompt" data-slot="prompt-box">
      {compact&&<button type="button" className="qds-home-notes" aria-label="打开帮你记" onClick={onNotes}><InkArt/>帮你记</button>}
      <div className="qds-capture-tools">{compact&&<button type="button" title={name||'选择所属项目'} aria-label={'所属项目'+(name?' · '+name:'')} className="qds-inline-owner" onClick={()=>show('owner')}><Icon name="folder" size={15}/>{name&&<span>{name}</span>}</button>}<WritingTools pick={tool=>{edit({tool,intent:-1,channel:undefined,direct:undefined});field.current?.focus()}}/>
        {!compact&&auto&&intent===-1&&!draft.tool&&<ChannelPicker selected={draft.channel} suggested={auto.channel}
          direct={raw} canDirect={!clips.length} pick={(channel,direct)=>{edit({channel,direct});field.current?.focus()}}/>}
        {draft.tool&&<button className="qds-text" type="button" onClick={()=>edit({tool:undefined})}>{toolNames[draft.tool]}<Icon name="close" size={12}/></button>}
      </div>
      <PromptField hints={intent<0 ? compact?['帮我把想法整理成一篇笔记…','把今天要做的事排进日程…']:['给我一份旅行计划，想慢慢逛几天…','帮我把零散的进展整理成汇报…']:undefined} ref={field} rows={1} maxLength={6000} value={text} aria-label="写下想法" disabled={pending}
        onChange={e=>edit({text:e.target.value})} onKeyDown={e=>{
          if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode!==229){e.preventDefault();if(!e.repeat)together()}
        }}
        placeholder={raw?'只发原话，不附加笔记或格式要求…':options[intent]?.placeholder||(compact?'写下想法，或交代一件事…':'写下一闪而过的想法，或告诉我你想做什么…')}/>
      <div className="qds-actions">
        {!compact&&<button type="button" className="qds-action qds-attach" onClick={()=>attach(true)} aria-label="添加素材" title="添加素材">
          <Icon name="plus" size={19}/></button>}
        {!compact&&<><button type="button" className="qds-action qds-put" popoverTarget={menuId}>
          <Icon name="grid" size={15}/>
          {options[intent]?.kind||'整理成'}<Icon name="chevron-down" size={13}/></button>
          <div className="qds-output-picker" id={menuId} ref={menu} popover="auto">
            {organized.map(i=><button type="button" key={i} onClick={()=>void start(i===2?'ideas':'write',i)}>
              <InkArt index={i===4?1:i+1}/>{options[i].label}</button>)}
          </div></>}
        {!saved&&<span role="status">暂存本页</span>}
        {compact&&<NewScheduleTodo initialProject={work.owner?.project} seed={payload} zone={Intl.DateTimeFormat().resolvedOptions().timeZone}
          onSaved={()=>{reset();toast('已加入日程')}} launcher={add=>
            <FoldActions icon="plus" label="快捷操作" compact disabled={pending} actions={[
              {label:'附件',icon:'attachment',run:()=>attach(true)},
              {label:'待办',icon:'calendar-plus',run:()=>add()},
              {label:'发任务',icon:'send',run:()=>dispatch(payload,work.owner?.project)},
              {label:'记下',icon:'pencil',run:()=>void start('record')},
            ]}/>}/>}
        {!compact&&<CardButton open={()=>makeCard(true)} disabled={pending}/>}
        {!compact&&<button type="button" className="qds-action qds-direct" disabled={pending} onClick={()=>void start('record')}>
          <Icon name="pencil" size={15}/>直接记下</button>}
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
      {organized.map(i=><button type="button" key={options[i].label} aria-pressed={i===intent}
        onClick={()=>choose(i)}><InkArt index={i===4?1:i+1}/><span><b>{options[i].label}</b><small>{options[i].hint}</small></span><Icon name="diagonal-arrow" size={15}/></button>)}
    </nav>
    <div className="qds-inspire-prompt">试试看{prompts.map(s=><button type="button" key={s} onClick={()=>{edit({text:s,intent:-1});field.current?.focus()}}>{s}<Icon name="diagonal-arrow" size={13}/></button>)}</div></>}
    {output&&<Organize kind={output} scope={draft.work} clips={clips} text={value} close={()=>chooseOutput(undefined)} openNote={open} sent={reset}/>}
    {setup&&<TripSetup initial={setup} seed={value} membership={draft.work} close={()=>configure(undefined)} save={(trip,scope,idea)=>start('ideas',2,trip,scope,idea)}/>}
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
