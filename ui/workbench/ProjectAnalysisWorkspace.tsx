import { sessionValues } from '../../src/integration/protectedStorage';
import { LoadingState } from '../../src/components/ui/LoadingState';
import {collectMapPhoto} from '../../src/data/maps/tripCoverPhotos';
import {flushSync} from 'react-dom';
import {ProjectCollectionDrawer,type CollectedReply} from './ProjectCollectionDrawer';
import type { TripSource } from '../../src/data/tripPlan';
import {CreateCollectionDialog} from './CreateCollectionDialog';
import {saveReplyCollection} from './projectChatStore';
import { ProjectAssistantRequest } from './projectAssistantRequest';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type FormEvent } from 'react';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { Icon } from '../../src/components/ui/Icon';
import { AnalysisOutput, AnalysisQuestions } from './AnalysisQuestions';
import { AnalysisHeaderTarget } from './AnalysisHeaderPortal';
import { ProjectAnalysisChat } from './ProjectAnalysisChat';
import { ProjectBranchSummary } from './ProjectBranchSummary';
import { buildProjectBranches } from '../../src/data/projections/projectBranches';
import { providedInputs, type AnalysisEngine, type GenerationEvidence } from './analysisRecord';
import { generateBrief, hasProjectAnalyst, readBrief, type Brief } from './analysisBrief';
import { ProjectAnalysisEditor, type ProjectAnalysisEditorHandle, type AnalysisCapture } from './ProjectAnalysisEditor';
import { availableBrowserAnalysis, streamBrowserAnalysis } from './browserAnalysisStream';
import { useAnalysisExecution } from './useAnalysisExecution';
import { ProjectCoverPicker } from './ProjectCoverPicker';
import { ProjectAnalysisTasks } from './ProjectAnalysisTasks';
import './project-analysis.css';
import './project-chat-workspace.css';

interface Props {
  projectId: string;
  onBack: () => void;
  onOpenWorkflow?: (boardId:string)=>void;
  renderEditor: ComponentProps<typeof ProjectAnalysisEditor>['renderEditor'];
}

function motionReduced(){return document.documentElement.dataset.motion==='reduced' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;}
function delay(ms:number){return new Promise<void>(done=>window.setTimeout(done,ms));}

