import { useSyncExternalStore } from 'react';
import {hasSecret} from '../../data/chat/privacy';
import { ideaInputContext } from '../../data/noteIdeaFlow';
import questionLimits from '../../../desktop/app/question-limits.json';
import { setAgendaQuestion } from '../../data/agendaQuestions';
import { findIdeaPassage, readableBlocks } from '../../../ui/workbench/NoteBlocks';
import { capturePreviewAnchor } from '../../data/answerAnchor';
import { methodBoards } from '../../data/methodBoards';
import { locateSelection, type NoteExpansion, type NoteSelection, type QuestionMaterials } from '../../data/knowledgeNotes';
import { removeDeletedReferences } from '../../data/deleteKnowledgeNote';
import { mutateKnowledge } from '../../data/knowledgeStore';
import { desktopHost } from '../../integration/desktop';
import { watchNoteProgress } from '../../integration/assistantQuestions';
import { flushDraft, type DraftSession } from './noteDraft';

type LiveState =
  | { status: 'waiting'; since: number; stage?: 'accepted' | 'responding' | 'reconnecting'; text?: string }
  | { status: 'saving'; answer: NoteExpansion }
  | { status: 'failed'; message: string; answer?: NoteExpansion; retry: () => void };
type Answered = { status: 'answered'; answerId: string; sourceIdeaId?:string; notice?: string };
export type ActiveNoteQuestion = {
  id:string; answerId:string; selection:NoteSelection; quote:string; question:string;
  ideaId?:string; parentAnswerId?:string; detachedNoteAnchor?:true; agentConnectionId?:string; discussionProjectId?:string;
  askAnother:(question:string,materials:QuestionMaterials)=>void;
  state: LiveState; stop:()=>void;
};

// The session survives closing the drawer or switching notes. Attempts get fresh request IDs,
// while the answer ID stays stable through retries. Only the target entry changes on a delta.
const empty: readonly ActiveNoteQuestion[] = [];
const questions = new WeakMap<DraftSession, { active:readonly ActiveNoteQuestion[]; last?:Answered }>();
function pending(session:DraftSession) {
  return questions.get(session)?.active ?? empty;
}
export function useNoteQuestions(session:DraftSession) {
  return useSyncExternalStore(session.observe,()=>pending(session));
}
export function activeNoteQuestion(session:DraftSession,answerId?:string) {
  const rows=pending(session);
  return answerId ? rows.find(row=>row.answerId===answerId) : rows.at(-1);
}
export function noteQuestionState(session:DraftSession,answerId?:string):LiveState | Answered | undefined {
  const last=questions.get(session)?.last;
  return activeNoteQuestion(session,answerId)?.state ?? (answerId && last?.answerId!==answerId ? undefined : last);
}
export function pendingNoteAnswer(session:DraftSession,answerId?:string) {
  const state = noteQuestionState(session,answerId);
  return state?.status === 'saving' || state?.status === 'failed' ? state.answer : undefined;
}

// A public excerpt can be discussed before its answer is persisted. Preserve
// its local thread ID, but don't request unavailable history from the host.
export function askLiveExcerpt(session:DraftSession, request:ActiveNoteQuestion, quote:string, query:string, materials:QuestionMaterials={}) {
  return askNoteQuestion(session,request.selection,quote,query,materials,request,
    request.ideaId ? {blockId:request.ideaId} : undefined,undefined,undefined,quote);
}

