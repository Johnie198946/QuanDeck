import {excerptMarkdown} from './excerptMarkdown';
import { useCallback, useEffect } from 'react';
import { usePassageToolbar } from './usePassageToolbar';
import type { NoteExpansion, NoteSelection } from '../../data/knowledgeNotes';
import { locateSelection, makeSelection } from '../../data/knowledgeNotes';
import {NoteSelectionPrompt} from './NoteSelectionPrompt';
import type {QuestionMaterials} from '../../data/knowledgeNotes';

const answerRegion = '[data-experience-answer][data-experience-note]';
export type IdeaExcerpt = {markdown?:string; whole?:boolean; answerId?:string; ideaId?:string; live?:boolean; selection:NoteSelection};
type Picked = IdeaExcerpt & {range:Range};
function pick(noteId: string, answers: readonly NoteExpansion[]): Picked | undefined {
  const pickField=():Picked|undefined=>{
    const field=document.activeElement;
    if(field instanceof HTMLTextAreaElement && field.dataset.ideaSelect && field.closest('.qd-note-edit')?.getAttribute('data-idea-note')===noteId) {
      const start=field.selectionStart,end=field.selectionEnd;
      if(start===end || !field.value.slice(start,end).trim())return;
      const range=document.createRange();
      range.selectNode(field);
      return {ideaId:field.dataset.ideaSelect,selection:makeSelection(field.value,start,end),range};
    }
  };
  const selected = window.getSelection();
  if (!selected || selected.rangeCount !== 1 || selected.isCollapsed) return pickField();
  const range = selected.getRangeAt(0);
  const root = (range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer as Element : range.startContainer.parentElement)?.closest<HTMLElement>(answerRegion);
  if (!root || root.dataset.experienceNote !== noteId || !root.contains(range.endContainer)) return pickField();
  const answerId = root.dataset.experienceAnswer;
  const live=root.hasAttribute('data-stream-snapshot');
  if (!answerId || (!live && !answers.some(a => a.id === answerId))) return;
  if (Array.from(root.querySelectorAll('button,input,textarea,summary')).some(el => range.intersectsNode(el))) return;
  const prefix = range.cloneRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(range.startContainer, range.startOffset);
  const text = root.textContent ?? '';
  const quote = range.toString();
  if (!quote.trim()) return;
  const offset = prefix.toString().length;
  if (text.slice(offset, offset + quote.length) !== quote) return;
  const rect = Array.from(range.getClientRects()).find(r => r.width && r.height && r.bottom > 0 && r.top < innerHeight);
  if (!rect) return;
  return {answerId,live,selection:makeSelection(text,offset,offset+quote.length),range:range.cloneRange()};
}

/** Reconnect the passage to the rendered answer, whose Markdown may differ from its visible text. */
function showSource(root: HTMLElement, selection: NoteSelection) {
  const start = locateSelection(root.textContent ?? '', selection);
  if (start === undefined) return;
  const end = start + selection.quote.length;
  const nodes = document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0, began = false;
  while (nodes.nextNode()) {
    const node = nodes.currentNode as Text;
    if (!began && offset+node.length > start) {range.setStart(node,start-offset); began = true;}
    if (began && offset+node.length >= end) {
      range.setEnd(node,end-offset);
      node.parentElement?.scrollIntoView({block:'nearest'});
      if (typeof Highlight === 'function') {
        CSS.highlights.set('qd-experience-source',new Highlight(range));
        return true;
      }
      return;
    }
    offset += node.length;
  }
}

export function AnswerExperienceSelection({noteId, answers, onSave, target, projects, requests, busy, onAsk, onSend, onCollect}: {
  requests:readonly {answerId:string;agentConnectionId?:string;discussionProjectId?:string}[];
  noteId:string; answers:readonly NoteExpansion[]; onSave:(source:IdeaExcerpt)=>void;
  target?:{answerId:string;selection:NoteSelection};
  projects:{id:string;name:string}[];busy:boolean;
  onAsk:(source:IdeaExcerpt,question:string,materials:QuestionMaterials)=>void;
  onSend:(source:IdeaExcerpt)=>Promise<string|undefined>;
  onCollect:(source:IdeaExcerpt)=>void;
}) {
  const read=useCallback(()=>pick(noteId,answers),[noteId,answers]);
  const {picked,setPicked,toolbar}=usePassageToolbar(read,target=>
    target.closest<HTMLElement>(answerRegion)?.dataset.experienceNote===noteId ||
    (target.matches('textarea[data-idea-select]') && target.closest('.qd-note-edit')?.getAttribute('data-idea-note')===noteId)
  );
  useEffect(() => {
    if (!target) return;
    // The existing answer dialog opens after the editor mounts.
    const frame = requestAnimationFrame(() => {
      for (const root of Array.from(document.querySelectorAll<HTMLElement>(answerRegion)).reverse()) {
        if (root.dataset.experienceNote === noteId && root.dataset.experienceAnswer === target.answerId && root.checkVisibility()) {
          if (showSource(root,target.selection)) break;
        }
      }
    });
    return () => {cancelAnimationFrame(frame); if (typeof Highlight === 'function') CSS.highlights.delete('qd-experience-source');};
  }, [target, noteId]);
  if (!picked) return null;
  const dismiss=()=>setPicked(undefined);
  const parent=answers.find(a=>a.id===picked.answerId) ?? requests.find(r=>r.answerId===picked.answerId);
  return <NoteSelectionPrompt noteId={noteId} key={JSON.stringify([picked.answerId,picked.ideaId,picked.selection.offset,picked.selection.quote])}
    toolbarRef={toolbar} passage={{...picked,label:picked.selection.quote}} busy={busy} error="" projects={projects}
    defaultProjectId={parent?.discussionProjectId} defaultAgent={parent?.agentConnectionId} collectOnly={picked.live}
    onDismiss={dismiss} onSaveExperience={picked.live ? undefined : ()=>{onSave(picked);dismiss();window.getSelection()?.removeAllRanges();}}
    onAsk={(question,materials)=>{onAsk(picked,question,materials);dismiss();window.getSelection()?.removeAllRanges();}}
    onSend={async()=>{const error=await onSend(picked);if(!error)dismiss();return error;}}
    onCollect={()=>{onCollect({...picked,markdown:excerptMarkdown(picked.range)});dismiss();}}/>;
}
