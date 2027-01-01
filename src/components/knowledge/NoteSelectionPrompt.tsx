import { sessionValues } from '../../integration/protectedStorage';
import {PromptButton} from '../ui/ai/PromptButton';
import {PromptField} from '../ui/ai/PromptField';
import {prepareConversation} from '../../integration/assistantQuestions';
import {InlineAiStatus} from '../ui/ai/InlineAiStatus';
import {HtmlAnnotationChips,htmlAnnotationFeedback,useHtmlAnnotations} from '../runtime/HtmlAnnotationContext';
import questionLimits from '../../../desktop/app/question-limits.json';
import '../../../ui/workbench/selection-prompt-review.css';
import '../../../ui/workbench/selection-todo.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useQuestionContext } from './QuestionContext';
import { ChatComposer, ChatSendButton } from '../../../ui/workbench/ChatComposer';
import { ExperienceSaveAction,ExperienceSaveIcon } from './ExperienceSaveAction';
import { Icon } from '../ui/Icon';
import type { SelectedPassage } from './noteSelectionRange';

import type { NoteExpansion, QuestionMaterials } from '../../data/knowledgeNotes';
import './note-selection.css';
import './receipt-tools.css';

type DiscussionProject = { id: string; name: string };

type Props = {
  defaultAgent?:string; collectOnly?:boolean; onAnnotate?:()=>void; onDiscuss?:()=>void; onFollow?:()=>void;
  toolbarRef?:React.RefObject<HTMLDivElement|null>;
  openBlocks?: (range:Range, trigger:HTMLElement, selectedText:string)=>void;
  previewComposer?: boolean; onPreviewOpen?: () => void;
  todoAction?: { line: number; text: string; exists: boolean; toggle: () => void };
  projects: DiscussionProject[]; defaultProjectId?: string;
  passage: SelectedPassage; busy: boolean; error: string;
  onAppend?:()=>Promise<string|undefined>;
  onCollect?: () => void; onSaveExperience?: () => void;
  onDismiss: () => void; onSend: () => Promise<string | undefined>; onAsk: (question: string, materials:QuestionMaterials) => void;
};

function questionIn(quote:string){
  return /[？?]$|^(?:请问|如何|怎么|为什么|是否|还有多少|我还有多少)/u.test(quote.trim()) && quote.trim().length <= questionLimits.questionChars ? quote.trim() : '';
}

