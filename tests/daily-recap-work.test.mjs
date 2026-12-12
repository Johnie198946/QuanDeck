import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileRecapRows, workCategory } from '../src/data/dailyRecap.ts';

const day = '2026-12-11T04:52:37Z';
const projects = [{ project: { id: 'p' }, tasks: { task: { id: 'task', inputs: [] } }, collaboration: {
  reviews: [{ id: 'review', key: 'task' }, { id: 'child-review', key: 'task::child' }],
  checkpoints: [], submissions: [],
} }];
const row = (id, refs, target) => ({ id, target, at: day, title: id, details: [id],
  sources: refs.map(ref => ({ ref, title: ref, at: day, module: ref.startsWith('note:') ? 'notes' : 'projects' })),
});

test('an accepted result and its task completion are one work item, retaining evidence and the registered target', () => {
  const input = [row('review', ['review:p:review']), row('completed', ['task:p:task:complete'], 'schedule:a'),
    row('child', ['review:p:child-review']), row('note', ['note:n'])];
  const rows = reconcileRecapRows(input, projects);
  assert.deepEqual(rows.map(r => r.id), ['completed', 'child', 'note']);
  assert.deepEqual(rows[0].details, ['review', 'completed']);
  assert.deepEqual(rows[0].sources.map(s => s.ref), ['review:p:review', 'task:p:task:complete']);
  assert.equal(rows[0].target, 'schedule:a');
  assert.deepEqual(reconcileRecapRows(rows, projects), rows);
  assert.equal(input.length, 4);
});

test('different registered appointments stay distinct; names do not determine identity', () => {
  const input = [row('same', ['review:p:review'], 'plan:x'), row('same', ['task:p:task:complete'], 'plan:y'),
    row('same', ['review:different-project:review']), row('same', ['note:n'])];
  assert.deepEqual(reconcileRecapRows(input, projects), input);
});

test('each work contributes to exactly one module group even with multiple references', () => {
  assert.equal(workCategory(row('work', ['review:p:review', 'task:p:task:complete']).sources), 'projects');
  assert.equal(workCategory(row('travel', ['note:n', 'task:p:t']).sources), 'mixed');
  assert.equal(workCategory([]), 'unknown');
});
