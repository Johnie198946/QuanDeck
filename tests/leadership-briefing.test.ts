import assert from 'node:assert/strict';
import {
  briefingAudiences,
  briefingInstructions,
  briefingSchedule,
  briefingSections,
  isCompleteBriefing,
  splitBriefing,
  type BriefingAudience,
} from '../src/data/leadershipBriefing';

assert.deepEqual(briefingSections.map(s => s.title),
  ['核心结论', '目标与背景', '进展与成果', '分析与洞察', '后续行动', '决策与支持']);
assert.deepEqual(briefingSections.map(s => s.pages), ['1页', '1页', '3–4页', '2–3页', '1–2页', '1页']);
assert.deepEqual(briefingSections.map(s => s.weight), [10, 10, 30, 25, 15, 10]);
assert.equal(briefingInstructions(), briefingInstructions('department'));
for (const audience of Object.keys(briefingAudiences) as BriefingAudience[]) {
  const prompt = briefingInstructions(audience);
  const {label, focus} = briefingAudiences[audience];
  assert.ok(prompt.includes(label) && prompt.includes(focus));
  for (const [index, section] of briefingSections.entries()) {
    assert.ok(prompt.includes('## 0' + (index + 1) + ' ' + section.title + '\n'));
    assert.ok(prompt.includes(section.question) && prompt.includes(section.guidance));
    assert.ok(prompt.includes(section.pages + '，' + section.weight + '%'));
  }
  assert.match(prompt, /20 分钟/);
  assert.match(prompt, /严禁把示例当作项目事实/);
  assert.match(prompt, /AI LAB、TokenOps.*加重「分析与洞察」/);
  assert.match(prompt, /## 附录/);
  assert.match(prompt, /自查五项.*结论.*证据.*洞察.*行动.*决策/);
}
const innovationPrompt = briefingInstructions('technical', true);
assert.match(innovationPrompt, /本次按创新型业务汇报.*是否值得继续投入/);
assert.match(innovationPrompt, /## 03 进展与成果\n（3–4页，25%）/);
assert.match(innovationPrompt, /## 04 分析与洞察\n（2–3页，30%）/);
assert.match(innovationPrompt, /### 三级标题.*每页一个判断.*不要凑页/);
assert.deepEqual(briefingSchedule(true).map(s => s.weight), [10, 10, 25, 30, 15, 10]);
assert.deepEqual(briefingSchedule().map(s => s.weight), [10, 10, 30, 25, 15, 10]);

const contents = ['已完成试点 [S1]', '目标待核实', '![前后对比](data.png)', '验证假设', '月末复盘', '暂无待决事项'];
for (const numbers of [
  ['01 ', '02. ', '03、', '04 ', '05 ', '06 '],
  ['一、', '二、', '三、', '（四）', '五、', '六、'],
  ['', '', '', '', '', ''],
]) {
  const markdown = briefingSections.map(({title}, i) => '## ' + numbers[i] + title + '\n\n' + contents[i]).join('\n\n');
  assert.ok(isCompleteBriefing(markdown));
  assert.deepEqual(splitBriefing('# 阶段汇报\n' + markdown + '\n## 附录\n\n### 数据明细\n- [S1] 试点'),
    {intro: '# 阶段汇报', sections: contents, appendix: '### 数据明细\n- [S1] 试点'});
  assert.ok(!isCompleteBriefing(markdown.replace(contents[0], '   ')));
}

const legacy = '正文\n\n## 已取得成果\n- 保留旧模块';
assert.deepEqual(splitBriefing(legacy), {intro: legacy, sections: Array(6).fill(''), appendix: ''});
assert.ok(!isCompleteBriefing(legacy));
const code = [
  '    ## 02 目标与背景', '保留强制换行  ', '## 其他说明', '### 分析与洞察',
  '````markdown', '## 分析与洞察', '```', '## 进展与成果', '````',
  '~~~', '## 附录', '~~~',
].join('\n');
assert.deepEqual(splitBriefing('## **核心结论**\n' + code + '\n## 核心结论\n补充\n## 06 决策与支持\n保留'),
  {intro: '', sections: [code + '\n\n补充', '', '', '', '', '保留'], appendix: ''});
console.log('Leadership briefing covers audience, evidence, six sections and lossless Markdown fallback.');
