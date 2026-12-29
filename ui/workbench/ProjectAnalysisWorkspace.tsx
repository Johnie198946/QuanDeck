import { sessionValues } from '../../src/integration/protectedStorage';
import { LoadingState } from '../../src/components/ui/LoadingState';
import {collectMapPhoto} from '../../src/data/maps/tripCoverPhotos';
import {flushSync} from 'react-dom';
import {ProjectCollectionDrawer,type CollectedReply} from './ProjectCollectionDrawer';
import type { TripSource } from '../../src/data/tripPlan';
import {CreateCollectionDialog} from './CreateCollectionDialog';
import {saveReplyCollection} from './projectChatStore';
import { ProjectAssistantRequest } from './projectAssistantRequest';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { Icon } from '../../src/components/ui/Icon';
import { AnalysisOutput, AnalysisQuestions } from './AnalysisQuestions';
import { ProjectAnalysisChat } from './ProjectAnalysisChat';
import { ProjectBranchSummary } from './ProjectBranchSummary';
import { buildProjectBranches } from '../../src/data/projections/projectBranches';
import { providedInputs, type AnalysisEngine, type GenerationEvidence } from './analysisRecord';
import { generateBrief, hasProjectAnalyst, readBrief, type Brief } from './analysisBrief';
import { ProjectAnalysisEditor, type ProjectAnalysisEditorHandle, type AnalysisCapture } from './ProjectAnalysisEditor';
import { availableBrowserAnalysis, streamBrowserAnalysis } from './browserAnalysisStream';
import { useAnalysisExecution } from './useAnalysisExecution';
import {DiscussionContext,taskFor,type Panel} from './projectDiscussion';
import {DiscussionPanel} from './DiscussionPanel';
import { ProjectAnalysisTasks } from './ProjectAnalysisTasks';
import './project-analysis.css';
import './project-chat-workspace.css';

interface Props {
  projectId: string;
  onOpenWorkflow?: (boardId:string)=>void;
  renderEditor: ComponentProps<typeof ProjectAnalysisEditor>['renderEditor'];
}

function motionReduced(){return document.documentElement.dataset.motion==='reduced' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;}
function delay(ms:number){return new Promise<void>(done=>window.setTimeout(done,ms));}

