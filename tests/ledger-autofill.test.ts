import assert from 'node:assert/strict';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {buildProjectRelayMemory} from '../src/data/projectRelayMemory';
import {projectLedgerTable,renderLedgerTable} from '../src/data/projectLedgerTable';
import {sealProjectCreation,projectOrigins} from '../src/data/projectOrigins';
import {autoLedger} from '../src/data/ledgerAutofill';
import {workingFields,fieldBasis} from '../src/data/ledgerFields';
import {ensureCollaboration} from '../src/data/collaboration';
import {planningContext,type ApprovedOutline} from '../src/data/projectOutlines';

const projectId='auto',text='我要完成AI Lab的升级工作';
const s=createEmptySnapshot({id:projectId,name:'AI Lab',description:text,goalSource:'human'});
const context=['服务对象：参观客户','预算上限：5 万','预算：8 万','时间窗口：待定','交付：例如报告','格式：是否用图片？',
  '> 目标：引用内容','```text','验收标准：不可采用','```','本次仅针对软件。必须保持兼容。','指标：启动 | 目标值：1 | 单位：秒',
  '指标：启动 | 目标值：1 | 单位：秒','指标：延迟 | 目标值：10','指标：延迟 | 目标值：20','指标：用户 | 目标值：待定'].join('\n');
s.project.creationRecord=sealProjectCreation(s.project,{requestId:'setup',tasks:[],
  origin:{noteId:'n',title:'工作',text,line:0},background:context,backgroundParts:{context,supplement:''}});
const c=ensureCollaboration(s);
const origins=projectOrigins(s);
origins.current.background=context;
const plan:ApprovedOutline={id:'a',agentId:'codex',version:2,projectId,approvedAt:'2030-01-01',text,
  instruction:'拆子项目',understanding:'验收标准：模型总结不能做要求',sourceNoteId:'n',sourceLine:0,groups:[],
  goalRevision:origins.current.goalRevision,history:[{question:'预算：99',answer:'不改硬件。'}]};
const task={key:'a1',title:'升级控制台',outlineId:'a',specId:'one',specRevision:1,criteria:['评审通过'],
  dependencies:[],inputs:[{id:'quote',text:'正文',selection:{text:'预算：伪造'}},{id:'change',text:'增加一页说明。'}]};
const rows=autoLedger(origins,[task],[],[plan]);
const initial=rows.find(r=>!r.key)!;
assert.equal(initial.values.audience,'参观客户');
assert.equal(initial.values.inScope,'本次仅针对软件');
assert.equal(initial.values.outOfScope,'不改硬件');
assert.deepEqual(initial.sources.outOfScope,['answer:a:0']);
assert.equal(initial.values.constraints,'必须保持兼容');
assert.deepEqual(initial.conflicts,['budget']);
assert.deepEqual(initial.metricConflicts,['延迟']);
assert.equal(initial.metrics.length,1);
assert.equal(initial.metrics[0].unit,'秒');
for(const name of ['budget','acceptance','due','format','deliverable'])assert.equal(initial.values[name],undefined);
assert.equal(rows.find(r=>r.inputId==='quote')?.values.budget,undefined);
assert.equal(rows.find(r=>r.inputId==='change')?.values.change,'增加一页说明。');
const active=rows.find(r=>r.key==='a1'&&!r.inputId)!;
assert.equal(active.values.acceptance,'评审通过');
assert.equal(active.values.outOfScope,'不改硬件');
assert.deepEqual(rows,autoLedger(origins,[task],[],[plan]));
assert.equal(autoLedger(origins,[task],[],[{...plan,projectId:'x'}]).some(r=>r.values.outOfScope),false);
assert.equal(autoLedger(origins,[task],[],[{...plan,goalRevision:-1}]).find(r=>!r.key)?.values.outOfScope,undefined);
assert.equal(autoLedger(origins,[{...task,reviewRequired:true}],[],[plan]).some(r=>r.key),false);
c.ledgerFields=[{id:'check',projectId,revision:1,author:'user',at:plan.approvedAt,basis:fieldBasis(s),
  values:{budget:'4 万'},metrics:[]}];
assert.equal(autoLedger(origins,[task],workingFields(s),[plan]).some(r=>!r.key),false);
assert.deepEqual(planningContext(s).fields,{'预算上限':'4 万'});
const rule={id:'r',decisionId:'r',revision:1,at:plan.approvedAt,kind:'constraint' as const,
  text:'保留原入口',source:'human' as const,authority:'confirmed' as const};
c.decisions.push(rule,{...rule,id:'task',decisionId:'task',taskKey:'a1',text:'其他任务的条件'},
  {...rule,id:'old',decisionId:'old',text:'过期规则'},
  {...rule,id:'withdraw',decisionId:'old',text:'过期规则',revision:2,authority:'withdrawn'});
assert.deepEqual(planningContext(s).constraints,[{kind:'constraint',text:'保留原入口'}]);
c.ledgerFields[0].basis='stale';
assert.equal(planningContext(s).fields,undefined);
assert.equal(autoLedger(origins,[task],workingFields(s),[plan]).some(r=>!r.key),false,'never revive old values after manual review');
const ledger=projectLedgerTable(buildProjectRelayMemory(s,projectId));
assert.doesNotMatch(renderLedgerTable(ledger,false),/输入与输出|映射关系/);
console.log('PASS • ledger autofill • confirmed sources • conflicts • budgets and metrics • scoped evidence');
