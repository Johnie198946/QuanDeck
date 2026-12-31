import {DispatchHeading} from '../../../src/components/projects/DispatchComposer';
import {arrangementAppointment} from '../../../src/data/projections/noteDispatchScope';
import {noteDispatchFileChoices} from '../../../src/data/noteDispatchPictures';
import {workQuoteSelection} from '../../../src/data/workPaper';
import type {WorkBlock,WorkQuote} from '../../../src/data/workNote';
import {taskAppointment,selectedTaskText} from '../../../src/data/noteTaskSource';
import {useImperativeHandle,useLayoutEffect,useMemo,useRef,useState,type Ref,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {effectsReduced} from '../../../src/components/ui/useReducedEffects';
import {ModalDialog} from '../../../src/components/ui/ModalDialog';
import {ExistingTasks} from '../../../src/components/projects/TaskEntry';
import {NoteTaskDialog,type NoteTaskSource} from '../../../src/components/knowledge/NoteTaskDialog';
import type {PreparedDispatch} from '../../../src/components/knowledge/PreparedDispatch';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {readKnowledge} from '../../../src/data/knowledgeStore';
import {materialNames,materialKinds,emptyPreparation,checkQuestionDraft,preparationChoices,preparationText,
  savePreparation,needsMask,maskExcerpts,type TaskPreparation,type MaterialKind} from '../../../src/data/notePreparation';
import {primaryAssignment} from '../../../src/data/noteTaskIdentity';
import {initialWork} from '../../../src/data/workBrief';
import {scopeKey,type NotePoint} from '../../../src/data/workNote';
import type {ProductionBrief} from '../../../src/data/workProduction';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {NoteResults} from '../studio/NoteResults';
import {usePageBook} from '../studio/useNotePages';
import {pageExcerpt} from '../../../src/data/taskExcerpts';
import {pageLabel,checkPage,pageTarget} from '../../../src/data/notePages';
import {useSidebar} from '../studio/StudioInspector';
import {ExcerptPicker,PreparationFields,PreparationPreview} from './PreparationFields';
import {WorkArrangementDialog} from './WorkArrangementDialog';
import {I,Btn} from './common';
import './prepare-task.css';
import './prepare-studio.css';

const message=(e:unknown)=>e instanceof Error?e.message:String(e);
type Panel='project'|'time'|'materials'|'none';
type Context={notes:KnowledgeNote[];allowSplit?:boolean;preset?:ProductionBrief;opened?:(saved:KnowledgeNote)=>void};
type Props=Context&{note:KnowledgeNote;freshPage?:boolean;point?:NotePoint;close:()=>void;opener:RefObject<HTMLButtonElement|null>};

// CSS cannot interpolate the old auto height after the content has changed.
// Retarget from the current frame, including rapid switches mid-animation.
function useSheetResize(){
  const before=useRef<{dialog:HTMLDialogElement;height:number}>(null);
  useLayoutEffect(()=>{
    const frame=before.current;
    if(!frame)return;
    before.current=null;
    const {dialog,height}=frame;
    dialog.getAnimations().find(a=>a.id==='qprep-resize')?.cancel();
    if(!dialog.open||effectsReduced())return;
    const next=dialog.offsetHeight;
    if(Math.abs(next-height)<2)return;
    dialog.animate([{height:height+'px'},{height:next+'px'}],{
      id:'qprep-resize',duration:320,easing:'cubic-bezier(.22,.75,.3,1)',
    });
  });
  return (dialog:HTMLDialogElement|null)=>{
    if(dialog?.open&&!effectsReduced())before.current={dialog,height:dialog.offsetHeight};
  };
}

// Animate one blank slip, even when a whole chapter is added. Quoted text
// never leaves the two panes. Saving, selection and focus do not wait for it.
function traceExcerpt(from:HTMLButtonElement){
  if(effectsReduced())return;
  const start=from.querySelector('svg')?.getBoundingClientRect()??from.getBoundingClientRect();
  requestAnimationFrame(()=>{
    const dialog=from.closest('dialog');
    const slip=dialog?.querySelector<SVGSVGElement>('.qprep-slip');
    const target=dialog?.querySelector('.qprep-actions small');
    if(!dialog?.open||!slip||!target?.getClientRects().length||!from.getClientRects().length)return;
    const box=dialog.getBoundingClientRect(),end=target.getBoundingClientRect();
    if(end.y<box.top||end.bottom>box.bottom||start.y<box.top||start.bottom>box.bottom)return;
    const x=start.x+start.width/2-box.x-15,y=start.y+start.height/2-box.y-17;
    const dx=end.x+end.width/2-box.x-15,dy=end.y+end.height/2-box.y-17;
    const pose=(a:number,b:number,deg:number,scale:number)=>'translate('+a+'px,'+b+'px) rotate('+deg+'deg) scale('+scale+')';
    slip.getAnimations().forEach(a=>a.cancel());
    slip.animate([
      {transform:pose(x,y,15,.5),opacity:0},
      {transform:pose((x*3+dx)/4,(y*3+dy)/4-48,6,1),opacity:1,offset:.27},
      {transform:pose((x+dx*3)/4,(y+dy*3)/4-48,-12,.93),opacity:1,offset:.68},
      {transform:pose(dx,dy,-18,.35),opacity:0},
    ],{id:'qprep-collect',duration:440,easing:'cubic-bezier(.26,.55,.28,1)'});
  });
}

function PrepareDialog({note,notes,point,close,opener,allowSplit=true,preset,opened,freshPage}:Props){
  const book=usePageBook();
  const index=book?.page&&!point?book.index:-1;
  const page=index>=0?note.pageBook?.items.find(p=>!p.hidden&&p.id===book?.page?.id):undefined;
  const excerpt=page&&pageExcerpt(page,index+1);
  const [value,set]=useState<TaskPreparation>(()=>{
    if(page&&freshPage)return emptyPreparation();
    if(note.taskPreparation)return note.taskPreparation;
    if(point)return checkQuestionDraft(note,point);
    const goal=arrangementAppointment(note)?.text??initialWork(note.studio);
    return {...emptyPreparation(),goal:goal&&goal.length<=1000?goal:''};
  });
  const attached=!!excerpt&&value.excerpts.some(row=>row.key===excerpt.key);
  const [merge,choose]=useState(point&&note.taskPreparation?point:undefined);
  const [preview,show]=useState(false);
  const measure=useSheetResize();
  const category=useState<MaterialKind>(point?'data':'idea');
  const materialsButton=useRef<HTMLButtonElement>(null);
  const [panel,expand]=useState<Panel|undefined>(point?'materials':undefined);
  const [split,switchMode]=useState(false),[batchKey,startBatch]=useState<string>();
  const [edited,mark]=useState(false);
  const [busy,wait]=useState(false),[error,issue]=useState(''),[closing,confirm]=useState(false);
  const {toast}=useWorkdeck();
  const side=useSidebar()!;
  const savedDraft=useRef(note);
  const initial=useRef(value);
  const owner=note.studio?.work?.owner;
  const canSplit=allowSplit&&!note.studio?.work?.intake;
  const choices=useMemo(()=>preparationChoices(note),[note]);
  const keys=new Set(choices.map(row=>row.key));
  const invalid=new Set(value.excerpts.filter(row=>!keys.has(row.key)).map(row=>row.key));
  const flagged=value.excerpts.filter(needsMask);
  const masked=value.excerpts.filter(v=>v.masked).length;
  const count=value.excerpts.length+materialKinds.filter(k=>value[k].trim()).length;
  const text=preparationText(value);
  const source:NoteTaskSource={noteId:note.id,noteTitle:note.title,lineIndex:0,prepared:true,text,
    preparation:{scope:scopeKey(owner),goal:value.goal}};
  const dirty=JSON.stringify(value)!==JSON.stringify(freshPage&&savedDraft.current===note?initial.current:savedDraft.current.taskPreparation??initial.current);
  function change(edit:Partial<TaskPreparation>){
    set({...value,...edit});issue('');confirm(false);
  }
  function restore(){
    const live=new Map(choices.map(row=>[row.key,row]));
    change({excerpts:value.excerpts.map(v=>{
      const original=v.masked&&live.get(v.key);
      return original?{...original,kind:v.kind}:v;
    })});
    show(false);expand('materials');
  }
  async function persist(draft:TaskPreparation,review=true){
    const saved=await savePreparation(savedDraft.current,draft,review);
    savedDraft.current=saved;
    return saved;
  }
  async function save(original?:{projectId:string;taskId:string}){
    if(busy)return;
    wait(true);issue('');
    try{
      if(!original||dirty)await persist(value,false);
      close();
      if(original)side.openReceipt({...original,originNoteId:note.id});
      else toast(savedDraft.current.taskPreparation?'已保存任务草稿':'已清空任务草稿');
    }catch(e){issue(message(e));wait(false)}
  }
  function render(model:PreparedDispatch){
    const locked=busy||model.busy;
    const selected=panel??(model.needsProject?'project':'none');
    function togglePreview(){
      measure(model.dialog.current);
      show(!preview);
    }
    function toggle(key:Panel){
      measure(model.dialog.current);
      const opening=selected!==key;
      expand(opening?key:'none');show(false);
      if(opening&&key==='materials'&&matchMedia('(max-width:919px)').matches){
        requestAnimationFrame(()=>materialsButton.current?.scrollIntoView({block:'start',behavior:effectsReduced()?'instant':'smooth'}));
      }
    }
    const sendable=!!value.goal.trim()&&!invalid.size&&!flagged.length&&!model.blocked&&!locked;
    const hasExisting=!!model.existing.length;
    const picking=!preview&&selected==='materials'&&!hasExisting;
    const reading=picking&&!split&&!merge&&!model.receipt;
    const needsReview=invalid.size||flagged.length;
    function dismiss(){
      if(locked)return;
      if(model.receipt){close();return}
      if(closing){confirm(false);return}
      if(preview&&!split){togglePreview();return}
      if(!merge&&(dirty||edited||model.files.length)){confirm(true);return}
      close();
    }
    function mode(batch:boolean){
      if(split===batch)return;
      measure(model.dialog.current);
      if(batch&&!edited)startBatch(JSON.stringify([value.goal,model.project,model.sub,model.selectedAgent]));
      switchMode(batch);issue('');confirm(false);show(false);
    }
    const warning=!!flagged.length?<p role="status" className="qprep-issue">
      {flagged.length} 份摘录可能含凭据，请改写或脱敏。<button type="button" onClick={()=>{
        mode(false);show(false);expand('materials');
        requestAnimationFrame(()=>model.dialog.current?.querySelector<HTMLButtonElement>('.qprep-cut .qprep-mask')?.focus());
      }}>定位摘录</button>
      {flagged.length>1&&<button type="button" disabled={locked} onClick={()=>{
        mode(false);change(maskExcerpts(value));show(true);
      }}>全部脱敏并预览</button>}</p>:invalid.size?<p className="qprep-issue" role="alert">
        摘录的原文已变化，请移除后重新选择。<button type="button" onClick={()=>{mode(false);show(false);expand('materials')}}>核对摘录</button></p>:
      !!masked&&<p role="status" className="qprep-issue qprep-masked">
        已脱敏 {masked} 份摘录，笔记原文不变。<button type="button" disabled={locked} onClick={restore}>还原摘录</button>
      </p>;
    const goal=preview?<PreparationPreview value={value}/>:
      <textarea id="qprep-goal" disabled={locked} placeholder={page?'想让 Agent 怎么改这页？需要附原文时，勾选下方的本页文字。':'例如，把会议记录整理成一页行动计划，列出负责人和时间'} value={value.goal}
        maxLength={1000} rows={3} onChange={e=>change({goal:e.target.value})}/>;
    const destination=<button type="button" className="qprep-project" title={'目标项目 · '+model.projectLabel}
      aria-expanded={selected==='project'&&!preview} onClick={()=>toggle('project')} disabled={locked}>
      <I n="folder" size={14}/><span>{model.projectLabel}</span><I n="chevron-down" size={12}/>
    </button>;
    const fileNotice=!!model.files.length||edited;
    return <div className="qd-writing qprep qprep-studio">
      <ModalDialog className={reading?'wide qprep-reading':split?'wide qprep-split':'wide'} aria-label="安排工作" dialogRef={model.dialog} returnFocus={opener}
        initialFocus={merge?'.qprep-merge button':'#qprep-goal'} busy={locked} onDismiss={dismiss} dismissOnBackdrop>
        <svg className="qprep-slip" viewBox="0 0 30 34" aria-hidden="true" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.4">
          <path d="M4 2h15l8 8v22H4Z" fill="var(--sheet)"/>
          <path d="M19 2v8h8" fill="var(--blush)"/>
          <path d="M9 15h13M9 19h13M9 23h8" strokeLinecap="round"/>
        </svg>
        <header>
          <DispatchHeading defaultId={model.defaultId} recipients={split||merge||model.receipt||hasExisting?[]:model.recipients} available={model.available}>
            <div className="qprep-heading">
              <h2>安排工作</h2>
              {note.title.trim()&&<span className="qprep-origin" title={note.title}>{note.title}</span>}
            </div>
          </DispatchHeading>
          {!merge&&!model.receipt&&canSplit&&<div className="seg" role="group" aria-label="安排方式" data-segment-control="">
            <button type="button" aria-pressed={!split} disabled={locked} title="共同交付一份结果" onClick={()=>mode(false)}>单项任务</button>
            <button type="button" aria-pressed={split} disabled={locked} title="逐项选执行者和截止日期" onClick={()=>mode(true)}>分项安排</button>
          </div>}
          <Btn i="close" label="关闭" run={dismiss} disabled={locked}/>
        </header>
        {merge?<div className="modalBody"><div className="qprep-merge">
          <p>已有任务草稿。要加入这条待核实的问题吗？</p>
          <p>{merge.question}</p>
          <button type="button" onClick={()=>choose(undefined)}>保留原草稿</button>
          <button type="button" className="primary" onClick={()=>{
            try{change(checkQuestionDraft(note,merge,value));choose(undefined)}
            catch(e){issue(message(e))}
          }}>追加到草稿</button>
          {error&&<p role="alert">{error}</p>}
        </div></div>:model.receipt?<div className="modalBody">{model.receipt}{model.message}</div>:<>
          <div className="qprep-pane" hidden={split} inert={closing}>
            <div className="qprep-layout">
              <div className="modalBody">
                <div className="qprep-title">
                  {preview?<h3>任务内容</h3>:<label htmlFor="qprep-goal">希望交付什么？</label>}
                  <button type="button" onClick={togglePreview} aria-pressed={preview} disabled={locked||(!preview&&!count&&!value.goal.trim())}>
                    <I n={preview?'pencil':'document'} size={14}/>{preview?'继续编辑':'预览任务'}</button>
                </div>
                {model.compose(goal,<>{destination}{!hasExisting&&!!model.schedule&&<button type="button" disabled={locked} aria-expanded={selected==='time'&&!preview}
                    onClick={()=>toggle('time')}><I n="clock" size={14}/>{model.timeLabel}<I n="chevron-down" size={12}/></button>}</>)}
                {!preview&&selected==='project'&&<div className="qprep-panel">{model.destination}</div>}
                {!preview&&selected==='time'&&!hasExisting&&!!model.schedule&&<div className="qprep-panel">{model.schedule}</div>}
                {hasExisting?<ExistingTasks rows={model.existing} hint="已有相同目标。打开原任务补充材料，或修改目标。"
                  busy={locked} open={taskId=>void save({projectId:model.project!,taskId})}/>:<>
                  {!preview&&<div className="qprep-actions">
                    {page&&<button type="button" className="qprep-attach-page" disabled={locked||!excerpt} aria-pressed={attached}
                      title={excerpt?excerpt.source+' · 仅附此页文字':'本页无可用的公开文字，未附上'}
                      onClick={()=>{if(excerpt)change({excerpts:attached?value.excerpts.filter(row=>row.key!==excerpt.key):
                        [...value.excerpts,{...excerpt,kind:'data'}]})}}>
                      <I n={attached?'check':'plus'} size={14}/>{attached?'已附':'附上'}{pageLabel(index+1)}文字</button>}
                    <button type="button" ref={materialsButton} disabled={locked} aria-expanded={picking}
                      aria-controls="qprep-materials qprep-library" onClick={()=>toggle('materials')}>
                      <I n="document" size={15}/>取材与要求{!!count&&<small key={count}>{count}</small>}</button>
                    <button type="button" disabled={locked} onClick={()=>model.dialog.current?.querySelector<HTMLInputElement>('#qprep-files')?.click()}>
                      <I n="attachment" size={16}/>附件</button>
                    <input id="qprep-files" type="file" hidden multiple aria-label="添加任务文件" disabled={locked}
                      onChange={e=>{model.attach([...model.files,...Array.from(e.target.files??[])]);e.target.value=''}}/>
                  </div>}
                  {!!model.files.length&&<div className="qprep-attachments">
                    {model.files.map((file,i)=><button type="button" key={i} aria-label={'移除附件 '+file.name} disabled={locked}
                      onClick={()=>model.attach(model.files.filter((_,n)=>i!==n))}><span>{file.name}</span><I n="close" size={13}/></button>)}
                  </div>}
                </>}
                <div id="qprep-materials" hidden={!picking}>
                  <PreparationFields value={value} change={change} invalid={invalid} busy={locked} category={category}/>
                </div>
              </div>
              <aside id="qprep-library" aria-label="从笔记取材" hidden={!picking}>
                <fieldset disabled={locked}>
                  <div className="qprep-title">
                    <h3>从笔记取材</h3>
                    <small>加入「{materialNames[category[0]]}」</small>
                    <button type="button" className="icon" aria-label="收起取材与要求" onClick={()=>{
                      toggle('materials');materialsButton.current?.focus();
                    }}><I n="close" size={15}/></button>
                  </div>
                  <ExcerptPicker kind={category[0]} choices={choices} value={value} change={change} onAdd={traceExcerpt}/>
                </fieldset>
              </aside>
            </div>
            {!closing&&<footer>
              {warning}
              {error&&<p className="qprep-issue" role="alert">{error}</p>}
              {model.message}
              {!locked&&!hasExisting&&model.blocked&&<small role="status">{model.blocked}</small>}
              {!model.blocked&&!hasExisting&&!warning&&!error&&<small className="qprep-included" role="status">
                {!!value.excerpts.length&&<><I n="document" size={14}/>已选 {value.excerpts.length} 段</>}
                {!!model.files.length&&<><I n="attachment" size={14}/>{model.files.length} 个附件</>}
              </small>}
              <span className="grow"/>
              <button type="button" title="保存目标和所选材料" onClick={()=>fileNotice?confirm(true):void save()} disabled={locked}>保存草稿</button>
              {!hasExisting&&<button type="button" className="primary qprep-send" onClick={model.submit}
                aria-busy={model.busy} disabled={!sendable}>{model.submitLabel}<I n="plane" size={14}/></button>}
            </footer>}
          </div>
          {batchKey&&<div className="qprep-pane" hidden={!split} inert={closing}>
            {!!needsReview&&warning}
            {!!model.files.length&&<p className="qprep-issue">附件只用于单项任务，分项仅带入共同材料。</p>}
            <WorkArrangementDialog key={batchKey} notes={notes} request={text} preset={preset} existing={note}
              inline={{draft:value,project:model.project,sub:model.sub,agent:model.selectedAgent,scopeChanged:model.scopeChanged,
                persist,busy:wait,changed:()=>mark(true)}}
              close={dismiss} opened={saved=>{close();opened?.(saved)}}/>
          </div>}
          {closing&&<footer className="qprep-cancel">
            <span>{fileNotice?'草稿只保存目标和取材，分项与附件不会保留。':'保留这次修改吗？'}</span>
            <span className="grow"/>
            <button type="button" autoFocus onClick={()=>confirm(false)}>继续编辑</button>
            <button type="button" onClick={close}>放弃修改</button>
            {(dirty||!split)&&<button type="button" className="primary" disabled={locked} onClick={()=>void save()}>保存草稿</button>}
            {error&&<p role="alert" className="qprep-issue">{error}</p>}
          </footer>}
        </>}
      </ModalDialog>
    </div>;
  }
  return <NoteTaskDialog notes={notes} source={source} editor={{note,
    showTeam:()=>{show(false);expand('none')},commit:()=>persist(value),render}}
    onClose={close} onOpenTask={task=>side.openReceipt({...task,originNoteId:note.id})}
    onDispatched={receipt=>{close();side.dispatched(receipt)}}/>;
}

type Passage={blocks:WorkBlock[];quote:WorkQuote};
export type Prepare=(point?:NotePoint,passage?:Passage)=>void;
export function PrepareTask({flush,disabled,prepare,...context}:Context&{
  flush:()=>Promise<KnowledgeNote|undefined>;disabled?:boolean;prepare?:Ref<Prepare>;
}){
  const side=useSidebar()!;
  const {toast}=useWorkdeck();
  const book=usePageBook();
  const opener=useRef<HTMLButtonElement>(null);
  const [note,edit]=useState<KnowledgeNote>();
  const [busy,wait]=useState(false);
  const [source,review]=useState<NoteTaskSource>();
  const [point,selectPoint]=useState<NotePoint>();
  useImperativeHandle(prepare,()=>(p,passage)=>void begin(p,passage));
  async function begin(seed?:NotePoint,passage?:Passage){
    if(disabled||busy||note||source)return;
    wait(true);
    try{
      const written=book?.page&&!passage&&!seed?await book.flush():await flush();
      const latest=(await readKnowledge()).notes.find(n=>n.id===side.note.id&&!n.archivedAt);
      if(!written||!latest)throw Error('请先保存笔记。');
      if(latest.revision!==written.revision)throw Error('正文已修改，请重新打开核对。');
      if(book?.page&&!passage&&!seed)checkPage(latest,pageTarget(written,book.page.id));
      if(seed&&scopeKey(latest.studio?.work?.owner)!==scopeKey(side.note.studio?.work?.owner))throw Error('所属项目已变化，请重新核对。');
      if(passage){
        const selection=workQuoteSelection(passage.blocks,passage.quote,latest.body);
        if(!selection)throw Error('选段已变化，请重新选择。');
        const lineIndex=latest.body.slice(0,selection.offset).split('\n').length-1;
        review({noteId:latest.id,noteTitle:latest.title,selection,lineIndex,selected:true,
          text:selectedTaskText(selection.quote),pictures:noteDispatchFileChoices(latest,selection),
          ...taskAppointment(latest,lineIndex,selection.quote)});
        return;
      }
      selectPoint(seed);edit(latest);
    }catch(e){toast(message(e),'error')}
    finally{wait(false)}
  }
  // A prepared source stays attached for future checks after sending. Only
  // mark a draft when its current contents have not already been delivered.
  const prepared=side.note.taskPreparation;
  const hasDraft=useMemo(()=>{
    if(!prepared)return false;
    const text=preparationText(prepared);
    return !side.activity?.rows.some(row=>{
      const input=primaryAssignment(row.task);
      return input?.noteSource?.noteId===side.note.id&&(input.text===text||input.text.endsWith('\n'+text));
    });
  },[prepared,side.activity?.rows,side.note.id]);
  return <>
    <button type="button" ref={opener} className="qds-text qnc-arrange" aria-label="安排工作" aria-haspopup="dialog"
      title={hasDraft?'继续任务草稿':'派发一项任务，或分项安排工作'} disabled={disabled||busy} onClick={()=>void begin()}>
      <I n="plane" size={15}/>安排工作{hasDraft&&<small>草稿</small>}
    </button>
    <NoteResults/>
    {source&&<NoteTaskDialog notes={context.notes} source={source} onClose={()=>review(undefined)}
      onOpenTask={target=>{review(undefined);side.openReceipt({...target,originNoteId:side.note.id})}}
      onDispatched={receipt=>{review(undefined);side.dispatched(receipt)}}/>}
    {note&&createPortal(<PrepareDialog {...context} note={note} freshPage={!!book?.page&&!hasDraft&&!point} point={point} opener={opener} close={()=>edit(undefined)}/>,document.body)}
  </>;
}
