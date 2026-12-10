import assert from 'node:assert/strict';
import { ensureCollaboration } from '../src/data/collaboration';
import type { KnowledgeNote } from '../src/data/knowledgeNotes';
import { noteTextSplices } from '../src/data/noteTextEdits';
import { createEmptySnapshot } from '../src/data/projectStorage';
import { weeklyWorkFacts, weeklyWorkReport } from '../src/data/weeklyWorkReport';
import type { ActivityReview } from '../src/data/activityReview';

const start = '2026-12-07', end = '2026-12-13';
const at = (day: number, time = '08:00') => '2026-12-' + String(day).padStart(2, '0') + 'T' + time + ':00Z';
const snapshot = createEmptySnapshot({ id: 'project', name: '季度复盘' });
snapshot.tasks.complete = { id: 'complete', title: '结项', sessionIds: [], manualLock: true,
  createdAt: at(2), completion: { at: at(7), reason: 'manual' } };
snapshot.tasks.review = { id: 'review', title: '分析报告', sessionIds: [], manualLock: true,
  createdAt: at(2), completion: null, firstExecutionAt: at(9),
  inputs: [{ id: 'author', at: at(8), text: '补充三地对比' }, { id: 'repair', at: at(8), text: '自动补齐', autoReviewCheckpointId: 'confirmation' }] };
snapshot.tasks.create = { id: 'create', title: '后续安排', sessionIds: [], manualLock: true, createdAt: at(10), completion: null };

const ledger = ensureCollaboration(snapshot);
ledger.artifacts.push(
  { id: 'artifact-v1', artifactId: 'analysis', key: 'review', version: 1, title: '分析报告',
    body: '草稿', sourceIds: [], createdAt: at(9), observedAt: at(9), hash: '1' },
  { id: 'artifact-v2', artifactId: 'analysis', key: 'review', version: 2, title: '分析报告',
    body: '新版', sourceIds: [], createdAt: at(10), observedAt: at(10), hash: '2' },
);
ledger.submissions.push(
  { id: 'first', key: 'review', artifactId: 'artifact-v1', specRevision: 1, actor: 'agent', at: at(9), unresolved: [], nextSteps: [] },
  { id: 'second', key: 'review', artifactId: 'artifact-v2', specRevision: 1, actor: 'agent', at: at(10), unresolved: [], nextSteps: [] },
);
ledger.reviews.push({ id: 'accept', key: 'review', submissionId: 'second', verdict: 'accepted', reviewer: 'local-user', at: at(11), note: '', criteria: [] });
(ledger.goalPlans ??= {})['direction'] = [{ id: 'direction', taskId: 'create', title: '方向', scope: 'task', version: 1,
  draftVersion: 1, at: at(8), tasks: [], slots: [] }];
ledger.runs.run = { id: 'run', key: 'review', executor: 'agent', purpose: 'execution', status: 'failed', specRevision: 1,
  claimEpoch: 1, startedAt: at(8), lastHeartbeatAt: at(9, '11:00'), leaseExpiresAt: at(10), reservedTokens: 0, actualTokens: null };
const event = (id: string, when: string, detail: string, sequence: number) => ({
  id, type: 'run_status', taskKey: 'review', at: when, actor: 'agent', detail, sequence,
});
ledger.events.push(
  event('wait', at(8, '08:10'), 'run: waiting_input', 11),
  event('duplicate-status', at(8, '08:20'), 'run: waiting_input', 12),
  event('resume', at(8, '08:30'), 'run: running', 13),
  event('failed', at(9, '11:00'), 'run: failed', 14),
);
const note: KnowledgeNote = { id: 'note', title: '周记', createdAt: at(2), updatedAt: at(10), revision: 3,
  body: '按交付核对', attachments: [], expansions: [], history: [], changes: [
    { at: at(10), field: '正文', before: '按次数统计', after: '按交付核对', offset: 0 },
    { at: at(10), field: '附件', before: '', after: '图.png' },
  ] };
const snapshotBefore = structuredClone(snapshot);
const noteBefore = structuredClone(note);
const rows = weeklyWorkFacts([snapshot], [note], undefined, start, end, 'UTC');
assert.deepEqual(snapshot, snapshotBefore);
assert.deepEqual(note, noteBefore);
assert.equal(rows.filter(row => row.weeklyKind === 'waiting').length, 1);
assert.equal(rows.find(row => row.weeklyKind === 'waiting')?.durationMinutes, 20);
assert.equal(rows.filter(row => row.weeklyKind === 'failed').length, 1);
assert.deepEqual(rows.filter(row => row.weeklyKind === 'input').map(row => row.detail), ['补充三地对比']);

const report = weeklyWorkReport(rows, start, end);
const delivery = report.cards.find(card => card.kind === 'delivery')!;
assert.deepEqual(delivery.labels, ['任务完成', '成果提交', '验收通过']);
assert.deepEqual(delivery.series[0].values, [1, 1, 1], 'an acceptance alone does not complete its task, and resubmissions count once');
assert.equal(report.metrics?.find(item => item.label === '任务完成')?.value, 1);
const calendar = report.cards.find(card => card.kind === 'continuity')!;
assert.equal(calendar.series[0].values[1], 0, 'requirements, planning and waiting do not imply project advancement');
assert.ok(calendar.series[0].points?.flat().every(row => row.task !== 'create'), 'task creation and plan versions are not progress');
assert.deepEqual(report.cards.find(card => card.kind === 'taskFlow')?.series.map(row => row.label), ['新增', '完成']);
const change = report.cards.find(card => card.kind === 'direction')?.evidence.find(row => row.weeklyKind === 'note');
assert.equal(change?.before, '按次数统计');
assert.equal(change?.after, '按交付核对');
assert.equal(change?.detail, '', 'the drawer can display the diff without repeating its excerpt');
assert.equal(change?.project, undefined, 'a personal note is not assigned to a project by date');
assert.equal(rows.filter(row => row.weeklyKind === 'note').length, 1, 'attachment metadata is not a text change');

const oldPassage = '开场说明\n先按尺寸编排展台。\n验收名单';
const newPassage = '开场说明\n改按参观动线排列，避免入口排队。\n验收名单';
const currentPassage = '归档后补充的开头\n' + newPassage;
const contextualNote: KnowledgeNote = { ...note, id: 'context', body: currentPassage, updatedAt: at(14),
  changes: [
    ...noteTextSplices(oldPassage, newPassage).map(part => ({ ...part, at: at(10), field: '正文' as const, editVisit: 'first' })),
    ...noteTextSplices(newPassage, currentPassage).map(part => ({ ...part, at: at(14), field: '正文' as const, editVisit: 'later' })),
  ] };
const context = weeklyWorkFacts([], [contextualNote], undefined, start, end, 'UTC');
assert.equal(context.length, 1, 'the weekly report groups fragments of the same exact edit');
assert.equal(context[0].before, '先按尺寸编排展台。');
assert.equal(context[0].after, '改按参观动线排列，避免入口排队。');
assert.ok(!context[0].after.includes('归档后'), 'later changes do not leak into a historical excerpt');

const usageOnly: ActivityReview = { days: {}, reports: {}, retryReason: '', usage: { [start]: { notes: { clicks: 3, seconds: 64, controls: {} } } } };
const empty = weeklyWorkFacts([], [], usageOnly, start, end, 'UTC');
assert.deepEqual(weeklyWorkReport(empty, start, end), { summary: [], metrics: [], cards: [], recommendations: [] });
console.log('weekly work report: strict completion, logical deliverables, progress eligibility, wait intervals, scoped requirements and note evidence passed');
