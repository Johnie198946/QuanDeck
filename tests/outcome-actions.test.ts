import assert from 'node:assert/strict';
import {outcomeActions,readOutcomeAction,taskForAction} from '../src/data/outcomeActions';
import {readTaskBriefFields} from '../src/data/taskBriefFields';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {inheritedBrief} from '../src/data/projections/taskBriefData';

const memory=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>{memory.set(k,v);},removeItem:(k:string)=>memory.delete(k),
}});
(async()=>{
  const api=new LocalWorkdeckDataSource();
  const id=(await api.createProject({name:'展览计划',description:'布展准备',outcomeNoteTemplate:'briefing'})).projectId!;
  const context={projectId:id,report:'第一次检查',edition:'edition-1',
    sources:[{id:'S1',title:'场地明细',at:'',status:'收藏资料'}]};
  const line='- [ ] **P1｜核实展位尺寸**：现场测量展位，产出标注尺寸的平面图。[S1]';
  const actions=outcomeActions(['## 04 分析与洞察','- 常规说明','## 05 后续行动','### 安排',
    line,'- [x] 已分配的工作','~~~','- [ ] 代码示例','~~~','## 06 决策与支持','- 待确认方案'].join('\n'),context);
  assert.equal(actions.size,1);
  const first=actions.get(5)!;
  assert.equal(first.title,'核实展位尺寸');
  assert.equal(first.deliverable,'标注尺寸的平面图');
  assert.match(first.background,/第一次检查.*后续行动/su);
  assert.match(first.background,/场地明细/u);
  assert.match(first.criteria.join(''),/测量展位/u);
  const reordered=outcomeActions('\n'+line.replace('S1','S2'),{...context,section:'后续行动',edition:'edition-2'}).get(2)!;
  assert.equal(reordered.source.key,first.source.key);
  assert.throws(()=>readOutcomeAction({...first.source,quote:'被替换'}),/来源/u);
  const table=outcomeActions('## 下一步与交付\n| 行动 | 交付物 | 完成条件 | 状态 |\n|---|---|---|---|\n| 安装 | 展台 | 稳固；通电 | 计划 |\n| 标识 | 标签 | 复核 | 已完成 |',context);
  assert.equal(table.size,1);
  assert.deepEqual(table.get(4)?.criteria,['稳固','通电']);
  const named=outcomeActions('## 下一步与交付\n- 核实尺寸，产出平面图，验收标准：单位为厘米；标注净高 [S1]\n- **确定宽度**：现场复尺\n  交付物：尺寸明细\n  完成条件：全部复核\n- 已完成：通知场地',context);
  assert.equal(named.size,2);
  assert.equal(named.get(2)?.deliverable,'平面图');
  assert.deepEqual(named.get(2)?.criteria,['单位为厘米','标注净高']);
  assert.equal(named.get(3)?.deliverable,'尺寸明细');
  assert.deepEqual(named.get(3)?.criteria,['全部复核']);
  const weekly=outcomeActions(['## 05 后续行动',
    '- [ ] **整理复测安排**，列出复测时间、执行组和记录要求。核对安排后交一页说明。[S1]',
    '- [ ] **复测设备**，周五上午开始。复测后交一页清单，逐台列出温度和签字状态。[S1]',
    '- [ ] **保存记录**：核对记录要求，交付物：签字表，验收标准：逐台签字',
    '- [ ] **核对设备**：核实记录要求。[S1]',
    '- [ ] **核对位置**：记录展台高度。[S1]',
  ].join('\n'),context);
  assert.equal(weekly.get(2)?.deliverable,'一页说明');
  assert.deepEqual(weekly.get(2)!.criteria,['提交一页说明。','列出复测时间、执行组和记录要求。','核对安排。']);
  assert.equal(weekly.get(3)?.deliverable,'一页清单');
  assert(weekly.get(3)?.criteria.includes('逐台列出温度和签字状态。'));
  assert.equal(weekly.get(4)?.deliverable,'签字表');
  assert.deepEqual(weekly.get(4)?.criteria,['逐台签字']);
  assert.equal(weekly.get(5)?.deliverable,'「核对设备」的完成记录');
  assert.equal(weekly.get(6)?.deliverable,'展台高度');
  const withCitation=outcomeActions('## 行动项\n| 行动 | 交付物 | 出处 |\n|---|---|---|\n| 确认 | 图纸 | [S1] |',context);
  assert.match(withCitation.get(4)!.background,/场地明细/u);
  const {source,title,...fields}=first;
  const brief=readTaskBriefFields({...fields,outcomeAction:source,materialRequestId:'draft-a'});
  const created=await api.createTaskWithAttachments(title,[],id,undefined,'manual',brief);
  assert(created.ok,created.message);
  const same=await api.createTaskWithAttachments('另一次保存',[],id,undefined,'manual',{...brief,materialRequestId:'draft-b'});
  assert.equal(same.taskId,created.taskId);
  const saved=(await api.getProjectSnapshot(id))!;
  const task=taskForAction(saved,source.key)!;
  assert.equal(task.id,created.taskId);
  assert.equal(Object.keys(saved.sessions).length,0);
  assert.equal(Object.keys(saved.tasks).length,1);
  assert.equal(task.brief?.outcomeAction?.quote,source.quote);
  assert.deepEqual(saved.collaboration?.specs.find(row=>row.key===task.id)?.criteria,brief.criteria);
  assert.equal(inheritedBrief(saved,task).deliverable,first.deliverable);
  const other=(await api.createProject({name:'另一项目'})).projectId!;
  const rejected=await api.createTaskWithAttachments(title,[],other,undefined,'manual',brief);
  assert.equal(rejected.ok,false);
  console.log('Outcome actions retain their scoped quotes and criteria without an implicit dispatch or duplicate task.');
})().catch(error=>{console.error(error);process.exitCode=1;});
