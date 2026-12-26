import type {Session} from './types';

/** A replied turn is available for human acknowledgement independently of artifact acceptance. */
export function relayReplyRound(session: Session) {
  const rt = session.runtime;
  if (!rt?.relay || rt.purpose !== 'execution' || session.linkedAsHistory || !rt.runId ||
      !rt.finalReplyId || rt.request || Object.keys(rt.requests ?? {}).length ||
      rt.controlPending || rt.disconnected || session.failure || session.dispatchPhase !== 'acknowledged') return;
  const settled = session.status === 'waiting_reply' || session.status === 'archived' ||
    (session.status === 'paused' && rt.reviewWaitInterrupted && rt.stoppedConfirmed);
  const reply = session.rounds.at(-1);
  if (settled && reply?.id === rt.finalReplyId && reply.reply.trim()) return reply;
}

export function preservePublicRelayReply(session:Session) {
  const reply=relayReplyRound(session);
  const runtime=session.runtime;
  if(!reply || !runtime)return;
  const history=runtime.publicReplyIds ??= [];
  if(!history.includes(reply.id))history.push(reply.id);
}