export function NoteSelectionPrompt({onAppend,onAnnotate,onDiscuss,onFollow,defaultAgent,collectOnly,toolbarRef,openBlocks,previewComposer,onPreviewOpen,passage, projects, defaultProjectId, busy, error, onDismiss, onAsk, onSend, onCollect, onSaveExperience, todoAction}: Props) {
  const fallbackPanel = useRef<HTMLDivElement>(null);
  const panel = toolbarRef ?? fallbackPanel;
  const input = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(!!previewComposer);
  const [more,showMore]=useState(false);
  const disclosure=useRef<HTMLButtonElement>(null);
  const [question, setQuestion] = useState('');
  const [sendFailure, setSendFailure] = useState<{passage: SelectedPassage; reason: string}>();
  const {projectId,materials,unavailableProject,picker}=useQuestionContext(projects,defaultProjectId,defaultAgent);
  const tooLong = passage.label.length > questionLimits.quoteChars;
  const selectedQuestion = questionIn(passage.label);
  const prompt = question.trim() || selectedQuestion || (projectId ? (passage.pictures ? '结合项目现状，分析所选图片。' : '结合项目现状，和我讨论这段话的可行方案。') : '');

  useLayoutEffect(() => {
    if (!open || typeof Highlight !== 'function') return;
    CSS.highlights.set('qd-current-question', new Highlight(passage.range));
    return () => { CSS.highlights.delete('qd-current-question'); };
  }, [open,passage]);

  useLayoutEffect(() => {
    if (previewComposer) return;
    const element = panel.current;
    const ancestor = passage.range.commonAncestorContainer;
    const parent = ancestor instanceof HTMLElement ? ancestor : ancestor.parentElement;
    if (!element || !parent) return;
    const dialogBounds=parent.closest<HTMLElement>("dialog[open]");
    const editor = parent.closest<HTMLElement>('.qd-writer-content,.qn-work');
    const header = editor?.closest('.qr-reading-layout')?.querySelector('.qr-reading-page-head') ?? editor?.closest('.qd-note-edit')?.querySelector('.qd-note-sticky-header');
    const viewport = window.visualViewport;
    function position() {
      if (!element) return;
      const rects = Array.from(passage.range.getClientRects()).filter(rect => rect.width && rect.height);
      const bounds = (dialogBounds ?? editor)?.getBoundingClientRect();
      const left = Math.max(viewport?.offsetLeft ?? 0, bounds?.left ?? 0) + 6;
      const right = Math.min((viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth), bounds?.right ?? innerWidth) - 6;
      let top = viewport?.offsetTop ?? 0, bottom = top + (viewport?.height ?? innerHeight);
      for (let ancestor = parent; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor===dialogBounds)break;
        if (!/(auto|scroll|hidden|clip)/.test(getComputedStyle(ancestor).overflowY)) continue;
        const rect = ancestor.getBoundingClientRect();
        top = Math.max(top, rect.top); bottom = Math.min(bottom, rect.bottom);
      }
      if(dialogBounds&&bounds){top=Math.max(top,bounds.top);bottom=Math.min(bottom,bounds.bottom);}
      else if(header)top=Math.max(top,header.getBoundingClientRect().bottom);
      const sticky=parent?.closest('.qn-work-row[data-work-current]')?.querySelector(':scope > .qn-work-line');
      if(onAppend&&!dialogBounds&&sticky)top=Math.max(top,sticky.getBoundingClientRect().bottom);
      // A multi-paragraph selection can extend past the viewport, especially with inline answers.
      const visible=rects.filter(rect=>rect.bottom>top&&rect.top<bottom&&rect.right>=left&&rect.left<=right);
      const anchor=visible.at(-1);
      if (!anchor || right <= left) { element.style.visibility = 'hidden'; return; }
      const zoom=element.currentCSSZoom||1;
      const available=(right-left)/zoom;
      element.style.maxWidth = Math.floor(available) + 'px';
      if(onAnnotate){
        const compact=available<(onFollow?462:391);
        element.dataset.noteTools=compact?'compact':'full';
        // A translated label or a larger system font can make the compact
        // controls wider than the selection box. Measure the actual row.
        const row=element.querySelector<HTMLElement>('.qd-passage-actions');
        if(row&&row.getBoundingClientRect().width>available*zoom)element.dataset.noteTools='icons';
      }
      else delete element.dataset.noteTools;
      const {width,height}=element.getBoundingClientRect();
      const fitsAfter = anchor.right + 6 + width <= right;
      let x = Math.max(left, Math.min(right-width, fitsAfter ? anchor.right+6 : anchor.right-width));
      let y = !open && fitsAfter ? (anchor.top+anchor.bottom-height)/2
        : anchor.bottom+height+5 <= bottom || anchor.top-height-5 < top ? anchor.bottom+5 : anchor.top-height-5;
      if(onAppend&&!open){
        // Choose the side from the available space, independent of whether
        // the menu is open. The disclosure stays under the pointer.
        const first=visible[0];
        const before=first.top-top,after=bottom-anchor.bottom;
        const above=before>=after||before>=210*zoom;
        const edge=above?first:anchor;
        const rail=disclosure.current?.parentElement;
        const railHeight=rail?rail.offsetHeight*zoom:height;
        const space=above?before:after;
        element.style.setProperty('--qn-menu-room',Math.max(68,(space-railHeight-17)/zoom)+'px');
        x=Math.max(left,Math.min(right-width,(edge.left+edge.right-width)/2));
        y=above?first.top-height-8:anchor.bottom+8;
        element.dataset.clipSide=above?'above':'below';
      }
      const container=element.offsetParent?.getBoundingClientRect();
      element.style.left = (x - (container?.left ?? 0))/zoom + 'px';
      element.style.top = (Math.max(top+4,Math.min(y,bottom-height-4)) - (container?.top ?? 0))/zoom + 'px';
      element.style.visibility = 'visible';
    }
    position();
    const resize = new ResizeObserver(position);
    resize.observe(element);
    if (editor) resize.observe(editor);
    if (header) resize.observe(header);
    document.addEventListener('scroll',position,true);
    window.addEventListener('resize',position);
    viewport?.addEventListener('resize',position);
    viewport?.addEventListener('scroll',position);
    return () => { resize.disconnect(); document.removeEventListener('scroll',position,true); window.removeEventListener('resize',position);
      viewport?.removeEventListener('resize',position); viewport?.removeEventListener('scroll',position); };
  }, [passage,open,!!onAnnotate,!!onFollow,!!onAppend,more]);
  useLayoutEffect(() => { if (open) input.current?.focus({preventScroll:true}); }, [open]);
  const cancel = useCallback(() => {
    const range = passage.range.cloneRange(); range.collapse(false);
    const editor = panel.current?.closest('.qd-note-edit')?.querySelector<HTMLElement>('.qd-writer-content');
    editor?.focus({preventScroll:true});
    const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
    onDismiss();
  }, [passage,onDismiss]);
  useEffect(() => {
    if (previewComposer) return;
    const outside = (event: PointerEvent | FocusEvent) => {
      if (busy || !(event.target instanceof Node) || panel.current?.contains(event.target)) return;
      // The sidebar button consumes this range on click, after pointerdown.
      if (!open && onAnnotate && event.target instanceof Element && event.target.closest('.qn-work-add-note,.qds-comment-entry')) return;
      // The floating format bar and the passage buttons share one measured
      // surface. Removing half on pointerdown moves the target before click.
      if (!open && event.target instanceof Element &&
        panel.current?.closest('.qd-note-edit')?.contains(event.target) &&
        event.target.closest('.qd-writer-bar,.qdh-writer-actions')) return;
      if (event.type === 'focusin' && event.target instanceof Element && event.target.closest('.qd-writer-content') && !open) return;
      onDismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || busy) return;
      event.preventDefault();
      if(more){
        showMore(false);
        disclosure.current?.focus({preventScroll:true});
      }else cancel();
    };
    document.addEventListener('pointerdown',outside,true); document.addEventListener('focusin',outside,true);
    document.addEventListener('keydown',escape,!!onAppend);
    return () => { document.removeEventListener('pointerdown',outside,true); document.removeEventListener('focusin',outside,true); document.removeEventListener('keydown',escape,!!onAppend); };
  }, [busy,onDismiss,cancel,open,onAnnotate,more,!!onAppend]);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!prompt || tooLong || busy || unavailableProject) return;
    onAsk(question.trim() ? question : prompt,materials);
  }
  async function run(action:()=>Promise<string|undefined>){
    setSendFailure(undefined);
    const reason=await action();
    if(reason)setSendFailure({passage,reason});
  }
  const askSelection=()=>onPreviewOpen?onPreviewOpen():setOpen(true);
  const failure=sendFailure?.passage===passage&&<small className="qd-selection-send-error" role="alert">{sendFailure.reason}</small>;
  const additional=!collectOnly||onSaveExperience||todoAction||openBlocks;
  const receiptTools=onAppend&&<div className="qn-clip-tools" role="toolbar" aria-label="回执选段操作"
    onMouseDown={event=>event.preventDefault()}>
    <div className="qn-clip-rail">
      <button type="button" aria-label="加入笔记" title="将所选文字加入笔记" disabled={busy} onClick={()=>void run(onAppend)}>
        <Icon name="plus" size={16}/>加入笔记
      </button>
      <button type="button" aria-label="就这段提问" title="就这段提问" aria-haspopup="dialog"
        onClick={askSelection}><Icon name="message" size={15}/><span>提问</span></button>
      {onCollect&&<button type="button" aria-label="收藏选段到项目" title="收藏到项目" aria-haspopup="dialog"
        disabled={busy} onClick={onCollect}><Icon name="bookmark" size={16}/></button>}
      {additional&&<button type="button" ref={disclosure} aria-label="更多选段操作" title="更多选段操作" aria-expanded={more}
        onClick={()=>showMore(!more)}>
        <svg width="17" height="16" viewBox="0 0 18 16" aria-hidden="true" fill="currentColor">
          <circle cx="3" cy="8" r="1.3"/><circle cx="9" cy="8" r="1.3"/><circle cx="15" cy="8" r="1.3"/>
        </svg>
      </button>}
    </div>
    {more&&<div className="qn-clip-extra" role="group" aria-label="其他选段操作">
      {todoAction&&<button type="button" aria-pressed={todoAction.exists} disabled={busy}
        onClick={()=>{todoAction.toggle();cancel();}}><Icon name={todoAction.exists?'check':'check-square'} size={16}/>
        {todoAction.exists?'取消待办':'设为待办'}</button>}
      {onSaveExperience&&<button type="button" disabled={busy} onClick={onSaveExperience}><ExperienceSaveIcon/>记为经验</button>}
      {!collectOnly&&<button type="button" disabled={busy} onClick={()=>void run(onSend)} aria-label="发送选段到项目">
        <Icon name="plane" size={16}/>发送到项目</button>}
      {openBlocks&&<button type="button" disabled={busy} aria-label="选段添加组件"
        onClick={e=>openBlocks(passage.range,e.currentTarget,passage.label)}><Icon name="add-square" size={16}/>添加组件</button>}
    </div>}
    {failure}
  </div>;
  const annotate=onAnnotate&&<button type="button" className="qd-passage-trigger qr-selection-annotation" title="给原文加批注" aria-label="给选段加批注"
    onMouseDown={event=>event.preventDefault()} onClick={onAnnotate}><Icon name="pencil" size={15}/><span>批注</span></button>;
  const content = <div className={previewComposer ? 'qr-drawer-compose' : 'qd-passage-popover'+(open ? ' is-open':'')} ref={panel} data-note-prompt data-review-prompt>
    {!open ? receiptTools||<div className="qd-passage-actions" data-work-selection={onAnnotate?true:undefined} role={passage.receipt?'toolbar':'group'} aria-label={passage.receipt?'回执选段操作':'选段操作'}>
      {onDiscuss&&<>{annotate}<button type="button" className="qd-passage-trigger qr-selection-discuss" title="带到对话" aria-label="将选段带到对话"
        onMouseDown={event=>event.preventDefault()} onClick={onDiscuss}><Icon name="message" size={15}/><span>对话</span></button></>}
      <button type="button" className="qd-passage-trigger" aria-label="就这段提问" title={onDiscuss?'就这段提问 · 可选项目和助手':'就这段提问'} aria-haspopup={onAnnotate?undefined:'dialog'}
        onMouseDown={event=>event.preventDefault()} onClick={askSelection}><Icon name={!onDiscuss ? "message" : "ask-ai"} size={16}/>{!onDiscuss&&<span>提问</span>}</button>
      {!onDiscuss&&annotate}
      {onFollow&&<button type="button" className="qd-passage-trigger qr-selection-follow" title="跟进这段文字" aria-label="跟进选段" aria-haspopup="dialog"
        disabled={busy} onMouseDown={event=>event.preventDefault()} onClick={onFollow}><Icon name="clock" size={15}/><span>跟进</span></button>}
      {!collectOnly && <button type="button" className="qd-passage-trigger qr-selection-task" title="发送到项目" aria-label="发送选段到项目" disabled={busy} onMouseDown={event => event.preventDefault()} onClick={()=>void run(onSend)}><Icon name="plane" size={16}/>{onAnnotate&&!onDiscuss&&<span>发任务</span>}</button>}
      {onCollect && <button type="button" className="qd-passage-trigger qr-selection-favorite" aria-label="收藏选段到项目"
        aria-haspopup="dialog" title="收藏到项目" disabled={busy} onMouseDown={event=>event.preventDefault()} onClick={onCollect}>
        <Icon name="bookmark" size={14}/><span>收藏</span>
      </button>}
      {onSaveExperience && <ExperienceSaveAction className="qd-passage-trigger" disabled={busy} onClick={onSaveExperience}/>}
      {todoAction && <button type="button" className="qd-passage-trigger qr-selection-todo"
        aria-label={(todoAction.exists ? '取消待办 · 第 ' : 'to do · 设为待办 · 第 ') + todoAction.line + ' 行'}
        title={(todoAction.exists ? '取消待办并保留原文 · ' : '将此行加入日程 · ') + todoAction.text}
        aria-pressed={todoAction.exists} disabled={busy} onMouseDown={event => event.preventDefault()}
        onClick={() => { todoAction.toggle(); cancel(); }}><Icon name={todoAction.exists ? 'check' : 'check-square'} size={14}/><span>{onAnnotate?'待办':'to do'}</span></button>}
      {openBlocks && <><span className="qd-passage-divider" aria-hidden="true"/>
        <button type="button" className="qd-passage-trigger" disabled={busy} title="添加组件" aria-label="选段添加组件"
          onMouseDown={event=>event.preventDefault()} onClick={event=>openBlocks(passage.range,event.currentTarget,passage.label)}><Icon name="plus" size={16}/></button></>}
      {failure}
      </div>
    : <form role={previewComposer ? undefined : "dialog"} aria-label="就这段提问" className="qd-passage-form qn-ask-form" data-slot="prompt-box" onSubmit={submit}>
      {!previewComposer && <div className="qd-passage-context"><span title={passage.label}>{passage.label}</span>
        <button data-qd-dismiss type="button" aria-label="取消" title="取消" disabled={busy} onClick={cancel}><Icon name="close" size={15}/></button></div>}
      <div className="qd-passage-question"><PromptField ref={input} rows={2} aria-label="补充问题" maxLength={questionLimits.questionChars} value={question} placeholder={projectId ? "直接研讨选段，或补充问题" : selectedQuestion ? "直接发送选中的问题，或补充说明" : "想问这段什么？"}
        disabled={busy} onChange={event=>{
          setQuestion(event.target.value);
          if(event.target.value.trim())prepareConversation(undefined,'selection',materials.agentConnectionId);
        }} onKeyDown={sendOnEnter}/></div>
      <div className="qn-ask-actions">{picker}
        <PromptButton type="submit" size={16} aria-label="发送问题" title="发送问题" disabled={!prompt || busy || tooLong || unavailableProject}/></div>
      {unavailableProject && <small role="alert">请重新选择项目背景。</small>}
      {(busy || tooLong || error) && <small role="status">{busy?<InlineAiStatus state="thinking" label="正在回答" announced/>:tooLong?`请将选段缩短到 ${questionLimits.quoteChars} 字以内。`:error}</small>}
    </form>}
  </div>;
  const parent=passage.range.startContainer.parentElement;
  const host=!previewComposer && (parent?.closest('dialog[open]') || (passage.receipt&&parent?.closest('.qds-desk')));
  return host ? createPortal(content,host) : content;
}


