import assert from 'node:assert/strict';
import {dailyWorkReport, dailyReportText} from '../src/data/dailyWorkReport';
import {briefScope, reportBriefRequest, readBrief, bindBrief, summarizeDay, type Insight} from '../src/data/reportBrief';
import {deliveryReview, reviewProjects, visibleReportRows} from '../src/data/reportReview';
import type {ReportFact} from '../src/data/workReport';

const date = '2027-03-17';
const fact = (id: string, extra: Partial<ReportFact> = {}): ReportFact => ({
  id, project: 'private-scope', projectName: '海湾行程', task: 'unshared-task', date,
  at: date + 'T10:00:00Z', title: '入住安排', detail: '选择了云杉酒店，房型待核对。', kind: 'progress', ...extra,
});
const records = [fact('lodging'), fact('train', {task: 'transfer', title: '接驳班车', detail: '约 17 分钟到站。'}),
  fact('work', {project: 'private-design', task: 'art', projectName: '样品', title: '图稿', detail: '完成校对。'})];
const unmodified = structuredClone(records);
const scope = briefScope('day', date, date, records);
const index = (id: string) => scope.rows.findIndex(row => row.id === id) + 1;
const inn = index('lodging'), train = index('train');
const claim: Insight = {kind: 'topic', title: '入住与接驳', text: '选择了云杉酒店，接驳约 17 分钟。',
  highlight: '云杉酒店', tone: 'jade', refs: [inn, train]};
const account = readBrief(scope, {items: [claim]})!;
assert.equal(account.items.length, 1);
assert.equal(scope.input.sources[inn - 1].topic.startsWith('progress'), true);
assert.notEqual(readBrief(scope, {items:[{...claim, kind:'project', title:'海湾行程'}]})?.items[0].title, '海湾行程');
assert(!readBrief(scope, {items:[{...claim, kind:'delivery'}]}));
assert.equal(bindBrief(scope, account)[0].rows[0].id, 'lodging');
const day = dailyWorkReport(records);
const summarized = summarizeDay(day, bindBrief(scope, account));
assert.equal(summarized.progress.length, 2);
assert.equal(summarized.progress.find(item => item.title === claim.title)?.rows.length, 2);
assert.match(dailyReportText(date, summarized, {summary: '', next: '', decisions: ''}), /选择了云杉酒店，接驳约 17 分钟/);
assert.equal(day.progress.length, 3);
assert.deepEqual(records, unmodified);

for (const change of [
  {refs: [0]}, {refs: [9]}, {refs: [0.1]}, {refs: []}, {refs: [inn, index('work')]},
  {kind: 'hotel', title: '另一家酒店'}, {text: '已预订云杉酒店'}, {text: '已通过验收。'},
  {text: '总价 125 元'}, {text: '总价 17 万元'}, {text: '<script>'}, {text: 'https://example.org/hidden'},
  {kind: 'send'}, {title: {}}, {text: null}, {highlight: 4}, {tone: 'red'},
]) assert.equal(readBrief(scope, {items: [{...claim, ...change}]}), undefined, JSON.stringify(change));
assert.equal(readBrief(scope, {items: [claim, {...claim, refs: [42]}]})?.items.length, 1);
assert.equal(readBrief(scope, {items: [{...claim, highlight: '不存在'}]})?.items[0].highlight, '');
for (const highlight of ['待核对', '核对', '房型待核对', '']) {
  const pending = readBrief(scope, {items: [{...claim, text: '云杉酒店房型待核对。', highlight}]})!.items[0];
  assert.equal(pending.tone, 'amber');
  assert(pending.highlight.includes('待核对'));
}
assert.equal(readBrief(scope, {items: [{...claim, text: '选择了云杉酒店，房型待核对。'}]})!.items[0].tone, 'jade');
assert.equal(readBrief(scope, {items: [{...claim, text: '无需预订。', highlight: '无需预订'}]})!.items[0].tone, 'jade');
assert.equal(readBrief(scope, {items: [null, false, 'hi']}), undefined);
assert.equal(readBrief(scope, {items: Array(500).fill(claim)}), undefined);
assert.equal(readBrief(scope, {items: [{...claim, kind: 'hotel', title: '云杉酒店'}]})?.items.length, 1);
for (const changed of [
  briefScope('week', date, date, records),
  briefScope('day', date, '2027-03-18', records),
  briefScope('day', date, date, records.slice(1)),
  briefScope('day', date, date, [...records.slice(1), fact('lodging', {detail:'新内容'})]),
]) assert.deepEqual(bindBrief(changed, account), []);

const hidden = dailyWorkReport(records, [day.progress.find(row => row.title === '入住安排')!.id]);
const selected = visibleReportRows(records, hidden);
assert(!selected.some(row => row.id === 'lodging'));
assert(!reportBriefRequest(briefScope('day', date, date, selected).input).prompt.includes('云杉酒店'));
const input = briefScope('month', '2027-03-01', date, [
  ...Array.from({length: 250}, (_, i) => fact('big-' + i, {detail:'摘录'.repeat(180)})),
  fact('plan', {task: 'planning:0', detail: '无效计划'}),
  fact('future', {date: '2027-03-18', detail: '超出日期'}),
  fact('elsewhere', {project: 'separate', projectName:'小项目', detail: '参会 https://example.org/demo 密码: dummy-content'}),
]).input;
const request = reportBriefRequest(input);
assert(input.sources.length <= 80 && input.sources.length > 10);
assert(request.prompt.includes('小项目'));
assert(!/无效计划|超出日期|private-scope|unshared-task|example.org|dummy-content/.test(request.prompt));
assert(request.prompt.length < 22000);
assert.throws(() => reportBriefRequest({...input, through:'2027-02-28'}));
assert.throws(() => reportBriefRequest({...input, sources:[]}));
assert.throws(() => reportBriefRequest({...input, period:'constructor' as 'month'}));
assert.throws(() => reportBriefRequest({...input, sources:[{...input.sources[0], detail:'m'.repeat(5000)}]}));

const delivered = fact('draft', {kind:'submission', version:1, delivery:'draft'});
const accepted = fact('pass', {kind:'accepted', version:1, delivery:'draft'});
const second = fact('second', {kind:'submission', version:2, delivery:'draft', at:date + 'T12:00:00Z'});
const earlier = fact('carry', {kind:'accepted', delivery:'earlier'});
const other = fact('other', {project:'other', kind:'submission', delivery:'draft'});
const metrics = deliveryReview([delivered, accepted, second, earlier, other]);
assert.equal(metrics.submitted.length, 2);
assert.equal(metrics.accepted.length, 2);
assert.equal(metrics.matched.length, 0);
assert.equal(metrics.outstanding.length, 2);
assert.equal(deliveryReview([delivered, accepted, earlier]).matched.length, 1);
const projects = reviewProjects([delivered, accepted, other, fact('test', {task:'planning:test'}),
  fact('return', {kind:'revision', delivery:'draft', at:date + 'T07:00:00Z'}),
  fact('personal', {project:undefined, task:undefined, kind:'done'})]);
assert.equal(projects.length, 2);
assert.equal(projects.find(p => p.id === 'private-scope')?.tasks, 1);
assert(!projects.some(project => project.checks.length));
assert.equal(reviewProjects([fact('issue', {kind:'revision', delivery:'a'}), second])[0].checks.length, 1);
assert.equal(reviewProjects([fact('issue', {kind:'block'}), second])[0].checks.length, 0);
console.log('PASS report review, Agent evidence, scope, redaction, omitted topics, summaries and distinct delivery states');
