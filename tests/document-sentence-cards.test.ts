import assert from 'node:assert/strict';
import {
  amendCard,
  documentSpans,
  editableParts,
  headingTags,
  insertBlockText,
  putCard,
  readableDocument,
  styleText,
  textStyle,
} from '../src/data/documentText';
import {
  cardMarkdown,
  cardSums,
  compareValues,
  flipCheck,
  progressOf,
  readableCard,
  readSentence,
  sentenceBlock,
  sentenceFields,
  sentenceLimit,
} from '../src/data/sentenceCards';
import { inferTemplate, projectSentence } from '../src/data/sentenceProjection';
import { templateIds, templates } from '../src/data/sentenceTemplates';

const first = { start: 0, end: 0 };
const cursor = (index: number) => ({ start: index, end: index });
assert.equal(headingTags.length, 6);
for (const [i, h] of headingTags.entries()) {
  const s = styleText('> 明天\n\n第二行', { start: 2, end: 4 }, h);
  assert.equal(s.body, '#'.repeat(i + 1) + ' 明天\n\n第二行');
  assert.equal(textStyle(s.body), h);
  assert.equal(styleText(s.body, s, 'p').body, '明天\n\n第二行');
  const empty = styleText('', first, h);
  assert.deepEqual(empty, { body: '#'.repeat(i + 1) + ' ', start: i + 2, end: i + 2 });
}
assert.equal(styleText('a\n\nb\nc', { start: 0, end: 5 }, 'h6').body, '###### a\n\n###### b\nc');
assert.equal(styleText('x\n> y', cursor(4), 'h1').start, 4);
assert.equal(textStyle('####### invalid'), 'p');
assert.equal(textStyle('#Tag'), 'p');
assert.throws(() => styleText('1. 清单', first, 'h1'), /列表/);
assert.throws(() => styleText('|a|b|', first, 'h2'), /表格/);

assert.equal(templateIds.length, 23);
for (const name of templateIds) {
  const { example } = templates[name];
  const fields = sentenceFields(example);
  assert.equal(fields.template, name, example);
  const card = sentenceBlock(fields, 'sample');
  const serialized = cardMarkdown(card);
  assert.deepEqual(documentSpans(serialized)[0].card, card);
  assert.doesNotMatch(readableDocument(serialized), /"fields"|quandeck/);
  assert.ok(readableCard(fields).length > 0);
  assert.equal(sentenceFields('没有预设的文字', name).template, name);
}
assert.deepEqual(
  projectSentence('上午在只见川拍照，中午去会津川口，下午泡温泉').steps.map((x) => x.label),
  ['上午', '中午', '下午'],
);
assert.equal(inferTemplate('AI 2027年营销活动策划'), 'memo');
assert.equal(inferTemplate('AI Lab 2027年营销活动策划'), 'memo');
assert.equal(inferTemplate('2027年2月29日开会'), 'memo');
assert.equal(inferTemplate('明天下午四点评审'), 'schedule');
assert.equal(projectSentence('2028年2月29日开会').fields.dateText, '2028 年 2 月 29 日');
const flight = projectSentence('2月5日搭 HX616，香港 02:40 飞大阪 07:15');
assert.deepEqual(
  [
    flight.fields.number,
    flight.fields.from,
    flight.fields.to,
    flight.fields.depart,
    flight.fields.arrive,
    flight.fields.state,
  ],
  ['HX616', '香港', '大阪', '02:40', '07:15', ''],
);
assert.deepEqual(cardSums(projectSentence('车票 JPY 1,240，午饭 560日元；车费 36.7元；水 2.6 元；住宿 HK$500')), [
  'JPY 1,800',
  'CNY 39.3',
  'HKD 500',
]);
assert.deepEqual(cardSums(projectSentence('不完整 120，价格 100-200 元，未定', 'cost')), []);
assert.deepEqual(compareValues(projectSentence(templates.measure.example)), {
  from: 18,
  to: 11,
  delta: '减少 7 分钟',
  rate: '38.9%',
});
assert.equal(compareValues(projectSentence('占比由10%到20%'))?.delta, '增加 10 个百分点');
assert.equal(compareValues(projectSentence('占比由10%到20%'))?.rate, '');
assert.equal(compareValues(projectSentence('从 0 元到 6 元'))?.rate, '');
assert.equal(compareValues(projectSentence('从 1 小时到 20 分钟', 'measure')), undefined);
assert.equal(progressOf(projectSentence('共 2 项，已验收 2 项，待复核 3 项')), undefined);

const original = sentenceFields('待办：核对车次；准备手套；检查电池');
const checked = flipCheck(original, 1);
assert.equal(checked.checks, '010');
assert.equal(original.checks, '000');
assert.equal(sentenceFields('待办：准备手套；买便当；核对车次；检查电池', undefined, checked).checks, '1000');
const repeat = flipCheck(sentenceFields('待办：同名；同名'), 1);
assert.equal(sentenceFields('待办清单：先做；同名；同名；同名', undefined, repeat).checks, '0010');
const manual = flipCheck(sentenceFields('待办：[x] 检查'), 0);
assert.equal(sentenceFields('待办：准备；[x] 检查', undefined, manual).checks, '00');

const todo = sentenceBlock(checked, 'abc123');
const source = cardMarkdown(todo);
const body = '甲\n\n## ' + original.text + '\n\n乙';
const start = body.indexOf(original.text),
  end = start + original.text.length;
const replacement = putCard(body, { start, end }, todo, true);
assert.equal(replacement.body, '甲\n\n' + source + '\n\n乙');
assert.equal(replacement.start, replacement.body.indexOf('乙'));
assert.equal(putCard(body, { start, end }, todo, false).body, body.slice(0, end) + '\n\n' + source + '\n\n乙');
assert.match(readableDocument(replacement.body), /- \[x\] 准备手套/);
const [a, b, c] = editableParts(replacement.body);
assert.deepEqual(b.card, todo);
assert.equal(a.end, b.start);
assert.equal(b.end, c.start);
assert.equal(amendCard(replacement.body, b, checked.text), '甲\n\n' + checked.text + '\n\n乙');
assert.throws(() => amendCard(replacement.body.replace('手套', '围巾'), b, checked.text), /已改变/);
assert.throws(() => styleText(source, first, 'h1'), /代码/);
const fence = String.fromCharCode(96).repeat(3);
const tricky = sentenceBlock(sentenceFields('文本 ' + fence + ' <script> ＃ 🚂'), 'fence');
assert.deepEqual(documentSpans(cardMarkdown(tricky))[0].card, tricky);
for (const s of [fence, fence + 'js\nlet a=1', '~~~text\n' + source]) {
  assert.throws(() => putCard(s, cursor(s.length), todo, false), /代码段/);
  assert.throws(() => insertBlockText(s, cursor(s.length), '## abc'), /代码段/);
}
for (const s of [
  fence + 'text\n' + source + '\n' + fence,
  '~~~~\n' + source + '\n~~~~',
  fence + 'quandeck\n{}\n' + fence,
]) {
  assert.equal(readableDocument(s), s);
  assert.equal(editableParts(s).length, 1);
}
assert.equal(readSentence(JSON.stringify({ ...todo, fields: { ...checked, template: 'toString' } })), undefined);
assert.equal(
  readSentence(JSON.stringify({ ...todo, fields: { ...checked, text: 'x'.repeat(sentenceLimit + 1) } })),
  undefined,
);
assert.equal(readSentence(JSON.stringify({ ...todo, fields: { ...checked, checks: '1234' } })), undefined);
console.log('Document · H1–H6, 23 layouts, projections, check state, position checks and fenced examples passed');
