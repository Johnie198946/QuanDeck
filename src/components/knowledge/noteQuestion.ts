import { ideaInputContext } from '../../data/noteIdeaFlow';
import questionLimits from '../../../desktop/app/question-limits.json';
import { setAgendaQuestion } from '../../data/agendaQuestions';
import { findIdeaPassage, readableBlocks } from '../../../ui/workbench/NoteBlocks';
import { capturePreviewAnchor } from '../../../ui/workbench/answerAnchor';
import { methodBoards } from '../../data/methodBoards';
import { locateSelection, type NoteExpansion, type NoteSelection, type QuestionMaterials } from '../../data/knowledgeNotes';
import { removeDeletedReferences } from '../../data/deleteKnowledgeNote';
import { mutateKnowledge } from '../../data/knowledgeStore';
import { desktopHost } from '../../integration/desktop';
import { flushDraft, type DraftSession } from './noteDraft';

type QuestionState =
  | { status: 'waiting'; since: number; stage?: 'accepted' | 'responding' | 'reconnecting'; text?: string }
  | { status: 'saving'; answer: NoteExpansion }
  | { status: 'failed'; message: string; answer?: NoteExpansion; retry: () => void }
  | { status: 'answered'; answerId: string; sourceIdeaId?:string; notice?: string };

// A note can be closed and reopened while its Agent is answering.
const active = new WeakMap<DraftSession, {id:string; answerId:string; selection:NoteSelection; quote:string; question:string; ideaId?:string; parentAnswerId?:string; externalCollect?:boolean}>();
export const activeNoteQuestion = (session:DraftSession) => active.get(session);
const questions = new WeakMap<DraftSession, QuestionState>();
export const noteQuestionState = (session: DraftSession) => questions.get(session);
export function noteQuestionBusy(session: DraftSession) {
  const state = questions.get(session);
  return state?.status === 'waiting' || state?.status === 'saving' || (state?.status === 'failed' && !!state.answer);
}
export function pendingNoteAnswer(session: DraftSession) {
  const state = questions.get(session);
  return state?.status === 'saving' || state?.status === 'failed' ? state.answer : undefined;
}
function publish(session: DraftSession, state: QuestionState) {
  if(session.discarded) return;
  questions.set(session, state);
  session.listeners.forEach(listener => listener());
}

