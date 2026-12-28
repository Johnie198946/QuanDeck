import assert from 'node:assert/strict';
import {hashText} from '../src/data/contentHash';
import {reportOverview} from '../src/data/reportOverview';
import {dailyReportText, dailyWorkReport} from '../src/data/dailyWorkReport';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {bindBrief, briefScope, readBrief, type Insight} from '../src/data/reportBrief';
import {factStamp, freezeEvidence, reportEdition} from '../src/data/reportChanges';
import {deliveryReview, reviewProjects, showsProgress, visibleReportRows} from '../src/data/reportReview';
import {weeklyWorkFacts, weeklyWorkReport} from '../src/data/weeklyWorkReport';
import {reportFactLabel, workReport, type ReportFact} from '../src/data/workReport';
import {weeklyReportHtml} from '../src/components/homepage/weeklyReportExport';

const date = '2027-04-12', at = date + 'T08:00:00Z';
const empty = {summary: '', decisions: '', next: ''};
const project = createEmptySnapshot({id: 'sample', name: '售后回访'});
project.tasks.fix = {id: 'fix', title: '合并样本', createdAt: at, sessionIds: [], completion: null, manualLock: true,
  personalRecords: [
    {id: 'first', at, text: '完成两批数据比对', progressOrigin: {kind: 'project'}, nextStep: '复核抽样'},
    {id: 'later', at: date + 'T09:00:00Z', text: 'PRIVATE_NOTE', nextStep: 'PRIVATE_STEP'},
  ]};
project.tasks.end = {id: 'end', title: '原定方案', createdAt: at, sessionIds: [], completion: null, manualLock: true,
  manualClosure: {manual: 'complete', at, note: '中止旧方案'}};
const daily = workReport([project], [], undefined, date, date, 'UTC', true);
const weekly = weeklyWorkFacts([project], [], undefined, date, date, 'UTC');
const monthly = workReport([project], [], undefined, date, date, 'UTC');
const legacy: ReportFact = {id: 'secret', date, title: 'PRIVATE', detail: 'PRIVATE', kind: 'progress', privateMemo: true, task: 'fix', project: 'sample'};
for (const [period, facts] of [['day',daily],['week',weekly],['month',monthly]] as const) {
  assert.doesNotMatch(JSON.stringify(facts), /PRIVATE/);
  assert(facts.some(row => row.detail === '完成两批数据比对'));
  assert.doesNotMatch(JSON.stringify(briefScope(period, date, date, [...facts, legacy]).input), /PRIVATE/);
  const manual = facts.find(row => row.manual)!;
  assert.equal(reportFactLabel(manual), '手动结束');
  assert(!showsProgress(manual));
  const protectedRows = [...facts, legacy];
  assert.deepEqual(visibleReportRows(protectedRows), facts);
  assert.doesNotMatch(JSON.stringify(reviewProjects(protectedRows)), /PRIVATE/);
  assert.doesNotMatch(JSON.stringify(freezeEvidence(protectedRows)), /PRIVATE/);
}
const day = dailyWorkReport([...daily, legacy]);
assert.equal(day.delivered.length, 0);
assert.equal(day.closed[0].label, '手动结束');
const copied = dailyReportText(date, day, empty);
assert.match(copied, /完成两批数据比对/);
assert.match(copied, /结束与废止[\s\S]*手动结束/);
assert.doesNotMatch(copied, /PRIVATE|任务完成/);
const week = weeklyWorkReport(weekly, date, date);
assert.doesNotMatch(weeklyReportHtml(date, date, date, empty, week, [...weekly, legacy],
  {names: true, behavior: true, excerpts: true}), /PRIVATE|任务完成|完成任务<\/dt><dd>1/);
assert.deepEqual(deliveryReview([{...legacy, delivery:'bad', kind:'accepted'}]).accepted, []);

const fact: ReportFact = {id: 'a', task:'first', project:'p', date, at, title:'千单成本', detail:'初始口径', kind:'progress', nextSteps:['复核']};
const other = {...fact, id:'omit', detail:'不要带出'};
const {snapshot, evidence} = freezeEvidence([fact, other], [fact]);
assert.equal(evidence.ids.length, 1);
assert.equal(snapshot.length, 1);
assert.equal(reportEdition(evidence, snapshot, [fact, other]).delta.total, 0);
const original = JSON.parse(JSON.stringify(snapshot));
const modified = {...fact, detail:'更正口径', nextSteps:['下周核实']};
fact.nextSteps![0] = '外部变化';
assert.equal(snapshot[0].nextSteps![0], '复核');
for (const change of [modified, {...fact, manual: true}, {...fact, at: date + 'T11:00:00Z'}, {...fact, before:'旧值', after:'新值'}]) {
  const reopened = reportEdition(evidence, original, [change, other, {...other, id: 'added'}]);
  assert.deepEqual(reopened.rows, snapshot);
  assert.equal(reopened.delta.changed.length, 1);
  assert.equal(reopened.delta.added.length, 1);
  assert(!reopened.blocked);
}
assert.equal(factStamp(snapshot[0]), factStamp(original[0]));
assert(!reportEdition(evidence, undefined, original).blocked, 'Signature-only if storage is full');
for (const input of [
  reportEdition(evidence, snapshot, []),
  reportEdition(evidence, snapshot, [{...fact, privateMemo:true}]),
  reportEdition(evidence, snapshot, [{...fact, project:'other'}]),
  reportEdition(evidence, snapshot, [{...fact, task:'swapped'}]),
  reportEdition(evidence, undefined, [modified]),
  reportEdition(evidence, [modified], [modified]),
  reportEdition({ids: ['a']}, undefined, [modified]),
  reportEdition({ids: ['a'], stamps:['old']}, undefined, [modified]),
]) {
  assert.equal(input.blocked, true);
  assert.equal(input.rows.length, 0);
}

