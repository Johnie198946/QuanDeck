import assert from 'node:assert/strict';
import {briefScope, bindReview, readBrief, reportBriefRequest, type Insight} from '../src/data/reportBrief';
import {archivedChoices, type Shift} from '../src/data/reportShifts';
import {reviewHtml} from '../src/components/homepage/reviewExport';
import type {ReportFact} from '../src/data/workReport';

const day = '2027-03-01';
const fact = (id:string, hour:number, detail:string, extra:Partial<ReportFact> = {}):ReportFact => ({
  id, project:'A', projectName:'展览', task:'glass', title:'材质', detail, kind:'progress', date:day,
  at:day+'T'+String(hour).padStart(2,'0')+':00:00Z', ...extra,
});
const rows = [
  fact('draft', 8, '原来选透明玻璃。'),
  fact('why', 9, '因为展厅反光，且需要控制预算，必须方便清洁，另受限于工期。'),
  fact('choice', 10, '已决定改用磨砂玻璃。周五送样，仍待验收。'),
  fact('other', 11, '因为展厅反光，已决定改用磨砂玻璃。',{project:'B'}),
  fact('lunch', 9, '因为午餐排队，建议改为自带午餐。',{task:'lunch'}),
  fact('unrelated', 12, '已决定改为自带午餐。',{task:'lunch'}),
  fact('advice', 11, '原来选透明玻璃，建议改用半透玻璃。尚未决定。',{task:'door',progressSource:'agent'}),
  fact('revoked', 12, '已决定改用陶瓷板。',{discarded:true}),
  fact('personal', 12, '原来选透明玻璃，已决定改用磨砂玻璃。',{project:undefined}),
  fact('no-shift', 12, '透明玻璃和磨砂玻璃是两种候选。'),
  fact('check', 12, '原来选透明玻璃，磨砂玻璃仍待确认。'),
];
const scope = briefScope('week', day, day, rows);
const ref = (id:string) => scope.rows.findIndex(row => row.id === id) + 1;
const point = (id:string, text:string, quote=text) => ({ref:ref(id), text, quote});
const example: Shift = {topic:'玻璃材质', status:'decided', before:point('draft','透明玻璃'),
  after:point('choice','磨砂玻璃','已决定改用磨砂玻璃'),
  reasons:[point('why','展厅反光','因为展厅反光'),point('why','控制预算','需要控制预算'),
    point('why','方便清洁','必须方便清洁'),point('why','工期受限','受限于工期')],
  effects:[point('choice','周五送样'),point('choice','仍待验收')]};
const read = (extra:Partial<Shift>={}) => readBrief(scope,{items:[], shifts:[{...example,...extra}]});
const graph = (extra:Partial<Shift>={}) => bindReview(scope,read(extra)).shifts[0];
const initial = graph();
assert.equal(initial.topic,'玻璃材质');
assert.deepEqual(initial.reasons.map(row => row.text),['展厅反光','控制预算','方便清洁']);
assert.equal(initial.before.rows[0].id,'draft');
assert.equal(initial.after.rows[0].id,'choice');
assert.equal(initial.after.tone,'jade');
assert.equal(initial.effects.length,1);
assert.equal(initial.reasons[0].rows[0].id,'why');
assert.equal(graph({reasons:[]}).reasons.length,0);
assert.equal(graph({reasons:[example.reasons[0],example.reasons[0]]}).reasons.length,1);
assert.equal(graph({reasons:[point('why','展厅反光','因为空气潮湿'),point('other','因为展厅反光'),
    point('lunch','因为午餐排队'),point('choice','周五送样'),point('why','因为工期变成 80 天','受限于工期')]}).reasons.length,0);
assert.equal(graph({effects:[point('other','展厅反光'),point('draft','原来选透明玻璃')]}).effects.length,0);
assert.equal(graph({effects:[point('unrelated','自带午餐')]}).effects.length,0);
assert.equal(graph({after:point('advice','半透玻璃','建议改用半透玻璃'),before:point('advice','透明玻璃')}).status,'suggested');
assert.equal(graph({before:point('check','透明玻璃'),after:point('check','磨砂玻璃仍待确认')}).after.tone,'amber');
for (const extra of [
  {topic:'<svg>'}, {topic:'含私人链接 https://x.io'}, {after:point('other','磨砂玻璃')},
  {after:point('revoked','陶瓷板')}, {before:example.after, after:example.before}, {after:example.before},
  {after:point('unrelated','自带午餐')},
  {before:point('no-shift','透明玻璃'), after:point('no-shift','磨砂玻璃')},
  {before:point('personal','透明玻璃'),after:point('personal','磨砂玻璃')},
  {after:{...example.after, ref:999}}, {after:{...example.after,ref:0}}, {before:{...example.before,quote:'不存在'}},
  {after:{...example.after,text:'磨砂玻璃已通过验收'}}, {after:{...example.after,text:'磨砂玻璃已预订'}},
  {after:{...example.after,text:'改用木板'}}, {after:{...example.after,text:'磨砂玻璃 750 元'}},
]) assert(!read(extra),JSON.stringify(extra));
const simple = {kind:'overview', refs:[ref('choice')], text:'改用磨砂玻璃。', title:'材质', tone:'jade',highlight:'磨砂玻璃'} as const;
for (const bad of [true,[],{before:undefined},'x'.repeat(200),null,{...example,reasons:null},{...example,status:'booked'}]) {
  const parsed = readBrief(scope, {items:[simple],shifts:[bad]});
  assert.equal(parsed?.items.length,1);
  assert.equal(parsed?.shifts,undefined);
}
const both = readBrief(scope,{items:[simple],shifts:[example,example,{...example,topic:'门板材质',before:point('advice','透明玻璃'),
  after:point('advice','半透玻璃','建议改用半透玻璃'),reasons:[],effects:[]}]})!;
const saved = JSON.parse(JSON.stringify(both));
assert.deepEqual(readBrief(scope,saved),both);
assert.equal(bindReview(scope,saved).shifts.length,2);
assert.deepEqual(bindReview(briefScope('week',day,day,rows.slice(1)),saved).shifts,[]);
const old:Insight[] = ['change','change','result'].map((kind,i)=>({...simple,title:['材质','时间','取舍'][i],kind:kind as Insight['kind'],refs:[ref('choice')]}));
const historical = bindReview(scope,readBrief(scope,{items:old}));
assert.equal(historical.shifts.length,0);
assert.equal(archivedChoices(historical.claims).length,3);
const html = reviewHtml('week',[],[],s=>s,bindReview(scope,saved).shifts);
assert.match(html,/已决定 · 磨砂玻璃/);
assert.match(html,/建议 · 半透玻璃/);
assert.match(html,/展厅反光 · 控制预算 · 方便清洁/);
assert.doesNotMatch(html,/原来选|因为展厅|必须方便|已决定改用|工期受限|午餐排队/);
assert.equal(reviewHtml('day',[],[],s=>s,[initial]),'');
for (const period of ['day','week','month'] as const) {
  const current=briefScope(period,day,day,rows);
  const req=reportBriefRequest(current.input);
  assert.equal(req.schema.required.includes('shifts'),period==='week');
  assert.equal(!!readBrief(current,{items:[],shifts:[example]}),period==='week');
}
console.log('PASS per-topic weekly changes, exact evidence, optional causes, status, project isolation, frozen versions and scoped export');