export function ProjectAnalysisWorkspace({projectId, onBack, renderEditor, onOpenWorkflow}: Props) {
  const { snap, api, refreshProjects, toast }=useWorkdeck();
  const [changingColor, setChangingColor] = useState(false);
  const editor=useRef<ProjectAnalysisEditorHandle>(null);
  const writing=useRef<HTMLElement>(null);
  const run=useRef(0), fast=useRef(false), full=useRef('');
  const [screen,setScreen]=useState<'write'|'ask'|'output'>('write');
  const [text,setText]=useState(''),[error,setError]=useState('');
  const [editingNote,setEditingNote]=useState(false);
  const [showOverview,setShowOverview]=useState(false);
  const viewTools=useRef<HTMLDivElement>(null);
  const tasksButton=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if (!showOverview) return;
    const close=(e:PointerEvent)=>{
      if(e.target instanceof Element && !viewTools.current?.contains(e.target) &&
        !e.target.closest('dialog,[role="dialog"]') && !document.querySelector('dialog[open]')) setShowOverview(false);
    };
    document.addEventListener('pointerdown',close);
    return ()=>document.removeEventListener('pointerdown',close);
  },[showOverview]);
  const [headerTarget,setHeaderTarget]=useState<HTMLDivElement|null>(null);
  const [collection,setCollection]=useState<CollectedReply | null>();
  const [collectionDraft,setCollectionDraft]=useState<CollectedReply>();
  const [collectionViewKey,setCollectionViewKey]=useState(0);
  const [pendingTripSource,setPendingTripSource]=useState<TripSource>();
  const [travelOpen,setTravelOpen]=useState(false);
  const collectionTrigger=useRef<HTMLButtonElement|null>(null);
  const swap=useRef(0);
  async function showDrawer(next?:CollectedReply | null, openTasks=false,source?:TripSource){
    const sequence=++swap.current, panel=right.current;
    panel?.getAnimations().forEach(animation=>animation.cancel());
    if(panel?.checkVisibility() && !motionReduced()) {
      const exit=panel.animate([{transform:'translateX(0)'},{transform:'translateX(14px)',opacity:0}],{
        duration:90,easing:'cubic-bezier(.66,.04,.94,.55)',fill:'forwards',
      });
      try{await exit.finished;}catch{return;}
      exit.cancel();
    }
    if(sequence!==swap.current || !panel?.isConnected)return;
    flushSync(()=>{
      setCollection(next);setPendingTripSource(source);
      if(next!==undefined && !source)setCollectionViewKey(value=>value+1);
      if(next===undefined)setTravelOpen(false);
      setMobileTasks(next!==undefined || openTasks);
    });
    if(!motionReduced())panel.animate([{transform:'translateX(14px)',opacity:0},{transform:'translateX(0)'}],{
      duration:150,easing:'cubic-bezier(.15,.75,.24,1)',
    });
    if(next!==undefined)panel.querySelector<HTMLButtonElement>('button[aria-label="关闭收藏抽屉"]')?.focus({preventScroll:true});
    else if(!openTasks)collectionTrigger.current?.focus({preventScroll:true});
  }
  const [selection,setSelection]=useState<string|null>();
  const [sourceIssue,setSourceIssue]=useState('');
  const evidence=useRef<GenerationEvidence | undefined>(undefined);
  const [phase,setPhase]=useState<'request'|'received'|'saving'>('request');
  const storageKey='quandeck.preview.analysis.brief.'+projectId;
  const [brief,setBrief]=useState(()=>readBrief(storageKey));
  const [editingName,setEditingName]=useState(false),[newName,setNewName]=useState(''),[savingName,setSavingName]=useState(false);
  const saving=useRef(false),right=useRef<HTMLElement>(null);
  const [arrival,setArrival]=useState<{taskIds:string[];origin:{x:number;y:number}}>();
  const [mobileTasks,setMobileTasks]=useState(false);
  const [ready,setReady]=useState(false);
  const {runs, execute, starting} = useAnalysisExecution(projectId, api);
  const branches=useMemo(()=>buildProjectBranches(snap,runs),[snap,runs]);
  // Undefined opens the first task on arrival. Null explicitly returns to the list.
  const selectedKey=selection === null ? undefined : branches.find(branch=>branch.key===selection)?.key ?? branches[0]?.key;
  const abort=useRef<ProjectAssistantRequest | undefined>(undefined);
  const [engine,setEngine]=useState<AnalysisEngine>(()=>hasProjectAnalyst()?'desktop':'local');
  const [activeEngine,setActiveEngine]=useState<AnalysisEngine>('local');
  useEffect(()=>{
    let current=true;
    if(!hasProjectAnalyst())void availableBrowserAnalysis().then(available=>{
      if(current&&available)setEngine('browser');
    }).catch(()=>{});
    return ()=>{current=false;run.current++;void abort.current?.stop().catch(()=>{});};
  },[projectId]);

  function updateBrief(value:Brief) {
    setBrief(value);
    try{sessionValues.setItem(storageKey,JSON.stringify(value));}catch{/* Still editable in memory. */}
  }
  const closeOutput=()=>{run.current++;void abort.current?.stop().catch(()=>{});setScreen('write');setError('');setText('');full.current='';evidence.current=undefined;};
  const [stopping,setStopping]=useState(false);
  async function stopOutput() {
    const request=abort.current;
    if(!request || request.stopPending || phase==='saving')return;
    if(error){ closeOutput(); return; }
    setStopping(true);
    try {
      if(await request.stop() && abort.current===request)closeOutput();
    } catch(cause) {setError(cause instanceof Error?cause.message:'未收到停止回执。');}
    finally {if(abort.current===request)setStopping(false);}
  }
  async function apply(capture:AnalysisCapture, markdown:string, ticket:number) {
    const handle=editor.current;
    if(!handle||ticket!==run.current)return;
    const previous=capture.body.trimEnd();
    const next=!previous?markdown:previous.endsWith(markdown.trimEnd())?capture.body:previous+'\n\n'+markdown;
    setPhase('saving');
    const result=await handle.applyGenerated(capture,next,evidence.current,()=>ticket===run.current);
    if(ticket!==run.current)return;
    if(!result.ok){setText(markdown);setError(result.error||'正文已变化，可将分析稿追加到最新内容。');return;}
    closeOutput();
  }
  async function generate(localOnly=false) {
    const capture=editor.current?.capture();
    if(!capture){setError('编辑器正在载入，请稍后重试。');setScreen('write');return;}
    const ticket=++run.current;
    void abort.current?.stop().catch(()=>{});
    const controller=new ProjectAssistantRequest();
    abort.current=controller;
    const mode=localOnly?'local':engine;
    setStopping(false);setActiveEngine(mode);setPhase('request');evidence.current=undefined;
    full.current='';fast.current=motionReduced();setText('');setError('');setScreen('output');
    try {
      const markdown=mode==='browser'
        ? await streamBrowserAnalysis(brief,chunk=>{if(ticket===run.current)setText(chunk);},controller.signal)
        : await generateBrief(projectId,snap.project.name,brief,controller,mode==='local');
      if(ticket!==run.current)return;
      full.current=markdown;setPhase('received');
      evidence.current={markdown,inputs:providedInputs(brief),engine:mode,request:brief.goal};
      const chars=Array.from(markdown),stride=Math.max(3,Math.ceil(chars.length/90));
      for(let n=stride;mode!=='browser'&&n<chars.length&&!fast.current;n+=stride){
        if(ticket!==run.current)return;
        setText(chars.slice(0,n).join(''));await delay(36);
      }
      if(ticket!==run.current)return;
      setText(markdown);await delay(fast.current?50:330);await apply(capture,markdown,ticket);
    } catch(cause) {
      if(ticket===run.current)setError(cause instanceof Error?cause.message:'分析未完成，请重试。');
    }
  }

  function startAnalysis(background?:string) {
    if (background?.trim()) updateBrief({...brief,background:background.trim()});
    setError('');
    setScreen('ask');
  }

  function selectBranch(key: string) {
    setSelection(key);
    if(collection!==undefined)void showDrawer(undefined,true);
    else setMobileTasks(true);
  }

  async function returnToChat() {
    try {
      await editor.current?.save();
      setEditingNote(false);
      requestAnimationFrame(()=>writing.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus({preventScroll:true}));
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : '笔记保存失败', 'error');
    }
  }

  async function applyRevision(expectedBody: string, nextBody: string) {
    const handle=editor.current;
    const saved=handle?.capture();
    if (!handle || !saved || saved.body!==expectedBody) throw Error('项目分析已变化，请重新核对修改。');
    const result=await handle.applyGenerated(saved,nextBody);
    if (!result.ok) throw Error(result.error || '项目分析未保存');
  }

  async function changeCover(color?: string) {
    if (!color || color === snap.project.color || changingColor) return;
    setChangingColor(true);
    try {
      const result=await api.updateProject(projectId,{color});
      if (!result.ok) throw Error(result.message || '项目图标未保存');
      await refreshProjects();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : '项目图标未保存', 'error');
    } finally {
      setChangingColor(false);
    }
  }

  async function rename(e:FormEvent) {
    e.preventDefault();
    const name=newName.trim();
    if(!name||saving.current)return;
    if(name===snap.project.name){setEditingName(false);return;}
    saving.current=true;setSavingName(true);setError('');
    try {const receipt=await api.updateProject(projectId,{name});if(!receipt.ok)throw Error(receipt.message||'项目名称未保存。');
      await refreshProjects();setEditingName(false);
    }catch(cause){setError(cause instanceof Error?cause.message:'项目名称未保存。');}
    finally{saving.current=false;setSavingName(false);}
  }

  useLayoutEffect(()=>{
    if(!arrival||motionReduced()||!right.current)return;
    const container=right.current, layer=container.parentElement;
    if(!layer)return;
    const flights:Animation[]=[];
    const finish:Array<()=>void>=[];
    const frame=layer.getBoundingClientRect();
    for(const [index,id] of arrival.taskIds.entries()){
      const card=container.querySelector<HTMLElement>('[data-analysis-task="'+CSS.escape(id)+'"]');
      if(!card)continue;
      const rect=card.getBoundingClientRect();
      if(!rect.width||!rect.height)continue;
      const ticket=document.createElement('div');
      ticket.className='qpa-flying-task';
      ticket.textContent=card.querySelector('strong')?.textContent||'';
      ticket.setAttribute('aria-hidden','true');
      Object.assign(ticket.style,{left:rect.x-frame.x+'px',top:rect.y-frame.y+'px',width:rect.width+'px',height:rect.height+'px'});
      layer.appendChild(ticket);
      card.style.opacity='0';
      const reveal=()=>{ticket.remove();card.style.removeProperty('opacity');};
      finish.push(reveal);
      const flight=ticket.animate([
        {transform:'translate('+Math.round(arrival.origin.x-rect.x-rect.width/2)+'px,'+Math.round(arrival.origin.y-rect.y-rect.height/2)+'px) scale(.42)',opacity:.3},
        {transform:'translate(0,0) scale(1)',opacity:1}
      ],{duration:490,delay:Math.min(index,5)*42,easing:'cubic-bezier(.16,.8,.22,1)',fill:'backwards'});
      flight.onfinish=reveal;
      flights.push(flight);
    }
    return ()=>{flights.forEach(flight=>flight.cancel());finish.forEach(reveal=>reveal());};
  },[arrival]);

  if(snap.project.id!==projectId)return <main aria-label="项目分析"><LoadingState size="page">正在打开项目</LoadingState></main>;
  return <main className="qpa-workspace" aria-label="项目分析" data-mobile-tasks={mobileTasks||undefined}>
    <div className="qpa-columns qpa-chat-desk">
    <header className="qpa-bar qd-detail-titlebar">
      <button type="button" className="qpa-icon" aria-label="返回上一页" title="返回上一页" onClick={onBack}><Icon name="chevron-left" size={18}/></button>
      {editingName?<form className="qpa-name-form" onSubmit={rename}><input autoFocus aria-label="项目名称" value={newName} maxLength={80}
        onFocus={e=>e.target.select()} onChange={e=>setNewName(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setEditingName(false);}}/>
        <button type="submit" aria-label="保存项目名称" disabled={!newName.trim()||savingName}><Icon name="check" size={16}/></button></form>:
        <button type="button" className="qpa-name" aria-label="编辑项目名称" aria-description={snap.project.name} title={snap.project.name} onClick={()=>{setNewName(snap.project.name);setEditingName(true);}}><strong>{snap.project.name}</strong></button>}
      <ProjectCoverPicker project={snap.project} onChoose={changeCover} disabled={changingColor}/>
      {editingNote && <button type="button" className="qpa-return-chat" onClick={()=>void returnToChat()}>返回聊天</button>}
      <button type="button" className="qpa-secondary qpa-mobile-switch" aria-pressed={mobileTasks} onClick={()=>collection!==undefined?void showDrawer():setMobileTasks(!mobileTasks)}>{mobileTasks?'项目聊天':'项目任务'}</button>
      <div className="qpa-note-actions" ref={setHeaderTarget}/>
    </header>
    <section ref={writing} className="qpa-writing qpa-conversation-column" aria-label="项目聊天" data-editing={editingNote||undefined}>
      {(sourceIssue || (screen==='write' && error)) && <p role="alert" className="qpa-alert">{sourceIssue || error}</p>}
      <div className="qpa-chat-views" ref={viewTools} onKeyDown={event=>{
        if(showOverview && event.key==='Escape' && !document.querySelector('dialog[open]')){
          event.preventDefault();setShowOverview(false);tasksButton.current?.focus();
        }
      }}>
        <div role="group" aria-label="项目视图" className="qd-header-controls qpa-view-strip">
          <button type="button" ref={tasksButton} aria-label="项目任务总览" aria-expanded={showOverview}
            onClick={()=>setShowOverview(!showOverview)}><Icon name="list-bullets" size={16}/>任务</button>
          <button type="button" aria-pressed={!editingNote && !showOverview} onClick={()=>{
            setShowOverview(false);if(editingNote)void returnToChat();
          }}><Icon name="message" size={16}/>对话</button>
          <button type="button" disabled={!ready} aria-pressed={editingNote && !showOverview}
            onClick={()=>{setShowOverview(false);setEditingNote(true);}}><Icon name="pencil" size={16}/>笔记</button>
          <button type="button" aria-label="打开项目收藏" aria-expanded={collection!==undefined} onClick={event=>{
            setShowOverview(false);collectionTrigger.current=event.currentTarget;
            void showDrawer(collection===null ? undefined : null);
          }}><Icon name="bookmark" size={16}/>收藏</button>
        </div>
        {showOverview && <ProjectBranchSummary branches={branches} selectedKey={selectedKey} onSelect={key=>{
          setShowOverview(false);selectBranch(key);
        }}/>}
      </div>
      <div className="qpa-document-pane" hidden={!editingNote}>
        <AnalysisHeaderTarget.Provider value={headerTarget}>
          <ProjectAnalysisEditor key={projectId} s={snap} ref={editor} renderEditor={renderEditor} editing={editingNote} onReady={setReady} onSourceIssue={setSourceIssue}
            onTasksCreated={event=>{
              if(event.projectId!==projectId)return;
              setSelection(null);setArrival({taskIds:event.taskIds,origin:event.origin});setMobileTasks(true);
            }}/>
        </AnalysisHeaderTarget.Provider>
      </div>
      <div className="qpa-conversation-pane" hidden={editingNote}>
        <ProjectAnalysisChat key={projectId} snapshot={snap} branches={branches} ready={ready} starting={starting} created={arrival?.taskIds} onStartAnalysis={startAnalysis}
          travelOpen={collection!==undefined && travelOpen}
          onOpenCollection={(entry,trigger)=>{collectionTrigger.current=trigger;setCollectionDraft(entry);}}
          onEditAnalysis={()=>setEditingNote(true)} onOpenTask={(id,itemId)=>{
            const target=branches.find(branch=>branch.taskId===id && branch.itemId===itemId);
            if(target) selectBranch(target.key);
          }} onApplyRevision={applyRevision} onUseTask={async(task,origin)=>{
            if (!editor.current) throw Error('项目笔记正在载入');
            await editor.current.sendSuggestion(task,origin);
          }}
          onStopGeneration={screen==='output' && !error && !stopping && phase!=='saving' ? stopOutput : undefined}
          generation={screen==='output' ? <AnalysisOutput request={brief.goal} phase={stopping?'stopping':phase} inputs={providedInputs(brief)} engine={activeEngine}
            onLocal={activeEngine!=='local'&&!full.current?()=>void generate(true):undefined} text={text} error={error} onCancel={stopOutput}
            onSkip={()=>{fast.current=true;}} onUse={full.current?()=>{const c=editor.current?.capture();if(c)void apply(c,full.current,++run.current);}:undefined}/> : undefined}/>
      </div>
    </section>
    <section ref={right} className="qpa-right qpa-task-display" data-collection={collection!==undefined||undefined} aria-label={collection!==undefined ? "项目收藏" : "项目任务"}>
      <div className="qpa-task-drawer-content" hidden={collection!==undefined}>
        <ProjectAnalysisTasks onOpenWorkflow={onOpenWorkflow} snapshot={snap} branches={branches} runs={runs} selectedKey={selectedKey} onSelect={key=>setSelection(key??null)} onRetry={execute}/>
      </div>
      {collection!==undefined && <ProjectCollectionDrawer key={collectionViewKey} entry={collection}
        initialView={pendingTripSource?'travel':undefined} pendingTripSource={pendingTripSource}
        onTravelViewChange={setTravelOpen} snapshot={snap}
        onClose={()=>void showDrawer()} onRemove={collection?async()=>{
          await saveReplyCollection(projectId,collection.id,false);
          await showDrawer(null);
        }:undefined}/>}
    </section>
    </div>
    {collectionDraft && <CreateCollectionDialog key={collectionDraft.id} projectId={projectId} sourceText={collectionDraft.text} suggestedTitle={collectionDraft.title} initialName={collectionDraft.savedName}
      onOpenTrip={name=>{
        const source={id:collectionDraft.id,title:name || collectionDraft.savedName || collectionDraft.title,
          text:collectionDraft.text,images:collectionDraft.images??[]};
        flushSync(()=>setCollectionDraft(undefined));
        void showDrawer(collection??null,false,source);
      }} onClose={()=>setCollectionDraft(undefined)} onCreate={async (name,folderId)=>{
        await saveReplyCollection(projectId,collectionDraft.id,true,name,folderId);
        collectMapPhoto(collectionDraft.text,undefined,name);
        flushSync(()=>setCollectionDraft(undefined));
        await showDrawer({...collectionDraft,title:name});
      }}/>}
    {screen==='ask'&&<AnalysisQuestions engine={engine} values={brief} onChange={updateBrief} onClose={()=>setScreen('write')} onSubmit={()=>void generate()}/>}
  </main>;
}
