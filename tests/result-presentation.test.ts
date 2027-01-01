import './delivery-presentation.test';
import { inboxRows, inboxResultVersions, initialInboxVersion } from '../src/data/projections/agentInboxData';
import assert from 'node:assert/strict';
import { applyCollaboration } from '../src/data/collaboration';
import { createEmptySnapshot } from '../src/data/projectStorage';
import { createResultReader, taskResultEntries, presentResult, resultExcerpt } from '../src/data/resultPresentation';
import { listIntegrationSources } from '../src/data/resultIntegration';
import { taskCloseouts } from '../src/data/taskCloseout';
import type { Snapshot, Session } from '../src/data/types';

const snap = createEmptySnapshot({ id: 'presentation-test', name: '旅行' });
let serial = 0;
function command(type: Parameters<typeof applyCollaboration>[1]['type'], payload: Record<string, unknown>, taskId?: string) {
  const result = applyCollaboration(snap, { projectId: snap.project.id, idempotencyKey: `reader-${++serial}`, type, taskId,
    expectedVersion: taskId ? snap.collaboration?.tasks[taskId]?.version : undefined, payload }, { kind: 'human' });
  assert(result.ok, result.message); return result;
}
const taskId = command('create_task', { title: '泰国旅行', goal: '旅行攻略', owner: 'me', criteria: ['内容已核对'] }).resourceId!;
const body = '## 路线\n\n曼谷两晚，芭提雅两晚。\n\n|日期|安排|\n|---|---|\n|周四|河畔散步|';
const submissionId = command('submit', { title: '泰国旅行攻略', body }, taskId).resourceId!;
let entries = taskResultEntries(snap, taskId, null);
assert.equal(entries.length, 1);
assert.equal(entries[0].status, '待核对', 'published storage must not imply accepted');
assert.equal(entries[0].record.text, body, 'complete report is retained');
assert.equal(entries[0].runId, undefined, 'manual result does not invent a runtime');
{
  const project=structuredClone(snap);
  project.tasks[taskId].noteWork={request:'guide',logicKey:'source',agentId:'codex',units:['核对攻略'],shared:[],waitsFor:[]};
  const target={projectId:project.project.id,taskId};
  const read=(scope?:typeof target & {itemId?:string})=>inboxRows([project],scope).find(r=>r.task.id===taskId)!;
  assert.equal(read().results.length,0,'no fabricated Agent return');
  assert.equal(read().published,undefined,'only a focused detail receives manual outputs');
  const focused=read(target);
  assert.equal(focused.results.length,0);
  assert.equal(focused.group,read().group);
  assert.equal(inboxResultVersions(focused).length,1);
  assert.equal(inboxResultVersions(focused,'other').length,0,'a narrower detail cannot inherit published results from the parent');
  const manual=inboxResultVersions(focused,undefined,entries[0].record.id);
  assert.equal(manual.length,1,'a pinned manual receipt is not duplicated');
  assert.equal(manual[0].record.text,body);
  assert.equal(manual[0].record.origin,'human');
  assert.equal(inboxResultVersions(read({...target,itemId:'other'}),'other').length,0);
  assert.equal(read({...target,projectId:'other'}).published,undefined);
}
const prior=Array.from({length:200},(_,i)=>({...entries[0],artifactId:'historic-'+i}));
assert.equal(initialInboxVersion(snap,[...prior,...entries]),entries[0],'choose the first reviewable entry even after older items');
assert.equal(initialInboxVersion(snap,[]),undefined);
command('review', { submissionId, verdict: 'accepted', note: '核对完毕', checks: [true] }, taskId);
assert.equal(initialInboxVersion(snap,[...prior,...entries]),prior[0],'fall back to display order once accepted');
entries = taskResultEntries(snap, taskId, null);
assert.equal(entries[0].status, '已确认');
snap.collaboration!.tasks[taskId].requiresRevalidation = true;
assert.equal(taskResultEntries(snap, taskId, null)[0].status, '需重新核对');
snap.collaboration!.tasks[taskId].requiresRevalidation = false;
const sessionId = 'source-local';
snap.sessions[sessionId] = { id: sessionId, taskId, agentId: 'codex', title: '旅行来源', status: 'waiting_reply', rounds: [], runtime: {
  projectId: snap.project.id, taskId, runId: 'actual-runtime', purpose: 'execution', connection: { connectionId: 'codex-local', tool: 'codex', projectPath: '/test/project' },
} } as unknown as Session;
const direct = { id: 'reply', title: '回报', text: '[原件](./guide.pdf)', at: '2026-11-16T12:00:00Z', sessionId };
assert.equal(presentResult(snap, taskId, direct, true).runId, 'actual-runtime');
assert.equal(presentResult(snap, 'other-task', direct, true).runId, undefined, 'other task cannot borrow a local file binding');
snap.sessions[sessionId].runtime!.projectId = 'other-project';
assert.equal(presentResult(snap, taskId, direct, true).runId, undefined, 'other project cannot borrow a local file binding');
snap.sessions[sessionId].runtime!.projectId = snap.project.id;
const artifact = snap.collaboration!.artifacts[0];
artifact.runId = 'managed-run';
snap.collaboration!.executionLinks = [{ id: 'execution:managed-run', projectId: snap.project.id, taskId, taskKey: taskId,
  agentId: 'codex', tool: 'codex', connectionId: 'codex-local', sessionId, sourceSessionId: 'codex-thread', runId: 'managed-run', runtimeRunId: 'actual-runtime', at: '2026-11-16T12:00:00Z', provenance: 'receipt' }];
