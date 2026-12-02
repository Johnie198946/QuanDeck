import '../../../ui/workbench/selection-prompt-review.css';
import '../../../ui/workbench/selection-todo.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '../ui/Icon';
import type { SelectedPassage } from './noteSelectionRange';
import { NoteQuestionMaterials } from './NoteQuestionMaterials';
import type { NoteExpansion, NoteQuestionContext, QuestionMaterials } from '../../data/knowledgeNotes';
import './note-selection.css';

type DiscussionProject = { id: string; name: string };

type Props = {
  previewComposer?: boolean; onPreviewOpen?: () => void;
  todoAction?: { line: number; text: string; exists: boolean; toggle: () => void };
  projects: DiscussionProject[]; defaultProjectId?: string;
  passage: SelectedPassage; surrounding: NoteQuestionContext; busy: boolean; error: string; hasPublicLinks: boolean;
  onCollect?: (projectId:string) => Promise<string | undefined>;
  onDismiss: () => void; onSend: () => Promise<string | undefined>; onAsk: (question: string, readPublic: boolean, materials:QuestionMaterials) => void;
};

export function NoteSelectionPrompt({previewComposer,onPreviewOpen,passage, surrounding, projects, defaultProjectId, busy, error, hasPublicLinks, onDismiss, onAsk, onSend, onCollect, todoAction}: Props) {
  const review = document.documentElement.dataset.workbench === 'desktop';
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(!!previewComposer);
  const [question, setQuestion] = useState('');
  const [sendFailure, setSendFailure] = useState<{passage: SelectedPassage; reason: string}>();
  const [readPublic, setReadPublic] = useState(false);
  const [materials,setMaterials]=useState<QuestionMaterials>({});
  const [projectChoice, setProjectChoice] = useState<string>();
  const projectId = projectChoice ?? defaultProjectId ?? '';
  const unavailableProject = !!projectId && !projects.some(project => project.id === projectId);
  const [contextChoice, setContextChoice] = useState<boolean>();
  const withContext = contextChoice ?? !!projectId;
  const tooLong = passage.label.length > 6000;
  const selectedQuestion = /[？?]$|^(?:请问|如何|怎么|为什么|是否|还有多少|我还有多少)/u.test(passage.label.trim()) && passage.label.trim().length <= 1200
    ? passage.label.trim() : '';
  const prompt = question.trim() || selectedQuestion || (projectId ? '结合项目现状，和我讨论这段话的可行方案。' : '');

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
      element.style.visibility = 'hidden';
      // A multi-paragraph selection can extend past the viewport, especially with inline answers.
      const anchor = rects.filter(rect => rect.bottom > top && rect.top < bottom && rect.right >= left && rect.left <= right).at(-1);
      if (!anchor || right <= left) return;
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
    onAsk(prompt, readPublic, {
      ...materials,
      ...(withContext && { surrounding }),
      ...(projectId && { discussionProjectId: projectId }),
    });
  }
  return <div className={previewComposer ? 'qr-drawer-compose' : 'qd-passage-popover'+(open ? ' is-open':'')} ref={panel} data-note-prompt data-review-prompt={review || undefined}>
    {!open ? <div className="qd-passage-actions" role="group" aria-label="选段操作"><button type="button" className="qd-passage-trigger" aria-label="就这段提问" title="就这段提问" aria-haspopup="dialog"
      onMouseDown={event=>event.preventDefault()} onClick={()=>onPreviewOpen ? onPreviewOpen() : setOpen(true)}><Icon name={review ? "message" : "ask-ai"} size={16}/>{review && <span>提问</span>}</button>
      <button type="button" className="qd-passage-trigger" title="发给帮你管" aria-label="发送选段到帮你管" disabled={busy} onMouseDown={event => event.preventDefault()} onClick={async () => {
        setSendFailure(undefined);
        const reason = await onSend();
        if (reason) setSendFailure({ passage, reason });
      }}><Icon name="plane" size={16}/></button>
      {onCollect && projects.length>0 && <label className="qd-collect-selection" title="关联选段到项目资料">
        <Icon name="folder" size={14}/><span>关联项目</span>
        <select value="" disabled={busy} aria-label="关联选段到项目资料" onChange={async event=>{
          const target=event.currentTarget.value;
          if (!target) return;
          setSendFailure(undefined);
          const reason=await onCollect(target);
          if (reason) setSendFailure({passage,reason});
        }}><option value="" disabled>选择项目</option>
          {projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
      </label>}
      {todoAction && <button type="button" className="qd-passage-trigger qr-selection-todo"
        aria-label={(todoAction.exists ? '取消待办 · 第 ' : 'to do · 设为待办 · 第 ') + todoAction.line + ' 行'}
        title={(todoAction.exists ? '取消待办并保留原文 · ' : '将此行加入日程 · ') + todoAction.text}
        aria-pressed={todoAction.exists} disabled={busy} onMouseDown={event => event.preventDefault()}
        onClick={() => { todoAction.toggle(); cancel(); }}><Icon name={todoAction.exists ? 'check' : 'check-square'} size={14}/><span>to do</span></button>}
      {sendFailure?.passage === passage && <small className="qd-selection-send-error" role="alert">{sendFailure.reason}</small>}
      </div>
    : <form role={previewComposer ? undefined : "dialog"} aria-label="就这段提问" className="qd-passage-form" onSubmit={submit}>
      {!previewComposer && <div className="qd-passage-context"><span title={passage.label}>{passage.label}</span>
        <button type="button" aria-label="取消" title="取消" disabled={busy} onClick={cancel}><Icon name="close" size={15}/></button></div>}
      <div className="qd-passage-question"><input ref={input} aria-label="补充问题" maxLength={1200} value={question} placeholder={projectId ? "直接研讨选段，或补充问题" : selectedQuestion ? "直接发送选中的问题，或补充说明" : "想问这段什么？"}
        disabled={busy} onChange={event=>setQuestion(event.target.value)} onKeyDown={event=>{ if(event.key==='Enter' && event.nativeEvent.isComposing) event.preventDefault(); }}/>
        <button type="submit" aria-label={review ? "发送问题" : "问 AI 并追加"} title={review ? "发送问题" : "问 AI 并追加"} disabled={!prompt || busy || tooLong || unavailableProject}>{review ? <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 16V4m-5 5 5-5 5 5"/></svg> : <Icon name="send" size={15}/>}</button></div>
      {(projects.length > 0 || unavailableProject) && <label className="qd-discussion-project">
        <Icon name="folder" size={14}/><span>项目背景</span>
        <select aria-label="项目背景" value={projectId} disabled={busy} onChange={event => setProjectChoice(event.target.value)}>
          <option value="">不附带项目</option>
          {unavailableProject && <option value={projectId} disabled>项目已不可用</option>}
          {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
      </label>}
      {unavailableProject && <small role="alert">请重新选择项目背景。</small>}
      <NoteQuestionMaterials surrounding={surrounding} quote={passage.label} newQuestion onChange={setMaterials}
        withContext={withContext} onContextChange={setContextChoice}/>
      {hasPublicLinks && <label className="qd-passage-sources"><input type="checkbox" checked={readPublic} disabled={busy} onChange={event=>setReadPublic(event.target.checked)}/>读取笔记里的公开网页并交给 AI 分析</label>}
      {(busy || tooLong || error) && <small role="status">{busy?'正在回答…':tooLong?'请将选段缩短到 6000 字以内。':error}</small>}
    </form>}
  </div>;
}


export function NoteFollowUp({answer,projects,onDismiss,onAsk,previewComposer}:{previewComposer?:boolean;answer:NoteExpansion;projects:DiscussionProject[];onDismiss:()=>void;onAsk:(question:string,materials:QuestionMaterials)=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const [question,setQuestion]=useState('');
  const [materials,setMaterials]=useState<QuestionMaterials>({});
  useEffect(()=>{if(previewComposer)return; const dialog=ref.current; dialog?.showModal();return ()=>dialog?.close()},[]);
  const projectId = answer.discussionProjectId;
  const projectName = projects.find(project => project.id === projectId)?.name ?? answer.discussionProjectName;
  const form = <form onSubmit={e=>{e.preventDefault();if(question.trim())onAsk(question.trim(),{...materials,...(projectId && {discussionProjectId:projectId})})}}>
      {!previewComposer && <><strong>追问这个回答</strong><small>{answer.question}</small></>}
      {projectId && <p className="qd-discussion-project">
        <Icon name="folder" size={14}/><span>项目背景</span><strong>{projectName || '原项目'}</strong>
      </p>}
      <textarea autoFocus rows={2} aria-label="追问" placeholder="还想问什么？" value={question} maxLength={1200} onChange={e=>setQuestion(e.target.value)}/>
      <NoteQuestionMaterials onChange={setMaterials}/>
      <footer>{!previewComposer && <button type="button" onClick={onDismiss}>取消</button>}<button aria-label="发送追问" disabled={!question.trim()}>{previewComposer ? <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 16V4m-5 5 5-5 5 5"/></svg> : "发送追问"}</button></footer>
    </form>;
  return previewComposer ? <div className="qr-drawer-compose qr-drawer-followup">{form}</div> : <dialog ref={ref} className="qd-handoff-dialog qd-followup" aria-label="追问这个回答" onCancel={onDismiss}>{form}</dialog>;
}
