import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {updateNote,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {newStudio} from '../src/data/studioStore';
import {documentImpact,impactContext,impactEntry,impactInput} from '../src/data/projections/documentImpact';
import {runImpactJob} from '../src/data/projections/impactAnalysis';
import {taskKey} from '../src/data/workNote';
import type {WorkDirectory,WorkTarget} from '../src/data/projections/workWriting';

const title='展览方案';
const original=(body:string):KnowledgeNote=>({...blankNote('test'),body,title,studio:newStudio(body,false)});
const edit=(note:KnowledgeNote,body:string)=>updateNote(note,{title,body,editVisit:'change'},'2031-01-01T00:00:00Z');
function compare(old:string,replacement:string,remaining:string,expected:'quiet'|'full'){
  const n=original(old+'\n'+remaining);
  const after=replacement+'\n'+remaining;
  const saved=edit(n,after);
  assert.equal(impactEntry(saved,undefined,0),expected,old+' → '+replacement+' / '+remaining);
  assert.equal(impactEntry(n,undefined,0,{title,body:after}),expected,'draft '+remaining);
  return documentImpact(saved);
}

// Conflicting labels are negative evidence. Adjacent cells, dates, estimates,
// regional cuts and different units must not turn an edit into a warning.
for(const [old,replacement,remaining] of [
  ['宣传预算 8 万元','广告预算 8 万元','摘要：物料按 8 万元排期'],
  ['预算 8 万元','宣传预算 8 万元','摘要：物料按 8 万元排期'],
  ['转化率 20%','转化率 30%','退款率 20%'],
  ['预算 8 万元','预算 9 万元','实际支出 8 万元'],
  ['退货率 20%','退货率 30%','摘要：分享率 20%'],
  ['抽检 25 件','抽检 30 件','摘要：另有 25 份'],
  ['客户满意度 80%','客户满意度 90%','摘要：品牌知名度 80%'],
  ['今年营销预算 8 万元','今年营销预算 10 万元','去年营销预算 8 万元'],
  ['上海场报名 50 人','上海场报名 60 人','北京场报名 50 人'],
  ['计划 40 人','计划 50 人','已到场 40 人'],
  ['Q1 收入 20 万元','Q1 收入 30 万元','Q2 收入 20 万元'],
  ['目标转化率 20%','目标转化率 30%','实际转化率 20%'],
  ['## 收入\n预计 8 万元','## 收入\n预计 9 万元','## 成本\n预计 8 万元'],
  ['验收日期 3月12日','验收日期 3月15日','发售日期 3月12日'],
  ['投放预算 8 万元','投放预算 9 万元','| 投放预算 | 场地预算 |\n|---|---|\n|9万元|8万元|'],
  ['收入 8 万元，成本 8 万元','收入 9 万元，成本 8 万元','结论：成本 8 万元'],
  ['预算 8 万元','预算 9 万元','| 指标 | 金额 |\n| --- | --- |\n| 成本 | 8 万元 |'],
  ['| 指标 | 目标 | 实际 |\n|---|---|---|\n|转化率|20%|20%|','| 指标 | 目标 | 实际 |\n|---|---|---|\n|转化率|25%|20%|','|退款率|20%|20%|'],
  ['计划报名 40 人','计划报名 60 人','历史记录：原计划报名 40 人，现已改为 60 人'],
  ['转化率 20%','转化率 30%','## 转化率\n20% 退款率'],
  ['推广预算 8 万元','推广预算 9 万元','成本 80 万元，材料 8 人']
])assert.deepEqual(compare(old,replacement,remaining,'quiet').related,[],remaining);

for(const [old,replacement,remaining] of [
  ['投放预算 8 万元','投放预算 9 万元','摘要：投放预算 8 万元'],
  ['转化率 20%','转化率 25%','月报仍按转化率 20% 估算'],
  ['客户满意度 80%','客户满意度 90%','摘要：客户满意度 80%'],
  ['报名人数 40 人','报名人数 50 人','执行摘要：报名人数 40 人'],
  ['今年预算 ８ 万元','今年预算 9 万元','当前预算 8 万元'],
  ['收入 8 万元，成本 8 万元','收入 9 万元，成本 8 万元','成本 8 万元，收入 8 万元'],
  ['| 转化率 | 退款率 |\n|---|---|\n| 20% | 20% |','| 转化率 | 退款率 |\n|---|---|\n| 25% | 20% |','结论：转化率 20%']
])assert.equal(compare(old,replacement,remaining,'full').related.length,1,remaining);

const swapped=compare('收入 8 万元，成本 9 万元','收入 9 万元，成本 8 万元','收入 8 万元，成本 9 万元','full');
assert.deepEqual(swapped.related.map(r=>r.matches),[['8万元','9万元']]);
const mixed=compare('收入 8 万元，成本 9 万元','收入 10 万元，成本 7 万元','另有 9 万元，收入 8 万元','full');
assert.deepEqual(mixed.related.map(r=>r.matches),[['8万元']]);
// A common number with no corroborating subject stays available on demand.
assert.equal(compare('预算 8 万元','预算 9 万元','历史记录中另有 8 万元','quiet').related.length,1);
for(const [before,after,line] of [
  ['线下举办','线上举办','执行摘要：预订会场和指引牌'],
  ['展览照常举行','展览延期','执行摘要：按期开放报名'],
  ['活动未取消','活动已取消','还在准备现场签到表'],
  ['活动已取消','活动不再取消','暂停发放入场券'],
  ['活动线下举办','活动从线下改为线上举办','预订场地'],
  ['投放时间提前','投放时间延后','通知供应商'],
  ['负责人：王敏','负责人：周强','执行摘要：由王敏审核'],
  ['允许公开','禁止公开','执行摘要：对外公开宣传'],
  ['上线前验收','上线后验收','执行摘要：上线前提供签字'],
  ['活动免费参加','活动付费参加','说明：免费参加'],
  ['发布范围：全体员工','发布范围：仅限内测组','请向全体员工发送通知'],
  ['活动地点：上海','活动地点：北京','交通：请前往上海'],
  ['负责人：王敏，地点：上海','负责人：王敏，地点：北京','交通：请前往上海'],
  ['交付时间：周一','交付时间：周三','周一安排签收'],
  ['必须先审批','无需先审批','审批材料截止周五']
])compare(before,after,line,'full');
for(const [before,after] of [
  ['通知文案已整理','通知文案已整理好'],['本次活动是线上直播','本次活动是线上直播。'],
  ['要不要延期？','要不要取消？'],['讨论取消按钮','讨论取消按钮的样式'],['活动未取消','活动并未取消'],
  ['负责人：王敏','负责人：王敏。'],['活动照常举行','活动未取消'],
  ['是否免费？','是否收费？'],['新增按钮','新增取消按钮'],
  ['需要审批','需要审批材料'],['不允许公开','禁止公开'],['如果需要，建议延期','如果需要，建议取消'],['线上直播，现场内容待定','线上直播，现场内容已定']
])compare(before,after,'会议纪要','quiet');

// A premise can invalidate a distant paragraph even when it falls outside
// both ends of the manuscript sent to the Agent.
const padding='背景说明。'.repeat(1900);
const from=original('负责人：王敏\n'+padding+'\n## 验收\n由王敏签字后方可发布\n'+padding);
const to=edit(from,from.body.replace('王敏','周强'));
const report=documentImpact(to);
assert.deepEqual(report.related.map(r=>r.line),[4]);
const prompt=impactContext(to,report);
assert.match(prompt,/负责人：王敏 → 负责人：周强/);
assert.match(prompt,/第 4 行.*由王敏签字/);
assert.ok(prompt.length<=12000);
assert.ok(!documentImpact(edit(to,from.body)).stamp);
const done=edit(from,to.body.replace('由王敏','由周强'));
assert.equal(documentImpact(done).related.length,0);
assert.equal(compare('线下举办','线上举办','改为线上，不再线下举办','full').related.length,0);
assert.equal(compare('需要审批','无需审批','其他节目需要报名','full').related.length,0);
assert.equal(compare('允许公开','禁止公开','不允许公开','full').related.length,0);
assert.equal(compare('线下举办','线上举办','取消线下培训，线下签到仍由王敏负责','full').related.length,1);
assert.equal(compare('负责人：王敏','负责人：周强','原负责人王敏已完成交接','full').related.length,0);
assert.equal(compare('活动地点：上海','活动地点：北京','~~~\n前往上海\n~~~\n/本机 上海','full').related.length,0);

const task=(task:string,goal:string,project='p'):WorkTarget=>({
  task,goal,title:task,owner:{project},project,version:1,personal:false,done:false,progress:[],group:'',key:taskKey(project,task),status:'待处理'
});
const dir:WorkDirectory={projects:[],tasks:[task('其他摘要','20%'),task('核对退款率','退款率 20%'),task('核对转化率','转化率 20%'),task('其他项目','转化率 20%','q')]};
const scoped=original('转化率 20%');
scoped.studio!.work={owner:{project:'p'},refs:[]};
const rate=edit(scoped,'转化率 25%');
assert.deepEqual(documentImpact(rate,dir).updatedTasks.map(t=>t.title),['核对转化率']);
assert.doesNotMatch(impactContext(rate,documentImpact(rate,dir)),/退款率|其他项目/);
// The previous client used the same revision and raw visible edits. A new
// display hint alone cannot invalidate an already completed review.
const legacy=edit({...original('负责人：王敏\n由王敏签字'),revision:2,id:'impact-owner-1'},'负责人：周强\n由王敏签字');
assert.equal(documentImpact(legacy).stamp,'cbfe9722e5324130bf2ccb3686c0ed5849ca98be9fa11943435004bc0d309c10');

// Worker snapshots exclude attachment changes, previous chats, pending
// assignments, other projects and everything beyond the chosen baseline.
const snapshot=structuredClone(rate);
snapshot.changes!.push({at:'2031',field:'附件',before:'私有附件名',after:'替换附件'});
snapshot.studio!.seed='笔记未发出的想法';
snapshot.taskPreparation={goal:'派工草稿',idea:'',method:'',data:'单独材料',excerpts:[]};
const source=JSON.stringify(snapshot);
const input=structuredClone(impactInput(snapshot,dir,0));
assert.doesNotMatch(JSON.stringify(input),/派工草稿|单独材料|未发出的想法|私有附件名|替换附件|其他项目/);
const preview=runImpactJob({input,purpose:'preview'});
const findings=runImpactJob({input,purpose:'findings'});
const request=runImpactJob({input,purpose:'request'});
assert.deepEqual(preview,{entry:'full'});
assert.equal(findings.context,undefined);
assert.deepEqual(request.findings,findings.findings);
assert.equal(request.findings!.stamp,documentImpact(snapshot,dir,0).stamp);
assert.equal(request.context,impactContext(snapshot,documentImpact(snapshot,dir,0)));
assert.ok(!('rows' in findings.findings!)&&!('contextTasks' in findings.findings!));
assert.equal(JSON.stringify(snapshot),source);
console.log('Impact signals passed · conflicting metrics, tables, semantic changes, distant evidence, draft parity and scoped tasks');
