import type { Session } from './types';

// Require both work already done and explicitly unfinished scope. A question or
// approval request takes precedence, even if the rest of the answer reports progress.
export function reportsPartialDelivery(text: string): boolean {
  const prose = text.replace(/https?:\/\/\S+/gi, '');
  const needsAnswer = /[?？]|(?:请|需要|等待)(?:你|您|用户)(?!界面).{0,30}(?:确认|授权|提供|回复|选择|批准)|请(?:先)?(?:确认|授权|提供|回复|选择|批准)|\b(?:please (?:confirm|provide|approve)|need your|awaiting (?:approval|confirmation))\b/i;
  if (needsAnswer.test(prose)) return false;
  if (/(?:^|[。\n：:])\s*\**(?:这(?:是|次是)|本轮(?:是|为)?)?部分交付[。，：:\s*]|\bpartial delivery:/i.test(prose)) return true;
  return /(?:已(?:经)?(?:实现|完成|验证|交付|生成|做成|修复)|\b(?:implemented|verified|delivered|completed)\b)/i.test(prose) &&
    /(?:部分交付|(?:尚未|仍未|还未|还没有)(?:完成|实现|验证)|剩余工作[：:]|\b(?:partial delivery|still unfinished|not yet (?:implemented|completed))\b)/i.test(prose);
}

export function partialDeliveryRound(session?: Session) {
  const rt = session?.runtime;
  const issue = rt?.submissionIssue;
  if (!session || !rt || rt.relay || !issue || rt.purpose !== 'execution' || !rt.collaboration ||
      session.linkedAsHistory || rt.handedOffTo || !['waiting_reply', 'paused'].includes(session.status) ||
      rt.request || Object.keys(rt.requests ?? {}).length || issue.requiresStructuredResult ||
      rt.incident?.status === 'open' || !['RESULT_REQUIRED','PARTIAL_DELIVERY'].includes(issue.code)) return;
  const round = session.rounds.at(-1);
  if (round && round.id === issue.messageId && round.id === rt.finalReplyId &&
      (issue.code === 'PARTIAL_DELIVERY' || reportsPartialDelivery(round.reply))) return round;
}

// Prose about an actual blocker can still contain a usable checkpoint. Keep
// that checkpoint without making another attempt against the same blocker.
export function partialDeliveryCanContinue(text: string): boolean {
  return !/(?:阻塞|受阻|阻断|无权|没有权限|权限不足|需(?:要)?授权|等待(?:权限|批准|依赖)|无法(?:继续|访问|读取)|版本(?:不一致|不匹配)|\b(?:blocked|permission denied|cannot proceed)\b)/i.test(text);
}

export const partialContinuationPrompt = '请在本会话继续原任务，保留上轮已完成的工作和产物，依据最新项目台账完成剩余要求并验证。开发任务以项目台账当前登记的源码工作树及其实际文件为基线；创建任务隔离副本时保留该基线已有的未提交产品内容，只检出 Git HEAD 会遗漏这些改动。请核对当前版本，适配上轮补丁并验证。沿用原任务权限和范围，确实受阻时请说明原因。';
