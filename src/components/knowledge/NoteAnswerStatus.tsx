import { useEffect, useState, useSyncExternalStore } from 'react';
import { NoteResponse, type NoteResponsePhase } from '../../../ui/workbench/AnswerStream';
import { streamingMarkdownPreview } from '../../../ui/workbench/projectReplyPacing';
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

export function SavedAnswerStatus({ durationMs }: { durationMs?: number }) {
  const measured = typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0;
  const elapsed = measured ? (durationMs < 1000 ? '用时不到 1 秒' : '用时 ' + Math.floor(durationMs / 1000) + ' 秒') : undefined;
  return <NoteResponse phase="done" elapsed={elapsed}/>;
}

const motionQuery = '(prefers-reduced-motion: reduce)';
function reduceMotion() {
  return document.documentElement.dataset.motion === 'reduced' || window.matchMedia(motionQuery).matches;
}
function subscribeMotion(refresh: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener('change', refresh);
  const changes = new MutationObserver(refresh);
  changes.observe(document.documentElement, {attributes: true, attributeFilter: ['data-motion']});
  return () => { media.removeEventListener('change', refresh); changes.disconnect(); };
}

function LiveAnswerBody({ text, imageUrls, noteId, files }: {
  text: string; imageUrls: ReadonlyMap<string,string>; noteId: string; files: OutputAttachment[];
}) {
  const reduced = useSyncExternalStore(subscribeMotion, reduceMotion, () => true);
  // Publish only received, complete paragraphs in reduced-motion mode. The final answer flushes the tail.
  let visible = text;
  if (reduced) {
    let boundary = 0;
    for (const separator of text.matchAll(/\r?\n[\t ]*\r?\n/gu)) boundary = separator.index;
    visible = text.slice(0, boundary);
  }
  return visible.trim() ? <NoteAnswerBody text={streamingMarkdownPreview(visible)} imageUrls={imageUrls} noteId={noteId} files={files} full/> : null;
}

function QuestionInputs({ session }: { session: DraftSession }) {
  const request = activeNoteQuestion(session);
  if (!request) return null;
  const hosts = [...new Set(noteLinks(request.question).map(link => new URL(link).hostname))];
  return <>
    <p>所选段落 · {noteDisplayTitle(session.view.title, session.view.body)}</p>
    {hosts.length > 0 && <p>提问附带链接 · {hosts.join('、')}</p>}
  </>;
}

export function NoteAnswerStatus({ session, imageUrls, noteId, files }: {
  session: DraftSession; imageUrls: ReadonlyMap<string,string>; noteId: string; files: OutputAttachment[];
}) {
  const state = useSyncExternalStore(session.observe, () => noteQuestionState(session));
  if (!state || state.status === 'answered') return null;
  if (state.status === 'failed') return <div role="alert">{state.message} <button type="button" className="qd-link" onClick={state.retry}>{state.answer ? '重试保存' : '重试提问'}</button></div>;
  if (state.status === 'saving') return <NoteResponse phase="saving"/>;

  let phase: NoteResponsePhase = 'waiting';
  if (state.stage === 'reconnecting') phase = 'reconnecting';
  else if (state.text) phase = 'streaming';
  else if (state.stage === 'responding') phase = 'thinking';

  return <NoteResponse phase={phase} elapsed={<AnswerElapsed since={state.since}/>}
    hint={phase === 'waiting' && state.stage === 'accepted' ? '问题已发送。' : undefined}
    context={phase === 'thinking' ? <QuestionInputs session={session}/> : undefined}>
    {state.text && <LiveAnswerBody text={state.text} imageUrls={imageUrls} noteId={noteId} files={files}/>}
  </NoteResponse>;
}
