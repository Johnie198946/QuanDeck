import {noteTaskKey} from '../src/data/noteTaskSource';
import {settleTask,pendingTaskSessions} from '../src/data/taskDisposition';
import {linkedTasks} from '../src/data/projections/taskLinks';
import {taskOutputMap} from '../src/data/ledgerMappings';
import {isUnreadReceipt, noteReplyStatus, projectNoteActivity, sourceReplies} from '../src/data/noteReceipts';
import {readAgentTravelReply} from '../src/data/agentTravelCards';
import { projectGuideData } from '../ui/workbench/projectSpaceGuideData';
import { homeBoardCards } from '../src/data/projections/homeBoardData';
import { planFinished } from '../src/data/timeline';
import { scheduleEntries } from '../src/data/agendaSchedule';
import { taskCloseouts } from '../src/data/taskCloseout';
import { noteQueryOutcome, currentRelayReply, relayReplyRef } from '../src/data/relayReply';
import { buildProjectBranches } from '../src/data/projections/projectBranches';
import { projectSpaceTaskActivity, taskInputReceipt } from '../src/data/projections/projectSpaceTaskActivity';
import { sendProjectSpaceTaskInput } from '../src/data/projectTaskInput';
import { sessionSubmissionIssue } from '../src/data/sessionDelivery';
import { submitAndReviewOutput } from './manual-acceptance.fixture';
import { pendingHandoffSubmission } from '../src/data/reviewEvidence';
import { canRetryDispatch, indexRecoveryRuns, rejectedDirectionDraft } from '../src/data/dispatchRecovery';
import { interruptedDispatch, taskEndIssue } from '../src/data/taskClosure';
import { analysisAdmission } from '../src/data/projections/analysisTaskExecution';
import {planTaskContinuation} from '../ui/workbench/taskChatContinuation';
import assert from 'node:assert/strict';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { createRuntimeDataSource, readAgentConclusion } from '../src/data/runtimeDataSource';
import type { RuntimeDriver, RuntimeEvent, RuntimeRunInput, RuntimeReceipt, RuntimeRunRecord, RuntimeAction, ObservedRuntimeSession } from '../src/data/runtimeContracts';
import type { RuntimeRunView } from '../src/integration/desktop';
import { projectTaskReminders, discussionPlan } from '../src/data/projectReminders';
import { currentRuntimeIncidents } from '../src/data/runtimePresentation';
import { completedResults } from '../src/data/results';
import { visibleIntervals } from '../src/data/timeline';
import { deriveProjectActivity } from '../src/data/projectActivity';
import { confirmRelayReplyCommand, estimateTokens, hashText, projectCommittedTokens, projectActiveCalls } from '../src/data/collaboration';
import { RUNTIME_SUBMISSION_VERSION } from '../src/data/runtimeSubmission';
import { ensureIntegration, inspectIntegration } from '../src/data/resultIntegration';

// A deterministic transport double checks the business contract, not CLI compatibility.
class Driver implements RuntimeDriver {
  prepareAttachments?: RuntimeDriver['prepareAttachments'];
  listener = (_event: RuntimeEvent) => {};
  calls: RuntimeRunInput[] = [];
  records: RuntimeRunRecord[] = [];
  controls: {runId: string; action: RuntimeAction; payload?: Record<string, unknown>}[] = [];
  recovered: unknown[] = [];
  observed: ObservedRuntimeSession[] = [];
  rejectNext: boolean | 'serialized' = false;
  early = false;
  controlError = false;
  stopConfirmed = true;
  onStop?: () => Promise<unknown>;
  onAdopt?: () => Promise<unknown>;
  fallbackNext?: string;
  omitFallbackProof = false;
  resolutions: { runId: string; successorRunId: string }[] = [];
  clock = Date.now() + 2000;
  subscribe(listener: (event: RuntimeEvent) => void) { this.listener = listener; return () => { this.listener = () => {}; }; }
  async run(input: RuntimeRunInput): Promise<RuntimeReceipt> {
    this.calls.push(input);
    const backup = this.fallbackNext; this.fallbackNext = undefined;
    const record: RuntimeRunRecord = { ...input, runId: `run-${this.calls.length}`, sessionId: input.sourceSessionId ?? `source-${this.calls.length}`, connectionId: backup ?? input.connectionId, acceptedAt: new Date(this.clock++).toISOString(), acceptance: 'acknowledged' as const, events: [] as RuntimeEvent[], status: 'queued' as const,
      ...(backup && !this.omitFallbackProof ? { tool: 'claude', fallback: { fromConnectionId: input.connectionId, toConnectionId: backup, reason: '原 Agent 尚未启动，已使用备用连接', acceptanceNotSent: true as const } } : {}) };
    this.records.push(record);
    if (this.rejectNext) {
      const serialized = this.rejectNext === 'serialized'; this.rejectNext = false;
      Object.assign(record,{acceptance:'rejected',status:'failed',stoppedConfirmed:true,sessionId:'',acceptedAt:''});
      const error = new Error('CLI unavailable');
      throw serialized ? error : Object.assign(error, {rejected:true});
    }
    if (this.early) { this.emit(record.runId, { status: 'running' }); this.emit(record.runId, { step: { completed: 1, total: 3, label: 'read files' }, tokens: 12 }); }
    await Promise.resolve();
    return record;
  }
  emit(runId: string, values: Partial<RuntimeEvent>) {
    const record = this.records.find(r => r.runId === runId)!;
    const event: RuntimeEvent = { id: `event-${runId}-${record.events!.length}`, sequence: record.events!.length + 1, at: new Date(this.clock += 60000).toISOString(), runId, sessionId: record.sessionId, ...values };
    record.events!.push(event); if (event.status) record.status = event.status;
    this.listener(event); return event;
  }
  async control(runId: string, action: RuntimeAction, payload?: Record<string, unknown>) {
    this.controls.push({ runId, action, payload });
    if (this.controlError) throw new Error('request was not accepted');
    if (action === 'stop') {
      this.emit(runId, { status: 'paused', stoppedConfirmed: this.stopConfirmed,
        ...(this.stopConfirmed && (payload?.discardReplyId || payload?.confirmReplyId) && {reviewWaitInterrupted:true}) });
      await this.onStop?.();
    }
    if (action === 'resume') this.emit(runId, { status: 'running', stoppedConfirmed: false });
    if (action === 'cancel') this.emit(runId, { status: 'cancelled', stoppedConfirmed: this.stopConfirmed });
    if (action === 'archive') this.emit(runId, { status: 'done', stoppedConfirmed: this.stopConfirmed });
    if (action === 'reply') this.emit(runId, { requestResolved: String(payload?.requestId) });
    return { stoppedConfirmed: ['stop', 'cancel', 'archive'].includes(action) && this.stopConfirmed };
  }
  scan = async () => ({ sessions: this.observed });
  listRuns = () => this.records;
  async resolveIncident(runId: string, resolution: { reason: 'handed_off'; successorRunId: string }) {
    this.resolutions.push({ runId, successorRunId: resolution.successorRunId });
    this.emit(runId, { incident: { id: 'old-incident', code: 'process', title: '原 Agent 已停止', message: '已交接', detectedAt: new Date(this.clock).toISOString(), kind: 'failure', status: 'resolved', resolvedReason: 'handed_off', successorRunId: resolution.successorRunId } });
  }
  async recover(input: RuntimeRunInput & Partial<RuntimeReceipt>) { this.recovered.push(input); }
  async adopt(input: RuntimeRunInput & {sourceSessionId: string}) {
    const observed = this.observed.find(s => s.sessionId === input.sourceSessionId && s.connectionId === input.connectionId)!;
    if (!observed) throw new Error('source not found');
    const record: RuntimeRunRecord = { ...input, runId: `adopted-${input.sourceSessionId}`, sessionId: input.sourceSessionId, acceptedAt: observed.updatedAt, status: 'paused', events: [] };
    this.records.push(record); await this.onAdopt?.(); return record;
  }
}