export function ProjectAnalysisWorkspace({projectId, renderEditor, onOpenWorkflow}: Props) {
  const { snap, api, toast }=useWorkdeck();
  const chat=useContext(DiscussionContext)!;
  const [panel,inspect]=useState<Panel>();
  const [historyOpen,setHistoryOpen]=useState(false);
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
      if(next!==undefined)inspect(undefined);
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
  const [taskList,setTaskList]=useState(false);
  const [sourceIssue,setSourceIssue]=useState('');
  const evidence=useRef<GenerationEvidence | undefined>(undefined);
  const [phase,setPhase]=useState<'request'|'received'|'saving'>('request');
  const storageKey='quandeck.preview.analysis.brief.'+projectId;
  const [brief,setBrief]=useState(()=>readBrief(storageKey));
  const right=useRef<HTMLElement>(null);
  const [arrival,setArrival]=useState<{taskIds:string[];origin:{x:number;y:number}}>();
  const [mobileTasks,setMobileTasks]=useState(false);
  const [ready,setReady]=useState(false);
  const {runs, execute, starting} = useAnalysisExecution(projectId, api);
  const branches=useMemo(()=>buildProjectBranches(snap,runs),[snap,runs]);
  const selectedKey=taskFor(branches,chat.target.scope)?.key;
  const resource=chat.resources.find(r=>r.key===chat.target.resourceKey);
  useLayoutEffect(()=>{
    swap.current++;
    setCollection(undefined);setTravelOpen(false);setTaskList(false);setShowOverview(false);
    setMobileTasks(false);inspect(undefined);setHistoryOpen(false);
  },[chat.target]);
  function showPanel(next:Panel){
    swap.current++;setCollection(undefined);setTravelOpen(false);inspect(next);setMobileTasks(true);
  }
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
      let provider:string|undefined;
      const markdown=mode==='browser'
        ? await streamBrowserAnalysis(brief,chunk=>{if(ticket===run.current)setText(chunk);},controller.signal)
        : await generateBrief(projectId,snap.project.name,brief,controller,mode==='local',tool=>{provider=tool});
      if(ticket!==run.current)return;
      full.current=markdown;setPhase('received');
      evidence.current={markdown,provider,inputs:providedInputs(brief),engine:mode,request:brief.goal};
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
    const branch=branches.find(b=>b.key===key);
    if(branch)chat.select({scope:{taskId:branch.taskId,itemId:branch.itemId}});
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
  const showRight=!!panel||!!resource||!!selectedKey||taskList||collection!==undefined;
  return <div className="qpa-workspace" role="region" aria-label="项目分析" data-mobile-tasks={mobileTasks||undefined}>
    <div className="qpa-columns qpa-chat-desk">
    <section ref={writing} className="qpa-writing qpa-conversation-column" aria-label="项目聊天" data-editing={editingNote||undefined}>
      {(sourceIssue || (screen==='write' && error)) && <p role="alert" className="qpa-alert">{sourceIssue || error}</p>}
      <div className="qpa-chat-views" ref={viewTools} onKeyDown={event=>{
        if(showOverview && event.key==='Escape' && !document.querySelector('dialog[open]')){
          event.preventDefault();setShowOverview(false);tasksButton.current?.focus();
        }
      }}>
        <div className="qdt-tools" role="group" aria-label="对话工具">
          <button type="button" ref={tasksButton} aria-label="项目任务总览" aria-expanded={showOverview}
            title="选择讨论的任务" disabled={editingNote} onClick={()=>{setShowOverview(!showOverview);setHistoryOpen(false)}}>
            <Icon name={selectedKey?'check-square':resource?'document':'message'} size={16}/>
            <strong>{editingNote?'项目笔记':chat.target.passage?'问这段':chat.target.compareKey?'对照资料':selectedKey?'问这项任务':resource?'问这份资料':'问项目'}</strong><Icon name="chevron-down" size={13}/>
          </button>
          <span className="qdt-grow"/>
          {editingNote?<button type="button" onClick={()=>void returnToChat()}><Icon name="message" size={16}/>返回对话</button>:<>
            <button type="button" aria-label="对话历史" title="对话历史" aria-expanded={historyOpen} onClick={()=>{setHistoryOpen(!historyOpen);setShowOverview(false)}}><Icon name="clock" size={16}/></button>
            <button type="button" disabled={!ready} aria-label="项目笔记" title="项目笔记"
              onClick={()=>{setShowOverview(false);setHistoryOpen(false);setEditingNote(true);}}><Icon name="pencil" size={16}/></button>
            <button type="button" aria-label="打开项目收藏" title="项目收藏" aria-expanded={collection!==undefined} onClick={event=>{
              setShowOverview(false);setHistoryOpen(false);collectionTrigger.current=event.currentTarget;
              void showDrawer(collection===null ? undefined : null);
            }}><Icon name="bookmark" size={16}/></button>
            <button className="qdt-mobile" type="button" aria-label="查看右侧内容" onClick={()=>setMobileTasks(true)}><Icon name="chevron-right" size={16}/></button>
          </>}
        </div>
        {showOverview && <ProjectBranchSummary branches={branches} selectedKey={selectedKey} onSelect={key=>{
          setShowOverview(false);selectBranch(key);
        }}/>}
      </div>
      <div className="qpa-document-pane" hidden={!editingNote}>
          <ProjectAnalysisEditor key={projectId} s={snap} ref={editor} renderEditor={renderEditor} editing={editingNote} onReady={setReady} onSourceIssue={setSourceIssue}
            onTasksCreated={event=>{
              if(event.projectId!==projectId)return;
              setTaskList(true);setArrival({taskIds:event.taskIds,origin:event.origin});setMobileTasks(true);
            }}/>
      </div>
      <div className="qpa-conversation-pane" hidden={editingNote}>
        <ProjectAnalysisChat key={projectId} snapshot={snap} inspect={showPanel} historyOpen={historyOpen} hideHistory={()=>setHistoryOpen(false)} branches={branches} ready={ready} starting={starting} created={arrival?.taskIds} onStartAnalysis={startAnalysis}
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
    {mobileTasks&&<button type="button" className="qdt-mobile qdt-return" onClick={()=>setMobileTasks(false)}><Icon name="chevron-left" size={14}/>返回对话</button>}
    <section ref={right} className="qpa-right qpa-task-display" hidden={!showRight} data-collection={collection!==undefined||undefined}
      aria-label={collection!==undefined ? "项目收藏" : panel||resource ? "项目依据" : "项目任务"}>
      {collection===undefined&&(panel||resource?<DiscussionPanel key={panel?.turn.id+':'+panel?.kind+':'+panel?.index+':'+resource?.key}
        panel={panel} snapshot={snap} branches={branches} inspect={showPanel}
        close={()=>{if(panel){inspect(undefined);setMobileTasks(false)}else chat.select({})}}/>:
        showRight&&<div className="qpa-task-drawer-content">
          <ProjectAnalysisTasks onOpenWorkflow={onOpenWorkflow} snapshot={snap} branches={branches} runs={runs} selectedKey={selectedKey}
            onSelect={key=>key?selectBranch(key):chat.select({})} onRetry={execute}/>
        </div>)}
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
  </div>;
}