entries = taskResultEntries(snap, taskId, null);
assert.equal(entries[0].runId, 'actual-runtime', 'published artifact uses saved runtime receipt, never the managed run ID');
assert.equal(entries[0].sessionId, sessionId);
const many = structuredClone(snap);
const links = many.collaboration!.executionLinks;
const receipts = many.collaboration!.reviews;
let scans = 0, reviewScans = 0;
Object.defineProperty(many.collaboration!, 'executionLinks', {get: () => { scans++; return links; }});
Object.defineProperty(many.collaboration!, 'reviews', {get: () => { reviewScans++; return receipts; }});
const batch = createResultReader(many);
assert.deepEqual(batch.entries(taskId, null), entries);
assert.equal(batch.present(taskId, entries[0].record).runId, 'actual-runtime');
assert.equal(scans, 1, 'the same synchronous read does not rescan execution history per artifact');
assert.equal(reviewScans, 1, 'slot and list views share the same receipt index');
many.collaboration!.artifacts[0].expiresAt = '2001-01-01T00:00:00Z';
assert.equal(taskResultEntries(many, taskId, null)[0].status, '需重新核对');
assert.equal(scans, 2, 'a new read rechecks live sources even if the snapshot identity is unchanged');
assert.equal(reviewScans, 2);
{
  const copy = structuredClone(snap), ledger = copy.collaboration!;
  const submitted = ledger.submissions[0], approved = ledger.reviews[0];
  const newer = {...submitted, id: 'repeated-submission', specRevision: submitted.specRevision + 1};
  ledger.submissions.push(newer);
  ledger.reviews.unshift({...approved, id: 'earlier-review', submissionId: newer.id});
  const before = structuredClone(copy);
  const source = listIntegrationSources(copy)[0];
  assert.equal(source.reviewId, approved.id, 'the last approved receipt wins even at equal times');
  assert.equal(source.eligible, true);
  assert.equal(taskResultEntries(copy, taskId, null)[0].status, '已确认');
  assert.deepEqual(copy, before, 'reading history never reorders the saved ledger');
  ledger.reviews.reverse();
  assert.equal(listIntegrationSources(copy)[0].eligible, false);
  assert.equal(taskResultEntries(copy, taskId, null)[0].status, '需重新核对');
}
{
  const copy = structuredClone(snap), ledger = copy.collaboration!;
  ledger.reviews[0].key = 'another-task';
  ledger.executionLinks![0].taskId = 'another-task';
  const single = taskResultEntries(copy, taskId, null);
  assert.deepEqual(createResultReader(copy).entries(taskId, null), single);
  assert.equal(single[0].status, '需重新核对');
  assert.equal(single[0].runId, undefined, 'a mismatched task key cannot supply an execution');
  assert.equal(taskCloseouts(copy).get(taskId)?.root.accepted, false);
  const source = listIntegrationSources(copy)[0];
  assert.equal(source.eligible, false, 'another task cannot supply an approval');
  assert.equal(source.reviewId, '');
  assert.equal(source.runtimeRunId, undefined);
}
const unbound = structuredClone(snap) as Snapshot;
unbound.collaboration!.executionLinks = [];
assert.equal(taskResultEntries(unbound, taskId, null)[0].runId, undefined, 'no arbitrary latest-session fallback for a published result');
assert.equal(resultExcerpt(body), '曼谷两晚，芭提雅两晚。');
assert.equal(resultExcerpt('### 本月分工\n\n**正文文案**\n\n试映场次仍待确认。\n\n**参考资料**'), '正文文案 试映场次仍待确认。');
assert.equal(resultExcerpt('# 本月分工\n试映排期待确认。'), '试映排期待确认。');
assert.equal(resultExcerpt('[下载](<file:///local/file.html>)\n\n只收到了初稿。'), '只收到了初稿。');
assert.equal(resultExcerpt('**明确结论**'.repeat(30), 20).length, 21);
console.log('result presentation: acceptance states, exact source bindings, full report and excerpts passed');
assert.equal(resultExcerpt('<quandeck-conclusion>{"summary":"先确认出发城市","confirmed":[],"open":["哪里出发？"]}</quandeck-conclusion>'), '先确认出发城市', 'protocol envelopes do not leak into task excerpts');
assert.equal(resultExcerpt('<quandeck-conclusion>{broken'), '回复格式待核对');