function sendOnEnter(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
  if (event.key !== 'Enter' || event.repeat || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  const form = event.currentTarget.form;
  const send = form?.querySelector<HTMLButtonElement>('button:not([type="button"])');
  if (send && !send.disabled) form?.requestSubmit(send);
}

export function NoteFollowUp({initialQuestion='',chatKey,selectedQuote,independent,onDraft,answer,projects,onAsk,busy}:{initialQuestion?:string;selectedQuote?:string;chatKey?:string;independent?:boolean;onDraft?:(hasText:boolean)=>void;answer:Pick<NoteExpansion,'question'|'agentConnectionId'|'discussionProjectId'>;projects:DiscussionProject[];onAsk:(question:string,materials:QuestionMaterials,onSaved?:()=>void)=>void; busy?:boolean}){
  const key=chatKey&&'quandeck.note-chat.'+chatKey;
  const [question,setValue]=useState(()=>{try{return key&&sessionValues.getItem(key)||initialQuestion;}catch{return initialQuestion;}});
  function setQuestion(value:string){
    setValue(value);
    if(key)try{if(value)sessionValues.setItem(key,value);else sessionStorage.removeItem(key);}catch{ /* Keep the live draft if storage is unavailable. */ }
  }
  const annotations=useHtmlAnnotations();
  const {materials,picker,unavailableProject,projectId}=useQuestionContext(projects,answer.discussionProjectId,answer.agentConnectionId);
  const sameProject=projectId===(answer.discussionProjectId ?? '');
  const marks=sameProject ? htmlAnnotationFeedback(annotations?.marks) : '';
  const overflow=marks.length>5000;
  const selected=selectedQuote&&questionIn(selectedQuote);
  const prompt=question.trim()?question:marks?'请处理这些 HTML 批注。':
    selected|| (selectedQuote&&projectId?'结合项目现状，和我讨论这段话的可行方案。':'');
  const canSend=!busy && !unavailableProject && !overflow && !!prompt;
  function send() {
    if (!canSend) return;
    onAsk(prompt,{...materials,...(marks && {htmlAnnotationContext:marks})},
      ()=>{if(marks)for(const mark of annotations?.marks??[])annotations?.remove(mark.id);});
    onDraft?.(false);
    setQuestion('');
  }
  const project = <>{picker}{unavailableProject && <small role="alert">请重新选择项目背景。</small>}</>;
  const field = {
    'aria-label':selectedQuote?'补充问题':chatKey&&independent?'新问题':independent?'另问一个问题':'追问', placeholder:selectedQuote?(selected?'直接发送选中的问题，或补充说明':projectId?'直接研讨选段，或补充问题':'想问这段什么？'):chatKey&&independent?'想了解什么？':independent?'就原文另问一个问题…':'还想问什么？', value:question,
    onChange:(event:React.ChangeEvent<HTMLTextAreaElement>)=>{
      setQuestion(event.target.value);onDraft?.(!!event.target.value);
      if(event.target.value.trim())prepareConversation(undefined,'selection',materials.agentConnectionId);
    },
  };
  return <div className="qpc-chat qr-note-chat-composer">
    <ChatComposer onSend={send} field={field} actions={project}
      before={<>{sameProject && <HtmlAnnotationChips disabled={busy}/>}{overflow && <p role="alert">所选批注超过 5000 个字符，请移除部分批注。</p>}</>}
      send={<ChatSendButton aria-label={chatKey&&independent?'发送问题':independent?'同时发送':'发送追问'} disabled={!canSend}/>}/>
  </div>;
}