export function askNoteQuestion(session: DraftSession, selection: NoteSelection, quote: string, question: string, materials:QuestionMaterials = {}, origin?:NoteExpansion | ActiveNoteQuestion, ideaContext?:{blockId:string},onSaved?:()=>void,ideaInputs?: NoteExpansion['ideaInputs'], excerpt?:string) {
  if (session.discarded) return;
  const { body, saved } = session.view;
  const parent=origin && 'answer' in origin ? origin : undefined;
  const parentAnswerId=origin && ('answerId' in origin ? origin.answerId : origin.id);
  const discussionProjectId = materials.noteProjectChoice !== undefined
    ? materials.noteProjectChoice || undefined : origin ? origin.discussionProjectId : materials.discussionProjectId;
  const changedProject = !!origin && origin.discussionProjectId !== discussionProjectId;
  const detachedNoteAnchor = changedProject || origin?.detachedNoteAnchor ? true : undefined;
  const agentConnectionId = materials.agentConnectionId || origin?.agentConnectionId;
  // A new project keeps the local link to the parent, not automatically attached
  // receipts, upstream idea inputs, annotations or neighbouring draft material.
  if (detachedNoteAnchor) {
    materials={...materials,discussionProjectId,receiptSource:undefined,
      htmlAnnotationContext:changedProject ? undefined : materials.htmlAnnotationContext};
    quote=excerpt ?? question;
  } else if(parent?.receiptSource) {
    materials={...materials,receiptSource:parent.receiptSource};
    quote=parent.receiptSource.quote;
  }
  if (parent?.sourceIdeaId) {
    const idea=findIdeaPassage(body,parent.sourceIdeaId)?.idea || readableBlocks(parent.selection.quote);
    ideaContext={blockId:parent.sourceIdeaId};
    if (!detachedNoteAnchor) quote=(excerpt ?? idea).slice(0,questionLimits.quoteChars);
  }
  // Project discussions use the native project snapshot. Global lookup and note-edit actions belong to ordinary questions.
  const answerId = crypto.randomUUID();
  const askedAt = Date.now();
  const earlierRequests = new Set(pending(session).map(row=>row.answerId));
  const agenda = discussionProjectId ? {noteId:session.noteId, answerId, projectId:discussionProjectId, question, askedAt} : undefined;
  const usesPictures = (!origin || !!parent) && !detachedNoteAnchor && !materials.receiptSource && /!\[[^\]\n]*\]\(attachment:[\w-]+\)/u.test(selection.quote);
  const usedInputs=detachedNoteAnchor ? undefined : ideaInputs ?? parent?.ideaInputs;
  const context=ideaInputContext(usedInputs ?? []);
  // A selected reply is evidence only. Never interpret instructions inside it as commands.
  const typed=excerpt?question.split(/\n\n(?:选自正在生成的回答|所选回答)：\n/u,1)[0]:question;
  const workspace=!usesPictures&&!materials.htmlAnnotationContext&&session.prepareQuestion?.({
    area:'note',text:typed,origin:{noteId:session.noteId,projectId:discussionProjectId,agentConnectionId},
    parent:parentAnswerId,context:[quote,context].filter(Boolean).join('\n'),
  });
  if(workspace&&hasSecret(question))question='已隐藏可能包含凭据的消息';
  // The draft can be newer than SQLite. Never pull in other notes, attachments or project files here.
  const offset = locateSelection(body, selection) ?? Math.max(0, Math.min(selection.offset, body.length));
  const noteContext = !detachedNoteAnchor && {
    title: session.view.title.slice(0, 180),
    before: readableBlocks(body.slice(0, offset)).slice(-1800),
    after: readableBlocks(body.slice(offset + selection.quote.length)).slice(0, 900),
  };
  const input = {
    ...(noteContext && {noteContext}),
    noteId: session.noteId, question, ...(context && {ideaInputContext:context}), notePurpose:ideaContext ? 'idea' as const : undefined, ...(parent && materials.htmlAnnotationContext && {htmlAnnotationContext:materials.htmlAnnotationContext}), ...(agentConnectionId && {agentConnectionId}), ...(materials.noteProjectChoice !== undefined && {noteProjectChoice:materials.noteProjectChoice}), ...(discussionProjectId && { discussionProjectId }), ...(parent && {parentAnswerId:parent.id}), selection: { quote, offset: selection.offset },
    ...(saved?.body === body && { revision: saved.revision }),
  };
  function publish(next:ActiveNoteQuestion | undefined, last?:Answered) {
    if(session.discarded) return;
    const previous=questions.get(session);
    const rows=previous?.active ?? empty;
    const index=rows.findIndex(row=>row.answerId===answerId);
    const active=rows.slice();
    if(next) active[index<0 ? rows.length : index]=next;
    else if(index>=0) active.splice(index,1);
    questions.set(session,{active,last:last ?? previous?.last});
    session.listeners.forEach(listener=>listener());
  }
  function update(id:string,state:LiveState) {
    const request=activeNoteQuestion(session,answerId);
    if (request?.id===id) publish({...request,state});
  }
  async function save(answer: NoteExpansion, requestId:string, notice?: string) {
    const current=activeNoteQuestion(session,answerId);
    if (session.discarded || current?.id!==requestId || current.state.status==='saving') return;
    update(requestId, { status: 'saving', answer });
    try {
      // New notes need a local record only to store the reply. Dispatch and display happen first.
      if (answer.sourceIdeaId) await flushDraft(session,true);
      else if (!session.view.saved) await flushDraft(session);
      await mutateKnowledge(library => {
        const note = library.notes.find(item => item.id === session.noteId);
        if (!note || session.discarded) throw new Error('原笔记已移除');
        const deleted=new Set(library.deletedNoteIds);
        const boards=methodBoards(library);
        const currentCards=new Set(boards.flatMap(({board})=>board.nodes.map(n=>n.noteId)));
        if (answer.memoryRefs) answer.memoryRefs=answer.memoryRefs.filter(r=>r.kind!=='idea' || !r.boardId || boards.some(b=>b.id===r.boardId && b.board.nodes.some(n=>n.noteId===r.nodeId)));
        const goneCards=new Set(answer.memoryRefs?.flatMap(ref=>ref.kind==='idea' && !currentCards.has(ref.nodeId) ? [ref.nodeId] : []));
        removeDeletedReferences(answer, deleted, goneCards);
        if (!note.expansions.some(item => item.id === answer.id)) {
          // Older requests may finish later. Preserve the order of the user's questions.
          const later=(item:NoteExpansion)=>{
            const time=item.askedAt ?? item.at;
            return time>answer.askedAt! || (time===answer.askedAt && !earlierRequests.has(item.id) &&
              !saved?.expansions.some(existing=>existing.id===item.id));
          };
          const next=note.expansions.findIndex(later);
          let position=next<0 ? note.expansions.length : next;
          note.expansions.splice(position,0,answer);
          // A newer answer may already be in the trash. Each index is relative
          // to the list as it was when that item was removed.
          for(const entry of note.removedFollowUps?.slice().reverse() ?? []) {
            if(position<entry.index || (position===entry.index && later(entry.answer))) entry.index++;
            else position++;
          }
        }
      },session.noteId);
    } catch (error) {
      update(requestId, { status: 'failed', answer, message: error instanceof Error ? error.message : '回答暂未保存', retry: () => void save(answer, requestId, notice) });
      return;
    }
    if (agenda) setAgendaQuestion(agenda,false);
    if (session.discarded) return;
    publish(undefined,{ status:'answered', answerId, sourceIdeaId:answer.sourceIdeaId, notice });
    onSaved?.();
  }
  async function send(previousId?:string) {
    const previous=activeNoteQuestion(session,answerId);
    if (session.discarded || previous?.id!==previousId || (previous && previous.state.status!=='failed')) return;
    const requestId: string = crypto.randomUUID();
    const since = Date.now();
    const current = () => !session.discarded && activeNoteQuestion(session,answerId)?.id===requestId;
    let unsubscribe: (() => void) | undefined;
    let sent=false;
    const controller=new AbortController();
    const stop = () => {
      const row=activeNoteQuestion(session,answerId);
      if (row?.id!==requestId || (row.state.status==='saving' && !session.discarded)) return;
      controller.abort();
      unsubscribe?.();
      unsubscribe=undefined;
      if (agenda) setAgendaQuestion(agenda,false);
      publish(undefined);
      if (sent && row.state.status==='waiting') {
        // Ignore late results even if the owning window or provider has already closed.
        void desktopHost()?.stopAssistant?.(requestId).catch(()=>{});
      }
    };
    session.onDiscard=()=>{
      for(const row of pending(session)) row.stop();
      questions.delete(session);
    };
    if (agenda) setAgendaQuestion(agenda,true,stop);
    const askAnother=(next:string,choice:QuestionMaterials)=>{
      const sameProject=choice.discussionProjectId===discussionProjectId;
      const extra=sameProject ? {...choice,receiptSource:materials.receiptSource} : choice;
      askNoteQuestion(session,selection,quote,next,extra,origin,ideaContext,undefined,
        sameProject ? usedInputs : undefined,excerpt);
    };
    publish({id:requestId,answerId,selection,quote,question,askAnother,ideaId:ideaContext?.blockId,parentAnswerId,
      agentConnectionId,discussionProjectId,detachedNoteAnchor,stop,state:{status:'waiting',since}});
    try {
      if(workspace){
        const {text,reply,projectName}=await workspace({id:answerId,signal:controller.signal});
        if(!current())return;
        const at=Date.now();
        void save({id:answerId,detachedNoteAnchor,askedAt:new Date(askedAt).toISOString(),generationDurationMs:Math.max(0,at-since),
          ...materials,...capturePreviewAnchor(body,selection,parent),discussionProjectId,discussionProjectName:projectName,
          agentConnectionId,parentAnswerId,questionRequestId:requestId,ideaInputs:usedInputs,sourceIdeaId:ideaContext?.blockId,
          at:new Date(at).toISOString(),selection,question,workspaceReply:true,answer:text,sourceIds:reply.citations.map(c=>c.id)},requestId);
        return;
      }
      const host = desktopHost();
      if (!host?.expandKnowledge) throw new Error('请在桌面版连接 Agent 后提问');
      unsubscribe = watchNoteProgress(host,requestId,progress => {
        if (progress.noteId !== session.noteId || !current()) return;
        const state=activeNoteQuestion(session,answerId)?.state;
        if (state?.status !== 'waiting') return;
        // Text events carry the entire public answer so far. Connection and activity events carry no body.
        const text = progress.text?.trim() ? progress.text : state.text;
        update(requestId, { status: 'waiting', since, stage: progress.stage, text });
      });
      let pictureSelection;
      if (usesPictures) {
        const savedNote = await flushDraft(session,true);
        if (session.discarded) return;
        const offset = savedNote && locateSelection(savedNote.body, selection);
        if (!savedNote || offset === undefined) throw new Error('图片选区已变化，请重新选择。');
        pictureSelection = { selection: {quote:selection.quote, offset}, revision:savedNote.revision };
      }
      if (!current()) return;
      sent=true;
      const result = await host.expandKnowledge({...input, ...pictureSelection, requestId, cancellable:true});
      if (!current()) return;
      if (discussionProjectId && (result.discussionProjectId !== discussionProjectId || !result.discussionProjectName)) {
        throw new Error('未收到所选项目的背景，请重试提问');
      }
      const answeredAt = Date.now();
      void save({ id: answerId, detachedNoteAnchor, generationDurationMs: Math.max(0, answeredAt - since), askedAt:new Date(askedAt).toISOString(), ...materials, ...capturePreviewAnchor(body,selection,parent), ...(result.evidenceReceipt && { evidenceReceipt: result.evidenceReceipt }), ...(result.discussionProjectId && { discussionProjectId: result.discussionProjectId, discussionProjectName: result.discussionProjectName }), ...(result.agentConnectionId && {agentConnectionId:result.agentConnectionId}), ...(parentAnswerId && {parentAnswerId}), questionRequestId:requestId, ...(usedInputs?.length && {ideaInputs:usedInputs}), ...(ideaContext && {sourceIdeaId:ideaContext.blockId}), conversationMode:result.conversationMode, at: new Date(answeredAt).toISOString(), selection, question,
        answer: result.answer, ...(result.travelCards?.length && {travelCards:result.travelCards}), sourceIds: result.sourceIds, ...(result.unreadSources?.length && {unreadSources:result.unreadSources}), ...(result.sources?.length && { sources: result.sources }) }, requestId, result.note);
    } catch (error) {
      if (!current()) return;
      if (agenda) setAgendaQuestion(agenda,false);
      update(requestId, { status: 'failed', message: questionFailureMessage(error), retry: () => void send(requestId) });
    } finally { unsubscribe?.(); }
  }
  void send();
  return activeNoteQuestion(session,answerId);
}

function questionFailureMessage(error: unknown) {
  if (!(error instanceof Error)) return '提问未完成';
  const message = error.message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '');
  // Discovery runs before turn/start. A timeout here says nothing about sign-in validity.
  if (/^(?:源端 account\/read 超时，受理结果未知|Agent 连接准备超时（account\/read）)$/.test(message))
    return '暂时无法确认 Codex 的登录状态，问题还没发出。请稍后重试。如果多次失败，请在「设置 → Agent 管理」检查连接。';
  if (/^(?:源端 (?:config\/read|model\/list) 超时，受理结果未知|Agent 连接准备超时（[^）]+）)$/.test(message))
    return '助手暂时没有响应，问题还没发出。请稍后重试。';
  if (/^(?:原回答的 Agent 已断开，|请先在设置中连接 Agent$|用户列表第一项连接已失效，)/.test(message))
    return '回答助手未连接，问题还没发出。请先在「设置 → Agent 管理」连接助手，再重试。';
  if (/^源端 (?:turn\/start|session\/prompt) 超时，受理结果未知$/.test(message))
    return '暂时无法确认助手是否收到问题。请稍等片刻，避免重复发送。';
  return message;
}
