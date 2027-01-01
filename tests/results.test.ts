import assert from 'node:assert/strict';
import { createSampleSnapshot } from '../src/data/fixtures';
import { completedResults, methodFor, taskOverviewRows, workBranch } from '../src/data/results';
import { latestAttempt } from '../src/data/orchestration';
import { SampleWorkdeckDataSource } from '../src/data/repository';
import { businessJournal, businessTasks } from '../src/data/businessTasks';
import { dashboardOverview } from '../src/data/dashboard';
import { portfolioOverview } from '../src/data/portfolio';
import type { Session } from '../src/data/types';

async function run() {
  // Legacy planning tasks must not inflate progress or reappear as dispatch targets.
  const legacy = createSampleSnapshot();
  const beforeRows = taskOverviewRows(legacy);
  const beforeJournal = businessJournal(legacy);
  const beforeDashboard = dashboardOverview(legacy);
  const beforePortfolio = portfolioOverview([legacy]);
  const sourceSession = Object.values(legacy.sessions)[0];
  const addPlanning = (id: string) => {
    const sessionId = `session-${id}`;
    legacy.tasks[id] = { ...structuredClone(legacy.tasks['task-d']), id, sessionIds: [sessionId], completion: { reason: 'manual', at: '21:00' } };
    legacy.sessions[sessionId] = { ...structuredClone(sourceSession), id: sessionId, taskId: id, status: 'archived',
      runtime: { dispatchId: sessionId, projectId: legacy.project.id, taskId: id, purpose: 'discussion', planId: 'plan-task-a',
        connection: { tool: 'codex', connectionId: 'test', projectPath: '/test' }, sequence: 0, eventIds: [],
        context: { taskTitle: '仅讨论方案', prompt: '', capturedAt: '2026-11-17T00:00:00Z' } } } satisfies Session;
    legacy.journal.blocks.push({ id: `block-${id}`, kind: 'task', taskId: id }, { id: `history-${id}`, kind: 'session', sessionId });
  };
  addPlanning('planning:root');
  addPlanning('legacy-discussion');
  // Ordinary tasks titled “规划” or owning their own discussion are still work.
  legacy.tasks['task-d'].title = '规划业务目标';
  const ownDiscussion = structuredClone(legacy.sessions['session-legacy-discussion']);
  ownDiscussion.id = 'own-discussion'; ownDiscussion.taskId = 'task-a'; ownDiscussion.runtime!.taskId = 'task-a';
  legacy.sessions[ownDiscussion.id] = ownDiscussion;
  legacy.journal.blocks.push({ id: 'own-discussion-block', kind: 'session', sessionId: ownDiscussion.id });
  const saved = structuredClone(legacy);
  assert.deepEqual(taskOverviewRows(legacy).map(row => row.task.id), beforeRows.map(row => row.task.id));
  assert.deepEqual(dashboardOverview(legacy).counts, beforeDashboard.counts);
  assert.equal(portfolioOverview([legacy]).totalTasks, beforePortfolio.totalTasks);
  assert.equal(portfolioOverview([legacy]).projects[0].done, beforePortfolio.projects[0].done);
  assert.equal(businessJournal(legacy).total, beforeJournal.total);
  assert.equal(businessJournal(legacy).completed, beforeJournal.completed);
  assert(!businessJournal(legacy).blocks.some(block => block.id === 'history-legacy-discussion' || block.id === 'block-planning:root'));
  assert(businessJournal(legacy).blocks.some(block => block.id === 'own-discussion-block'));
  assert(businessTasks(legacy).some(task => task.id === 'task-d'), 'task titles do not decide whether work is synthetic');
  assert(!businessTasks(legacy).some(task => task.id === 'legacy-discussion'), 'Agent selection excludes discussion-only planning work');
  assert.equal(businessJournal(legacy, 'done').blocks.filter(block => block.kind === 'task').length, beforeJournal.completed);
  assert.equal(businessJournal(legacy, 'active').blocks.filter(block => block.kind === 'task').length, beforeJournal.total - beforeJournal.completed);
  assert.deepEqual(legacy, saved, 'every selector preserves original tasks, sessions, journal and ledger data');
  const execution = structuredClone(legacy.sessions['session-legacy-discussion']);
  execution.id = 'real-execution'; execution.runtime!.purpose = 'execution'; legacy.sessions[execution.id] = execution;
  assert(businessTasks(legacy).some(task => task.id === 'legacy-discussion'), 'mixed-purpose history is not hidden');
  const reversed = structuredClone(legacy);
  reversed.sessions = Object.fromEntries(Object.entries(reversed.sessions).reverse());
  assert.deepEqual(businessTasks(reversed), businessTasks(legacy), 'a later discussion cannot hide real execution');
  let reads=0;
  const sessions=reversed.sessions;
  Object.defineProperty(reversed, 'sessions', {get:()=>{reads++;return sessions;}});
  assert.deepEqual(businessTasks(reversed), businessTasks(legacy));
  assert.equal(reads,1,'classify all discussion histories in a single pass');

  const snap = createSampleSnapshot();
  const o = snap.orchestrations!['task-a'];
  const done = Object.values(o.items).find(item => item.status === 'done' && item.source)!;
  const running = Object.values(o.items).find(item => item.status === 'running')!;
  const branch = structuredClone(o);
  const item = (id:string, parentTaskId:string) => ({...done, id, parentTaskId});
  branch.items = {
    leaf:item('leaf','child'), other:item('other',o.taskId), parent:item('parent',o.taskId),
    child:item('child','parent'), orphan:item('orphan','missing'),
  };
  const ids = (id:string) => workBranch(branch,id).map(row=>row.id);
  assert.deepEqual(ids('parent'), ['leaf','parent','child'], 'equal-time reports keep saved order, including nested children');
  assert.deepEqual(ids('missing'), [], 'an absent parent cannot inherit an unrelated result');
  assert.deepEqual(ids('orphan'), ['orphan']);
  branch.items.parent.parentTaskId = 'child';
  assert.deepEqual(ids('child'), ['leaf','parent','child'], 'a cycle visits each item once and remains in scope');
  branch.items.other.parentTaskId = 'other';
  assert.deepEqual(ids('other'), ['other']);
  const completed = completedResults(snap, 'task-a', null);
  assert(completed.length > 0);
  assert(completed.every(record => o.items[record.itemId!].status === 'done'));
  assert(!completed.some(record => record.itemId === running.id));
  const scoped = completedResults(snap, 'task-a', done.id);
  assert.equal(scoped.length, 1);
  assert.equal(scoped[0].attemptId, latestAttempt(o, done)!.id);

  // A retry without its own reply must never relabel an earlier result as the new attempt.
  const originalAttempt = latestAttempt(o, done)!;
  o.attempts['retry-empty'] = { ...originalAttempt, id: 'retry-empty', rounds: [] };
  done.attemptIds.push('retry-empty');
  assert.equal(completedResults(snap, 'task-a', done.id).length, 0);

  const method = methodFor(snap, 'task-a', done);
  assert.equal(method.adopted, true);
  assert(method.doc!.sections.every(section => section.lines.every(line => done.source!.lineIds.includes(line.id))));
  done.source!.version = 42;
  assert.equal(methodFor(snap, 'task-a', done).doc, null);
  assert.equal(methodFor(snap, 'task-a', done).unavailableVersion, 42);
  assert.equal(methodFor({ ...snap, ideaPlans: undefined }, 'task-a', null).plan, null);
  done.source!.version = 1;
  done.source!.planId = 'missing-source-plan';
  assert.equal(methodFor(snap, 'task-a', done).plan, null);
  assert.equal(methodFor(snap, 'task-a', done).doc, null);
  assert.equal(methodFor(snap, 'task-a', done).unavailableVersion, 1);
  const mismatched = createSampleSnapshot();
  const mismatchedItem = Object.values(mismatched.orchestrations!['task-a'].items).find(item => item.source)!;
  mismatched.ideaPlans!['plan-task-a'].draftVersion = 2;
  mismatchedItem.source!.version = 2;
  assert.equal(methodFor(mismatched, 'task-a', mismatchedItem).doc, null, 'an adopted task version must never resolve to an unadopted draft with the same number');
  assert.equal(methodFor(mismatched, 'task-a', mismatchedItem).conclusions.length, 0);

  const finalSnap = createSampleSnapshot();
  const finalOrch = finalSnap.orchestrations!['task-a'];
  const finalMain = finalSnap.sessions[finalOrch.mainSessionId!];
  finalMain.status = 'archived';
  finalMain.rounds.push({ id: 'final-main-reply', at: '20:45', reply: '最终交付：全文搜索已验收，附接入说明。' });
  const external = finalSnap.sessions['ses-codex-terms'];
  external.taskId = 'task-a';
  finalSnap.tasks['task-a'].sessionIds.push(external.id, external.id);
  const finalDone = Object.values(finalOrch.items).find(item => item.status === 'done' && latestAttempt(finalOrch, item)?.sessionId !== finalMain.id)!;
  const childAttempt = latestAttempt(finalOrch, finalDone)!;
  const childSessionId = childAttempt.sessionId!;
  finalSnap.sessions[childSessionId] = { ...structuredClone(finalMain), id: childSessionId };
  finalSnap.tasks['task-a'].sessionIds.push(childSessionId);
  const finalReports = completedResults(finalSnap, 'task-a', null);
  assert.equal(finalReports.filter(report => report.id === finalMain.id).length, 1);
  assert.equal(finalReports.filter(report => report.id === external.id).length, 1);
  assert.equal(finalReports.filter(report => report.id === childSessionId).length, 0);
  assert.equal(finalReports.filter(report => report.attemptId === childAttempt.id).length, 1);
  assert(completedResults(finalSnap, 'task-a', finalDone.id).every(report => !!report.itemId));
  childAttempt.sessionId = finalMain.id;
  assert.equal(completedResults(finalSnap, 'task-a', null).filter(report => report.id === finalMain.id).length, 1);

  const reviewSnap = createSampleSnapshot();
  Object.values(reviewSnap.orchestrations!['task-a'].items).forEach(item => { item.status = 'done'; });
  const review = taskOverviewRows(reviewSnap).find(row => row.task.id === 'task-a')!;
  assert.equal(review.status, 'review');
  assert.equal(review.waiting, true);
  assert.equal(review.running, false);
  reviewSnap.tasks['task-a'].completion = { reason: 'manual', at: '20:46' };
  assert.equal(taskOverviewRows(reviewSnap).find(row => row.task.id === 'task-a')!.waiting, false);

  const source = new SampleWorkdeckDataSource();
  const before = await source.load();
  const task = before.tasks['task-d'];
  const originalTask = structuredClone(task);
  const blockCount = before.journal.blocks.length;
  const planId = await source.ensureTaskPlan(task.id);
  assert.equal(await source.ensureTaskPlan(task.id), planId);
  const after = await source.load();
  assert.deepEqual(after.tasks[task.id], originalTask);
  assert.equal(after.journal.blocks.length, blockCount);
  assert.equal(Object.values(after.ideaPlans!).filter(plan => plan.taskId === task.id).length, 1);
  assert.equal(after.ideaPlans![planId].adopted, null);
  assert.equal(after.ideaPlans![planId].discussion!.conclusions.length, 0);
  await assert.rejects(source.ensureTaskPlan('missing-task'));
  await source.recordDiscussionConclusion(planId, 'root', { summary: '先梳理当天收获，再形成明日行动。', confirmed: ['整理今天三个收获'], open: [], tasks: [{key:'collect',title:'整理今天三个收获',expected:'三个收获与对应证据',deps:[],owner:'me',phase:'整理',lineIds:[],include:true}] });
  let planSnapshot = await source.load();
  const firstConclusion = planSnapshot.ideaPlans![planId].discussion!.conclusions.at(-1)!;
  await source.adoptDiscussionConclusion(planId, firstConclusion.id);
  await source.generateDrafts(planId);
  assert.equal((await source.addDraftsToTasks(planId)).ok, true, 'an existing task can create its first subtree');
  planSnapshot = await source.load();
  const adoptedPlan = planSnapshot.ideaPlans![planId];
  assert.equal(adoptedPlan.draftVersion, 2);
  assert.equal(adoptedPlan.adopted!.version, 1);
  assert.equal(adoptedPlan.adopted!.draftVersion, 2);
  assert.deepEqual(adoptedPlan.adopted!.conclusionIds, [firstConclusion.id]);
  assert.equal(methodFor(planSnapshot, task.id, null).conclusions[0]?.summary, firstConclusion.summary);
  const child = Object.values(planSnapshot.orchestrations![task.id].items)[0];
  assert.equal(methodFor(planSnapshot, task.id, child).conclusions[0]?.id, firstConclusion.id);

  await source.recordDiscussionConclusion(planId, 'root', { summary: '新增周复盘步骤。', confirmed: ['准备下周目标'], open: [] });
  planSnapshot = await source.load();
  const laterConclusion = planSnapshot.ideaPlans![planId].discussion!.conclusions.at(-1)!;
  await source.adoptDiscussionConclusion(planId, laterConclusion.id);
  planSnapshot = await source.load();
  assert.equal(planSnapshot.ideaPlans![planId].draftVersion, 3);
  assert.deepEqual(methodFor(planSnapshot, task.id, child).conclusions.map(conclusion => conclusion.id), [firstConclusion.id], 'newly adopted draft conclusions cannot replace historical task method provenance');
  const unmappedLegacy = structuredClone(planSnapshot);
  delete unmappedLegacy.ideaPlans![planId].adopted!.draftVersion;
  delete unmappedLegacy.ideaPlans![planId].adopted!.conclusionIds;
  assert.equal(methodFor(unmappedLegacy, task.id, child).conclusions.length, 0, 'legacy unequal documents have no proven conclusion mapping');
  unmappedLegacy.ideaPlans![planId].draft = structuredClone(unmappedLegacy.ideaPlans![planId].adopted!.doc);
  unmappedLegacy.ideaPlans![planId].draftVersion = 2;
  assert.equal(methodFor(unmappedLegacy, task.id, child).conclusions.length, 0, 'even identical legacy documents cannot prove the historical conclusion identity');
  assert(methodFor(unmappedLegacy, task.id, child).doc, 'legacy method body remains visible without guessing its conclusion mapping');
  console.log('results: exact attempt/source provenance, coordinator and merged-session reports, deduplication, branch isolation, missing methods, review queue, idempotent analysis');
}
run().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