const versioned = structuredClone(snap);
const raw = versioned.sessions[sessionId];
const first = {id:'original',at:'2026-11-16T12:01:00Z',reply:'第一版，先去京都。'};
const second = {id:'revision',at:'2026-11-16T12:02:00Z',reply:'第二版，在京都多住一晚。'};
raw.rounds = [first];
versioned.tasks[taskId].sessionIds = [sessionId];
const replies = () => taskResultEntries(versioned,taskId,null).filter(entry => !entry.artifactId && entry.sessionId === sessionId);
const originalKey = replies()[0].record.id;
raw.runtime!.controlDeliveries = {'feedback:result-user-1':{status:'sent',fingerprint:'first',at:first.at,resultRoundId:first.id}};
raw.status = 'running';
assert.equal(replies()[0].record.id, originalKey, 'the original remains open while revising');
raw.rounds.push(second);
raw.status = 'waiting_reply';
const revisedKey = replies()[0].record.id;
assert.notEqual(revisedKey,originalKey);
assert.deepEqual(replies().map(entry=>entry.record.text),[second.reply,first.reply]);
raw.status = 'archived';
assert.deepEqual(replies().map(entry=>entry.record.id),[revisedKey,originalKey],'archiving keeps stable links to the exact rounds');

// An old link includes both the version and the deliverable key. Even after the contract changes,
// reconstruct the matching receipt only, never a sibling or the aggregate body of the newer version.
const historical = structuredClone(versioned);
const old = historical.collaboration!.artifacts[0];
const slot = {id:'route-map',title:'路线图',taskKey:taskId,taskId,planId:'travel-plan',
  contract:{revision:1,kind:'text' as const,format:'md',required:true,criteria:[]}};
const plan = {id:slot.planId,title:'行程',scope:'task' as const,taskId,version:1,draftVersion:1,at:old.createdAt,tasks:[],slots:[slot]};
historical.collaboration!.goalPlans = {[slot.planId]:[plan,{...plan,version:2,slots:[{...slot,contract:{...slot.contract,revision:2}}]}]};
old.deliveryReceipts=[{slotId:slot.id,contractRevision:1,kind:'text',format:'md',body:'历史路线 A → B',contentHash:'hash',bytes:17,verifiedAt:old.createdAt}];
const row = inboxRows([historical]).find(value=>value.task.id===taskId)!;
const pin='artifact:'+old.id+':'+slot.id;
const restored=inboxResultVersions(row,undefined,pin).find(entry=>entry.record.id===pin);
assert.equal(restored?.record.text,'历史路线 A → B','restore exact historical slot body even after contract changed');
assert.equal(restored?.artifactId,old.id);
const otherScope=inboxRows([historical],{projectId:historical.project.id,taskId,itemId:'unrelated-item'})[0];
assert.equal(inboxResultVersions(otherScope,'unrelated-item',pin).length,0,'other child cannot display a root version');

// A manual revision can reuse the output and body while changing its title.
// Keep the rejected version readable, and bind the saved output to the new one.
{
  const id = command('create_task', {title: '核对清单', goal: '核对清单', owner: 'me', criteria: ['标题含日期']}).resourceId!;
  const draft = command('submit', {title: '清单', body: '保留原来的内容'}, id).resourceId!;
  const original = snap.collaboration!.artifacts.at(-1)!;
  command('review', {submissionId: draft, verdict: 'needs_changes', note: '在标题补上日期', checks: [false]}, id);
  command('submit', {outputId: original.outputId, title: '清单（周二）', body: original.body}, id);
  const latest = snap.collaboration!.artifacts.at(-1)!;
  const versions = taskResultEntries(snap, id, null);
  assert.equal(versions.length, 2);
  assert.equal(versions.find(row => row.record.title === original.title)?.artifactId, original.id);
  assert.equal(versions.find(row => row.record.title === latest.title)?.artifactId, latest.id);
  assert.equal(versions.filter(row => row.status === '已确认').length, 0);
}
