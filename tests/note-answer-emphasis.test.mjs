import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {answerEmphasis, noteBlankLines} from '../src/components/knowledge/answerEmphasis.ts';

function render(markdown) {
  return renderToStaticMarkup(createElement(ReactMarkdown, {remarkPlugins:[remarkGfm, answerEmphasis], skipHtml:true}, markdown));
}

test('only a standalone empty bold paragraph in a saved note is a blank line',()=>{
  const note = source => renderToStaticMarkup(createElement(ReactMarkdown, {
    remarkPlugins:[remarkGfm, noteBlankLines, answerEmphasis], skipHtml:true,
  }, source));
  for (const gap of ['**\n**', '**\r\n**']) {
    assert.match(note('**开场**\n\n'+gap+'\n\n**结束**'), /<\/strong><\/p>\s*<p><br\s*\/>\s*<\/p>\s*<p><strong/);
  }
  for (const literal of ['\\*\\*\n\\*\\*','```md\n**\n**\n```','`**`','段落\n**\n**','**换行\n继续**','---']) {
    assert.equal(note(literal),render(literal));
  }
  assert.match(render('**\n**'), /\*\*\n\*\*/);
});

test('short emphasized phrases become colored highlights while heading and long emphasis stay readable',()=>{
  const long = '这是一个比较长的段落。'.repeat(6);
  const html = render('# **标题**\n\n**第一站**和**第二站**，再回到**第一站**。\n\n**'+long+'**');
  assert.match(html, /<h1><strong>标题<\/strong><\/h1>/);
  assert.match(html, /<strong data-answer-highlight="jade">第一站<\/strong>和<strong data-answer-highlight="blue">第二站<\/strong>/);
  assert.equal(html.match(/data-answer-highlight="jade"/g)?.length, 2);
  assert.ok(html.includes('<strong>'+long+'</strong>'));
});

test('a sentence does not consume the space or palette of the next anchor',()=>{
  const html=render('**先下车，再沿街前往酒店。** 只需 **步行 6 分钟**。');
  assert.ok(html.includes('<strong>先下车，再沿街前往酒店。</strong>'));
  assert.ok(html.includes('<strong data-answer-highlight="jade">步行 6 分钟</strong>'));
});

test('repairs legacy Chinese delimiters without absorbing the prose between highlights',()=>{
  const html=render('**既有记录： **笔记中已说明。\n\n**方案：**先出发。\n\n是**日期。**继续到**车站**，再换乘。');
  for (const phrase of ['既有记录：','方案：','日期。','车站']) {
    assert.ok(html.includes('>'+phrase+'</strong>'), html);
  }
  assert.match(html, /<\/strong>继续到<strong/);
  assert.ok(!html.includes('**'));
});

test('answer formatting preserves table cells, links, list numbering and literal code or escaped examples',()=>{
  const html=render('| 站点 | 时间 |\n| --- | --- |\n| 京都 | **八点** |\n\n1. 见[地图](https://example.org)。\n2. 输入 `**原样：**正文`。\n\n```md\n**代码：**内容\n```\n\n\\*\\*示例：\\*\\*例子');
  assert.match(html, /<td><strong data-answer-highlight="jade">八点<\/strong><\/td>/);
  assert.match(html, /<ol>\s*<li>见<a href="https:\/\/example.org">地图<\/a>/);
  assert.match(html, /<code>\*\*原样：\*\*正文<\/code>/);
  assert.match(html, /<pre><code class="language-md">\*\*代码：\*\*内容/);
  assert.match(html, /<p>\*\*示例：\*\*例子<\/p>/);
});

test('inserting an answer after other bold text retains its original highlights', () => {
  const heading = '推荐线路', answer = heading+'\n\n**周四**经过**京都站**。';
  const html = renderToStaticMarkup(createElement(ReactMarkdown, {remarkPlugins:[remarkGfm,
    [answerEmphasis, {starts:new Set([heading])}]]}, '**前言**\n\n'+answer));
  assert.match(html, /data-answer-highlight="jade">周四/);
  assert.match(html, /data-answer-highlight="blue">京都站/);
});

test('repaired emphasis records the source offsets used by original-position actions', () => {
  const markdown = '早上**换乘：**先到**换乘：**再走。';
  const tree = {children:[{type:'paragraph',children:[{type:'text',value:markdown,
    position:{start:{line:1,column:1,offset:0},end:{line:1,column:markdown.length+1,offset:markdown.length}}}]}]};
  answerEmphasis()(tree,{toString:()=>markdown});
  const words = tree.children[0].children.map(node=>node.children?.[0] ?? node);
  for (const word of words) {
    assert.equal(markdown.slice(word.position.start.offset,word.position.end.offset),word.value);
  }
  assert.ok(words[3].position.start.offset > words[1].position.start.offset);
});

test('repaired emphasis retains source positions through the Markdown renderer', () => {
  const markdown = '导语\n**方案：**先出发。\n然后换乘。\n\n| 站点 | 时间 |\n| --- | --- |\n| 京都 | 八点 |';
  const positions = new Map();
  function readPositions() {
    return function visit(node) {
      if (node.type === 'text') positions.set(node.value, node.position);
      node.children?.forEach(visit);
    };
  }

  renderToStaticMarkup(createElement(ReactMarkdown, {
    remarkPlugins:[remarkGfm, answerEmphasis],
    rehypePlugins:[readPositions],
  }, markdown));

  for (const [value, line, column, endLine, endColumn] of [
    ['导语\n', 1, 1, 2, 1],
    ['方案：', 2, 3, 2, 6],
    ['先出发。\n然后换乘。', 2, 8, 3, 6],
  ]) {
    const start = markdown.indexOf(value);
    assert.deepEqual(positions.get(value), {
      start:{line, column, offset:start},
      end:{line:endLine, column:endColumn, offset:start+value.length},
    });
  }
});