const memory = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key),
} });
async function main() {
  const base = new LocalWorkdeckDataSource(), driver = new Driver(), source = createRuntimeDataSource(base, driver);
  assert.deepEqual((await source.load()).tasks, {}); assert.equal(source.demo, undefined);
  const a = (await source.createProject({ name: 'Project A' })).projectId!;
  assert((await source.collaborate({ projectId: a, idempotencyKey: 'integration-policy', type: 'set_policy', payload: { maxParallel: 20, projectTokens: 1000000 } })).ok);
  await source.registerAgent({ id: 'codex', name: 'Codex', short: 'Codex', color: '#123456' });
  await source.bindRuntimeConnection('codex', { tool: 'codex', connectionId: 'connection-a', projectPath: '/a' });
  const block = await source.addBlock('task', 'Build real runtime');
  const taskId = ((await source.load()).journal.blocks.find(b => b.id === block) as {taskId: string}).taskId;
  driver.early = true;
  const [first, duplicate] = await Promise.all([source.dispatch(taskId, 'codex'), source.dispatch(taskId, 'codex')]);
  assert(first.ok && duplicate.ok); assert.equal(driver.calls.length, 1, 'double click sends once');
  await source.flushRuntime();
  let snapshot = await source.load();
  const sid = snapshot.tasks[taskId].sessionIds[0], runId = snapshot.sessions[sid].runtime!.runId!;
  assert.equal(snapshot.sessions[sid].status, 'running'); assert.equal(snapshot.sessions[sid].tokens, 12, 'early events replay');
  assert.equal(snapshot.sessions[sid].source!.sessionId, 'source-1');
  assert.deepEqual(snapshot.sessions[sid].runtime?.progressUpdates?.map(step=>[step.label,step.stage,step.amount]), [
    ['正在执行','',''],['正在执行','read files','本轮已完成 1/3 步'],
  ]);
  const toolEvent=driver.emit(runId,{step:{completed:2,total:3,label:'/usr/bin/git status'}});
  driver.listener(toolEvent);
  await source.flushRuntime();
  snapshot=await source.load();
  assert.deepEqual(snapshot.sessions[sid].runtime?.progressUpdates?.map(step=>step.stage),['','read files','正在运行任务工具']);
  driver.emit(runId,{step:{completed:2,total:3,label:'/usr/bin/git log'}});
  driver.emit(runId,{step:{completed:2,total:3,label:'/usr/bin/git log'}});
  await source.flushRuntime();
  snapshot=await source.load();
  const updates=snapshot.sessions[sid].runtime?.progressUpdates ?? [];
  assert.deepEqual(updates.map(step=>step.stage),['','read files','正在运行任务工具','正在运行任务工具']);
  assert(!JSON.stringify(updates).includes('/usr/bin'),'only public labels are saved in the progress history');
  const followUp=driver.emit(runId,{message:{id:'followup',role:'user',text:'再核对一次'}});
  await source.flushRuntime();
  const continued=(await source.load()).sessions[sid];
  assert.equal(continued.runtime?.progressTurnStartedAt,followUp.at);
  assert.equal(continued.step,null,'the previous step is not current work on a follow-up');
  assert.deepEqual(continued.runtime?.progressUpdates,updates,'older updates are still available to task history');
  const b = (await source.createProject({ name: 'Project B' })).projectId!;
  const taskBBlock = await source.addBlock('task', 'B task');
  const taskB = ((await source.load()).journal.blocks.find(b => b.id === taskBBlock) as {taskId: string}).taskId;
  assert.equal((await source.dispatch(taskB, 'codex')).ok, false, 'project B never reuses project A directory');
  await source.bindRuntimeConnection('codex', { tool: 'codex', connectionId: 'connection-b', projectPath: '/b' });
  const replyEvent = driver.emit(runId, { reply: { id: 'final-1', text: 'Built a real event bridge.' }, tokens: 100 });
  driver.emit(runId, { status: 'waiting_reply', step: { completed: 3, total: 3, label: 'completed turn' } });
  await source.flushRuntime();
  assert.equal((await source.load()).project.id, b, 'background receipt never changes selected project');
  snapshot = (await source.listProjects()).find(s => s.project.id === a)!;
  assert.equal(snapshot.sessions[sid].rounds.length, 1);
  assert.equal(snapshot.tasks[taskId].completion, null, 'turn end and 100 percent are not completion');
  driver.listener(replyEvent); await source.flushRuntime();
  assert.equal((await source.listProjects()).find(s => s.project.id === a)!.sessions[sid].rounds.length, 1, 'duplicate events do not duplicate rounds');
  await source.switchProject(a);
  const human = (await source.addManualSubtask(taskId, taskId, 'Check the result')).itemId!;
  assert((await source.controlSession(sid, 'archive')).ok);
  snapshot = await source.load();
  assert.equal(snapshot.sessions[sid].status, 'archived'); assert.equal(snapshot.tasks[taskId].completion, null, 'unfinished human branch blocks automatic parent completion');
  assert.equal(completedResults(snapshot, taskId, null)[0].text, 'Built a real event bridge.');
  assert((await submitAndReviewOutput(source,{ taskId, workItemId: human, title: 'Manual check', body: 'Checked result against requested criteria', status: 'published'})).ok);
  assert.equal((await source.load()).tasks[taskId].completion, null, 'each task requires its own candidate and review');

  // Source final reply is a conclusion, with preserved source identity; discussion does not execute business work.
  const idea = await source.createIdea('我要去芭提雅');
  const conversationInput = {projectId:a, planId:idea.planId, scope:'root', agentId:'codex', draftVersion:(await source.load()).ideaPlans![idea.planId].draftVersion, messageId:'initial-draft-1', text:'先比较自驾和公共交通。'};
  const beforeBlank = await source.load();
  const dispatchesBeforeBlank = driver.calls.length;
  for (const text of ['', ' \n\t　', '\u200B\u2060\uFEFF']) {
    assert.equal((await source.sendDirectionMessage({...conversationInput, text})).ok, false);
  }
  const afterBlank = await source.load();
  assert.deepEqual(Object.keys(afterBlank.sessions), Object.keys(beforeBlank.sessions));
  assert.deepEqual(Object.keys(afterBlank.tasks), Object.keys(beforeBlank.tasks));
  assert.equal(driver.calls.length, dispatchesBeforeBlank);
  driver.rejectNext = 'serialized';
  const failedOpinion = await source.sendDirectionMessage(conversationInput);
  assert.equal(failedOpinion.recovery, 'retry');
  const rejectedOpinion = (await source.load()).sessions[failedOpinion.sessionId!];
  assert(!rejectedOpinion.source);
  assert.deepEqual(rejectedDirectionDraft(rejectedOpinion), {text:conversationInput.text, messageId:conversationInput.messageId});
  delete rejectedOpinion.runtime!.initialDirectionMessage!.length;
  assert.equal(rejectedDirectionDraft(rejectedOpinion)?.text, conversationInput.text, 'old rejected records restore proven text after restart');
  assert(!(await source.sendDirectionMessage({...conversationInput,text:'篡改同一个输入标识'})).ok);
  base.mutateRuntimeProject(a, d => {d.sessions[rejectedOpinion.id].dispatchPhase = 'unknown';});
  const beforeRetry = driver.calls.length;
  const uncertainOpinion = await source.sendDirectionMessage(conversationInput);
  assert.equal(uncertainOpinion.recovery,'reconcile');
  assert.equal(driver.calls.length,beforeRetry,'uncertain acceptance fence does not re-send');
  assert((await source.reconcile(rejectedOpinion.id)).ok,'owned rejected/stopped record unblocks user retry');
  assert((await source.retryDispatch(rejectedOpinion.id)).ok,'detail retry preserves the comment');
  assert.match(driver.calls.at(-1)!.prompt, /先比较自驾和公共交通/);
  assert.equal(driver.calls.length,beforeRetry+1);
  const discussion = await source.sendDirectionMessage(conversationInput);
  assert(discussion.ok && discussion.sessionId);
  const discussionSession = (await source.load()).sessions[discussion.sessionId!];
  const controlCountBeforeBlank = driver.controls.length;
  for (const prompt of ['', ' \t\n', '\u2060\u200D']) {
    assert.equal((await source.controlSession(discussionSession.id, 'reply', {prompt})).ok, false);
  }
  assert.equal(driver.controls.length, controlCountBeforeBlank, 'a blank reply never reaches the original agent');
  {
    const state = structuredClone(await source.load());
    const failure = state.sessions[rejectedOpinion.id], success = state.sessions[discussionSession.id];
    const asRun = (session: typeof failure): RuntimeRunView => {
      const { acceptance, dispatchId, connectionId, projectId, taskId, purpose, runId, sessionId, stoppedConfirmed } =
        driver.records.find(record => record.runId === session.runtime!.runId)!;
      return {acceptance,dispatchId,connectionId,projectId,taskId,purpose,runId,sessionId,stoppedConfirmed,events:[]};
    };
    const failed = asRun(failure), accepted = asRun(success);
    failed.health = {incident:{id:'old-alert',title:'旧提醒',message:'',detectedAt:state.now,status:'open',kind:'failure',code:'unknown_acceptance'}};
    failure.runtime!.context.capturedAt = '2026-01-01T00:00:00Z';
    success.runtime!.context.capturedAt = '2026-01-01T00:01:00Z';
    const second = structuredClone(failure);
    second.runtime!.runId = 'second-rejection'; second.runtime!.dispatchId = 'second-dispatch'; second.id = 'another-attempt';
    state.sessions[second.id] = second;
    const secondRun = {...failed,runId:second.runtime!.runId,dispatchId:second.runtime!.dispatchId};
    const unrelated = {...failed,runId:'other-task',taskId:'other-task',purpose:'execution' as const};
    const runs = [accepted, secondRun, unrelated, failed];
    const visible = () => currentRuntimeIncidents(runs,[structuredClone(state)]).map(run => run.runId);
    assert.deepEqual(visible(),[unrelated.runId],'reloading saved receipts clears both previous alerts but preserves unrelated work');
    assert.equal(failed.health.incident!.status,'open','runtime incident history stays unchanged');
    {
      const board = structuredClone(state);
      const original = board.sessions[success.id];
      const prior = structuredClone(failed.health!.incident!);
      original.runtime!.incident = {...prior,status:'resolved'};
      original.runtime!.submissionIssue = {code:'DISCUSSION_CONTEXT_STALE',messageId:'old-opinion',message:'基于旧方案',at:board.now};
      const foreign = {...accepted,projectId:'another-project',health:{incident:prior}};
      const current = {...accepted,health:{incident:{...prior,status:'resolved' as const}}};
      const vs = () => projectTaskReminders(board,[foreign,failed,secondRun,current]);
      assert.deepEqual(vs().map(item => [item.kind,item.session.id]),[['direction',success.id]],'keep the stale-plan action; no resolved, superseded or foreign incidents');
      assert.equal(discussionPlan(board,original)?.id,idea.planId);
      assert.equal(projectTaskReminders(board,[]).find(item=>item.kind==='direction')?.run.runId,accepted.runId,'saved issue survives an unavailable gateway');
      original.runtime!.requests={approval:{id:'approval',kind:'permission',prompt:'确认使用测试工具',targetSessionId:'child-test'}};
      assert.equal(vs()[0]?.kind,'permission','real outstanding permission takes precedence');
      assert.equal(vs()[0].targetSessionId,'child-test','the action opens the source child that requested approval');
      delete original.runtime!.requests;
      delete original.runtime!.submissionIssue;
      assert.deepEqual(vs(),[],'a resolved incident stays in history');
      original.status='archived';
      assert.deepEqual(projectTaskReminders(board,[{...current,health:{incident:prior}}]),[],'a live older incident cannot reopen an archived session');
      assert.deepEqual(vs(),[],'archived sessions cannot reopen reminders');
    }
    const baseline = structuredClone(success);
    for (const change of [
      () => { success.runtime!.scope = 'section'; }, () => { success.runtime!.planId = 'other-plan'; },
      () => { success.runtime!.context.planVersion!++; }, () => { success.runtime!.initialDirectionMessage!.hash = 'other-hash'; },
      () => { success.runtime!.initialDirectionMessage!.id = 'other-id'; }, () => {success.runtime!.projectId = 'other-project';},
      () => { success.runtime!.context.capturedAt = '2025-12-31T00:00:00Z'; }, () => { success.source = undefined; },
    ]) {
      change(); assert(visible().includes(failed.runId),'different or older receipt does not remove an alert');
      Object.assign(success,structuredClone(baseline));
    }
    failed.acceptance = 'unknown';
    assert(visible().includes(failed.runId),'unknown transport outcome remains actionable');
    failed.acceptance = 'rejected'; failed.stoppedConfirmed = false;
    assert(visible().includes(failed.runId),'uncertain stop remains actionable');
  }
  assert.match(discussionSession.runtime!.context.prompt, /讨论方向，尚未执行任务/);
  assert.match(discussionSession.runtime!.context.prompt, /先比较自驾和公共交通/);
  const runsBeforeReplay = driver.calls.length;
  assert.equal((await source.sendDirectionMessage(conversationInput)).sessionId, discussion.sessionId);
  assert.equal(driver.calls.length,runsBeforeReplay);
  assert.match(discussionSession.runtime!.context.prompt, /只回复变更要点和仍缺的信息/);
  driver.emit(discussionSession.runtime!.runId!, { reply: { id: 'discussion-final', text: '<quandeck-conclusion>{"summary":"先确定出行条件","confirmed":["目的地：芭提雅"],"open":["去几天？"]}</quandeck-conclusion>' } });
  driver.emit(discussionSession.runtime!.runId!, { status: 'waiting_reply' });
  await source.flushRuntime();
  snapshot = await source.load();
  const conclusion = snapshot.ideaPlans![idea.planId].discussion!.conclusions[0];
  assert.equal(conclusion.source, 'agent'); assert.equal(conclusion.sourceRef!.sessionId, discussionSession.source!.sessionId);
  assert.deepEqual(conclusion.confirmed, []); assert(conclusion.open.includes('Agent 提议，待用户确认：目的地：芭提雅')); assert.deepEqual(snapshot.tasks[idea.taskId].sessionIds, []);
  const nextOpinion = {...conversationInput, messageId:'next-draft-2', conclusionId:conclusion.id, text:'开始执行'};
  const controlsBefore = driver.controls.length;
  assert((await source.sendDirectionMessage(nextOpinion)).ok);
  assert((await source.sendDirectionMessage(nextOpinion)).ok);
  assert.equal(driver.controls.length,controlsBefore+1,'replay must not send again');
  assert.equal(driver.controls.at(-1)?.runId,discussionSession.runtime!.runId);
  assert.equal(driver.controls.at(-1)?.action,'reply');
  assert.match(String(driver.controls.at(-1)?.payload?.prompt),/^开始执行/);
  assert.equal(driver.calls.length,runsBeforeReplay);
  assert(!(await source.sendDirectionMessage({...nextOpinion, messageId:'old-revision',draftVersion:0})).ok);
  assert(!(await source.load()).ideaPlans![idea.planId].adopted,'textual direction replies cannot approve');
  assert((await source.adoptDiscussionConclusion(idea.planId, conclusion.id)).ok);
  assert.equal(snapshot.tasks[idea.taskId].completion, null);
  assert.deepEqual(readAgentConclusion('ordinary reply'), { summary: 'ordinary reply', confirmed: [], open: [] });
  const nestedConclusion = '<quandeck-conclusion>{"summary":"合并后的方案","confirmed":["只保留候选"],"open":["核对时刻"]}</quandeck-conclusion>';
  const wrappedConclusion = `<quandeck-submission>${JSON.stringify({schemaVersion:'quandeck.runtime.v1',idempotencyKey:'discussion-envelope',binding:discussionSession.runtime!.collaboration,kind:'result',payload:{title:'方案',body:nestedConclusion}})}</quandeck-submission>`;
  assert.deepEqual(readAgentConclusion(wrappedConclusion), { summary: '合并后的方案', confirmed: [], open: ['核对时刻', 'Agent 提议，待用户确认：只保留候选'], proposed: ['只保留候选'] });
  driver.emit(discussionSession.runtime!.runId!, { reply: { id: 'discussion-wrapped', text: wrappedConclusion } });
  await source.flushRuntime();
  snapshot = await source.load();
  assert.equal(snapshot.ideaPlans![idea.planId].discussion!.conclusions.at(-1)!.summary, '先确定出行条件', 'adopting the first conclusion changed the plan version; an old fixed context cannot write the next plan');
  assert.equal(snapshot.sessions[discussion.sessionId!].runtime!.submissionIssue?.code, 'DISCUSSION_CONTEXT_STALE');
  assert(snapshot.sessions[discussion.sessionId!].rounds.some(round => round.id === 'discussion-wrapped'), 'the rejected source reply remains readable in history');
  assert((await source.controlSession(discussion.sessionId!, 'stop')).ok);
  assert((await source.controlSession(discussion.sessionId!, 'archive')).ok);
  const refreshedDiscussion = await source.startDiscussion(idea.planId, 'codex');
  assert(refreshedDiscussion.ok && refreshedDiscussion.sessionId);
  const refreshedSession = (await source.load()).sessions[refreshedDiscussion.sessionId!];
  assert.notEqual(refreshedSession.source!.sessionId, discussionSession.source!.sessionId);
  const refreshedEnvelope = `<quandeck-submission>${JSON.stringify({schemaVersion:'quandeck.runtime.v1',idempotencyKey:'discussion-envelope-current',binding:refreshedSession.runtime!.collaboration,kind:'result',payload:{title:'方案',body:nestedConclusion}})}</quandeck-submission>`;
  driver.emit(refreshedSession.runtime!.runId!, { reply: { id: 'discussion-current', text: refreshedEnvelope } });
  await source.flushRuntime();
  snapshot = await source.load();
  assert.equal(snapshot.ideaPlans![idea.planId].discussion!.conclusions.at(-1)!.summary, '合并后的方案', 'the same nested conclusion is accepted with the current fixed context');
  assert.equal(snapshot.sessions[refreshedSession.id].runtime!.submissionIssue, undefined);
  assert.equal(snapshot.collaboration!.submissions.some(s => s.key === discussionSession.taskId), false, 'discussion replies cannot prematurely close the planning execution');


  const childId = (await source.addManualSubtask(idea.taskId, idea.taskId, 'Research transport')).itemId!;
  assert((await source.dispatchWork(idea.taskId, childId, 'codex')).ok);
  snapshot = await source.load();
  const attempt = Object.values(snapshot.orchestrations![idea.taskId].attempts)[0], childRun = snapshot.sessions[attempt.sessionId].runtime!.runId!;
  driver.emit(childRun, { child: { id: 'nested', title: 'Check rail times', status: 'running', sessionId: 'real-child-session' } });
  driver.emit(childRun, { child: { id: 'nested', title: 'Check rail times', status: 'done', sessionId: 'real-child-session', reply: 'Rail times confirmed.', tokens: 42 } });
  driver.emit(childRun, { status: 'waiting_permission', request: { id: 'approve-1', kind: 'permission', prompt: 'Allow network access?' } });
  await source.flushRuntime(); snapshot = await source.load();
  const children = Object.values(snapshot.orchestrations![idea.taskId].items);
  assert(children.some(item => item.parentTaskId === childId && item.title === 'Check rail times'));
  assert(Object.values(snapshot.orchestrations![idea.taskId].attempts).some(run => run.rounds.some(round => round.reply === 'Rail times confirmed.')), 'unreviewed child output is preserved as a source reply');
  assert(!completedResults(snapshot, idea.taskId, null).some(result => result.text === 'Rail times confirmed.'), 'source child completion is not an accepted task result');
  // Actual source child states remain exclusive in records, task tree, progress and totals.
  for (const status of ['queued', 'running', 'paused', 'cancelled', 'failed', 'done'] as const) {
    const stateId = `stateful-child-${status}`, sourceId = `stateful-source-${status}`, title = `Source lifecycle ${status}`;
    driver.emit(childRun, { child: { id: stateId, title, status, sessionId: sourceId } });
    await source.flushRuntime(); const view = await source.load();
    const work = Object.values(view.orchestrations![idea.taskId].items).find(item => item.title === title)!;
    const execution = view.orchestrations![idea.taskId].attempts[work.attemptIds[0]];
    assert.equal(view.sessions[attempt.sessionId].subAgents.find(child => child.id === stateId)!.status, status);
    assert.equal(work.status, status === 'done' ? 'paused' : status === 'queued' ? 'not_started' : status); assert.equal(execution.status, status);
    const entry = deriveProjectActivity(view).entries.find(entry => entry.itemId === work.id);
    assert.equal(entry?.state, ['running', 'failed'].includes(status) ? status : undefined, 'ready/paused/cancelled must never masquerade as running or failed');
    assert.equal(Boolean(work.completedAt), false, 'provider state never replaces task review');
    if (['queued', 'paused', 'cancelled'].includes(status)) assert(!view.timeline!.intervals.some(interval => interval.workItemId === work.id && interval.end === null));
    // The same rule applies to an observed child without a projected task tree.
    const standalone = structuredClone(view); standalone.orchestrations = {};
    const standaloneEntry = deriveProjectActivity(standalone).entries.find(entry => entry.source?.childSessionId === sourceId);
    assert.equal(standaloneEntry?.state, ['queued', 'running', 'failed'].includes(status) ? status : undefined);
  }
  assert.equal((await source.controlSession(attempt.sessionId, 'reply', { requestId: 'stale', decision: 'allowed-once' })).ok, false);
  assert.equal(driver.controls.filter(c => c.action === 'reply' && c.runId === childRun).length, 0);
  assert.equal((await source.controlSession(attempt.sessionId, 'reply', {requestId:'approve-1',requestToken:'stale-instance',decision:'allowed-once'})).ok,false,'a stale form cannot act on a reused protocol request ID');
  assert((await source.controlSession(attempt.sessionId, 'reply', { requestId: 'approve-1', decision: 'allowed-once' })).ok);
  assert.equal((await source.load()).sessions[attempt.sessionId].runtime!.request, undefined);
  driver.emit(childRun, { status: 'waiting_permission', request: { id: 'parallel-a', kind: 'permission', prompt: 'A needs access', targetSessionId: 'child-a' } });
  driver.emit(childRun, { status: 'waiting_permission', request: { id: 'parallel-b', kind: 'permission', prompt: 'B needs access', targetSessionId: 'child-b' } });
  driver.emit(childRun, { status: 'running', step: { label: 'Another branch continues' } });
  await source.flushRuntime();
  assert.deepEqual(Object.keys((await source.load()).sessions[attempt.sessionId].runtime!.requests!), ['parallel-a', 'parallel-b'], 'running sibling cannot erase pending permission requests');
  assert.match((await source.controlSession(attempt.sessionId, 'resume')).message!, /先处理当前授权或问题/);
  assert.equal(driver.controls.filter(control=>control.runId===childRun && control.action==='resume').length,0);
  assert((await source.controlSession(attempt.sessionId, 'reply', { requestId: 'parallel-a', decision: 'rejected' })).ok, 'older still-pending permission remains actionable');
  assert.deepEqual(Object.keys((await source.load()).sessions[attempt.sessionId].runtime!.requests!), ['parallel-b']);
  assert((await source.controlSession(attempt.sessionId, 'reply', { requestId: 'parallel-b', decision: 'allowed-once' })).ok);
  assert.deepEqual(Object.keys((await source.load()).sessions[attempt.sessionId].runtime!.requests!), []);
  driver.controlError = true;
  assert.equal((await source.controlSession(attempt.sessionId, 'cancel')).ok, false);
  assert.notEqual((await source.load()).sessions[attempt.sessionId].status, 'cancelled', 'failed request cannot pretend cancellation');
  driver.emit(childRun, {status:'paused'}); await source.flushRuntime();
  const beforeResume = (await source.load()).sessions[attempt.sessionId].runtime!.capabilities!.context;
  assert.equal((await source.controlSession(attempt.sessionId, 'resume')).ok, false);
  assert.equal((await source.load()).sessions[attempt.sessionId].runtime!.capabilities!.context, beforeResume, 'a source rejection, including a closed rc2 session, cannot claim resumed context');
  assert.equal((await source.load()).sessions[attempt.sessionId].runtime!.controlPending, undefined);
  driver.controlError = false;
  assert((await source.controlSession(attempt.sessionId, 'resume')).ok);
  assert.equal((await source.load()).sessions[attempt.sessionId].runtime!.capabilities!.context, 'resumed-source-session', 'context changes only after source acknowledgement');

  const resumes=driver.controls.filter(c=>c.runId===childRun && c.action==='resume').length;
  assert.equal((await source.controlSession(attempt.sessionId,'resume')).ok,false);
  assert.equal(driver.controls.filter(c=>c.runId===childRun && c.action==='resume').length,resumes);

  // Editing unrelated user content cannot extrapolate runtime duration.
  driver.emit(childRun, { status: 'running' }); await source.flushRuntime();
  const beforeRanges = visibleIntervals(await source.load());
  await source.addBlock('text', 'An unrelated user note');
  assert.deepEqual(visibleIntervals(await source.load()), beforeRanges);

  // Scan captures genuine observation, does not create business tasks, and deduplicates by connection + session.
  driver.observed = [{ sessionId: 'external-1', connectionId: 'connection-a', title: 'External real conversation', updatedAt: new Date(driver.clock + 1000).toISOString(), status: 'archived', tokens: 15, replies: [{ id: 'ext-msg', text: 'External report', at: new Date(driver.clock + 1000).toISOString() }] }];
  const count = Object.keys((await source.load()).tasks).length;
  await source.scanAgent('codex'); await source.scanAgent('codex');
  snapshot = await source.load();
  assert.equal(Object.keys(snapshot.tasks).length, count);
  assert.equal(Object.values(snapshot.sessions).filter(s => s.source?.sessionId === 'external-1').length, 1);
  const observed = Object.values(snapshot.sessions).find(s => s.source?.sessionId === 'external-1')!;
  const callsBeforeAdopt = driver.calls.length;
  assert((await source.prepareSourceSession(observed.id)).ok);
  assert.equal(driver.calls.length, callsBeforeAdopt, 'opening an observed conversation does not send a task');
  assert.equal((await source.load()).sessions[observed.id].status, 'archived', 'read-only source import does not reopen archived history');
  const created = await source.createTaskFromSession(observed.id);
  assert(created.ok && created.taskId);
  const createdAgain = await source.createTaskFromSession(observed.id);
  assert.equal(createdAgain.taskId, created.taskId, 'creating from the same conversation is idempotent');
  const beforeHistoryControl = driver.controls.length;
  assert.equal((await source.controlSession(observed.id, 'resume')).ok, false, 'an imported historical association cannot resume the old source as the new task');
  assert.equal(driver.controls.length, beforeHistoryControl);
  assert((await source.linkSession(observed.id, idea.taskId, {replace: true, expectedTaskId: created.taskId})).ok, 'archived imported history remains associable');
  assert.equal((await source.load()).sessions[observed.id].linkedAsHistory, true);
  const textBlock = await source.addBlock('text', '保留我写的任务原文');
  driver.observed.push({ sessionId: 'external-2', connectionId: 'connection-a', title: 'Source title', updatedAt: new Date(driver.clock + 2000).toISOString(), status: 'paused', replies: [{ id: 'prior', text: 'Keep this history', at: new Date(driver.clock + 2000).toISOString() }] });
  await source.scanAgent('codex');
  const secondObserved = Object.values((await source.load()).sessions).find(s => s.source?.sessionId === 'external-2')!;
  const converted = await source.createTaskFromSession(secondObserved.id, textBlock);
  assert.equal((await source.load()).tasks[converted.taskId!].title, '保留我写的任务原文');
  const requires = await source.linkSession(secondObserved.id, idea.taskId);
  assert.equal(requires.requiresRebind, true);
  assert.equal((await source.load()).sessions[secondObserved.id].taskId, converted.taskId);
  assert.equal((await source.linkSession(secondObserved.id, idea.taskId, {replace: true, expectedTaskId: 'stale'})).ok, false);
  assert((await source.linkSession(secondObserved.id, idea.taskId, {replace: true, expectedTaskId: converted.taskId})).ok);
  snapshot = await source.load();
  assert.equal(snapshot.tasks[converted.taskId!].sessionHistory![0].rounds[0].reply, 'Keep this history');
  assert.deepEqual(snapshot.tasks[converted.taskId!].sessionIds, []);
  assert.equal(snapshot.tasks[idea.taskId].sessionIds.filter(id => id === secondObserved.id).length, 1);
  assert.equal(driver.calls.length, callsBeforeAdopt, 'creating, linking and rebinding never send source prompts');

  // Once a live imported source is adopted, its business owner is fixed too.
  assert((await source.prepareSourceSession(secondObserved.id)).ok);
  assert((await source.linkSession(secondObserved.id, idea.taskId)).ok, 'same task association stays idempotent');
  assert((await source.controlSession(secondObserved.id, 'resume')).ok, 'same task can continue its imported source');
  const importedRun = (await source.load()).sessions[secondObserved.id].runtime!.runId!;
  driver.emit(importedRun, {status: 'paused'}); await source.flushRuntime();
  assert.equal((await source.linkSession(secondObserved.id, converted.taskId!, {replace: true, expectedTaskId: idea.taskId})).ok, false, 'replace cannot change a live imported source owner');
  assert.equal((await source.load()).sessions[secondObserved.id].taskId, idea.taskId);
  const controlsBeforeStale = driver.controls.length;
  base.mutateRuntimeProject(a, d => { d.sessions[secondObserved.id].taskId = converted.taskId!; });
  assert.equal((await source.controlSession(secondObserved.id, 'resume')).ok, false, 'legacy ownership mismatches cannot resume');
  assert.equal((await source.controlSession(secondObserved.id, 'reply', {prompt: 'Execute the different task'})).ok, false, 'legacy ownership mismatches cannot send new instructions');
  assert.equal(driver.controls.length, controlsBeforeStale, 'mismatch rejection happens before driver control');
  base.mutateRuntimeProject(a, d => { d.sessions[secondObserved.id].taskId = idea.taskId; });

  driver.observed.push({sessionId:'external-unbound',connectionId:'connection-a',title:'Unbound imported source',updatedAt:new Date(driver.clock + 3000).toISOString(),status:'paused'});
  await source.scanAgent('codex');
  const unbound = Object.values((await source.load()).sessions).find(s => s.source?.sessionId === 'external-unbound')!;
  assert((await source.prepareSourceSession(unbound.id)).ok);
  const tasksBeforeUnbound = Object.keys((await source.load()).tasks).length;
  assert.equal((await source.linkSession(unbound.id, converted.taskId!)).ok, false, 'read/import before linking cannot transplant an unbound source into a business task');
  assert.equal((await source.createTaskFromSession(unbound.id)).ok, false, 'new task association cannot bypass the imported owner guard');
  assert.equal(Object.keys((await source.load()).tasks).length, tasksBeforeUnbound, 'rejected association does not leave an empty task');

  driver.observed.push({sessionId:'external-import-race',connectionId:'connection-a',title:'Import race',updatedAt:new Date(driver.clock + 4000).toISOString(),status:'paused'});
  await source.scanAgent('codex');
  const racing = Object.values((await source.load()).sessions).find(s => s.source?.sessionId === 'external-import-race')!;
  driver.onAdopt = async () => { assert((await source.linkSession(racing.id, converted.taskId!)).ok); };
  const raced = await source.prepareSourceSession(racing.id);
  driver.onAdopt = undefined;
  assert.equal(raced.ok, false, 'an import acknowledgement cannot silently bind the formerly captured owner after relinking');
  assert.equal((await source.load()).sessions[racing.id].runtime, undefined);
  assert.equal((await source.load()).sessions[racing.id].taskId, converted.taskId);

  await source.switchProject(b);
  assert.equal((await source.bindRuntimeConnection('codex', { tool: 'codex', connectionId: 'collision', projectPath: '/a' })).ok, false, 'same working directory cannot silently feed two projects');
  await source.syncTrackedSources(); assert.equal((await source.load()).project.id, b, 'periodic scans never switch the visible project');
  const unchangedVersion = (await base.getProjectSnapshot(a))!.version;
  await source.syncTrackedSources();
  assert.equal((await base.getProjectSnapshot(a))!.version, unchangedVersion, 'unchanged background results do not write or invalidate the project');
  driver.observed.push({sessionId:'background-new',connectionId:'connection-a',title:'New background session',
    updatedAt:new Date(driver.clock + 5000).toISOString(),status:'paused'});
  await source.syncTrackedSources();
  assert.ok(Object.values((await base.getProjectSnapshot(a))!.sessions)
    .some(session=>session.source?.sessionId==='background-new'), 'background scans still persist changed records');

  await source.switchProject(a);

  // A managed source cannot be reassigned to execute a different task with the old context.
  const liveOrigin = await source.createIdea('Live source origin');
  const liveTarget = await source.createIdea('Live source destination');
  const liveRun = await source.dispatch(liveOrigin.taskId, 'codex');
  assert(liveRun.ok);
  const liveSessionId = (await source.load()).tasks[liveOrigin.taskId].sessionIds[0];
  const liveSourceId = (await source.load()).sessions[liveSessionId].runtime!.runId!;
  driver.emit(liveSourceId, { child: { id: 'moving-child', title: 'Work in progress', status: 'running', sessionId: 'moving-source' } });
  await source.flushRuntime();
  assert.equal((await source.linkSession(liveSessionId, liveTarget.taskId, { replace: true, expectedTaskId: liveOrigin.taskId })).ok, false);
  const beforeRepeat = driver.calls.length;
  assert((await source.dispatch(liveTarget.taskId, 'codex')).ok);
  assert.equal(driver.calls.length, beforeRepeat + 1, 'a different task receives a fresh source session and context');
  driver.emit(liveSourceId, { child: { id: 'moving-child', title: 'Work in progress', status: 'done', sessionId: 'moving-source', reply: 'Finished for the new association' } });
  await source.flushRuntime(); snapshot = await source.load();
  assert.equal(snapshot.sessions[liveSessionId].runtime!.taskId, liveOrigin.taskId, 'original dispatched context is immutable');
  assert(Object.values(snapshot.orchestrations![liveOrigin.taskId].items).length > 0);
  assert.equal(Object.values(snapshot.orchestrations?.[liveTarget.taskId]?.items ?? {}).length, 0);
  assert(Object.values(snapshot.orchestrations![liveOrigin.taskId].attempts).some(run => run.rounds.some(round => round.reply === 'Finished for the new association')));

  const retryTask = await source.createIdea('Retry a rejected submission');
  driver.rejectNext = true;
  const rejected = await source.dispatch(retryTask.taskId, 'codex');
  assert(!rejected.ok);
  const rejectedSessionId = (await source.load()).tasks[retryTask.taskId].sessionIds[0];
  const failedSnapshot=await source.load(),failedSession=failedSnapshot.sessions[rejectedSessionId];
  assert.equal(failedSession.runtime!.runId,driver.records.at(-1)!.runId,'owned rejected container remains available for diagnosis');
  assert.equal(failedSession.source,undefined,'rejection never invents an admitted source session');
  assert.equal(failedSession.runtime!.acceptedAt,undefined);
  assert.equal(canRetryDispatch(failedSession),true,'explicit rejected and stopped admission is retryable');
  assert.equal(canRetryDispatch({...failedSession,dispatchPhase:'unknown'}),false);
  assert.equal(canRetryDispatch({...failedSession,dispatchPhase:'acknowledged',runtime:{...failedSession.runtime!,stoppedConfirmed:false}}),false,'failed display alone is not stop evidence');
  base.mutateRuntimeProject(failedSnapshot.project.id,d=>{delete d.sessions[rejectedSessionId].runtime!.runId;delete d.sessions[rejectedSessionId].runtime!.stoppedConfirmed;});
  const repaired=await source.prepareSourceSession(rejectedSessionId);assert(repaired.ok);assert.equal(repaired.runId,driver.records.at(-1)!.runId,'legacy rejected record is repaired by exact dispatch binding');
  assert.equal((await source.load()).sessions[rejectedSessionId].source,undefined);
  const beforeRetries = driver.calls.length;
  const retried = await Promise.all([source.retryDispatch(rejectedSessionId), source.retryDispatch(rejectedSessionId)]);
  assert(retried.every(result => result.ok));
  assert.equal(driver.calls.length, beforeRetries + 1, 'double-click retry sends exactly one new attempt');
  driver.emit(childRun, { status: 'waiting_permission', request: { id: 'pre-restart-wire-id', kind: 'permission', prompt: 'Old process permission' } });
  await source.flushRuntime();

  // Restart restores source IDs and paused execution without sending the old prompt again.
  source.dispose();
  const historyDriver = new Driver();
  historyDriver.records = structuredClone(driver.records).map(record => ({ ...record, status: record.status === 'done' ? 'done' : 'paused' }));
  const savedHistory = JSON.stringify(historyDriver.records);
  const historySource = createRuntimeDataSource(new LocalWorkdeckDataSource(), historyDriver);
  await historySource.syncRuntime();
  assert.equal(historyDriver.recovered.length, 0, 'main-process restored runs are never overwritten by a second recover');
  assert.equal(JSON.stringify(historyDriver.records), savedHistory, 'source history and monotonic cursors survive bootstrap');
  assert.equal((await historySource.load()).sessions[attempt.sessionId].status, 'paused');
  assert.deepEqual((await historySource.load()).sessions[attempt.sessionId].runtime!.requests, {}, 'restart cannot retain a permission request from a terminated source process');
  historySource.dispose();
  const resumedDriver = new Driver();
  const reopened = createRuntimeDataSource(new LocalWorkdeckDataSource(), resumedDriver);
  await reopened.syncRuntime();
  assert.equal(resumedDriver.calls.length, 0); assert(resumedDriver.recovered.length > 0);
  assert(resumedDriver.recovered.some(record => (record as {sequence:number}).sequence > 0), 'restart carries cursor so new events are not discarded');
  snapshot = await reopened.load();
  assert.equal(snapshot.sessions[attempt.sessionId].status, 'paused');
  assert.equal(snapshot.runtimeConnections!.codex.projectPath, '/a');
  await reopened.switchProject(b);
  assert.equal((await reopened.load()).runtimeConnections!.codex.projectPath, '/b');
  reopened.dispose();
  await reliability();
  await pendingDeliveryHandoff();
  await managedHealthIntegration();
  await stopAcknowledgement();
  await startupReplayCursor();
  await projectScopedRuntimeReads();
  console.log('runtime-data: no mock startup; deduplicated dispatch; early/stale events; project isolation; turn vs archive; mixed completion; conclusions; nested sources/results; permissions; observed scans; restart without replay');
}

