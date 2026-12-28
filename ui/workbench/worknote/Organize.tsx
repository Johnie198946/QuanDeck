import {studyLens} from '../../../src/data/requestMethods';
import {writingSources} from '../../../src/state/workspaceChat';
import {hasSecret,isLocalOnly} from '../../../src/data/chat/privacy';
import {keepPersonal,projectPaths,type ProjectMatch} from '../../../src/data/projections/studioProjects';
import {sameMatch,projectTaskLink,checkReferences} from '../../../src/data/studioProjectChoice';
import {applyConnections} from '../../../src/data/projections/noteConnections';
import {readKnowledge} from '../../../src/data/knowledgeStore';
import {projectSubject} from '../../../src/data/chat/query';
import {useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {blankNote} from '../../../src/components/knowledge/noteDraft';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {createStudio,linkStudioProject,submitStudio,studioJob} from '../../../src/data/studioStore';
import {studioIntents} from '../../../src/data/studioIntents';
import {sourceSnapshot} from '../../../src/data/workCitations';
import {readableDocument} from '../../../src/data/documentText';
import {suggestBrief,type TripBrief} from '../../../src/data/tripBrief';
import {writingDirectory,inScope} from '../../../src/data/projections/workWriting';
import {requestWork} from '../../../src/data/workRequest';
import {checkedProductionBrief,currentProduction,suggestBriefing} from '../../../src/data/workProduction';
import {saveProductionBrief} from '../../../src/data/workProductionStore';
import {ProductionFields} from './ProductionFields';
import {WorkArrangementDialog} from './WorkArrangementDialog';
import {editionLabels,editionNames,studyModes} from '../../../src/data/workEditions';
import {scopeKey,type StudyLens,type EditionKind} from '../../../src/data/workNote';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {Studio} from '../../../src/data/travelStudio';
import {tripSource,tripMaterials} from '../../../src/data/tripSource';
import {isTripFlightSearch} from '../../../src/data/studioFlights';
import {TripSetup,type TripSetupDraft} from '../studio/TripSetup';
import {Projects,message,type Membership} from './Projects';
import './organize.css';

export type OutputType=EditionKind|'travel';
export const outputs:OutputType[]=studioIntents.flatMap(item=>item.output?[item.output]:[]);
const icons:Record<OutputType,IconName>={study:'document',travel:'map',briefing:'grid',management:'check-square'};
const guidance={
 study:'核实我的判断，找出反例和资料缺口，整理成一份有图解和出处的研究报告。',
 briefing:'按实际进展起草工作汇报，明确交付物、风险和需要协调的决策。',
 management:'梳理项目目标、依赖、验收标准和下一步，区分现有任务和建议新增的事项。'
};
const hint={
 study:'给谁看？最值得核实的观点是什么？',
 briefing:'要汇报哪个阶段？需要谁作什么决定？',
 management:'准备交付什么？有哪些里程碑、分工或约束？'
};
type Props={
 kind:OutputType;autoCreate?:boolean;note?:KnowledgeNote;text?:string;clips?:Studio['clips'];scope?:Membership;
 close:()=>void;openNote:(id:string)=>void;flush?:()=>Promise<KnowledgeNote>;sent?:()=>void
};
export function Organize({kind:initial,autoCreate=false,note,text='',clips,scope,close,openNote,flush,sent}:Props){
 const {projectSnapshots,api,refreshProjects,toast}=useWorkdeck();
 const [kind,select]=useState(initial),[chosenLens,setLens]=useState<StudyLens>();
 const [membership,assign]=useState(scope||note?.studio?.work);
 const [choose,selectProject]=useState<boolean|ProjectMatch>(false);
 const [chosen,match]=useState<ProjectMatch>();
 const [split,arrange]=useState<{note?:KnowledgeNote;request:string;brief:ReturnType<typeof checkedProductionBrief>}>();
 const plan=currentProduction(note?.studio?.work);
 const [more,change]=useState(text||plan?.brief.requirements||'');
 const lens=chosenLens??studyLens(more,plan?.brief.lens??note?.studio?.work?.edition?.lens);
 const [needs,setNeeds]=useState(()=>plan?.brief||suggestBriefing(text,initial==='travel'?'study':initial));
 const [resume,remember]=useState<TripSetupDraft>();
 const [prior,returnTo]=useState<EditionKind>(initial==='travel'?'study':initial);
 const [issue,warn]=useState(''),[busy,wait]=useState(false),lock=useRef(false);
 const [copy,copyAs]=useState(!!note?.studio?.work?.edition&&note.studio.work.edition.kind!==kind);
 const [projectName,rename]=useState((projectSubject(text)||note?.title||text.split('\n')[0]||'').replace(/^#\s*/,'').slice(0,42));
 const [createNew,automatic]=useState(autoCreate&&!membership);
 const candidates=useMemo(()=>!note&&!membership&&more.trim()?projectPaths(more,projectSnapshots):[],[more,projectSnapshots,membership,note]);
 const auto=createNew&&!candidates.length&&!keepPersonal(more);
 const [requestId]=useState(()=>crypto.randomUUID());
 const dir=writingDirectory(projectSnapshots,[]);
 const project=dir.projects.find(p=>p.id===scopeKey(membership?.owner));
 const tasks=membership?.owner?dir.tasks.filter(t=>inScope(t,membership.owner)):[];
 const parent=membership?.owner?.project;
 const selected=project?[project.group,project.title].filter(Boolean).join(' / '):parent?'项目不可用':'个人笔记';
 const current=async()=>{
    if(!note)return;
    const saved=flush?await flush():note;
    if(studioJob(saved.id))throw Error('当前有一条回复生成中。请等它完成再整理。');
    return saved;
 };
 const create=async (type:OutputType,owner:Membership,original:KnowledgeNote|undefined,blank:KnowledgeNote,
    travel?:{trip:TripBrief;idea?:string;includeSource?:boolean})=>{
    const {trip,idea,includeSource}=travel??{};
    const from=original&&sourceSnapshot(original);
    const seed=trip?(idea||[trip.destination,trip.when,trip.companions].filter(Boolean).join('，')):original?
      [original.title,readableDocument(original.body)].join('\n').slice(0,6000):more.trim();
    return createStudio(blank,seed,!!trip,!trip,type==='travel'?undefined:editionNames[type],
       tripMaterials(clips||original?.studio?.clips||[],includeSource?original:undefined),undefined,{...owner,sourceNote:from},trip,trip?undefined:original);
 };
 if(kind==='travel'){
   const typed=initial==='travel'&&more===text;
   const {idea,reference}=tripSource(more,note,typed);
   return createPortal(<TripSetup seed={idea} initial={suggestBrief(idea)} membership={membership?.owner?membership:undefined}
       sourceTitle={reference} inheritedRefs={membership?.refs} resume={resume} back={value=>{remember(value);select(prior)}}
       noteId={note?.id} close={close} save={async (conditions,work,idea,include)=>{
         const prev=await current();
         const next=await create('travel',work,prev,blankNote(),{trip:conditions,idea,includeSource:include});
         sent?.();openNote(next.id);
         const studio=next.studio!;
         const mode=typed&&isTripFlightSearch(studio,studio.seed)?'flights':'ideas';
         void submitStudio(next,mode,studio.seed,undefined,undefined,{sources:writingSources(api,studio.seed,work.owner?.project)}).catch(e=>toast(message(e),'error'));
       }}/>,document.body);
 }
 if(split)return <WorkArrangementDialog request={split.request} preset={split.brief} current={membership} existing={split.note} clips={clips}
   close={()=>arrange(undefined)} opened={saved=>{
     close();sent?.();if(saved.id!==note?.id)openNote(saved.id);
   }}/>;
 const active=kind;
 async function submit(manage=false){
   if(lock.current)return;
   lock.current=true;wait(true);warn('');
   try{
     if(isLocalOnly(more))throw Error('请在「一起梳理」中使用仅本机查询，未发送给 Agent。');
     if(hasSecret(more))throw Error('内容可能包含凭据，请先移除后再起草。');
     const original=await current();
     if(!original&&!more.trim())throw Error('请先写下你的想法。');
     if(!copy&&original?.studio?.work?.pending)throw Error('请先处理当前建议，或另存一篇。');
     if(!copy&&currentProduction(original?.studio?.work)?.approval?.marks.length)
       throw Error('请先处理成品上的批注，或另存一篇。');
     const brief=checkedProductionBrief({...needs,edition:active,lens:active==='study'?lens:undefined,requirements:more.trim().length<=1400?more:''});
     if(manage){
       arrange({note:original,request:more.trim()||original?.title||guidance[active],brief});
       lock.current=false;wait(false);return;
     }
     let work:Membership={owner:membership?.owner,refs:membership?.refs||[]};
     if(auto){
       const name=projectName.trim();
       if(!name)throw Error('请填写新项目名称，或选择已有项目。');
       if(hasSecret(name))throw Error('请核对项目名称。');
       if((await api.listProjects()).some(s=>!s.project.deletedAt&&s.project.name.trim()===name&&s.project.id!=='project-'+requestId))
         throw Error('已有同名项目，请选择已有项目或修改名称。');
       const result=await api.createProject({requestId,name,outcomeNoteTemplate:active==='study'?'research':active});
       if(!result.ok||!result.projectId)throw Error(result.message||'未能创建新项目。');
       work={owner:{project:result.projectId},refs:work.refs};
       assign(work);automatic(false);await refreshProjects();
     }
     const latest=await api.listProjects(),dir=writingDirectory(latest,[]);
     const blank=blankNote();
     if(chosen){
       if(!projectPaths(more,latest).some(m=>sameMatch(m,chosen)))throw Error('候选已变化，请重新选择成稿项目。');
       const links=projectTaskLink(chosen,blank,latest,[]);
       if(links)applyConnections(blank,[],links);
     }
     if(!note&&!scope&&work.refs.length)checkReferences(work,latest,(await readKnowledge()).notes);
     if(work.owner&&!dir.projects.some(p=>p.id===scopeKey(work.owner)))throw Error('项目已有变化，请重新选择。');
     const linked=original&&!copy?await linkStudioProject(original,work,note?.studio):await create(active,work,original,blank);
     const saved=await saveProductionBrief(linked,brief);
     const question=more.trim()||guidance[active];
     const input=requestWork(saved,dir,question,active,undefined,undefined,undefined,undefined,{lens,guided:!more.trim()});
     close();sent?.();
     if(saved.id!==note?.id)openNote(saved.id);
     void submitStudio(saved,'note',question,undefined,input,{sources:writingSources(api,more,work.owner?.project)}).catch(e=>toast(message(e),'error'));
   }catch(error){warn(message(error));wait(false);lock.current=false}
 }
 return createPortal(<>
 <ModalDialog className="qdw-organize" aria-label="整理成" onDismiss={close} busy={busy} dismissOnBackdrop initialFocus={note?'.qdw-organize-tabs [aria-pressed=true]':'textarea'}>
   <header><h2>整理成</h2><DialogCloseButton label="关闭" onClick={close} disabled={busy}/></header>
   <div className="qdw-organize-body">
     <div className="qdw-organize-tabs" role="group" aria-label="成稿类型" data-segment-control="">
       {outputs.map(type=><button type="button" key={type} aria-pressed={kind===type} disabled={busy}
         onClick={()=>{if(type==='travel')returnTo(kind);
           else copyAs(!!note?.studio?.work?.edition&&note.studio.work.edition.kind!==type);
           select(type);warn('')}}>
         <Icon name={icons[type]} size={16}/>{editionLabels[type]}</button>)}
     </div>
     {kind==='study'?<div className="qdw-study" aria-label="分析方法">{(Object.keys(studyModes) as StudyLens[]).map((key,i)=>
       <button type="button" key={key} aria-pressed={lens===key} onClick={()=>setLens(key)} disabled={busy}>
         <span className={'qdw-lens visual-'+key} aria-hidden="true">
           <svg viewBox="0 0 96 50" fill="none">{i===0?<><path d="M4 44V33L26 21L48 27L70 11L92 6V44" fill="currentColor" opacity=".14"/><path d="M4 33L26 21L48 27L70 11L92 6" stroke="currentColor" strokeWidth="2.5"/>{[[26,21],[48,27],[70,11]].map(([x,y])=><circle key={x} cx={x} cy={y} r={3.6} stroke="currentColor" strokeWidth="2" fill="white"/>)}</>:i===1?[28,37,22,15,34,26].map((h,n)=><rect key={n} x={6+n*13+Math.floor(n/2)*5} width="10" y={45-h} height={h} rx={2} fill="currentColor" opacity={n%2?.36:1}/>):i===2?<><path d="M6 38L37 24H86M37 24L84 7M37 24L84 42" stroke="currentColor" strokeWidth="2.5"/>{[[6,38],[37,24],[84,7],[86,24],[84,42]].map(([x,y])=><circle key={y+x} cx={x} cy={y} r={4} fill="currentColor"/>)}</>:<><path d="M8 25H85M48 4V46" stroke="currentColor" strokeWidth="1.5" opacity=".5"/>{[[23,16,7],[35,37,4],[58,31,3],[72,13,10]].map(([x,y,r])=><circle key={x} opacity={r<10?.48:1} cx={x} cy={y} r={r} fill="currentColor"/>)}</>}</svg>
         </span><strong>{studyModes[key].name}</strong><small>{studyModes[key].detail}</small>
       </button>)}</div>:<div className={'qdw-outline '+kind}>
      {(kind==='briefing'?['关键成果','进展与风险','待决事项','下期行动']:['阶段目标','里程碑','责任与依赖','验收清单']).map((s,i)=><span key={s}><b>0{i+1}</b>{s}</span>)}
     </div>}
     {note&&<div className="qdw-existing"><Icon name="document" size={15}/><span>{note.title}</span><label><input type="checkbox" checked={copy} onChange={e=>copyAs(e.target.checked)} disabled={busy}/>另存一篇</label></div>}
     <div className="qd-writing"><fieldset className="qd-arrange" disabled={busy}>
       <ProductionFields value={{...needs,edition:kind}} change={setNeeds} choose={false} requirements={false}/>
       <label>成稿要求<textarea rows={3} aria-label="成稿要求" placeholder={hint[kind]} maxLength={6000} value={more} onChange={e=>change(e.target.value)} disabled={busy}/></label>
     </fieldset></div>
     {!!candidates.length&&<div className="qdw-matches" role="group" aria-label="成稿项目建议">
       <small>{candidates.length>1?'有多个匹配，请选择归属或保留个人笔记。':candidates[0].task?'是这个任务吗？':candidates[0].scope.sub?'是这个子项目吗？':'是同一个项目吗？'}</small>
       {candidates.slice(0,4).map(item=><div className="qdw-organization" key={item.stamp}>
         <button type="button" disabled={busy} title={item.path} onClick={()=>{
           assign({owner:item.scope,refs:[]});match(item);automatic(false);
         }}><Icon name="folder" size={14}/><span>关联{item.task?'任务':item.scope.sub?'子项目':'项目'} · {item.path}</span></button>
         <button type="button" disabled={busy} onClick={()=>selectProject(item)}>仅引用</button>
       </div>)}
     </div>}
     <div className="qdw-organization">
       <button disabled={busy} onClick={()=>selectProject(true)} type="button" aria-label="选择成稿项目"><Icon name="folder" size={15}/><span>{auto?'新建项目':selected}</span><Icon name="chevron-down" size={12}/></button>
       {!auto&&!note&&!membership&&!candidates.length&&!keepPersonal(more)&&<button type="button" disabled={busy} onClick={()=>automatic(true)}><Icon name="plus" size={14}/>新建项目</button>}
       {!!membership?.refs.length&&<small>已引用 {membership.refs.length} 份材料</small>}
       {auto?<input aria-label="新项目名称" value={projectName} onChange={e=>rename(e.target.value)} maxLength={56} placeholder="新项目名称" disabled={busy}/>:!!tasks.length&&kind!=='study'?<small>已完成 {tasks.filter(t=>t.done).length} / {tasks.length} 项任务</small>:null}
     </div>
     {chosen?.task&&<small>将关联「{chosen.path}」，原任务保持不变。</small>}
     {auto&&!copy&&note?.studio?.kind==='note'&&!!note.studio.turns.length&&<small>起草时，新项目可引用本次会话摘要。原项目的对话不会转入。</small>}
     {!copy&&!note?.studio?.work?.intake&&<button type="button" className="qdw-organize-split" disabled={busy} onClick={()=>void submit(true)}>
       <Icon name="check-square" size={15}/>拆成任务并安排日程<Icon name="chevron-right" size={13}/>
     </button>}
     {issue&&<p role="alert">{issue}</p>}
   </div>
   <footer><small>{kind==='study'?'先批注提纲，确认后再写正文':copy?'保留原篇，单独编辑新稿':'先改文案，确认后预览成品'}</small><button type="button" disabled={busy} onClick={()=>void submit()}>{busy?'准备中…':kind==='study'?'生成研究提纲':'起草'+editionNames[kind]}<Icon name="arrow-right" size={15}/></button></footer>
 </ModalDialog>
 {choose&&<div className="qd-writing"><Projects current={membership||{refs:[]}} references={typeof choose==='object'} initialScope={typeof choose==='object'?choose.scope:undefined} conversation={copy?undefined:note?.studio} skip={note?.id} close={()=>selectProject(false)} save={v=>{assign(v);match(undefined);remember(prev=>prev&&{...prev,link:v});automatic(false);selectProject(false)}}/></div>}
 </>,document.body);
}
