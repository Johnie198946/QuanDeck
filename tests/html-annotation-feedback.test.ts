import {test} from 'node:test';
import assert from 'node:assert/strict';
import {htmlAnnotationFeedback,readableHtmlFeedback,type HtmlAnnotation} from '../src/data/htmlAnnotationFeedback';

const mark:HtmlAnnotation={
  id:'a',document:{name:'春日计划.html',version:'a'.repeat(64),artifactId:'synthetic'},
  section:'行程',quote:'第一站\n第二站',comment:'检查站点',
  start:{path:[1,2],offset:0},end:{path:[1,2],offset:7},startOffset:2,endOffset:9,
};
test('one review can contain several HTML selections, a plain mark and a user reply',()=>{
  const one=htmlAnnotationFeedback([mark]),two=htmlAnnotationFeedback([
    {...mark,id:'b',section:undefined,quote:'🚌',comment:'班次'},
    {...mark,id:'c',section:'备注',comment:'保留格式'},
  ]);
  const message=['只改交通','定位批注',one,'[2] 正文内容 · 第三行',two,'补充意见'].join('\n');
  const view=readableHtmlFeedback(message);
  assert.ok(view.includes('春日计划.html · 行程\n「第一站\n第二站」\n检查站点'));
  assert.ok(view.includes('[2] 正文内容 · 第三行'));
  assert.ok(view.includes('春日计划.html\n「🚌」\n班次'));
  assert.ok(view.includes('春日计划.html · 备注'));
  assert.doesNotMatch(view,/批注 \d+ ·/,'mixed feedback preserves the existing plain-mark numbering');
  assert.match(readableHtmlFeedback(two),/^批注 1 · 春日计划.html\n「🚌」\n班次\n\n批注 2 · 春日计划.html · 备注/);
  assert.ok(view.startsWith('只改交通\n定位批注\n')&&view.endsWith('\n补充意见'));
  assert.doesNotMatch(view,/artifactId|startOffset|UTF-16|path/);
  assert.equal(readableHtmlFeedback(view),view);
  assert.ok(message.includes('startOffset')&&message.includes(mark.document.version));
  assert.equal(htmlAnnotationFeedback([mark]),one);
});
test('ordinary text, invalid feedback, and partial markers stay literal',()=>{
  const good=htmlAnnotationFeedback([mark]);
  const header=good.split('\n')[0];
  for(const line of ['[]','[{','[null]','[{"quote":"文本"}]',JSON.stringify([{...mark,section:{}}])]){
    const literal='保留  \n'+header+'\n'+line+'\n';
    assert.equal(readableHtmlFeedback(literal),literal);
  }
  for(const plain of ['原话 '+good,good.replace(mark.document.version,'未核对'),header,'A\n\nB  ']){
    assert.equal(readableHtmlFeedback(plain),plain);
  }
});