async function projectScopedRuntimeReads() {
  memory.clear();
  const base = new LocalWorkdeckDataSource(), driver = new Driver(), source = createRuntimeDataSource(base, driver);
  source.stopIntelligence();
  const a = (await source.createProject({name:'事件所属项目'})).projectId!;
  await source.registerAgent({id:'codex',name:'Codex',short:'C',color:'#123456'});
  await source.bindRuntimeConnection('codex',{tool:'codex',connectionId:'scoped-event',projectPath:'/scoped-event'});
  const block = await source.addBlock('task','读取自己的执行');
  const task = ((await source.load()).journal.blocks.find(value => value.id === block) as {taskId:string}).taskId;
  assert((await source.dispatch(task,'codex')).ok); await source.flushRuntime();
  const aSnapshot = (await base.getProjectSnapshot(a))!, session = aSnapshot.sessions[aSnapshot.tasks[task].sessionIds[0]], runId=session.runtime!.runId!;
  const b=(await source.createProject({name:'无关历史项目'})).projectId!;
  await source.flushRuntime();
  const clone = globalThis.structuredClone, copied: string[] = [];
  globalThis.structuredClone = ((value: unknown, options?: StructuredSerializeOptions) => {
    if (value && typeof value==='object' && 'project' in value) copied.push((value as {project:{id:string}}).project.id);
    return clone(value,options);
  }) as typeof structuredClone;
  try {
    const found=await base.findRuntimeSession({runId});
    assert.equal(found?.snapshot.project.id,a); assert.equal(found?.session.id,session.id);
    assert.deepEqual(copied,[a], 'identity lookup copies the owning snapshot only');
    found!.session.title='cannot mutate stored history';
    assert.equal((await base.findRuntimeSession({sessionId:session.id}))!.session.title,session.title);
    copied.length = 0;
    assert.deepEqual((await base.readRuntimeRecoveryProjects()).map(project=>project.project.id),[a]);
    assert.deepEqual(await base.readGoalRecoveryProjects(),[]);
    assert.deepEqual(base.readGrantSources(a),[]);
    assert.deepEqual(base.pendingCoordinations(),[]);
    const claim = {projectId:a,sessionId:session.id,runId,tool:session.source!.tool,
      connectionId:session.source!.connectionId,sourceSessionId:session.source!.sessionId};
    assert.equal(base.hasRuntimeSourceConflict(claim),false);
    assert.equal(base.hasRuntimeSourceConflict({...claim,projectId:b,runId:'different'}),true);
    assert.equal(base.hasRuntimeSourceConflict({...claim,sessionId:'another',sourceSessionId:'different'}),true);
    assert.deepEqual(copied,[a],'recovery visits active sessions and checks identity without copying unrelated projects');
  } finally {globalThis.structuredClone=clone;}
  const list=base.listProjects.bind(base); let fullReads=0;
  base.listProjects=async()=>{fullReads++;return list();};
  driver.emit(runId,{step:{label:'明确的新进展',completed:1,total:2},tokens:13}); await source.flushRuntime();
  assert.equal(fullReads,0,'normal event routing and an automation wake do not clone the whole library');
  assert.equal((await base.getProjectSnapshot(a))!.sessions[session.id].step?.label,'明确的新进展');
  assert.equal((await base.load()).project.id,b,'background receipt never changes the selected project');
  await source.syncRuntime();
  assert.equal(fullReads,0,'startup recovery does not fetch every project');
  source.dispose();
  // Every enabled scope is revisited, even unchanged: another project may have
  // released shared Agent capacity since the previous pass.
  for(const id of [a,b]) base.mutateRuntimeProject(id,d=>{d.collaboration!.goalAutomation={policy:{planId:'policy',planVersion:1,draftVersion:1,enabled:true,agentId:'codex',version:1,at:new Date().toISOString(),attempts:{}}};});
  const cold=(await base.createProject({name:'无自动执行的项目'})).projectId!;
  assert.deepEqual((await base.readGoalAutomationProjects()).map(p=>p.project.id).sort(),[a,b].sort());
  assert.deepEqual((await base.readGoalAutomationProjects()).map(p=>p.project.id).sort(),[a,b].sort(),'unchanged enabled scopes are not skipped after a global wake');
  base.mutateRuntimeProject(a,d=>{d.collaboration!.goalAutomation!.policy.enabled=false;});
  assert.deepEqual((await base.readGoalAutomationProjects()).map(p=>p.project.id),[b]);
  assert(!(await base.readGoalAutomationProjects()).some(p=>p.project.id===cold));
  // A corrupted imported duplicate must fail closed instead of choosing whichever
  // project happens to appear first. The same session ID may not route across projects.
  base.mutateRuntimeProject(b,d=>{d.sessions[session.id]=structuredClone(session);});
  await assert.rejects(base.findRuntimeSession({sessionId:session.id}),/RUNTIME_OWNER_AMBIGUOUS/);
  await assert.rejects(base.findRuntimeSession({runId}),/RUNTIME_OWNER_AMBIGUOUS/);
}

