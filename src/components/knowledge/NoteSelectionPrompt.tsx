import {HtmlAnnotationChips,htmlAnnotationFeedback,useHtmlAnnotations} from '../runtime/HtmlAnnotationContext';
import questionLimits from '../../../desktop/app/question-limits.json';
import '../../../ui/workbench/selection-prompt-review.css';
import '../../../ui/workbench/selection-todo.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { getConfiguredAgents } from '../../integration/configuredAgents';
import { TOOL_LABELS } from '../../integration/contracts';
import { ChatComposer, ChatSendButton } from '../../../ui/workbench/ChatComposer';
import { ExperienceSaveAction } from './ExperienceSaveAction';
import { Icon } from '../ui/Icon';
import type { SelectedPassage } from './noteSelectionRange';

import type { NoteExpansion, QuestionMaterials } from '../../data/knowledgeNotes';
import './note-selection.css';

type DiscussionProject = { id: string; name: string };

type Props = {
  toolbarRef?:React.RefObject<HTMLDivElement|null>;
  openBlocks?: (range:Range, trigger:HTMLElement, selectedText:string)=>void;
  previewComposer?: boolean; onPreviewOpen?: () => void;
  todoAction?: { line: number; text: string; exists: boolean; toggle: () => void };
  projects: DiscussionProject[]; defaultProjectId?: string;
  passage: SelectedPassage; busy: boolean; error: string;
  onCollect?: () => void; onSaveExperience?: () => void;
  onDismiss: () => void; onSend: () => Promise<string | undefined>; onAsk: (question: string, materials:QuestionMaterials) => void;
};

