import assert from 'node:assert/strict';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {workReport,reportRange,type ReportFact} from '../src/data/workReport';
import {weeklyWorkFacts} from '../src/data/weeklyWorkFacts';
import {briefScope,reportBriefRequest,readBrief,bindBrief} from '../src/data/reportBrief';
import {dailyWorkReport} from '../src/data/dailyWorkReport';
import {reviewProjects,showsProgress} from '../src/data/reportReview';

const today='2026-12-17';
const at=(n:number)=>today+'T'+String(n).padStart(2,'0')+':00:00.000Z';
const project=createEmptySnapshot({id:'exhibit',name:'展览'});
project.tasks.gallery={id:'gallery',title:'选择主展厅',sessionIds:[],manualLock:true,completion:null,createdAt:at(8),
  personalRecords:[{id:'memo',text:'个人备忘不参与分析',at:at(9)},
    {id:'a',text:'西展厅的动线暂未核实',at:at(10),progressOrigin:{kind:'project'}},
    {id:'b',text:'核实西展厅只能单向通行，已修改导览图',at:at(11),progressOrigin:{kind:'home'}}]};
for(const period of ['day','week','month'] as const){
  const {start}=reportRange(today,period);
  const scope=()=>briefScope(period,start,today,period==='week'?weeklyWorkFacts([project],[],undefined,start,today,'UTC')
    :workReport([project],[],undefined,start,today,'UTC',period==='day'));
  const selected=scope();
  assert.equal(selected.rows.length,2);
  const {prompt}=reportBriefRequest(selected.input);
  assert.doesNotMatch(prompt,/个人备忘不参与分析|修改私密内容/);
  assert.match(prompt,/本期实际实现了什么/);
  const [early,late]=[...selected.input.sources].sort((a,b)=>a.sequence-b.sequence);
  assert.match(early.detail,/西展厅的动线暂未核实/);
  assert.match(late.detail,/核实西展厅只能单向通行/);
  assert.equal(early.task,late.task);
  const finding={kind:'change',title:'展厅动线',text:'核对通行方向后，导览图已改为单向动线。',refs:[early.ref,late.ref],tone:'blue',highlight:'单向动线'};
  const check=(replacement:Partial<typeof finding>)=>readBrief(selected,{items:[{...finding,...replacement}]});
  const checked=check({})!;
  assert.deepEqual(bindBrief(selected,checked)[0].rows.map(row=>row.at),[at(10),at(11)]);
  assert(!check({refs:[3]}));
  assert(!check({kind:'delivery'}));
  assert(!check({text:'导览图已通过验收'}));
  const activity=project.tasks.gallery.personalRecords![0];
  activity.text='修改私密内容';
  assert.equal(scope().key,selected.key);
  const evidence=project.tasks.gallery.personalRecords![1];
  const before=evidence.text;
  evidence.text='修正之前的记录';
  assert.deepEqual(bindBrief(scope(),checked),[]);
  evidence.text=before;
  for (const manual of ['discard','complete'] as const) {
    project.tasks.gallery.manualClosure={manual,at:at(12)};
    const closed=scope();
    const final=closed.input.sources.filter(row=>row.event.startsWith(manual==='discard'?'已废止':'手动结束'));
    assert.equal(final.length,1);
    const row=closed.rows[final[0].ref-1];
    assert(!showsProgress(row));
    if(manual==='discard') assert.equal(row.kind,'progress');
    for (const kind of ['delivery','result','step','follow']) assert(!readBrief(closed,{items:[{...finding,kind,refs:[final[0].ref]}]}));
    assert(!readBrief(closed,{items:[{...finding,kind:'overview',text:'导览图已验收。',refs:[final[0].ref]}]}));
    const pending={...selected.rows[0],kind:'revision' as const,delivery:'pending',nextSteps:['等待修改']};
    assert.equal(reviewProjects([pending,row])[0].checks.length,0);
    assert.equal(dailyWorkReport([pending,row]).next.length,0);
    assert.deepEqual(bindBrief(closed,checked),[]);
    delete project.tasks.gallery.manualClosure;
  }
  assert.throws(()=>reportBriefRequest({...selected.input,through:'2026-12-32'}),/范围/);
  assert.throws(()=>reportBriefRequest({...selected.input,through:'2027-01-01'}),/范围/);
}
const large=Array.from({length:600},(_,i):ReportFact=>({date:today,title:'展厅动线',detail:'路径'+i,kind:'progress',
  task:i===0?'other':'same',project:'gallery',id:'row'+i,at:new Date(Date.parse(at(1))+1000*i).toISOString()}));
const picked=briefScope('day',today,today,large);
assert(picked.rows.length<=80);
for (const id of ['row0','row1','row599']) assert(picked.rows.some(row=>row.id===id),id);
console.log('Report analysis uses the same evidence across periods and rejects stale or unsupported findings');