async function startupReplayCursor() {
  memory.clear();
  const base=new LocalWorkdeckDataSource(),driver=new Driver(),source=createRuntimeDataSource(base,driver);
  const project=(await source.createProject({name:'启动游标回归'})).projectId!;
  await source.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#123456'});
  await source.bindRuntimeConnection('codex',{tool:'codex',connectionId:'startup-connection',projectPath:'/fixture'});
  for(const title of ['暂停历史','已归档历史']) {
    const block=await source.addBlock('task',title),snapshot=await source.load();
    const task=(snapshot.journal.blocks.find(value=>value.id===block) as {taskId:string}).taskId;
    assert((await source.dispatch(task,'codex')).ok);
  }
  await source.flushRuntime();source.dispose();
  const [active,archived]=driver.records;
  const otherConnection = {...active,connectionId:'separate-connection'};
  const otherAttempt = {...active,runId:'separate-run'};
  const records = indexRecoveryRuns([active,archived,otherConnection,otherAttempt]);
  assert.deepEqual(records.byRun.get(active.runId),[active,otherConnection]);
  assert.deepEqual(records.byDispatch.get(active.dispatchId!),[active,otherConnection,otherAttempt]);
  assert.equal(records.byRun.get(archived.runId)?.[0],archived);
  active.events=Array.from({length:300},(_,index)=>({id:`history-${index}`,sequence:index+1,runId:active.runId,sessionId:active.sessionId,at:new Date(driver.clock+index+1).toISOString(),status:'running' as const}));
  active.status='paused';active.stoppedConfirmed=true;archived.status='done';archived.stoppedConfirmed=true;
  base.mutateRuntimeProject(project,d=>{
    for(const session of Object.values(d.sessions))if(session.runtime?.runId===active.runId){session.status='paused';session.runtime.sequence=300;session.runtime.eventIds=active.events!.map(e=>e.id);session.runtime.stoppedConfirmed=true;session.lastActivity=active.events!.at(-1)!.at;}
    else if(session.runtime?.runId===archived.runId){session.status='archived';session.runtime.stoppedConfirmed=true;}
  });
  const restartedBase=new LocalWorkdeckDataSource(),restarted=createRuntimeDataSource(restartedBase,driver);
  restarted.stopIntelligence();await restarted.stopGoalAutomation();
  let commits=0,lists=0,lookups=0;
  const off=restartedBase.subscribe(()=>commits++),list=restartedBase.listProjects.bind(restartedBase);
  const find=restartedBase.findRuntimeSession.bind(restartedBase);
  restartedBase.listProjects=async()=>{lists++;return list();};
  restartedBase.findRuntimeSession=async query=>{lookups++;return find(query);};
  const before=memory.get('quandeck.projects.v1');
  await restarted.syncRuntime();
  assert.equal(commits,0,'identical stop receipts (including archived runs) do not write new project revisions');
  assert.equal(lists,0,'recovery skips unrelated project history');
  assert.equal(lookups,0,'already persisted source events are skipped before session lookup');
  assert.equal(memory.get('quandeck.projects.v1'),before);
  active.events!.push({id:'new-after-restart',sequence:301,runId:active.runId,sessionId:active.sessionId,at:new Date(driver.clock+1000).toISOString(),status:'running',stoppedConfirmed:false,step:{completed:2,total:3,label:'恢复新进展'}});
  active.status='paused';
  await restarted.syncRuntime();
  const current=(await restarted.load()).sessions;
  assert.ok(lookups>0,'a fresh event still goes through session ownership checks');
  const session=Object.values(current).find(s=>s.runtime?.runId===active.runId)!;
  assert.equal(session.runtime!.sequence,301,'events above the persisted cursor still recover');
  assert.equal(session.step?.label,'恢复新进展');
  assert.equal(session.runtime!.stoppedConfirmed,true,'latest driver stop receipt wins over replayed historical status');
  assert.equal(session.status,'paused','driver paused state wins even when the old persisted session was already paused');
  const committed=commits;await restarted.syncRuntime();assert.equal(commits,committed,'a second synchronization is idempotent');
  off();restarted.dispose();
}

async function stopAcknowledgement() {
  memory.clear();
  const base = new LocalWorkdeckDataSource(), driver = new Driver(), source = createRuntimeDataSource(base, driver);
  const project = (await source.createProject({ name: '停止回执' })).projectId!;
  await source.registerAgent({ id: 'codex', name: 'Codex', short: 'Codex', color: '#123456' });
  await source.bindRuntimeConnection('codex', { tool: 'codex', connectionId: 'stop-c', projectPath: '/stop' });
  const idea = await source.createIdea('不能把断开的源执行当成已停止');
  const started = await source.startDiscussion(idea.planId, 'codex'); assert(started.ok, started.message);
  const sessionId = started.sessionId!, runId = (await source.load()).sessions[sessionId].runtime!.runId!;
  driver.emit(runId, { status: 'waiting_reply' }); await source.flushRuntime();
  driver.stopConfirmed = false;
  assert.equal((await source.controlSession(sessionId, 'stop')).ok, false);
  let snapshot = await source.load();
  assert.equal(snapshot.sessions[sessionId].runtime!.stoppedConfirmed, false);
  assert.equal(snapshot.sessions[sessionId].runtime!.controlPending, undefined);
  // Even an older driver that emits 'done' must not turn a failed stop into archival.
  assert.equal((await source.controlSession(sessionId, 'archive')).ok, false);
  snapshot = await source.load(); assert.equal(snapshot.sessions[sessionId].status, 'paused');
  assert.equal(snapshot.sessions[sessionId].runtime!.stoppedConfirmed, false);
  driver.stopConfirmed = true;
  assert((await source.controlSession(sessionId, 'stop')).ok);
  assert.equal((await source.load()).sessions[sessionId].runtime!.stoppedConfirmed, true);
  assert((await source.controlSession(sessionId, 'resume')).ok);
  assert.equal((await source.load()).sessions[sessionId].runtime!.stoppedConfirmed, false, 'new work invalidates old stop proof');
  assert((await source.controlSession(sessionId, 'stop')).ok);
  source.dispose();
  base.mutateRuntimeProject(project, d => { const rt = d.sessions[sessionId].runtime!; rt.sequence -= 1; rt.eventIds = rt.eventIds.slice(0, -1); });
  const recoveredBase = new LocalWorkdeckDataSource();
  const restarted = createRuntimeDataSource(recoveredBase, driver);
  // Main-process recovery is the current evidence, including explicit uncertainty.
  driver.records.find(record => record.runId === runId)!.stoppedConfirmed = false;
  await restarted.syncRuntime();
  snapshot = await restarted.load();
  assert.equal(snapshot.project.id, project);
  assert.equal(snapshot.sessions[sessionId].runtime!.stoppedConfirmed, false);
  restarted.dispose();
  recoveredBase.mutateRuntimeProject(project, d => { d.sessions[sessionId].runtime!.controlPending='resume'; });
  const reopened = createRuntimeDataSource(new LocalWorkdeckDataSource(),driver);
  const dispatchCount = driver.calls.length, controlCount = driver.controls.length;
  await reopened.syncRuntime();
  assert.equal((await reopened.load()).sessions[sessionId].runtime!.controlPending, undefined);
  assert.equal(driver.controls.length,controlCount,'opening the paused task does not send anything');
  assert((await reopened.controlSession(sessionId,'resume')).ok,'an acknowledged run can be checked at source even without a stop receipt');
  assert.deepEqual(driver.controls.slice(controlCount).map(c=>[c.runId,c.action]),[[runId,'resume']]);
  assert.equal(driver.calls.length,dispatchCount,'continue never dispatches a fresh task');
  reopened.dispose();
}

async function reliability() {
  memory.clear();
  const base = new LocalWorkdeckDataSource(), driver = new Driver(), source = createRuntimeDataSource(base, driver);
  const project = (await source.createProject({ name: '可靠执行' })).projectId!;
  assert((await source.collaborate({ projectId: project, idempotencyKey: 'health-integration-policy', type: 'set_policy', payload: { maxParallel: 20, projectTokens: 1000000 } })).ok);
  await source.registerAgent({ id: 'primary', name: '主用', short: '主用', color: '#123456' });
  await source.registerAgent({ id: 'backup', name: '备用', short: '备用', color: '#654321' });
  await source.bindRuntimeConnection('primary', { tool: 'codex', connectionId: 'primary-c', projectPath: '/shared' });
  await source.bindRuntimeConnection('backup', { tool: 'claude', connectionId: 'backup-c', projectPath: '/shared' });
  const attachment = { id: 'handoff-input', name: '用户需求.txt', size: 40, type: 'text/plain' };
  const prepared: { connectionId: string; ids: string[] }[] = [];
  const prepare = async (input: Parameters<NonNullable<RuntimeDriver['prepareAttachments']>>[0]) => {
    prepared.push(input);
    return input.ids.map(id => ({ id, name: attachment.name, path: `/shared/.quandeck/attachments/${id}.txt` }));
  };
  driver.prepareAttachments = prepare;
  const task = (await source.createIdea('有证据的备用接管')).taskId;
  assert((await source.setTaskAttachments(project, task, [attachment])).ok);
  driver.fallbackNext = 'backup-c'; driver.early = true;
  const first = await source.dispatch(task, 'primary');
  assert(first.ok); await source.flushRuntime();
  let snapshot = await source.load();
  const session = snapshot.sessions[snapshot.tasks[task].sessionIds[0]];
  assert.equal(session.agentId, 'backup');
  assert.equal(session.source?.tool, 'claude');
  assert.equal(session.runtime?.connection.connectionId, 'backup-c');
  assert.equal(session.runtime?.fallback?.fromAgentId, 'primary');
  const fallbackBinding = session.runtime!.collaboration!;
  assert.equal(snapshot.collaboration!.runs[fallbackBinding.runId].executor, 'backup', 'managed execution is attributed to the actual provider');
  assert.equal(snapshot.collaboration!.tasks[task].activeRunId, fallbackBinding.runId);
  assert.equal(snapshot.collaboration!.executionLinks!.find(link => link.runId === fallbackBinding.runId)!.agentId, 'backup');
  assert.equal(snapshot.collaboration!.executionLinks!.find(link => link.runId === fallbackBinding.runId)!.connectionId, 'backup-c');
  assert.equal(snapshot.collaboration!.executionLinks!.find(link => link.runId === fallbackBinding.runId)!.tool, 'claude');
  assert(snapshot.collaboration!.events.some(event => event.type === 'run_executor_fallback' && event.detail.includes('primary → backup')));
  assert.deepEqual(driver.calls[0].allowedFallbackConnectionIds, ['backup-c']);
  assert.equal(prepared[0].connectionId, 'primary-c');
  assert.match(driver.calls[0].prompt, /\/shared\/\.quandeck\/attachments\/handoff-input\.txt/, 'preflight fallback uses the delivered files in the verified shared folder');
  assert(snapshot.timeline?.intervals.some(interval => interval.sessionId === session.id && interval.agentId === 'backup'), 'early activity belongs to the effective Agent');
  assert(!snapshot.timeline?.intervals.some(interval => interval.sessionId === session.id && interval.agentId === 'primary'));
  const beforeAttention = structuredClone(snapshot.timeline), lastAt = session.lastActivity;
  driver.emit(session.runtime!.runId!, { incident: { id: 'stall', code: 'suspected_stall', title: '暂时没有新进展', message: '可以继续等待', detectedAt: new Date(driver.clock).toISOString(), kind: 'attention', status: 'open' } });
  await source.flushRuntime(); snapshot = await source.load();
  assert.equal(snapshot.sessions[session.id].lastActivity, lastAt, 'watchdog must not pretend source activity');
  assert.deepEqual(snapshot.timeline, beforeAttention, 'watchdog must not extend actual duration');
  assert.equal(snapshot.sessions[session.id].runtime?.incident?.code, 'suspected_stall');

  const child = (await source.addManualSubtask(task, task, '处理子任务')).itemId!;
  driver.fallbackNext = 'backup-c';
  assert((await source.dispatchWork(task, child, 'primary')).ok);
  snapshot = await source.load();
  const item = snapshot.orchestrations![task].items[child], attempt = snapshot.orchestrations![task].attempts[item.attemptIds[0]];
  assert.equal(snapshot.orchestrations![task].executors[attempt.executorId].agentId, 'backup');
  assert.equal(item.suggestedAgentId, 'backup');

  const failedBackupTask = (await source.createIdea('备用启动也失败')).taskId;
  driver.fallbackNext = 'backup-c'; driver.rejectNext = true;
  assert(!(await source.dispatch(failedBackupTask, 'primary')).ok);
  snapshot = await source.load();
  const failedBackup = snapshot.sessions[snapshot.tasks[failedBackupTask].sessionIds[0]];
  assert.equal(failedBackup.agentId, 'backup', 'failure is attributed to the adapter actually attempted');
  assert(failedBackup.runtime?.runId, 'pre-start failure retains its owned local run for notification lookup');
  assert.equal(failedBackup.source, undefined, 'local run identity must not fabricate source acceptance');
  assert.equal(failedBackup.runtime?.acceptedAt, undefined);
  assert(!snapshot.collaboration!.executionLinks!.some(link => link.sessionId === failedBackup.id), 'failed preflight is not a source admission');

  const unsafe = (await source.createIdea('拒绝无凭证换身份')).taskId;
  driver.fallbackNext = 'backup-c'; driver.omitFallbackProof = true;
  const unsafeResult = await source.dispatch(unsafe, 'primary'); driver.omitFallbackProof = false;
  assert(!unsafeResult.ok);
  const unknownId = (await source.load()).tasks[unsafe].sessionIds[0], beforeUnknown = driver.calls.length;
  assert(!(await source.load()).collaboration!.executionLinks!.some(link => link.sessionId === unknownId), 'unknown identity does not invent provenance');
  assert.equal((await source.handoffSession(unknownId, 'backup')).ok, false);
  assert.equal(driver.calls.length, beforeUnknown, 'unknown acceptance cannot be replayed on another provider');
  const recoveredBackup = driver.records.at(-1)!;
  assert(!(await source.reconcile(unknownId)).ok, 'a changed connection still needs its verified fallback receipt');
  recoveredBackup.tool = 'claude';
  recoveredBackup.fallback = { fromConnectionId: 'primary-c', toConnectionId: 'backup-c', reason: '已取得原始启动前检查回执', acceptanceNotSent: true };
  assert((await source.reconcile(unknownId)).ok);
  snapshot = await source.load();
  assert.equal(snapshot.sessions[unknownId].agentId, 'backup');
  assert.equal(snapshot.collaboration!.runs[snapshot.sessions[unknownId].runtime!.collaboration!.runId].executor, 'backup');
  assert.equal(driver.calls.length, beforeUnknown, 'reconciliation attaches the existing backup source without replay');

  const handoffTask = (await source.createIdea('运行中明确交接')).taskId;
  assert((await source.setTaskAttachments(project, handoffTask, [attachment])).ok);
  const priorChild = (await source.addManualSubtask(handoffTask, handoffTask, '已独立留存的笔记')).itemId!;
  await submitAndReviewOutput(source,{ taskId: handoffTask, workItemId: priorChild, title: '已完成的笔记', body: '保留这段成果', status: 'published'});
  const started = await source.dispatch(handoffTask, 'primary');
  assert(started.ok);
  const originalSnapshot = await source.load(), originalId = originalSnapshot.tasks[handoffTask].sessionIds[0], original = originalSnapshot.sessions[originalId], originalRun = original.runtime!.runId!;
  driver.emit(originalRun, { reply: { id: 'real-reply', text: '完成了第一部分，文件已保存。' }, tokens: 88 });
  await source.flushRuntime();
  const oldIdentity = structuredClone((await source.load()).sessions[originalId].source);
  let callCount = driver.calls.length;
  driver.controlError = true;
  assert(!(await source.handoffSession(originalId, 'backup')).ok);
  assert.equal(driver.calls.length, callCount, 'failed stop never starts a competing writer');
  driver.controlError = false; driver.stopConfirmed = false;
  assert(!(await source.handoffSession(originalId, 'backup')).ok);
  assert.equal(driver.calls.length, callCount, 'status paused without confirmed process exit is insufficient');
  driver.stopConfirmed = true;
  driver.prepareAttachments = async () => { throw new Error('附件暂时无法读取'); };
  const attachmentsBlocked = await source.handoffSession(originalId, 'backup');
  assert(!attachmentsBlocked.ok && attachmentsBlocked.message?.includes('附件未能交付'));
  assert.equal(driver.calls.length, callCount, 'failed handoff attachment delivery cannot create a replacement execution');
  assert.equal((await source.load()).sessions[originalId].runtime!.handedOffTo, undefined);
  driver.prepareAttachments = prepare;
  const otherProject = (await source.createProject({ name: '查看另一个项目' })).projectId!;
  await source.switchProject(project);
  driver.onStop = async () => {
    assert(!(await source.controlSession(originalId, 'resume')).ok, 'original cannot resume during the handoff lock');
    return source.switchProject(otherProject);
  };
  const results = await Promise.all([source.handoffSession(originalId, 'backup'), source.handoffSession(originalId, 'backup')]);
  driver.onStop = undefined;
  assert(results.every(result => result.ok), JSON.stringify(results));
  assert.equal(driver.calls.length, callCount + 1, 'double-click handoff launches exactly one new execution');
  assert.equal((await source.load()).project.id, otherProject, 'background handoff never changes navigation');
  snapshot = (await source.listProjects()).find(value => value.project.id === project)!;
  const next = snapshot.sessions[results[0].sessionId!];
  assert.notEqual(next.id, originalId); assert.notEqual(next.source?.sessionId, oldIdentity?.sessionId);
  assert.equal(next.taskId, handoffTask); assert.equal(next.agentId, 'backup');
  assert.equal(next.runtime?.predecessorSessionId, originalId);
  assert.equal(snapshot.sessions[originalId].runtime?.handedOffTo, next.id);
  assert.deepEqual(driver.resolutions.at(-1), { runId: originalRun, successorRunId: next.runtime!.runId });
  assert.equal(snapshot.sessions[originalId].runtime?.incident?.resolvedReason, 'handed_off');
  assert.equal(snapshot.sessions[originalId].linkedAsHistory, true);
  assert.equal(snapshot.sessions[originalId].tokens, 88);
  const originalBinding = original.runtime!.collaboration!, nextBinding = next.runtime!.collaboration!;
  assert.notEqual(originalBinding.runId, nextBinding.runId);
  assert.notEqual(originalBinding.contextPackageId, nextBinding.contextPackageId);
  assert(nextBinding.claimEpoch > originalBinding.claimEpoch);
  assert.equal(snapshot.collaboration!.runs[originalBinding.runId].status, 'cancelled', 'confirmed stop fences the predecessor claim');
  assert.equal(snapshot.collaboration!.tasks[handoffTask].activeRunId, nextBinding.runId);
  assert.equal(snapshot.collaboration!.runs[nextBinding.runId].executor, 'backup');
  assert.equal(snapshot.collaboration!.executionLinks!.filter(link => link.taskId === handoffTask && !link.workItemId).length, 2, 'each actual handoff admission appends its own source link');
  assert.equal(snapshot.collaboration!.runs[originalBinding.runId].usageFinal, undefined, 'a stop receipt is not a final billing receipt');
  assert(projectCommittedTokens(snapshot) >= snapshot.collaboration!.runs[originalBinding.runId].reservedTokens + snapshot.collaboration!.runs[nextBinding.runId].reservedTokens);
  const nextContext = snapshot.collaboration!.contextPackages.find(context => context.id === nextBinding.contextPackageId)!;
  assert.equal(nextContext.prompt, driver.calls.at(-1)!.prompt);
  assert.equal(prepared.at(-1)!.connectionId, 'backup-c', 'manual handoff revalidates and prepares attachments for the explicit destination');
  assert.match(nextContext.prompt, /\/shared\/\.quandeck\/attachments\/handoff-input\.txt/);
  assert.equal(nextContext.hash, hashText(nextContext.prompt));
  assert.equal(nextContext.estimatedTokens, estimateTokens(nextContext.prompt));
  assert.equal(nextContext.tokenBudget, 6000, 'handoff is complete within the bounded context or dispatch is refused');
  assert(!nextContext.prompt.includes(JSON.stringify(originalBinding)), 'old submission authority is not included in the new execution prompt');
  assert.equal(snapshot.sessions[originalId].rounds[0].reply, '完成了第一部分，文件已保存。');
  assert.deepEqual(snapshot.sessions[originalId].source, oldIdentity);
  assert(driver.calls.at(-1)!.prompt.includes('保留这段成果'));
  assert(driver.calls.at(-1)!.prompt.includes('完成了第一部分'));
  assert.deepEqual(driver.calls.at(-1)!.allowedFallbackConnectionIds, [], 'explicit target must not silently change again');
  callCount = driver.calls.length;
  assert(!(await source.controlSession(originalId, 'resume')).ok);
  assert(!(await source.retryDispatch(originalId)).ok);
  assert.equal(driver.calls.length, callCount);
  assert((await source.handoffSession(originalId, 'backup')).ok);
  assert.equal(driver.calls.length, callCount, 'repeating a completed handoff returns its persisted successor');
  driver.emit(originalRun, { submission: { schemaVersion: RUNTIME_SUBMISSION_VERSION, idempotencyKey: 'late-original', binding: originalBinding, kind: 'result', payload: { title: 'Late original result', body: 'Old execution must not submit into the successor claim' } } });
  await source.flushRuntime();
  snapshot = (await source.listProjects()).find(value => value.project.id === project)!;
  assert.equal(snapshot.sessions[originalId].runtime!.submissionReceipts!.at(-1)!.code, 'STALE_CLAIM');
  assert.equal(snapshot.collaboration!.tasks[handoffTask].activeRunId, nextBinding.runId);
  assert.equal(snapshot.collaboration!.tasks[handoffTask].status, 'running');
  await source.switchProject(project);
  const candidateTask = (await source.createIdea('待验收不能被交接绕过')).taskId;
  assert((await source.dispatch(candidateTask, 'primary')).ok);
  const candidateSession = (await source.load()).tasks[candidateTask].sessionIds[0];
  await source.saveTaskOutput({ taskId: candidateTask, title: '候选成果', body: '等待负责人验收', status: 'published' });
  callCount = driver.calls.length;
  assert(!(await source.handoffSession(candidateSession, 'backup')).ok);
  assert.equal(driver.calls.length, callCount, 'handoff cannot silently reopen a candidate awaiting review');
  source.dispose();
}
async function pendingDeliveryHandoff() {
  memory.clear();
  const base = new LocalWorkdeckDataSource(), driver = new Driver(), api = createRuntimeDataSource(base,driver);
  const projectId = (await api.createProject({name:'候选交接'})).projectId!;
  for (const id of ['primary','backup']) {
    await api.registerAgent({id,name:id,short:id,color:'#123456'});
    await api.bindRuntimeConnection(id,{tool:id==='primary'?'codex':'claude',connectionId:id,projectPath:'/project'});
  }
  const {taskId} = await api.createIdea('继续已失败任务中的人工成果');
  const started = await api.dispatch(taskId,'primary');
  assert(started.ok);
  const startSnapshot = await api.load();
  const original = startSnapshot.sessions[startSnapshot.tasks[taskId].sessionIds[0]];
  driver.emit(original.runtime!.runId!,{status:'done',submission:{schemaVersion:RUNTIME_SUBMISSION_VERSION,
    idempotencyKey:'initial-result',binding:original.runtime!.collaboration!,kind:'result',
    payload:{title:'初版',body:'交付的第一版',sourceIds:[]}}});
  await api.flushRuntime();
  const first = (await api.load()).collaboration!.tasks[taskId];
  assert.equal(first.status,'in_review');
  const reopen = await api.collaborate({projectId,taskId,type:'reopen',expectedVersion:first.version,
    idempotencyKey:'continue-editing',payload:{reason:'继续修订原成果'}});
  assert(reopen.ok);
  driver.rejectNext = true;
  const failure = await api.dispatch(taskId,'primary');
  assert(!failure.ok);
  // listRuns reports the first turn’s durable stop separately from the failed resumed turn.
  driver.records[0].stoppedConfirmed=true;
  assert.equal((await api.load()).tasks[taskId].sessionIds.at(-1),original.id);
  const saved = await api.saveTaskOutput({taskId,title:'人工补充版',body:'这份待审核的人工版本包含后续安排',status:'published'});
  assert(saved.ok,saved.message);
  const snapshot = await api.load();
  const id = pendingHandoffSubmission(snapshot,snapshot.sessions[original.id]);
  assert(id && id===snapshot.collaboration!.tasks[taskId].latestSubmissionId,'failed attempt with newer human candidate can hand off');
  assert.equal(snapshot.collaboration!.artifacts.at(-1)!.version,2);
  assert.equal(snapshot.collaboration!.submissions.at(-1)!.actor,'human');
  const history = {artifacts:snapshot.collaboration!.artifacts,submissions:snapshot.collaboration!.submissions,reviews:snapshot.collaboration!.reviews};
  const controls = driver.controls.length, calls = driver.calls.length;
  for (const pin of [undefined,first.latestSubmissionId]) assert(!(await api.handoffSession(original.id,'backup',pin)).ok);
  assert(!(await api.handoffSession(original.id,'unconfigured',id)).ok);
  const record = driver.records.at(-1)!;
  record.stoppedConfirmed=false;
  assert(!(await api.handoffSession(original.id,'backup',id)).ok);
  record.stoppedConfirmed=true;
  const competing = {...record,runId:'another-writer',dispatchId:'unresolved-admission',acceptance:'unknown' as const,stoppedConfirmed:false};
  driver.records.push(competing);
  assert(!(await api.handoffSession(original.id,'backup',id)).ok);
  driver.records.pop();
  const guarded = structuredClone(snapshot);
  guarded.collaboration!.tasks[taskId].archived=true;
  assert.equal(pendingHandoffSubmission(guarded,guarded.sessions[original.id]),undefined);
  guarded.collaboration!.tasks[taskId].archived=false;
  guarded.collaboration!.tasks[taskId].status='done';
  assert.equal(pendingHandoffSubmission(guarded,guarded.sessions[original.id]),undefined);
  assert.equal(driver.calls.length,calls);
  assert.equal(driver.controls.length,controls,'invalid handoffs do not stop any original run');
  driver.rejectNext=true;
  assert(!(await api.handoffSession(original.id,'backup',id)).ok);
  assert.equal((await api.load()).collaboration!.tasks[taskId].status,'in_review','a rejected successor leaves the candidate reviewable');
  const [sent, duplicate] = await Promise.all([api.handoffSession(original.id,'backup',id),api.handoffSession(original.id,'backup',id)]);
  assert(sent.ok,sent.message);
  assert.equal(duplicate.sessionId,sent.sessionId);
  assert.equal(driver.calls.length,calls+2,'one rejected attempt and one accepted attempt');
  const final = await api.load();
  assert.deepEqual({artifacts:final.collaboration!.artifacts,submissions:final.collaboration!.submissions,reviews:final.collaboration!.reviews},history);
  assert.equal(final.sessions[sent.sessionId!].agentId,'backup');
  assert.equal(final.collaboration!.tasks[taskId].status,'running');
  assert(driver.calls.at(-1)!.prompt.includes(id) && driver.calls.at(-1)!.prompt.includes('这份待审核的人工版本包含后续安排'));
  assert.equal(driver.calls.at(-1)!.sourceSessionId,undefined,'new executor gets its own source session');
  const {taskId:changedTask} = await api.createIdea('交接准备期间收到新版');
  driver.rejectNext=true;
  await api.dispatch(changedTask,'primary');
  const firstCandidate = await api.saveTaskOutput({taskId:changedTask,title:'第一份',body:'待接手',status:'published'});
  assert(firstCandidate.ok);
  const beforeChange=await api.load(), changedSession=beforeChange.tasks[changedTask].sessionIds[0];
  const beforePin=pendingHandoffSubmission(beforeChange,beforeChange.sessions[changedSession]);
  assert(beforePin);
  const originalList=driver.listRuns;
  const replaceBeforeAdmission = async () => {
    driver.listRuns=originalList;
    const replaced=await api.saveTaskOutput({id:firstCandidate.outputId,taskId:changedTask,title:'新版',body:'更新的候选',status:'published'});
    assert(replaced.ok,replaced.message);
    return driver.records;
  };
  // RuntimeDriver allows a Promise for listRuns. All other fixture operations are synchronous.
  Object.assign(driver,{listRuns:replaceBeforeAdmission});
  const callsBeforeRace=driver.calls.length;
  assert(!(await api.handoffSession(changedSession,'backup',beforePin)).ok);
  assert.equal(driver.calls.length,callsBeforeRace);
  const afterChange=await api.load();
  assert.equal(afterChange.collaboration!.tasks[changedTask].status,'in_review');
  assert.notEqual(afterChange.collaboration!.tasks[changedTask].latestSubmissionId,beforePin);
  api.dispose();
}