export function NoteSelectionPrompt({toolbarRef,openBlocks,previewComposer,onPreviewOpen,passage, projects, defaultProjectId, busy, error, onDismiss, onAsk, onSend, onCollect, onSaveExperience, todoAction}: Props) {
  const review = document.documentElement.dataset.workbench === 'desktop';
  const fallbackPanel = useRef<HTMLDivElement>(null);
  const panel = toolbarRef ?? fallbackPanel;
  const input = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(!!previewComposer);
  const [question, setQuestion] = useState('');
  const [sendFailure, setSendFailure] = useState<{passage: SelectedPassage; reason: string}>();
  const [agent,setAgent] = useState('');
  const profiles = open ? getConfiguredAgents().filter(profile => profile.connectionId && ['codex','claude','dsh'].includes(profile.tool)) : [];
  const [projectChoice, setProjectChoice] = useState<string>();
  const projectId = projectChoice ?? defaultProjectId ?? '';
  const unavailableProject = !!projectId && !projects.some(project => project.id === projectId);
  const tooLong = passage.label.length > questionLimits.quoteChars;
  const selectedQuestion = /[？?]$|^(?:请问|如何|怎么|为什么|是否|还有多少|我还有多少)/u.test(passage.label.trim()) && passage.label.trim().length <= questionLimits.questionChars
    ? passage.label.trim() : '';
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
    const editor = parent.closest<HTMLElement>('.qd-writer-content');
    const header = editor?.closest('.qr-reading-layout')?.querySelector('.qr-reading-page-head') ?? editor?.closest('.qd-note-edit')?.querySelector('.qd-note-sticky-header');
    const viewport = window.visualViewport;
    function position() {
      if (!element) return;
      const rects = Array.from(passage.range.getClientRects()).filter(rect => rect.width && rect.height);
      const bounds = editor?.getBoundingClientRect();
      const left = Math.max(viewport?.offsetLeft ?? 0, bounds?.left ?? 0) + 6;
      const right = Math.min((viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth), bounds?.right ?? innerWidth) - 6;
      let top = viewport?.offsetTop ?? 0, bottom = top + (viewport?.height ?? innerHeight);
      for (let ancestor = parent; ancestor; ancestor = ancestor.parentElement) {
        if (!/(auto|scroll|hidden|clip)/.test(getComputedStyle(ancestor).overflowY)) continue;
        const rect = ancestor.getBoundingClientRect();
        top = Math.max(top, rect.top); bottom = Math.min(bottom, rect.bottom);
      }
      if (header) top = Math.max(top, header.getBoundingClientRect().bottom);
      // A multi-paragraph selection can extend past the viewport, especially with inline answers.
      const anchor = rects.filter(rect => rect.bottom > top && rect.top < bottom && rect.right >= left && rect.left <= right).at(-1);
      if (!anchor || right <= left) { element.style.visibility = 'hidden'; return; }
      element.style.maxWidth = Math.floor(right - left) + 'px';
      const width = element.offsetWidth, height = element.offsetHeight;
      const fitsAfter = anchor.right + 6 + width <= right;
      const x = Math.max(left, Math.min(right-width, fitsAfter ? anchor.right+6 : anchor.right-width));
      const y = !open && fitsAfter ? (anchor.top+anchor.bottom-height)/2
        : anchor.bottom+height+5 <= bottom || anchor.top-height-5 < top ? anchor.bottom+5 : anchor.top-height-5;
      element.style.left = x + 'px';
      element.style.top = Math.max(top+4,Math.min(y,bottom-height-4)) + 'px';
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
  }, [passage,open]);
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
      if (event.type === 'focusin' && event.target instanceof Element && event.target.closest('.qd-writer-content') && !open) return;
      onDismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || busy) return;
      event.preventDefault();
      cancel();
    };
    document.addEventListener('pointerdown',outside,true); document.addEventListener('focusin',outside,true);
    document.addEventListener('keydown',escape);
    return () => { document.removeEventListener('pointerdown',outside,true); document.removeEventListener('focusin',outside,true); document.removeEventListener('keydown',escape); };
  }, [busy,onDismiss,cancel,open]);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!prompt || tooLong || busy || unavailableProject) return;
    onAsk(question.trim() ? question : prompt, {
      ...(projectId && { discussionProjectId: projectId }),
      ...(projectChoice !== undefined && {noteProjectChoice:projectChoice}),
      ...(agent && {agentConnectionId:agent}),
    });
  }
  const content = <div className={previewComposer ? 'qr-drawer-compose' : 'qd-passage-popover'+(open ? ' is-open':'')} ref={panel} data-note-prompt data-review-prompt={review || undefined}>
    {!open ? <div className="qd-passage-actions" role={passage.receipt?'toolbar':'group'} aria-label={passage.receipt?'回执选段操作':'选段操作'}><button type="button" className="qd-passage-trigger" aria-label="就这段提问" title="就这段提问" aria-haspopup="dialog"
      onMouseDown={event=>event.preventDefault()} onClick={()=>onPreviewOpen ? onPreviewOpen() : setOpen(true)}><Icon name={review ? "message" : "ask-ai"} size={16}/>{review && <span>提问</span>}</button>
      <button type="button" className="qd-passage-trigger" title="发给帮你管" aria-label="发送选段到帮你管" disabled={busy} onMouseDown={event => event.preventDefault()} onClick={async () => {
        setSendFailure(undefined);
        const reason = await onSend();
        if (reason) setSendFailure({ passage, reason });
      }}><Icon name="plane" size={16}/></button>
      {onCollect && <button type="button" className="qd-passage-trigger qr-selection-favorite" aria-label="收藏选段到项目"
        aria-haspopup="dialog" title="收藏到项目" disabled={busy} onMouseDown={event=>event.preventDefault()} onClick={onCollect}>
        <Icon name="bookmark" size={14}/><span>收藏</span>
      </button>}
      {onSaveExperience && <ExperienceSaveAction className="qd-passage-trigger" disabled={busy} onClick={onSaveExperience}/>}
      {todoAction && <button type="button" className="qd-passage-trigger qr-selection-todo"
        aria-label={(todoAction.exists ? '取消待办 · 第 ' : 'to do · 设为待办 · 第 ') + todoAction.line + ' 行'}
        title={(todoAction.exists ? '取消待办并保留原文 · ' : '将此行加入日程 · ') + todoAction.text}
        aria-pressed={todoAction.exists} disabled={busy} onMouseDown={event => event.preventDefault()}
        onClick={() => { todoAction.toggle(); cancel(); }}><Icon name={todoAction.exists ? 'check' : 'check-square'} size={14}/><span>to do</span></button>}
      {openBlocks && <><span className="qd-passage-divider" aria-hidden="true"/>
        <button type="button" className="qd-passage-trigger" disabled={busy} title="添加组件" aria-label="选段添加组件"
          onMouseDown={event=>event.preventDefault()} onClick={event=>openBlocks(passage.range,event.currentTarget,passage.label)}><Icon name="plus" size={16}/></button></>}
      {sendFailure?.passage === passage && <small className="qd-selection-send-error" role="alert">{sendFailure.reason}</small>}
      </div>
    : <form role={previewComposer ? undefined : "dialog"} aria-label="就这段提问" className="qd-passage-form" onSubmit={submit}>
      {!previewComposer && <div className="qd-passage-context"><span title={passage.label}>{passage.label}</span>
        <button data-qd-dismiss type="button" aria-label="取消" title="取消" disabled={busy} onClick={cancel}><Icon name="close" size={15}/></button></div>}
      <div className="qd-passage-question"><textarea ref={input} rows={2} aria-label="补充问题" maxLength={questionLimits.questionChars} value={question} placeholder={projectId ? "直接研讨选段，或补充问题" : selectedQuestion ? "直接发送选中的问题，或补充说明" : "想问这段什么？"}
        disabled={busy} onChange={event=>setQuestion(event.target.value)} onKeyDown={sendOnEnter}/>
        <button type="submit" aria-label={review ? "发送问题" : "问 AI 并追加"} title={review ? "发送问题" : "问 AI 并追加"} disabled={!prompt || busy || tooLong || unavailableProject}>{review ? <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 16V4m-5 5 5-5 5 5"/></svg> : <Icon name="send" size={15}/>}</button></div>
      {profiles.length > 1 && <label className="qd-discussion-project"><span>回答者</span>
        <select aria-label="回答者" disabled={busy} value={agent} onChange={event=>setAgent(event.target.value)}>
          <option value="">默认 Agent</option>
          {profiles.map(profile=><option key={profile.id} value={profile.connectionId}>{profile.displayName || TOOL_LABELS[profile.tool]}</option>)}
        </select>
      </label>}
      {(projects.length > 0 || unavailableProject) && <label className="qd-discussion-project">
        <Icon name="folder" size={14}/><span>项目背景</span>
        <select aria-label="项目背景" value={projectId} disabled={busy} onChange={event => setProjectChoice(event.target.value)}>
          <option value="">不附带项目</option>
          {unavailableProject && <option value={projectId} disabled>项目已不可用</option>}
          {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
      </label>}
      {unavailableProject && <small role="alert">请重新选择项目背景。</small>}
      {(busy || tooLong || error) && <small role="status">{busy?'正在回答…':tooLong?`请将选段缩短到 ${questionLimits.quoteChars} 字以内。`:error}</small>}
    </form>}
  </div>;
  const parent=passage.range.startContainer.parentElement;
  const dialog=!previewComposer && parent?.closest('dialog[open]');
  return dialog ? createPortal(content,dialog) : content;
}


function sendOnEnter(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
  if (event.key !== 'Enter' || event.repeat || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  const form = event.currentTarget.form;
  const send = form?.querySelector<HTMLButtonElement>('button:not([type="button"])');
  if (send && !send.disabled) form?.requestSubmit(send);
}

export function NoteFollowUp({answer,projects,onDismiss,onAsk,previewComposer,busy}:{previewComposer?:boolean;answer:NoteExpansion;projects:DiscussionProject[];onDismiss:()=>void;onAsk:(question:string,materials:QuestionMaterials,onSaved?:()=>void)=>void; busy?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  const [question,setQuestion]=useState('');
  const annotations=useHtmlAnnotations();
  const marks=htmlAnnotationFeedback(annotations?.marks);
  const overflow=marks.length>5000;
  const canSend=!busy && !overflow && (!!question.trim() || !!marks);
  useEffect(()=>{if(previewComposer)return; const dialog=ref.current; dialog?.showModal();return ()=>dialog?.close()},[]);
  const projectId = answer.discussionProjectId;
  const projectName = projects.find(project => project.id === projectId)?.name ?? answer.discussionProjectName;
  function send() {
    if (!canSend) return;
    onAsk(question.trim() ? question : '请处理这些 HTML 批注。',{...(projectId && {discussionProjectId:projectId}),...(marks && {htmlAnnotationContext:marks})},
      ()=>{for(const mark of annotations?.marks??[])annotations?.remove(mark.id);});
    setQuestion('');
  }
  const project = projectId && <p className="qd-discussion-project">
    <Icon name="folder" size={14}/><span>项目背景</span><strong>{projectName || '原项目'}</strong>
  </p>;
  const field = {
    'aria-label':'追问', placeholder:'还想问什么？', value:question,
    onChange:(event:React.ChangeEvent<HTMLTextAreaElement>)=>setQuestion(event.target.value),
  };
  if (previewComposer) return <div className="qpc-chat qr-note-chat-composer">
    <ChatComposer onSend={send} field={field} actions={project}
      before={<><HtmlAnnotationChips disabled={busy}/>{overflow && <p role="alert">所选批注超过 5000 个字符，请移除部分批注。</p>}</>}
      send={<ChatSendButton aria-label="发送追问" disabled={!canSend}/>}/>
  </div>;
  return <dialog ref={ref} className="qd-handoff-dialog qd-followup" aria-label="追问这个回答" onCancel={onDismiss}>
    <form onSubmit={event=>{event.preventDefault();send();}}>
      <HtmlAnnotationChips disabled={busy}/><strong>追问这个回答</strong><small>{answer.question}</small>
      {project}
      <textarea {...field} autoFocus rows={2} maxLength={questionLimits.questionChars} onKeyDown={sendOnEnter}/>
      <footer><button type="button" onClick={onDismiss}>取消</button>
        <button aria-label="发送追问" disabled={!canSend}>发送追问</button></footer>
    </form>
  </dialog>;
}
