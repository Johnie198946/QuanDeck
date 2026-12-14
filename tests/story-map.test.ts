import assert from 'node:assert/strict';
import {storyChapters, storyTheme} from '../src/data/storyMap';

const nativeRows = [
  {text: '产品调研', heading: 1},
  {text: '调研方法', heading: 2},
  {text: '抽样访谈。'},
  {text: '细节', heading: 3},
  {text: '试用用户。'},
  {text: '市场', heading: 2},
  {text: '细节', heading: 3},
];
const native = storyChapters(nativeRows, '产品调研');
assert.deepEqual(native.map(s => [s.title, s.level, s.excerpt]), [
  ['调研方法', 1, '抽样访谈。'], ['细节', 2, '试用用户。'], ['市场', 1, ''], ['细节', 2, ''],
]);
assert.equal(native[1].parentId, native[0].id);
assert.equal(native[3].parentId, native[2].id);
assert.notEqual(native[1].id, native[3].id);
assert.deepEqual(storyChapters([{text: '增加的导语'}, ...nativeRows], '产品调研').map(s => s.id), native.map(s => s.id));
assert.equal(storyTheme('互联网产品调研', native), 'city');
assert.equal(storyTheme('家庭旅行攻略', native), 'travel');
assert.equal(storyTheme('归档', []), 'atlas');

const imported = storyChapters([
  {text: '# 调查'}, {text: '## 发现'}, {text: '示例'},
  {text: '~~~~js'}, {text: '# 未闭合的伪标题'}, {text: '~~~'}, {text: '# 仍在代码里'}, {text: '~~~~'},
  {text: '（一）清单', proseOnly: true}, {text: '二、下一步'}, {text: '（一）目标'},
], '报告');
assert.deepEqual(imported.map(s => [s.title, s.level]), [['调查', 1], ['发现', 2], ['二、下一步', 1], ['（一）目标', 2]]);
assert.deepEqual(imported.map(s=>!!s.authoredHeading),[true,true,false,false]);
assert.equal(imported[1].excerpt, '示例 （一）清单');
assert.equal(imported[3].parentId, imported[2].id);
assert.deepEqual(storyChapters([{text:'普通段落'}], '空'), []);
const regions = storyChapters(['市场分析','产品机会','结论','其他'].map(text => ({text, heading:2})), '');
assert.deepEqual(regions.map(stop => stop.landmarkTheme), ['city', 'frontier', 'travel', undefined]);

assert.deepEqual(storyChapters([{text:'作者自己写的标题',heading:3}], '').map(stop=>[stop.title,stop.level]),
  [['作者自己写的标题',1]]);
const original = storyChapters([{text:'同名', heading:2}, {text:'同名', heading:2}], '');
const edited = storyChapters([
  {text:'同名', heading:2},
  {text:'改名', heading:2, previousId:original[0].id},
  {text:'同名', heading:2, previousId:original[1].id},
], '');
assert.equal(new Set(edited.map(s => s.id)).size, 3);
assert.deepEqual(edited.slice(1).map(s => s.id), original.map(s => s.id));
console.log('Story map headings, hierarchy, excerpts, repeated labels, live identities and themes passed.');
