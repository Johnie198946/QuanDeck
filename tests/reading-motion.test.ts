import assert from 'node:assert/strict';
import {rewriteParts,reviewedText} from '../src/components/ui/ai/rewriteParts';
import {activitySeries,ribbonPlot} from '../src/components/homepage/activitySeries';

const before='周五在一楼开会，时间是上午九点。';
const after='周四在一楼开会，时间是下午九点。';
const changes=rewriteParts(before,after);
assert.equal(changes.filter(p=>p.edit!==undefined).length,2);
assert.equal(reviewedText(changes,[true,false]),'周四在一楼开会，时间是上午九点。');
assert.equal(reviewedText(changes,[false,true]),'周五在一楼开会，时间是下午九点。');

const samples=['','初稿','👩‍💻','🧑‍🔧','👨‍👩‍👧‍👦','你的建议','这次调整','\n\n','  new note  ','1. 例子\r\n',
  'Friday afternoon','Thursday noon','中英 + AI，混排 8:20。','e\u0301',' e\u0301,1 ','[网站](https://example.org)','😀😀'];
for(const original of samples) for(const suggestion of samples) {
  const parts=rewriteParts(original,suggestion);
  const edited=parts.filter(p=>p.edit!==undefined);
  assert.equal(reviewedText(parts,[]),original);
  assert.equal(reviewedText(parts,edited.map(()=>true)),suggestion);
  assert.equal(edited.length===0,original===suggestion);
  assert.deepEqual(edited.map(part=>part.edit),edited.map((_,i)=>i));
  for(const part of parts) {
    assert.equal(part.before===part.after,part.edit===undefined);
    assert(!/^(?:\u200d|\p{M})|\u200d$/u.test(part.before+part.after));
  }
}
const huge='字'.repeat(18000);
for(const formatted of ['**现场** 记录','[现场](https://example.org) 记录','`现场` 记录','~~现场~~ 记录']) {
  const parts=rewriteParts('现场 记录',formatted);
  assert.equal(parts.filter(p=>p.edit!==undefined).length,1);
  assert.equal(reviewedText(parts,[true]),formatted);
  assert.equal(reviewedText(parts,[false]),'现场 记录');
}
assert.equal(reviewedText(rewriteParts('**'+before+'**','**'+after+'**'),[true,false]),'**周四在一楼开会，时间是上午九点。**');
assert.deepEqual(rewriteParts('草稿',huge),[{before:'草稿',after:huge,edit:0}]);
assert.equal(rewriteParts('先 '+'a '.repeat(900)+'后','先 '+'b '.repeat(900)+'后').filter(p=>p.edit!==undefined).length,1);
const use=(seconds:number,clicks=1)=>({seconds,clicks,controls:{}});
const series=activitySeries([
  ['2026-12-05',{projects:use(90)}],
  ['2026-12-03',{home:use(-1)}],
  ['2026-12-01',{notes:use(12),home:use(6,3),monitor:use(8)}],
  ['2026-12-02',{home:use(0,4)}],
  ['2026-12-04',{notes:use(75)}],
],['home','notes','projects']);
assert.deepEqual(series.map(item=>item.record?.seconds),[18,0,undefined,75,90]);
assert.deepEqual(series.map(item=>item.record?.clicks),[4,4,undefined,1,1]);
const plot=ribbonPlot(series);
assert.deepEqual(plot.runs.map(run=>[run.start,run.end]),[[0,25],[75,100]]);
assert.equal(plot.points[1]?.y,94);
assert.equal(plot.points[2],undefined);
assert.deepEqual(activitySeries([],['notes']),[]);
assert.deepEqual(activitySeries([['2026-12-01',{home:use(2)}]],['home']),[]);
assert(!JSON.stringify(ribbonPlot(activitySeries([['2026-12-01',{home:use(0)}],['2026-12-02',{home:use(0)}]],['home']))).includes('NaN'));
console.log('Reading motion: reversible Chinese edits, bounded comparisons, missing activity and recorded zeros passed.');