const prev = snapshot[0];
const oldStamp = hashText(JSON.stringify([prev.date, prev.title, prev.detail, prev.kind, prev.projectName, prev.subprojectName,
  prev.taskTitle, prev.version, prev.output, prev.delivery, prev.discarded, prev.goal, prev.nextSteps, prev.unresolved])).slice(0, 20);
const old = reportEdition({ids:[prev.id], stamps:[oldStamp]}, undefined, [prev]);
assert(old.blocked);
assert.equal(old.rows[0].detail, prev.detail);
assert(!reportEdition({ids:[prev.id], stamps:[oldStamp]}, undefined, [modified]).rows.length);
const mixedEvents = [prev, {...prev, id:'b'}, {...prev, id:'c', date:'2027-04-13'},
  {...prev,id:'d',project:'different'}, {...prev,id:'only-started',task:'started',action:'started' as const},
  {...prev,id:'private',privateMemo:true,task:'private'}, {...prev,id:'manual',manual:true,task:'manual'},
  {...prev,id:'future',date:'2027-04-16',task:'future'}];
for (const period of ['week', 'month'] as const) {
  const overview = reportOverview(period, period === 'week' ? date : '2027-04-01',
    period === 'week' ? '2027-04-18' : '2027-04-30', '2027-04-14', mixedEvents);
  assert(overview.period !== 'day');
  assert.deepEqual([overview.total,overview.active,overview.projects],[2,2,2]);
  assert.equal(overview.days.length, period === 'week' ? 7 : 30);
  assert.equal(overview.days.find(d => d.date === date)?.count, 2);
  assert.equal(overview.days.find(d => d.date === '2027-04-16')?.future, true);
  assert.equal(overview.days.find(d => d.date === '2027-04-16')?.rows.length, 0);
  assert.equal(overview.days.find(d => d.date === '2027-04-14')?.count, 0);
}
const omittedDay = dailyWorkReport(daily, [day.progress[0].id]);
const donut = reportOverview('day', date, date, date, daily, omittedDay);
assert(donut.period === 'day' && !donut.slices.some(s => s.key === 'progress'));
assert.equal(donut.total, donut.slices.reduce((sum, slice) => sum + slice.value, 0));
const closureScope = briefScope('day', date, date, [daily.find(f => f.manual)!]);
const closure = {kind:'overview', title:'状态', text:'任务完成', highlight:'', tone:'jade', refs:[1]};
assert(!readBrief(closureScope, {items:[closure]}));
assert(readBrief(closureScope, {items:[{...closure,text:'手动结束，未验收。'}]}));

const goal = '目标是把千单成本降至 28 元，目前尚未实测。';
function read(detail: string, text: string, title = '千单成本', highlight = '', extra: ReportFact[] = []) {
  const scope = briefScope('day', date, date, [{...fact, detail}, ...extra]);
  const item: Insight = {kind:'overview', title, text, tone:'jade', highlight, refs:scope.rows.map((_, i) => i + 1)};
  const saved = {key:scope.key, items:[item]};
  const result = readBrief(scope, saved);
  assert.equal(bindBrief(scope, saved).length, result ? 1 : 0);
  return result?.items[0];
}
for (const text of ['实测千单成本已降至 28 元。', '千单成本已降至28元', '成本为28元', '实测结果是２８元', '目标已达成', '目标是28万元', '实测28', '已达标']) {
  assert(!read(goal, text), text);
}
assert(!read(goal, '目标为 28 元', '实测结果'));
assert(!read(goal, '实测28元', '成本', '', [{...fact, id:'different', task:'unrelated', detail:'包装费实测28元'}]));
assert(read(goal, '目标为 28 元，仍未实测。'));
assert.equal(read(goal, '目标为 28 元，仍未实测。', '成本', '28 元')?.highlight, '目标为 28 元');
assert.equal(read(goal, '目标为 28 元，仍未实测。', '成本', '28 元')?.tone, 'amber');
const mixed = '基线 40 元，目标 28 元，实测 35 元。';
assert(read(mixed, '目标 28 元，实测 35 元。'));
assert(!read(mixed, '目标 35 元，实测 28 元。'));
assert(!read(mixed, '实测 40 元。'));
assert(!read('目标95%，实测81.5%', '实测 95%'));
assert(read('目标95%，实测81.5%', '实测 81.5%'));
assert(!read('预估 3,200 元。', '实测3200元'));
assert(read('实测 3,200 元。', '实测3200元'));
assert(!read('实测 -28 元', '实测 28 元'));
assert(!read('目标值：28 元 实测值：35 元', '实测 28 元'));
assert(read('目标值：28 元 实测值：35 元', '目标 28 元，实测 35 元'));
assert(read('接驳约17分钟', '接驳约 17 分钟'));
console.log('PASS report integrity · private records, manual endings, frozen editions, metric roles and saved claims');
