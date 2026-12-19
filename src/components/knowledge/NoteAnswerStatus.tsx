import {QuestionAgent} from './QuestionContext';
import {AnswerBookmark} from './AnswerBookmark';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { NoteResponse, type NoteResponsePhase } from '../../../ui/workbench/AnswerStream';
import { streamingMarkdownPreview } from '../ui/ai/streamPacing';
import { StreamingResponse } from '../ui/ai/StreamingResponse';
import { InlineAiStatus } from '../ui/ai/InlineAiStatus';
import { noteDisplayTitle, noteLinks } from '../../data/knowledgeNotes';
import type { OutputAttachment } from '../../data/types';
import { NoteAnswerBody } from './NoteAnswerBody';
import type { DraftSession } from './noteDraft';
import { activeNoteQuestion, noteQuestionState } from './noteQuestion';

export function AnswerElapsed({ since, compact = false }: { since: number; compact?: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [since]);
  const seconds = Math.floor((now - since) / 1000);
  return seconds >= 5 ? <span aria-hidden={compact || undefined}>{compact ? ' · ' : '已用 '}{seconds} 秒</span> : null;
}

export function SavedAnswerStatus({ durationMs, connection }: { durationMs?: number; connection?:string }) {
  const measured = typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0;
  const elapsed = measured ? (durationMs < 1000 ? '用时不到 1 秒' : '用时 ' + Math.floor(durationMs / 1000) + ' 秒') : undefined;
  return <NoteResponse phase="done" identity={<QuestionAgent connection={connection} historical size={22}/>} elapsed={elapsed}/>;
}

function LiveAnswerBody({ text, imageUrls, noteId, files }: {
  text: string; imageUrls: ReadonlyMap<string,string>; noteId: string; files: OutputAttachment[];
}) {
  const visible = text;
  return visible.trim() ? <NoteAnswerBody text={streamingMarkdownPreview(visible)} imageUrls={imageUrls} noteId={noteId} files={files} full/> : null;
}

function QuestionInputs({ session, answerId }: { session: DraftSession; answerId?:string }) {
  const request = activeNoteQuestion(session, answerId);
  if (!request) return null;
  const hosts = [...new Set(noteLinks(request.question).map(link => new URL(link).hostname))];
  return <>
    <p>所选段落 · {noteDisplayTitle(session.view.title, session.view.body)}</p>
    {hosts.length > 0 && <p>提问附带链接 · {hosts.join('、')}</p>}
  </>;
}

export function NoteAnswerStatus({ session, imageUrls, noteId, files, answerId }: {
  answerId?: string;
  session: DraftSession; imageUrls: ReadonlyMap<string,string>; noteId: string; files: OutputAttachment[];
}) {
  const state = useSyncExternalStore(session.observe, () => noteQuestionState(session,answerId));
  if (!state || state.status === 'answered') return null;
  const request=activeNoteQuestion(session,answerId);
  const identity=<QuestionAgent connection={request?.agentConnectionId} size={22}/>;
  if (state.status === 'failed') return <div role="alert"><InlineAiStatus state="error" label={state.message} announced/> <button type="button" className="qd-link" onClick={state.retry}>{state.answer ? '重试保存' : '重试提问'}</button></div>;
  if (state.status === 'saving') return <NoteResponse identity={identity} phase="saving"/>;

  let phase: NoteResponsePhase = 'waiting';
  if (state.stage === 'reconnecting') phase = 'reconnecting';
  else if (state.text) phase = 'streaming';
  else if (state.stage === 'responding') phase = 'thinking';

  return <NoteResponse identity={identity} phase={phase} elapsed={<AnswerElapsed since={state.since}/>}
    hint={phase === 'waiting' && state.stage === 'accepted' ? '问题已发送。' : undefined}
    context={phase === 'thinking' ? <QuestionInputs session={session} answerId={answerId}/> : undefined}>
    {state.text && request && <>
      <div data-experience-answer={request.answerId} data-experience-note={noteId} data-stream-snapshot="">
        <StreamingResponse text={state.text} active={phase==='streaming'}>
          <LiveAnswerBody text={state.text} imageUrls={imageUrls} noteId={noteId} files={files}/>
        </StreamingResponse>
      </div>
      <AnswerBookmark answerId={request.answerId} text={streamingMarkdownPreview(state.text)} live/>
    </>}
  </NoteResponse>;
}