export function askNoteQuestion(session: DraftSession, selection: NoteSelection, quote: string, question: string, materials:QuestionMaterials = {}, parent?:NoteExpansion, ideaContext?:{blockId:string},onSaved?:()=>void,notePurpose?:'external-collect', ideaInputs?: NoteExpansion['ideaInputs'], excerpt?:string) {
  if (session.discarded || noteQuestionBusy(session)) return;
  const { body, saved } = session.view;
  const parentAnswerId=parent?.id;
  if(parent?.receiptSource) {
    materials={...materials,receiptSource:parent.receiptSource};
    quote=parent.receiptSource.quote;
  }
  if (parent?.sourceIdeaId) {
    const idea=findIdeaPassage(body,parent.sourceIdeaId)?.idea || readableBlocks(parent.selection.quote);
    ideaContext={blockId:parent.sourceIdeaId};
    quote=(excerpt ?? idea).slice(0,questionLimits.quoteChars);
  }
  const discussionProjectId = parent?.discussionProjectId ?? materials.discussionProjectId;
  // Project discussions use the native project snapshot. Global lookup and note-edit actions belong to ordinary questions.
  const answerId = crypto.randomUUID();
  const askedAt = Date.now();
  const agenda = discussionProjectId ? {noteId:session.noteId, answerId, projectId:discussionProjectId, question, askedAt} : undefined;
  const usesPictures = !notePurpose && !materials.receiptSource && /!\[[^\]\n]*\]\(attachment:[\w-]+\)/u.test(selection.quote);
  const usedInputs=ideaInputs ?? parent?.ideaInputs;
  const context=ideaInputContext(usedInputs ?? []);
  // The draft can be newer than SQLite. Never pull in other notes, attachments or project files here.
  const offset = locateSelection(body, selection) ?? Math.max(0, Math.min(selection.offset, body.length));
  const noteContext = !notePurpose && {
    title: session.view.title.slice(0, 180),
    before: readableBlocks(body.slice(0, offset)).slice(-1800),
    after: readableBlocks(body.slice(offset + selection.quote.length)).slice(0, 900),
  };
  const input = {
    ...(noteContext && {noteContext}),
    noteId: session.noteId, question, ...(context && {ideaInputContext:context}), notePurpose:notePurpose ?? (ideaContext ? 'idea' as const : undefined), ...(parent && materials.htmlAnnotationContext && {htmlAnnotationContext:materials.htmlAnnotationContext}), ...(materials.agentConnectionId && {agentConnectionId:materials.agentConnectionId}), ...(discussionProjectId && { discussionProjectId }), ...(parentAnswerId && {parentAnswerId}), selection: { quote, offset: selection.offset },
    ...(saved?.body === body && { revision: saved.revision }),
  };
  async function save(answer: NoteExpansion, notice?: string) {
    if (session.discarded || questions.get(session)?.status === 'saving') return;
    publish(session, { status: 'saving', answer });
    try {
      // New notes need a local record only to store the reply. Dispatch and display happen first.
      if (answer.sourceIdeaId) await flushDraft(session,true);
      else if (!session.view.saved) await flushDraft(session);
      await mutateKnowledge(library => {
        const note = library.notes.find(item => item.id === session.noteId);
        if (!note) throw new Error('原笔记已移除');
        const deleted=new Set(library.deletedNoteIds);
        const boards=methodBoards(library);
        const currentCards=new Set(boards.flatMap(({board})=>board.nodes.map(n=>n.noteId)));
        if (answer.memoryRefs) answer.memoryRefs=answer.memoryRefs.filter(r=>r.kind!=='idea' || !r.boardId || boards.some(b=>b.id===r.boardId && b.board.nodes.some(n=>n.noteId===r.nodeId)));
        const goneCards=new Set(answer.memoryRefs?.flatMap(ref=>ref.kind==='idea' && !currentCards.has(ref.nodeId) ? [ref.nodeId] : []));
        removeDeletedReferences(answer, deleted, goneCards);
        if (!note.expansions.some(item => item.id === answer.id)) note.expansions.push(answer);
      },session.noteId);
      onSaved?.();
      active.delete(session);
      if (agenda) setAgendaQuestion(agenda,false);
      publish(session, { status: 'answered', answerId: answer.id, sourceIdeaId:answer.sourceIdeaId, notice });
    } catch (error) {
      publish(session, { status: 'failed', answer, message: error instanceof Error ? error.message : '回答暂未保存', retry: () => void save(answer, notice) });
    }
  }
  async function send() {
    if (session.discarded || noteQuestionBusy(session)) return;
    const requestId: string = crypto.randomUUID();
    active.set(session,{id:requestId,answerId,selection,quote,question,ideaId:ideaContext?.blockId,parentAnswerId,externalCollect:notePurpose === 'external-collect'});
    const since = Date.now();
    if (agenda) setAgendaQuestion(agenda,true);
    publish(session, { status: 'waiting', since });
    let unsubscribe: (() => void) | undefined;
    session.onDiscard=()=>{if (agenda) setAgendaQuestion(agenda,false);active.delete(session);questions.delete(session);unsubscribe?.();unsubscribe=undefined;};
    try {
      const host = desktopHost();
      if (!host?.expandKnowledge) throw new Error('请在桌面版连接 Agent 后提问');
      unsubscribe = host.onNoteAnswerProgress?.(progress => {
        if (progress.requestId !== requestId || progress.noteId !== session.noteId || active.get(session)?.id !== requestId) return;
        const current = questions.get(session);
        if (current?.status !== 'waiting') return;
        // Text events carry the entire public answer so far. Connection and activity events carry no body.
        const text = progress.text?.trim() ? progress.text : current.text;
        publish(session, { status: 'waiting', since, stage: progress.stage, text });
      });
      let pictureSelection;
      if (usesPictures) {
        const savedNote = await flushDraft(session,true);
        if (session.discarded) return;
        const offset = savedNote && locateSelection(savedNote.body, selection);
        if (!savedNote || offset === undefined) throw new Error('图片选区已变化，请重新选择。');
        pictureSelection = { selection: {quote:selection.quote, offset}, revision:savedNote.revision };
      }
      let collectedSelection;
      if (notePurpose) {
        const latest = await flushDraft(session,true);
        if (session.discarded) return;
        const offset = latest && locateSelection(latest.body, selection);
        if (!latest || offset === undefined) throw new Error('摘录位置已变化，请在原文中重新选择。');
        collectedSelection = {selection:{quote,offset}, revision:latest.revision};
      }
      const result = await host.expandKnowledge({...input, ...pictureSelection, ...collectedSelection, requestId});
      if(session.discarded) return;
      if (discussionProjectId && (result.discussionProjectId !== discussionProjectId || !result.discussionProjectName)) {
        throw new Error('未收到所选项目的背景，请重试提问');
      }
      const answeredAt = Date.now();
      void save({ id: answerId, generationDurationMs: Math.max(0, answeredAt - since), askedAt:new Date(askedAt).toISOString(), ...materials, ...capturePreviewAnchor(body,selection,parent), ...(result.evidenceReceipt && { evidenceReceipt: result.evidenceReceipt }), ...(result.discussionProjectId && { discussionProjectId: result.discussionProjectId, discussionProjectName: result.discussionProjectName }), ...(result.agentConnectionId && {agentConnectionId:result.agentConnectionId}), ...(parentAnswerId && {parentAnswerId}), questionRequestId:requestId, ...(usedInputs?.length && {ideaInputs:usedInputs}), ...(ideaContext && {sourceIdeaId:ideaContext.blockId}), conversationMode:result.conversationMode, at: new Date(answeredAt).toISOString(), selection, question,
        answer: result.answer, ...(result.travelCards?.length && {travelCards:result.travelCards}), sourceIds: result.sourceIds, ...(result.unreadSources?.length && {unreadSources:result.unreadSources}), ...(result.sources?.length && { sources: result.sources }) }, result.note);
    } catch (error) {
      if (agenda) setAgendaQuestion(agenda,false);
      publish(session, { status: 'failed', message: error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '') : '提问未完成', retry: () => void send() });
    } finally { unsubscribe?.(); }
  }
  void send();
}