async function managedHealthIntegration() {
  memory.clear();
  const base = new LocalWorkdeckDataSource(), driver = new Driver(), source = createRuntimeDataSource(base, driver);
  const projectId = (await source.createProject({ name: '健康与成果整合' })).projectId!;
  await source.registerAgent({ id: 'primary', name: '主用', short: '主用', color: '#123456' });
  await source.registerAgent({ id: 'backup', name: '备用', short: '备用', color: '#654321' });
  await source.bindRuntimeConnection('primary', { tool: 'codex', connectionId: 'origin', projectPath: '/results' });
  await source.bindRuntimeConnection('backup', { tool: 'claude', connectionId: 'target', projectPath: '/results' });
  assert((await source.collaborate({ projectId, idempotencyKey: 'wide-policy', type: 'set_policy', payload: { maxParallel: 20, projectTokens: 1000000 } })).ok);
  const taskId = (await source.createIdea('来源必须跟随原始成果')).taskId;
  const first = await source.dispatch(taskId, 'primary'); assert(first.ok, first.message);
  let snapshot = await source.load();
  const original = snapshot.sessions[snapshot.tasks[taskId].sessionIds.at(-1)!], originalBinding = original.runtime!.collaboration!;
  driver.emit(original.runtime!.runId!, { status: 'done', tokens: 120, submission: { schemaVersion: RUNTIME_SUBMISSION_VERSION, idempotencyKey: 'original-candidate', binding: originalBinding, kind: 'result', payload: { title: '原始成果', body: '经过负责人核对的原始资料', sourceIds: [] } } });
  await source.flushRuntime(); snapshot = await source.load();
  const originalSubmission = snapshot.collaboration!.tasks[taskId].latestSubmissionId!;
  const accepted = await source.collaborate({ projectId, taskId, type: 'review', idempotencyKey: 'accept-original', expectedVersion: snapshot.collaboration!.tasks[taskId].version, payload: { submissionId: originalSubmission, verdict: 'accepted', note: '负责人完成核对', checks: snapshot.collaboration!.specs.find(spec => spec.key === taskId)!.criteria.map(() => true) } });
  assert(accepted.ok, accepted.message);
  snapshot = await source.load();
  const artifactId = snapshot.collaboration!.tasks[taskId].acceptedArtifactId!;
  const integration = await source.integrate({ projectId, type: 'create', idempotencyKey: 'integrate-original', payload: { title: '汇总原始成果', sourceIds: [artifactId] } });
  assert(integration.ok, integration.message);
  snapshot = await source.load();
  const pinned = structuredClone(inspectIntegration(snapshot, integration.draftId!).revision.sourcePins), originalArtifact = structuredClone(snapshot.collaboration!.artifacts.find(artifact => artifact.id === artifactId)!);
  const originalLink = structuredClone(snapshot.collaboration!.executionLinks!.find(link => link.runId === originalBinding.runId)!);
  assert.equal(pinned[0].sourceSessionId, original.source!.sessionId);
  assert.equal(pinned[0].runId, originalBinding.runId);
  assert((await source.collaborate({ projectId, taskId, type: 'reopen', idempotencyKey: 'reopen-for-update', expectedVersion: snapshot.collaboration!.tasks[taskId].version, payload: { reason: '明确要求修订' } })).ok);
  const revision = await source.dispatch(taskId, 'primary'); assert(revision.ok, revision.message);
  const revisionSessionId = (await source.load()).tasks[taskId].sessionIds.at(-1)!;
  assert.notEqual(revisionSessionId,original.id,'a new execution must not overwrite the closed execution');
  assert.equal(driver.calls.at(-1)!.sourceSessionId,undefined,'a reopened task rebuilds context without resuming a closed provider session');
  assert.equal((await source.load()).sessions[original.id].runtime?.retiredOnReopen,true);
  const handoff = await source.handoffSession(revisionSessionId, 'backup'); assert(handoff.ok, handoff.message);
  snapshot = await source.load();
  const successor = snapshot.sessions[handoff.sessionId!];
  assert.equal(snapshot.collaboration!.executionLinks!.filter(link => link.taskId === taskId).length, 3);
  assert.deepEqual(snapshot.collaboration!.executionLinks!.find(link => link.runId === originalBinding.runId), originalLink);
  assert.deepEqual(snapshot.collaboration!.artifacts.find(artifact => artifact.id === artifactId), originalArtifact);
  assert.deepEqual(inspectIntegration(snapshot, integration.draftId!).revision.sourcePins, pinned, 'new attempts do not redirect already pinned artifact sources');
  assert.notEqual(pinned[0].sourceSessionId, successor.source!.sessionId);
  const linksBeforeReplay = structuredClone(snapshot.collaboration!.executionLinks);
  assert((await source.reconcile(successor.id)).ok);
  assert((await source.reconcile(successor.id)).ok);
  assert((await source.syncRuntime()).ok);
  assert.deepEqual((await source.load()).collaboration!.executionLinks, linksBeforeReplay, 'reconciliation and restart receipts do not append or rewrite links');

  // Reviewing is its own task. A handoff must keep the original candidate pinned,
  // and its new opinion must not become user acceptance of that candidate.
  const candidateTask = (await source.createIdea('独立复核的交接')).taskId;
  const candidate = await source.dispatch(candidateTask, 'primary'); assert(candidate.ok, candidate.message);
  snapshot = await source.load(); const candidateSession = snapshot.sessions[snapshot.tasks[candidateTask].sessionIds.at(-1)!];
  driver.emit(candidateSession.runtime!.runId!, { status: 'waiting_reply', submission: { schemaVersion: RUNTIME_SUBMISSION_VERSION, idempotencyKey: 'review-candidate', binding: candidateSession.runtime!.collaboration!, kind: 'result', payload: { title: '待复核的内容', body: '复核必须读取这个候选版本', sourceIds: [] } } });
  await source.flushRuntime(); snapshot = await source.load();
  const candidateId = snapshot.collaboration!.tasks[candidateTask].latestSubmissionId!;
  const review = await source.startReview(candidateId, 'primary'); assert(review.ok, review.message);
  assert.deepEqual(driver.calls.at(-1)!.allowedFallbackConnectionIds, [], 'review selection never silently changes the reviewer');
  const handedReview = await source.handoffSession(review.sessionId!, 'backup'); assert(handedReview.ok, handedReview.message);
  snapshot = await source.load(); const reviewer = snapshot.sessions[handedReview.sessionId!], reviewBinding = reviewer.runtime!.collaboration!;
  assert.equal(reviewer.runtime!.reviewSubmissionId, candidateId);
  assert.equal(reviewer.runtime!.purpose, 'review');
  const reviewContext = snapshot.collaboration!.contextPackages.find(context => context.id === reviewBinding.contextPackageId)!;
  const candidateSource = reviewContext.sources.find(value => value.freshness === 'candidate')!;
  assert.equal(candidateSource.excerpt, '复核必须读取这个候选版本');
  const humanReviewCount = snapshot.collaboration!.reviews.length;
  driver.emit(reviewer.runtime!.runId!, { status: 'done', submission: { schemaVersion: RUNTIME_SUBMISSION_VERSION, idempotencyKey: 'review-after-handoff', binding: reviewBinding, kind: 'result', payload: { title: '复核意见', body: '已逐条检查，但仍需负责人验收', sourceIds: [candidateSource.id] } } });
  await source.flushRuntime(); snapshot = await source.load();
  assert.equal(snapshot.sessions[reviewer.id].runtime!.submissionReceipts!.at(-1)!.ok, true);
  assert.equal(snapshot.collaboration!.tasks[candidateTask].status, 'in_review');
  assert.equal(snapshot.collaboration!.reviews.length, humanReviewCount);

  // Integration reviews and new backup executions share concurrency limits.
  const limitedProject = (await source.createProject({ name: '共享调用限额' })).projectId!;
  await source.bindRuntimeConnection('primary', { tool: 'codex', connectionId: 'limited-primary', projectPath: '/limited' });
  await source.bindRuntimeConnection('backup', { tool: 'claude', connectionId: 'limited-backup', projectPath: '/limited' });
  const limitedTask = (await source.createIdea('共享限额不能被交接绕过')).taskId;
  const limitedStart = await source.dispatch(limitedTask, 'primary'); assert(limitedStart.ok, limitedStart.message);
  snapshot = await source.load(); const limitedSession = snapshot.sessions[snapshot.tasks[limitedTask].sessionIds.at(-1)!], reserved = snapshot.collaboration!.runs[limitedSession.runtime!.collaboration!.runId].reservedTokens;
  base.mutateRuntimeProject(limitedProject, d => { ensureIntegration(d).reviewJobs = { 'pending-review': { id: 'pending-review', draftId: 'fixture-draft', revisionId: 'fixture-revision', fingerprint: 'fixture', status: 'running', createdAt: new Date().toISOString(), reservedTokens: reserved, actualTokens: null, usageFinal: false } }; });
  assert((await source.collaborate({ projectId: limitedProject, type: 'set_policy', idempotencyKey: 'one-call', payload: { maxParallel: 1 } })).ok);
  const beforeLimit = driver.calls.length;
  const afterBilling = await source.handoffSession(limitedSession.id, 'backup');
  assert(afterBilling.ok, afterBilling.message);
  assert.equal(driver.calls.length, beforeLimit + 1, 'legacy project cap does not reject an explicit handoff');
  snapshot = await source.load();
  assert.equal(snapshot.sessions[limitedSession.id].runtime!.handedOffTo, afterBilling.sessionId);
  assert.equal(driver.calls.at(-1)?.budget, undefined, 'managed runs let the source Agent handle limits');
  assert((await source.collaborate({ projectId: limitedProject, type: 'set_policy', idempotencyKey: 'small-context', payload: { contextTokens: 256, projectTokens: 1000000 } })).ok);
  const beforeContext = driver.calls.length;
  const contextBlocked = await source.handoffSession(afterBilling.sessionId!, 'primary');
  assert(contextBlocked.ok, JSON.stringify(contextBlocked));
  assert.equal(driver.calls.length, beforeContext + 1, 'legacy context limits do not block handoff');
  source.dispose();
}
async function testRelayAdmissionTimeout() {
  memory.clear();
  const base=new LocalWorkdeckDataSource();
  const driver=Object.assign(new Driver(),{relayTasks:true});
  const source=createRuntimeDataSource(base,driver);
  try {
    const projectId=(await source.createProject({name:'会场准备'})).projectId!;
    await source.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#123456'});
    await source.bindRuntimeConnection('codex',{tool:'codex',connectionId:'relay',projectPath:'/project'});
    const taskId=(await source.createTaskWithAttachments('核实入场时间',[],projectId)).taskId!;
    await source.addTaskInput(projectId,taskId,'请按修改后的时间整理','time');
    const current=async()=> (await base.getProjectSnapshot(projectId))!;
    const run=driver.run.bind(driver);
    const legacy='源端 account/read 超时，受理结果未知';
    driver.run=async input=>{
      driver.rejectNext='serialized';
      try { return await run(input); } catch {
        driver.records.at(-1)!.sessionId='runtime-container';
        throw Error('Agent 连接准备超时（account/read）');
      }
    };
    const result=await source.dispatchProjectTask(projectId,taskId,'codex');
    assert.equal(result.ok,false);
    const sessionId=result.sessionId!;
    const record=driver.records[0];
    const verify=async()=>{
      const state=await current(), session=state.sessions[sessionId];
      assert.equal(session.runtime?.runId,record.runId);
      assert.equal(session.runtime?.stoppedConfirmed,true);
      assert.equal(session.dispatchPhase,'rejected');
      assert.equal(session.source,undefined);
      assert.equal(session.runtime?.acceptedAt,undefined);
      assert.match(session.failure!,/Codex.*账户.*超时.*未发送/);
      assert.doesNotMatch(session.failure!,/account\/read|受理结果未知/);
      assert.ok(canRetryDispatch(session));
      assert.equal(taskEndIssue(state,taskId),undefined);
      assert.equal(analysisAdmission(state,state.tasks[taskId]).retrySession?.id,sessionId);
      const branch=buildProjectBranches(state).find(b=>b.taskId===taskId)!;
      assert.equal(branch.status,'未发送');
      assert.equal(branch.row.problem,session.failure);
    };
    await verify();
    assert.equal(result.message,(await current()).sessions[sessionId].failure);
    // Startup reconciliation repairs the old record only with a matching stop receipt.
    base.mutateRuntimeProject(projectId,d=>{
      const session=d.sessions[sessionId];
      delete session.runtime!.runId;
      delete session.runtime!.stoppedConfirmed;
      session.failure=legacy;
    });
    const saved=structuredClone(record);
    for (const change of [{stoppedConfirmed:false},{acceptance:'unknown' as const},{connectionId:'another'},{taskId:'another'},{acceptedAt:new Date().toISOString()}]) {
      Object.assign(record,saved,change);
      await source.syncRuntime();
      const state=await current();
      assert.equal(canRetryDispatch(state.sessions[sessionId]),false);
      assert.ok(taskEndIssue(state,taskId));
      assert.equal((await source.retryDispatch(sessionId)).ok,false);
      assert.equal(driver.calls.length,1);
    }
    Object.assign(record,saved);
    await source.syncRuntime();
    await source.syncRuntime();
    await verify();
    assert.equal(driver.calls.length,1,'recovery does not submit user content');
    driver.run=run;
    const retries=await Promise.all([source.retryDispatch(sessionId),source.retryDispatch(sessionId)]);
    assert.ok(retries.every(response=>response.ok));
    assert.equal(driver.calls.length,2);
    assert.equal(driver.calls[1].taskId,taskId);
    assert.match(driver.calls[1].prompt,/请按修改后的时间整理/);
    assert.notEqual(driver.calls[1].dispatchId,driver.calls[0].dispatchId);
    assert.equal(driver.calls[1].sourceSessionId,undefined);
    assert.equal((await source.retryDispatch(sessionId)).ok,false,'a stale retry cannot race a new accepted attempt');
    assert.equal(driver.calls.length,2);
  } finally {source.dispose();}
}
async function testDiscardFailedRelay() {
  memory.clear();
  const base=new LocalWorkdeckDataSource();
  const driver=Object.assign(new Driver(),{relayTasks:true});
  const source=createRuntimeDataSource(base,driver);
  try {
    const projectId=(await source.createProject({name:'中断任务'})).projectId!;
    await source.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#123456'});
    await source.bindRuntimeConnection('codex',{tool:'codex',connectionId:'relay',projectPath:'/project'});
    const read=async()=> (await base.getProjectSnapshot(projectId))!;
    const taskId=(await source.createTaskWithAttachments('核实开放时间',[],projectId)).taskId!;
    driver.rejectNext='serialized';
    const failed=await source.dispatchProjectTask(projectId,taskId,'codex');
    assert.equal(failed.ok,false);
    const before=await read(),sessionId=failed.sessionId!,session=before.sessions[sessionId];
    const record=driver.records[0],version=before.collaboration!.tasks[taskId].version;
    assert.equal(session.status,'failed');
    assert.equal(session.dispatchPhase,'rejected');
    assert.equal(session.runtime!.runId,record.runId,'relay stores a stopped rejection without restarting');
    assert.equal(session.runtime!.stoppedConfirmed,true);
    assert.equal(session.source,undefined);
    assert.equal(canRetryDispatch(session),true);
    const target=interruptedDispatch(before,taskId)!;
    assert.deepEqual(target,{sessionId,dispatchId:record.dispatchId});
    const discard=()=>source.endTask(projectId,taskId,'  取消本次核实  ',version,target);
    assert.equal((await source.endTask(projectId,taskId,'',version+1,target)).ok,false);
    assert.equal((await source.endTask(projectId,taskId,'',version,{...target,dispatchId:'old'})).ok,false);
    assert.equal((await source.endTask(projectId,taskId,'',undefined,target)).ok,false);
    // A 0.34.167 relay persisted the failure but left the stop receipt in the
    // runtime store. In particular, the temporary container is not a source.
    record.sessionId='temporary-runtime-container';
    const legacy=()=>base.mutateRuntimeProject(projectId,d=>{
      const s=d.sessions[sessionId];
      s.failure='源端 account/read 超时，受理结果未知';
      delete s.runtime!.runId;
      delete s.runtime!.stoppedConfirmed;
    });
    legacy();
    assert.equal((await base.endTask(projectId,taskId,'',version,target)).ok,false);
    for (const invalid of [
      {acceptance:'unknown' as const},{stoppedConfirmed:false},{taskId:'other'},{projectId:'other'},
      {connectionId:'foreign'},{agentId:'other'},{workItemId:'child'},{status:'running' as const},
      {acceptedAt:new Date().toISOString()},{dispatchId:'unrelated'},{runId:''},
    ]) {
      driver.records=[{...record,...invalid}];
      assert.equal((await discard()).ok,false,'no proof from '+JSON.stringify(invalid));
    }
    driver.records=[record,{...record,runId:'second'}];
    assert.equal((await discard()).ok,false,'ambiguous receipt');
    driver.records=[];
    assert.equal((await discard()).ok,false);
    driver.records=[record];
    const held=await read();
    assert.equal(held.tasks[taskId].manualClosure,undefined);
    assert.equal(held.sessions[sessionId].runtime!.stoppedConfirmed,undefined);
    await source.syncRuntime();
    const restored=await read();
    assert.equal(restored.sessions[sessionId].runtime!.stoppedConfirmed,true);
    assert.equal(restored.sessions[sessionId].source,undefined);
    assert.equal(buildProjectBranches(restored).find(b=>b.taskId===taskId)?.status,'未发送');
    assert.match(restored.sessions[sessionId].failure!,/账户信息超时，任务尚未发送/);
    assert.equal(restored.tasks[taskId].manualClosure,undefined,'recovery alone is not consent to discard');
    legacy();
    base.mutateRuntimeProject(projectId,d=>{
      const s=d.sessions[sessionId];
      d.sessions.concurrent={...structuredClone(s),id:'concurrent',status:'running',dispatchPhase:'acknowledged'};
      d.tasks[taskId].sessionIds.push('concurrent');
    });
    assert.equal((await discard()).ok,false,'do not end a later execution');
    base.mutateRuntimeProject(projectId,d=>{
      d.tasks[taskId].sessionIds.pop();
      d.sessions.concurrent.runtime!.workItemId='child';
    });
    assert.equal((await discard()).ok,false,'a child is still active');
    base.mutateRuntimeProject(projectId,d=>{delete d.sessions.concurrent;});
    const result=await discard();
    assert(result.ok,result.message);
    assert((await discard()).ok,'repeat is idempotent');
    assert.equal((await source.endTask(projectId,taskId,'取消本次核实',version)).ok,false);
    const after=await read(),task=after.tasks[taskId],ledger=after.collaboration!;
    assert.deepEqual(task.manualClosure?.discardedDispatch,target);
    assert.equal(task.manualClosure?.discardedReply,undefined);
    assert.equal(task.manualClosure?.note,'取消本次核实');
    assert.equal(task.completion,null);
    assert.equal(ledger.tasks[taskId].status,'cancelled');
    assert.equal(ledger.events.filter(e=>e.type==='task_ended').length,1);
    assert.equal(ledger.events.filter(e=>e.type==='relay_reply_confirmed').length,0);
    assert.equal(deriveProjectActivity(after).entries.filter(e=>e.taskId===taskId).length,0);
    assert.equal(buildProjectBranches(after).find(b=>b.taskId===taskId)?.status,'已废止');
    assert.equal(driver.calls.length,1);
    assert.equal(driver.controls.length,0,'never stop a provisional container or retry implicitly');
    assert.equal((await source.retryDispatch(sessionId)).ok,false);
    assert.equal(driver.calls.length,1);
  } finally {source.dispose();}
}

