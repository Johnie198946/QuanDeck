import {pendingReviewSubmission} from './deliveryReview';
import {taskKey} from './collaboration';
import { pendingSessionStatus } from './derive';
import { reviewDependencyState } from './reviewDependency';
import type { Session, Snapshot } from './types';

/** A peer result is a machine dependency. User attention begins only if automatic recovery fails. */
export function reviewWaitPresentation(snapshot: Snapshot, session?: Session) {
  if (!session || session.runtime?.relay || pendingSessionStatus(session)) return;
  if (session.status==='paused' && session.taskId && pendingReviewSubmission(snapshot,taskKey(session.taskId,session.runtime?.workItemId))) return;
  const dependency = reviewDependencyState(snapshot, session);
  if (!dependency) return;
  const dispatch = session.runtime?.reviewDispatch;
  if (dispatch?.state === 'failed' && dependency.input?.inputId === dispatch.inputId)
    return { label:'自动复核遇到问题', detail:dispatch.message || dependency.reason, needsHelp:true };
  if (dependency.status === 'unavailable')
    return { label:'关联成果不可用', detail:dependency.reason, needsHelp:true };
  return {
    label: dependency.status === 'waiting' ? '等待关联成果' : '准备复核',
    detail: dependency.reason,
    needsHelp:false,
  };
}