async function testCompleteReply() {
  memory.clear();
  const base=new LocalWorkdeckDataSource();
  const driver=Object.assign(new Driver(),{relayTasks:true});
  const source=createRuntimeDataSource(base,driver);
  try {
    const projectId=(await source.createProject({name:'确认进展'})).projectId!;
    await source.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#123456'});
    await source.bindRuntimeConnection('codex',{tool:'codex',connectionId:'relay',projectPath:'/project'});
    const read=async()=> (await base.getProjectSnapshot(projectId))!;
    const text='已整理好首场放映总结。\n\n[打开完整报告](<reports/show.html>)';
    async function start(name:string) {
      const taskId=(await source.createTaskWithAttachments(name,[],projectId)).taskId!;
      await source.addTaskInput(projectId,taskId,'汇总现场笔记',name);
      const {sessionId}=await source.dispatchProjectTask(projectId,taskId,'codex');
      const {runId,sessionId:sourceSessionId}=driver.records.at(-1)!;
      const answer=async(id:string)=>{
        driver.emit(runId,{reply:{id,text},status:'waiting_reply',turnCompleted:true});
        await source.flushRuntime();
        const snapshot=await read();
        return confirmRelayReplyCommand(snapshot,taskId,undefined,currentRelayReply(snapshot,taskId)!,true);
      };
      const command=await answer('first');
      assert.equal(command.payload?.complete,true,name);
      return {taskId,sessionId:sessionId!,sourceSessionId,runId,answer,command};
    }
    const {taskId,sessionId,sourceSessionId,runId,answer,command}=await start('整理现场总结');
    const latest=await answer('final');
    const ref={sessionId,runId,roundId:'final'};
    const save=()=>source.collaborate(latest);
    assert.equal((await source.collaborate(command)).ok,false,'new reply supersedes the first one');
    assert.equal((await source.collaborate({...latest,expectedVersion:latest.expectedVersion!+1})).ok,false);
    assert.equal((await source.collaborate({...latest,payload:{...latest.payload,replyHash:'stale'}})).ok,false);
    assert.equal((await base.collaborate(latest)).code,'REPLY_STOP_REQUIRED');
    assert.equal(driver.controls.length,0,'validate the exact result before stopping a live conversation');
    driver.controlError=true;
    assert.equal((await save()).ok,false);
    const failed=await read();
    assert.equal(failed.tasks[taskId].completion,null);
    assert.equal(failed.sessions[sessionId].runtime?.confirmedReplyId,undefined);
    assert.equal(failed.tasks[taskId].personalRecords?.length??0,0);
    driver.controlError=false;
    const [result,concurrent]=await Promise.all([save(),save()]);
    assert(result.ok,result.message);
    assert.equal(concurrent.ok,false);
    assert.equal((await save()).replayed,true);
    assert.deepEqual(driver.controls.at(-1),{runId,action:'stop',payload:{sourceSessionId,confirmReplyId:'final',projectId,taskId}});
    assert.equal(driver.controls.length,2);
    const snapshot=await read(),ledger=snapshot.collaboration!,task=snapshot.tasks[taskId];
    assert.equal(task.personalRecords?.length,1);
    const record=task.personalRecords![0];
    assert.deepEqual(record.progressOrigin,{kind:'reply',...ref});
    assert.equal(record.text,'已整理好首场放映总结。');
    assert.deepEqual(task.completion,{reason:'reply',at:record.at,progressId:record.id});
    assert.equal(task.manualClosure,undefined);
    assert.equal(ledger.tasks[taskId].status,'done');
    assert.equal(ledger.tasks[taskId].version,latest.expectedVersion!+1);
    assert.equal(ledger.tasks[taskId].acceptedArtifactId,undefined);
    assert.equal(ledger.reviews.length+ledger.submissions.length,0);
    for(const type of ['relay_reply_confirmed','task_progress_recorded','task_completed_by_reply']){
      assert.deepEqual(ledger.events.filter(e=>e.taskKey===taskId && e.type===type).map(e=>e.at),[record.at]);
    }
    assert.equal(snapshot.sessions[sessionId].runtime?.stoppedConfirmed,true);
    assert.equal(currentRelayReply(snapshot,taskId)?.round.reply,text,'keep the original document link readable');
    assert.equal(taskCloseouts(snapshot).get(taskId)?.done,true);
    assert.equal(buildProjectBranches(snapshot).find(row=>row.taskId===taskId)?.status,'已完成');
    assert.equal((await source.controlSession(sessionId,'reply',{prompt:'再问一次'})).ok,false);
    assert.equal((await source.dispatchProjectTask(projectId,taskId,'codex')).ok,false);
    await settleTask(source,snapshot,taskId,'reopen');
    const reopened=await read();
    assert.equal(taskCloseouts(reopened).get(taskId)?.done,false);
    assert.equal(currentRelayReply(reopened,taskId),undefined,'cannot consume an earlier result twice');
    assert.equal(reopened.tasks[taskId].personalRecords?.length,1);
    assert.equal((await save()).replayed,true);
    assert.equal((await read()).tasks[taskId].completion,null);
    assert.equal(analysisAdmission(reopened,reopened.tasks[taskId]).mayStart,true);
    assert.ok(!('session' in planTaskContinuation(reopened,{taskId})));
    assert.equal((await source.controlSession(sessionId,'resume')).ok,false,'reopen never revives the old run');
    assert.equal((await source.controlSession(sessionId,'reply',{prompt:'再问一次'})).ok,false);
    assert.equal(driver.controls.length,2);
    const fresh=await source.dispatchProjectTask(projectId,taskId,'codex');
    assert.ok(fresh.ok,fresh.message);
    assert.ok(fresh.sessionId&&fresh.sessionId!==sessionId);
    assert.equal((await read()).tasks[taskId].personalRecords?.[0].id,record.id);
    assert.match(JSON.stringify(driver.calls.at(-1)),/已整理好首场放映总结/,'new execution receives confirmed progress');
    for(const scenario of ['new-reply','permission','no-receipt']){
      const other=await start(scenario);
      driver.stopConfirmed=scenario!=='no-receipt';
      driver.onStop=async()=>{
        if(scenario==='new-reply')driver.emit(other.runId,{reply:{id:'second',text:'更新'},status:'waiting_reply',turnCompleted:true});
        if(scenario==='permission')driver.emit(other.runId,{status:'waiting_permission',request:{id:'pending',kind:'permission',prompt:'是否继续？'}});
      };
      assert.equal((await source.collaborate(other.command)).ok,false,scenario);
      const after=await read();
      assert.equal(after.sessions[other.sessionId].runtime?.confirmedReplyId,undefined);
      assert.equal(after.tasks[other.taskId].personalRecords?.length??0,0);
      assert.equal(after.tasks[other.taskId].completion,null);
      driver.onStop=undefined;
    }
  } finally {source.dispose();}
}
async function testDiscardReply() {
  memory.clear();
  const base=new LocalWorkdeckDataSource();
  const driver=Object.assign(new Driver(),{relayTasks:true});
  const source=createRuntimeDataSource(base,driver);
  try {
    const projectId=(await source.createProject({name:'回复处理'})).projectId!;
    await source.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#123456'});
    await source.bindRuntimeConnection('codex',{tool:'codex',connectionId:'relay',projectPath:'/project'});
    const taskId=(await source.createTaskWithAttachments('核实参观时间',[],projectId)).taskId!;
    await source.addTaskInput(projectId,taskId,'列出博物馆开放时间','hours');
    const {sessionId}=await source.dispatchProjectTask(projectId,taskId,'codex');
    const {runId,sessionId:sourceSessionId}=driver.records[0];
    const read=async()=> (await base.getProjectSnapshot(projectId))!;
    const answer=async(id:string)=>{
      driver.emit(runId,{reply:{id,text:'周二开放'},status:'waiting_reply',turnCompleted:true});
      await source.flushRuntime();
      return relayReplyRef(currentRelayReply(await read(),taskId)!);
    };
    const old=await answer('earlier');
    const ref=await answer('latest');
    const version=(await read()).collaboration!.tasks[taskId].version;
    const discard=()=>source.endTask(projectId,taskId,'  行程有变  ',version,ref);
    assert.equal((await source.endTask(projectId,taskId,'',version,old)).ok,false);
    assert.equal((await source.endTask(projectId,taskId,'',version,{...ref,runId:'wrong-run'})).ok,false);
    assert.equal((await source.endTask(projectId,taskId,'',version+1,ref)).ok,false);
    assert.equal((await source.endTask(projectId,taskId,'',undefined,ref)).ok,false);
    assert.equal((await source.endTask(projectId,taskId,'',version)).ok,false,'ordinary closure still requires a verified stop');
    assert.equal((await base.endTask(projectId,taskId,'',version,ref)).ok,false,'the ledger rejects a live run');
    base.mutateRuntimeProject(projectId,d=>{
      const session=d.sessions[sessionId!];
      d.sessions.other={...structuredClone(session),id:'other',status:'running'};
    });
    assert.equal((await discard()).ok,false,'another execution must be resolved first');
    base.mutateRuntimeProject(projectId,d=>{delete d.sessions.other;});
    assert.equal(driver.controls.length,0);
    driver.controlError=true;
    assert.equal((await discard()).ok,false);
    assert.equal((await read()).tasks[taskId].manualClosure,undefined);
    driver.controlError=false;
    const [result,repeated]=await Promise.all([discard(),discard()]);
    assert(result.ok,result.message);
    assert.equal(repeated.ok,false);
    assert((await discard()).ok,'identical retries do not write a second closure');
    assert.equal((await source.endTask(projectId,taskId,'替换说明',version,ref)).ok,false);
    assert.equal((await source.endTask(projectId,taskId,'行程有变',version,old)).ok,false);
    assert.equal(driver.controls.length,2);
    assert.deepEqual(driver.controls.at(-1),{runId,action:'stop',payload:{sourceSessionId,discardReplyId:ref.roundId,projectId,taskId}});
    const snapshot=await read();
    const task=snapshot.tasks[taskId], ledger=snapshot.collaboration!, session=snapshot.sessions[sessionId!];
    assert.deepEqual(task.manualClosure?.discardedReply,ref);
    assert.equal(task.manualClosure?.note,'行程有变');
    assert.equal(task.completion,null);
    assert.equal(ledger.tasks[taskId].status,'cancelled');
    assert.equal(ledger.tasks[taskId].acceptedArtifactId,undefined);
    assert.equal(ledger.events.filter(e=>e.type==='task_ended').length,1);
    assert.equal(ledger.events.filter(e=>e.type==='relay_reply_confirmed').length,0);
    assert.equal(session.runtime?.confirmedReplyId,undefined);
    assert.equal(session.runtime?.stoppedConfirmed,true);
    assert.equal(currentRelayReply(snapshot,taskId),undefined);
    assert.equal(buildProjectBranches(snapshot).find(row=>row.taskId===taskId)?.status,'已废止');
    assert.equal(taskCloseouts(snapshot).get(taskId)?.root.label,'已废止');
    assert.equal(projectTaskReminders(snapshot,[]).length,0);
    const rows=sourceReplies(snapshot)(task,'hours').receipts;
    const last=rows.find(row=>row.replyTurn?.roundId===ref.roundId)!;
    assert.equal(last.text,'周二开放');
    assert.equal(noteReplyStatus(last,undefined),'已废止');
    assert.equal(isUnreadReceipt(last),false);
    assert.equal(isUnreadReceipt(rows.find(row=>row.replyTurn?.roundId===old.roundId)!),true);
    for (const scenario of ['no-receipt','new-reply']) {
      const id=(await source.createTaskWithAttachments(scenario,[],projectId)).taskId!;
      await source.dispatchProjectTask(projectId,id,'codex');
      const run=driver.records.at(-1)!.runId;
      driver.emit(run,{reply:{id:'first',text:'第一版'},status:'waiting_reply',turnCompleted:true});
      await source.flushRuntime();
      const before=await read();
      driver.stopConfirmed=scenario!=='no-receipt';
      driver.onStop=async()=>{
        if (scenario==='new-reply') driver.emit(run,{reply:{id:'second',text:'更新'},status:'waiting_reply',turnCompleted:true});
      };
      const failed=await source.endTask(projectId,id,'',before.collaboration!.tasks[id].version,relayReplyRef(currentRelayReply(before,id)!));
      assert.equal(failed.ok,false,scenario);
      assert.equal((await read()).tasks[id].manualClosure,undefined);
    }
  } finally { source.dispose(); }
}
async function testNoteWorkRelay(){
  memory.clear();
  const base=new LocalWorkdeckDataSource();
  const driver=Object.assign(new Driver(),{relayTasks:true});
  const source=createRuntimeDataSource(base,driver);
  try{
    const project=(await source.createProject({name:'Community activities'})).projectId!;
    await source.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#123456'});
    await source.bindRuntimeConnection('codex',{tool:'codex',connectionId:'work',projectPath:'/project'});
    const requirement='对照材料整理活动安排';
    const bodies=['## 工作坊原件\n\n'+ '报名记录'.repeat(975)+'第一份尾行','社区展览\n\n'+ '预算对比'.repeat(985)+'第二份尾行'];
    const textSources=bodies.map((body,i)=>({id:'reply:work-'+i,kind:'reply' as const,title:'材料'+i,
      source:'社区项目',at:'2026-09-21T10:00:00Z',body,hash:hashText(body)}));
    const created=await source.createTaskWithAttachments('把选定的结果做成网页',[],project,{
      title:'活动安排',key:noteTaskKey('daily-note',4,'把选定的结果做成网页'),noteSource:{noteId:'daily-note',lineIndex:4},
      continuation:{requirement,sources:[],textSources},
    });
    assert(created.ok,created.message);
    assert.equal(driver.calls.length,0);
    const delivery=await source.dispatchProjectTask(project,created.taskId!,'codex');
    assert(delivery.ok,delivery.message);
    assert.equal(driver.calls.length,1);
    const {prompt,relay}=driver.calls[0];
    assert.equal(relay,true);
    for(const body of bodies)assert.equal(prompt.split(body).length,2);
    assert.match(prompt,/对照材料整理活动安排/);
  }finally{source.dispose();}
}
async function testTaskRelay() {
  memory.clear();
  const base = new LocalWorkdeckDataSource();
  const driver = Object.assign(new Driver(), { relayTasks:true, verifyDeliveryFiles: async () => {throw Error('unexpected evidence verifier');} });
  const source = createRuntimeDataSource(base,driver);
  try {
    const project = (await source.createProject({name:'Agent relay'})).projectId!;
    await source.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#123456'});
    await source.bindRuntimeConnection('codex',{tool:'codex',connectionId:'relay',projectPath:'/project'});
    const task = (await source.createTaskWithAttachments('设计 HTML 原型',[],project)).taskId!;
    const request = '  交付原型与逐项核对记录。\n\n请用原文回复。  ';
    assert((await source.addTaskInput(project,task,request,'first-message')).ok);
    const [first,duplicate] = await Promise.all([source.dispatchProjectTask(project,task,'codex',undefined,true),source.dispatchProjectTask(project,task,'codex')]);
    assert(first.ok && duplicate.ok);
    assert.equal(driver.calls.length,1);
    assert.ok(driver.calls[0].prompt.startsWith('设计 HTML 原型\n\n'+request+'\n\n'));
    assert.match(driver.calls[0].prompt,/项目台账[\s\S]+协作黑板/);
    assert.equal(driver.calls[0].collaboration,undefined);
    assert.equal(driver.calls[0].relay,true);
    const sessionId=first.sessionId!, runId=driver.records[0].runId;
    base.mutateRuntimeProject(project,d=>{
      delete d.sessions[sessionId].runtime!.relay;
      d.sessions[sessionId].runtime!.submissionIssue={code:'EVIDENCE_REQUIRED',messageId:'historic',at:new Date().toISOString(),message:'请附 HTML 原件'};
    });
    await source.syncRuntime();
    const raw='  部分交付。\n\n<quandeck-submission>原文</quandeck-submission>\n  想继续聊吗？  ';
    const secondRaw='原型位于 prototype.html\n核对记录位于 checks.md';
    driver.emit(runId,{reply:{id:'raw-1',text:raw}});
    driver.emit(runId,{reply:{id:'raw-2',text:secondRaw},status:'waiting_reply',turnCompleted:true});
    await source.flushRuntime();
    await source.syncReviewDependencies();
    let snapshot=(await base.getProjectSnapshot(project))!;
    assert.equal(snapshot.sessions[sessionId].runtime!.relay,true);
    assert.equal(snapshot.sessions[sessionId].runtime!.submissionIssue?.code,'EVIDENCE_REQUIRED','old issue remains in historical state');
    assert.equal(sessionSubmissionIssue(snapshot.sessions[sessionId]),undefined);
    assert.deepEqual(snapshot.sessions[sessionId].rounds.map(round=>round.reply),[raw,secondRaw]);
    assert.deepEqual(projectSpaceTaskActivity(snapshot,task).filter(row=>row.relay).map(row=>row.body),[raw,secondRaw]);
    assert.equal(snapshot.collaboration?.submissions.length,0);
    assert.equal(projectTaskReminders(snapshot,[]).length,0);
    assert.equal(driver.controls.length,0,'no automated repair or completion');
    const branch = () => buildProjectBranches(snapshot).find(row => row.taskId === task)!;
    const finalRound = currentRelayReply(snapshot, task)!;
    assert.equal(finalRound.round.reply, secondRaw);
    const mapping=taskOutputMap(snapshot,task).find(row=>row.roundId===finalRound.round.id);
    assert.ok(mapping);
    assert.equal(mapping.pin?.taskKey,task);
    assert.equal(mapping.pin?.projectId,project);
    assert.deepEqual(mapping.sent,snapshot.tasks[task].inputs?.map(item=>item.id));
    assert.equal(branch().status, '回复待确认');
    assert.equal(branch().tone, 'warning');
    const paused = structuredClone(snapshot);
    const pausedSession = paused.sessions[sessionId];
    pausedSession.status = 'paused';
    pausedSession.runtime!.stoppedConfirmed = true;
    assert.equal(currentRelayReply(paused, task), undefined, 'stopping an unfinished turn is not a reply');
    pausedSession.runtime!.reviewWaitInterrupted = true;
    assert.equal(currentRelayReply(paused, task)?.round.id, finalRound.round.id, 'recover a stop after the final reply');
    pausedSession.runtime!.disconnected = true;
    assert.equal(currentRelayReply(paused, task), undefined);
    const command = {
      projectId:project, taskId:task, type:'confirm_relay_reply' as const,
      expectedVersion:snapshot.collaboration!.tasks[task].version,
      idempotencyKey:'human-confirm-final-reply', payload:{sessionId,runId,roundId:finalRound.round.id},
    };
    assert.equal((await source.collaborate({...command,idempotencyKey:'stale-reply',payload:{...command.payload,roundId:'old-round'}})).ok,false);
    assert((await source.collaborate(command)).ok);
    assert((await source.collaborate(command)).ok, 'safe retry');
    snapshot = (await base.getProjectSnapshot(project))!;
    assert.equal(currentRelayReply(snapshot, task)?.confirmed, true);
    assert.equal((await source.endTask(project,task,'',snapshot.collaboration!.tasks[task].version,command.payload)).ok,false);
    assert.equal(driver.controls.length,0,'cannot discard a confirmed reply');
    assert.equal(branch().status, '已确认回复');
    assert.equal(noteQueryOutcome(snapshot,task),undefined,'acknowledging a prototype discussion does not complete the task');
    const queryProject = structuredClone(snapshot);
    const queryTask = queryProject.tasks[task];
    queryTask.owner = 'agent';
    queryTask.title = '查询沿途景点';
    const input = queryTask.inputs!.find(input => input.id === 'first-message')!;
    input.noteSource = {noteId:'source-note',lineIndex:0};
    const specification = queryProject.collaboration!.specs.find(spec => spec.key === task)!;
    specification.goal = queryTask.title;
    const session = queryProject.sessions[sessionId];
    session.runtime!.taskInputIds = [input.id];

    const briefing = structuredClone(queryProject);
    const briefingTask = briefing.tasks[task];
    briefingTask.title = '核实官方公告并交付HTML汇报';
    briefingTask.brief = {background:'',plan:'',criteria:[],deliverable:'能直接打开的完整 HTML 文件。'};
    const absoluteReport = '/workspace/Agent Projects/project-id/gitex-2026-briefing.html';
    const scopedRound = briefing.sessions[sessionId].rounds.at(-1)!;
    scopedRound.reply = [
      '[打开 GITEX GLOBAL 2026 中文 HTML 汇报](<'+absoluteReport+'>)',
      '[附录](reports/appendix.htm)', '[重复](<'+absoluteReport+'>)',
      '[远程](https://example.test/untrusted.html)', '![图片](other.html)',
      '[上级](../other.html)', '[网络共享](//server/report.html)', '[外部协议](custom:report.html)',
    ].join('\n');
    const confirmedChapter = (snapshot:typeof briefing) => projectGuideData(snapshot).chapters.find(chapter=>chapter.confirmedBriefing);
    const beforeBriefing = structuredClone(briefing);
    const chapter = confirmedChapter(briefing)!;
    assert(chapter && chapter.confirmedBriefing);
    const briefingPlan = {id:'briefing-agenda',taskId:task,date:briefing.date,start:'10:00',kind:'fixed' as const,
      title:briefingTask.title,minutes:0,actual:[],timing:'immediate' as const};
    const onHome = structuredClone(briefing);
    onHome.tasks[task].schedulePlanId = briefingPlan.id;
    onHome.plans = [briefingPlan];
    const reportCard = () => homeBoardCards([onHome],[],new Map(),Date.now()).find(card=>card.taskId===task)!;
    const reportEntry = () => scheduleEntries([],[onHome])[0];
    assert.equal(reportCard().state,'done');
    assert.equal(reportEntry().taskUpdate?.status,reportCard().queryLabel);
    assert.equal(reportEntry().done,true);
    assert.equal(reportEntry().completedAt,onHome.collaboration!.events.find(event=>event.type==='relay_reply_confirmed')!.at);
    assert.equal(taskCloseouts(onHome).get(task)!.root.accepted,false);
    const reportEvents = onHome.collaboration!.events;
    onHome.collaboration!.events = reportEvents.filter(event=>event.type!=='relay_reply_confirmed');
    assert.equal(confirmedChapter(onHome),undefined,'missing proof of this run and round');
    assert.notEqual(reportCard().state,'done');
    assert.equal(reportEntry().done,false);
    onHome.collaboration!.events = reportEvents;
    delete onHome.sessions[sessionId].runtime!.confirmedReplyId;
    assert.equal(reportCard().state,'review');
    assert.equal(reportEntry().taskUpdate?.status,'待确认');
    assert.equal(reportEntry().done,false);
    onHome.sessions[sessionId].runtime!.confirmedReplyId = scopedRound.id;
    onHome.collaboration!.tasks[task].status = 'in_review';
    assert.equal(reportCard().state,'review','a formal review takes precedence over acknowledgement');
    assert.equal(reportEntry().done,false);
    assert.equal(chapter.sessionId, sessionId);
    assert.equal(chapter.replyRoundId, scopedRound.id);
    assert.deepEqual(chapter.confirmedBriefing,{runId,files:[{name:'gitex-2026-briefing.html',path:absoluteReport},{name:'appendix.htm',path:'reports/appendix.htm'}]});
    assert.deepEqual(confirmedChapter(structuredClone(briefing)), chapter, 'same confirmed report is available after reopening');
    assert.deepEqual(briefing,beforeBriefing,'reading a confirmed report leaves formal submissions, publications and acceptance untouched');
    for(const template of ['travel','research','notebook'] as const)
      assert.equal(projectGuideData(briefing,undefined,template).chapters.some(row=>row.confirmedBriefing),false);
    const disqualify = (mutate:(snapshot:typeof briefing)=>void) => {
      const other = structuredClone(briefing); mutate(other); assert.equal(confirmedChapter(other),undefined);
    };
    disqualify(s=>{s.sessions[sessionId].runtime!.projectId='another-project';});
    disqualify(s=>{s.sessions[sessionId].runtime!.taskId='another-task';});
    disqualify(s=>{s.tasks[task].sessionIds=[];});
    disqualify(s=>{s.sessions[sessionId].runtime!.confirmedReplyId='another-round';});
    disqualify(s=>{s.sessions[sessionId].runtime!.runId='another-run';});
    disqualify(s=>{s.sessions[sessionId].runtime!.taskInputIds=[];});
    disqualify(s=>{s.sessions[sessionId].rounds.at(-1)!.reply='[外部网页](https://example.test/report.html)';});
    disqualify(s=>{s.tasks[task].title='开发 HTML 编辑器';});
    session.status = 'paused';
    session.runtime!.stoppedConfirmed = true;
    session.runtime!.reviewWaitInterrupted = true;
    const appointment = {id:'query-plan',taskId:task,date:queryProject.date,start:'10:00',kind:'fixed' as const,
      title:queryTask.title,minutes:0,actual:[],timing:'immediate' as const};
    queryTask.schedulePlanId = appointment.id;
    queryProject.plans = [appointment,{...appointment,id:'query-followup',follows:{parentId:appointment.id,progressId:'log'}}];
    const board = () => homeBoardCards([queryProject],[],new Map(),Date.now()).find(card=>card.taskId===task)!;
    const agenda = () => scheduleEntries([],[queryProject]);
    const slots = () => taskCloseouts(queryProject).get(task)!;
    const confirmation = queryProject.collaboration!.events.find(event=>event.type==='relay_reply_confirmed')!;
    assert.equal(agenda().find(e=>'planId' in e && e.planId===appointment.id)?.completedAt,confirmation.at);
    assert.equal(agenda().filter(e=>e.done).length,1,'follow-up appointments retain their own status');
    assert.equal(board().state,'done');
    assert.equal(board().queryLabel,'已完成');
    assert.equal(buildProjectBranches(queryProject).find(branch=>branch.taskId===task)?.status,'已完成');
    assert.equal(slots().root.accepted,false,'conversational acknowledgement never writes an artifact acceptance');
    assert.equal(slots().done,true);
    assert.equal(planFinished(appointment,queryProject),true);
    delete session.runtime!.confirmedReplyId;
    assert.equal(agenda().filter(e=>e.done).length,0);
    assert.equal(board().state,'review');
    assert.equal(board().queryLabel,'回复待确认');
    assert.equal(agenda().find(e=>'planId' in e && e.planId===appointment.id)?.taskUpdate?.status,'待确认');
    session.runtime!.confirmedReplyId = finalRound.round.id;
    const record = queryProject.collaboration!.tasks[task];
    record.status = 'in_review';
    record.latestSubmissionId = 'candidate';
    assert.equal(noteQueryOutcome(queryProject,task),undefined,'official submission must be reviewed');
    assert.equal(slots().root.label,'待验收');
    assert.equal(board().state,'review');
    record.status = 'ready';
    delete record.latestSubmissionId;
    specification.goal = '查询景点，制作并交付 PDF 文件';
    assert.equal(noteQueryOutcome(queryProject,task),undefined,'an explicit file is due even if a query also returned');
    specification.goal = queryTask.title;
    const later = new Date(Date.parse(finalRound.round.at)+60000).toISOString();
    queryTask.inputs!.push({id:'later-request',text:'再查附近的停车场',at:later});
    assert.equal(noteQueryOutcome(queryProject,task),undefined,'a new instruction reopens the work');
    queryTask.inputs!.pop();
    queryProject.collaboration!.events.push({...confirmation,id:'reopen',type:'task_reopened',at:later});
    assert.equal(noteQueryOutcome(queryProject,task),undefined,'reopening invalidates the previous answer for this task');

    assert.equal(snapshot.collaboration!.events.filter(event => event.type === 'relay_reply_confirmed').length, 1);
    assert.equal(snapshot.tasks[task].completion, null);
    assert.equal(snapshot.collaboration!.submissions.length, 0);
    const reply='  确认验收。写回原笔记前，先给我原型地址。  ';
    assert((await source.addTaskInput(project,task,reply,'qps-send-followup')).ok);
    await sendProjectSpaceTaskInput(source,project,task,undefined,'qps-send-followup');
    await sendProjectSpaceTaskInput(source,project,task,undefined,'qps-send-followup');
    assert.equal(driver.calls.length,1);
    assert.equal(driver.controls.length,1);
    assert.equal(driver.controls[0].runId,runId);
    assert.equal(driver.controls[0].payload?.displayPrompt,reply);
    assert.ok(String(driver.controls[0].payload?.prompt).startsWith(reply+'\n\n'));
    assert.match(String(driver.controls[0].payload?.prompt),/项目台账[\s\S]+协作黑板/);
    snapshot=(await base.getProjectSnapshot(project))!;
    assert(taskInputReceipt(snapshot,task,undefined,'qps-send-followup'));
    const approval = {id:'native-approval',kind:'permission' as const,prompt:'允许打开原型文件？'};
    driver.emit(runId,{request:approval,status:'waiting_permission'});
    await source.flushRuntime();
    snapshot=(await base.getProjectSnapshot(project))!;
    assert.equal(projectTaskReminders(snapshot,[])[0]?.reason,approval.prompt);
    assert.equal(currentRelayReply(snapshot, task), undefined);
    assert.equal(branch().status, '待授权');
  } finally { source.dispose(); }
}
async function testTravelRelayReply() {
  memory.clear();
  const base=new LocalWorkdeckDataSource();
  const freshOffer={airline:'Example Air',flightNumber:'ZZ201',stops:0,price:200,currency:'AED',sourceUrl:'https://example.com/dated'};
  const driver=Object.assign(new Driver(),{relayTasks:true});
  const source=createRuntimeDataSource(base,driver);
  try {
    const project=(await source.createProject({name:'Travel card regression'})).projectId!;
    await source.registerAgent({id:'codex',name:'Codex',short:'C',color:'#123456'});
    await source.bindRuntimeConnection('codex',{tool:'codex',connectionId:'travel',projectPath:'/project'});
    const query='下周一从迪拜到香港，查机票';
    const task=(await source.createTaskWithAttachments(query,[],project)).taskId!;
    await source.addTaskInput(project,task,'来自笔记《行程》\n'+query,'origin');
    base.mutateRuntimeProject(project,d=>{d.tasks[task].inputs![0].noteSource={noteId:'test-travel-note',lineIndex:0};});
    const sessionId=(await source.dispatchProjectTask(project,task,'codex')).sessionId!;
    const runId=driver.records[0].runId;
    assert.equal(driver.calls[0].noteSourceTask,true);
    const prompt=driver.calls[0].prompt;
    assert.ok(prompt.startsWith(query+'\n\n'));
    assert.equal(prompt.split('项目台账')[0].split(query).length,2);
    assert.match(prompt,/使用浏览器打开航空公司或订票网站.*含税价.*不要使用 Agent Reach/);
    assert.match(prompt,/当天各程查到的全部班次，含暂无报价的班次/);
    assert.match(prompt,/quandeck-travel[\s\S]+references[\s\S]+项目台账[\s\S]+协作黑板/);
    assert.doesNotMatch(prompt,/逐行读取|每班独立核对|公开订票结果|places:|route:/);
    const card={kind:'flights',from:'DXB',to:'HKG',date:'2027-01-04',offers:[{airline:'Example Air',stops:0}]};
    const answer=(prose:string,cards:unknown[])=>prose+'\n\n```quandeck-travel\n'+JSON.stringify({version:1,cards})+'\n```';
    const schedules=Array.from({length:32},(_,i)=>({...card,offers:[{...freshOffer,flightNumber:'ZZ'+(200+i)}]}));
    assert.equal(readAgentTravelReply(answer('时刻表',schedules)).travelCards?.length,schedules.length);
    const firstAt=new Date().toISOString();
    driver.emit(runId,{reply:{id:'first',text:answer('查到两个候选。',[card])},status:'waiting_reply',turnCompleted:true,at:firstAt});
    await source.flushRuntime();
    const follow='我希望直飞，列出来';
    await source.addTaskInput(project,task,follow,'qps-send-direct');
    await sendProjectSpaceTaskInput(source,project,task,undefined,'qps-send-direct');
    const control=driver.controls.at(-1)!.payload!;
    assert.equal(control.displayPrompt,follow);
    assert.match(String(control.prompt),/项目台账[\s\S]+协作黑板/);
    assert.match(String(control.prompt),/使用浏览器[\s\S]+quandeck-travel/);
    assert.doesNotMatch(String(control.prompt),/逐行读取|每班独立核对|公开订票结果/);
    const places={kind:'places',places:[{name:'海事博物馆',description:'港口历史展厅'}]};
    driver.emit(runId,{reply:{id:'filtered',text:answer('直飞航班如下。',[{...card,directOnly:true,offers:[freshOffer,{...freshOffer,flightNumber:'ZZ203',price:300}]},places])},status:'waiting_reply',turnCompleted:true});
    await source.flushRuntime();
    const state=(await base.getProjectSnapshot(project))!;
    const session=state.sessions[sessionId];
    const latest=session.rounds.at(-1)!;
    assert.equal(latest.reply,'直飞航班如下。');
    assert.deepEqual(latest.travelCards?.map(c=>c.kind),['flights','places']);
    const flight=latest.travelCards?.[0];
    assert.ok(flight?.kind==='flights');
    assert.deepEqual(flight.offers.map(o=>[o.flightNumber,o.price]),[['ZZ201',200],['ZZ203',300]]);
    assert.ok(session.runtime?.publicReplyIds?.includes('first'));
    const initial=state.tasks[task].inputs!.find(i=>i.id==='origin')!;
    const added=state.tasks[task].inputs!.find(i=>i.id==='qps-send-direct')!;
    // Deterministic old-receipt reconstruction across a date change and unrelated pending edits.
    initial.at='2026-12-12T15:00:00Z';added.at='2026-12-13T02:00:00Z';
    session.runtime!.context.capturedAt=initial.at;
    session.rounds[0].at='2026-12-12T15:01:00Z';latest.at='2026-12-13T02:01:00Z';
    session.runtime!.controlDeliveries!['input:qps-send-direct'].at=added.at;
    state.tasks[task].inputs!.push({id:'pending',at:initial.at,text:'UNSENT'}, {id:'future',at:'2027-01-01T00:00:00Z',text:'FUTURE'});
    session.runtime!.taskInputIds!.push('future');
    const events=projectSpaceTaskActivity(state,task).filter(e=>e.kind==='reply' && e.relay);
    assert.equal(events[0].travelRequest,query);
    assert.equal(events[1].travelRequest,follow);
    assert.equal(events[1].travelRequestedAt,initial.at);
    assert.doesNotMatch([events[0].travelContext,events[1].travelContext].join(' '),/FUTURE|UNSENT/);
    assert.match(events[1].travelContext! ,/DXB → HKG 2027-01-04/);
    const notes=[{id:'test-travel-note',title:'行程',body:query,createdAt:initial.at,updatedAt:initial.at,attachments:[],history:[],expansions:[],revision:1}];
    const noteReceipts=projectNoteActivity([state],notes).receipts.get(notes[0].id)?.[0].receipts;
    assert.ok(noteReceipts?.some(r=>r.replyTurn?.roundId==='first'),'a previously published answer remains visible');
    const row=noteReceipts?.find(r=>r.replyTurn?.roundId==='filtered');
    assert.equal(row?.travelRequest,follow);assert.deepEqual(row?.travelCards,latest.travelCards);
    assert.deepEqual(readAgentTravelReply('保留段落\n```quandeck-travel\n{0}\n```'),{reply:'保留段落'});
    assert.equal(readAgentTravelReply(answer('正文',[{kind:'invalid'}])).reply,'正文');
    assert.equal(readAgentTravelReply(answer('示例',[card])+'\n后面仍有原文').travelCards,undefined);
  } finally {source.dispose();}
}
async function testHomeRelayDisposition(){
  for(const action of ['complete','discard','unconfirmed'] as const){
    memory.clear();
    const base=new LocalWorkdeckDataSource();
    const driver=Object.assign(new Driver(),{relayTasks:true});
    const source=createRuntimeDataSource(base,driver);
    try{
      const project=(await source.createProject({name:'日程任务'})).projectId!;
      await source.registerAgent({id:'codex',name:'Codex',short:'C',color:'#123456'});
      await source.bindRuntimeConnection('codex',{tool:'codex',connectionId:'schedule',projectPath:'/project'});
      const task=(await source.createTaskWithAttachments('查看展位',[],project)).taskId!;
      await source.addTaskInput(project,task,'展位平面图','note-review');
      base.mutateRuntimeProject(project,s=>{
        s.tasks[task].inputs![0].noteSource={noteId:'note',lineIndex:1,todoId:'todo'};
      });
      const session=(await source.dispatchProjectTask(project,task,'codex')).sessionId!;
      const runId=driver.records[0].runId;
      driver.emit(runId,{reply:{id:'raw',text:'已确认东侧入口。还需要查看哪层？'},status:'waiting_reply',turnCompleted:true});
      await source.flushRuntime();
      const before=(await base.getProjectSnapshot(project))!;
      assert.equal(before.sessions[session].status,'waiting_reply');
      assert.equal(pendingTaskSessions(before,task).length,1);
      if(action==='unconfirmed'){
        driver.stopConfirmed=false;
        await assert.rejects(settleTask(source,before,task,'complete'),/停止/);
        assert.equal((await base.getProjectSnapshot(project))!.tasks[task].manualClosure,undefined);
        continue;
      }
      await settleTask(source,before,task,action,'现场已确认');
      const pinned=action==='discard'&&currentRelayReply(before,task);
      assert.deepEqual(driver.controls.map(row=>[row.action,row.runId]),[[pinned?'stop':'cancel',runId]]);
      const state=(await new LocalWorkdeckDataSource().getProjectSnapshot(project))!;
      assert(state.sessions[session].runtime?.stoppedConfirmed);
      assert.equal(state.sessions[session].rounds.at(-1)?.reply,'已确认东侧入口。还需要查看哪层？');
      const link=linkedTasks([state]).resolve('note','todo')!;
      assert.equal(link.done,action==='complete');
      assert.equal(link.archived,action==='discard');
      assert.ok(state.tasks[task].manualClosure);
      assert.equal(state.tasks[task].manualClosure?.note,'现场已确认');
      assert.equal(taskCloseouts(state).get(task)?.root.label,action==='complete'?'已手动完成':'已废止');
      assert.equal(state.collaboration?.tasks[task].acceptedArtifactId,undefined);
      assert.equal(state.collaboration?.submissions.length,0);
      assert.equal((await source.controlSession(session,'resume')).ok,false);
      if(action==='complete'){
        await settleTask(source,state,task,'reopen');
        const open=(await base.getProjectSnapshot(project))!;
        assert.equal(taskCloseouts(open).get(task)?.done,false);
        assert.equal(linkedTasks([open]).resolve('note','todo')?.done,false);
        assert.equal(driver.controls.length,1,'reopening cannot automatically start the Agent');
      }
    }finally{source.dispose();}
  }
  console.log('PASS home close/discard of a waiting relay needs a stop receipt; links and evidence survive reload.');
}
main().then(testRelayAdmissionTimeout).then(testDiscardFailedRelay).then(testCompleteReply).then(testDiscardReply).then(testNoteWorkRelay).then(testTaskRelay)
  .then(testTravelRelayReply).then(testHomeRelayDisposition).catch(error => { console.error(error); process.exitCode = 1; });
