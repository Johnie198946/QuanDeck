import assert from 'node:assert/strict';
import {collectionCopy} from '../src/data/collectionCopy';

const view=(text:string,title=text.split('\n')[0])=>collectionCopy({source:'note',title,text});
const original='月白旅馆：云海温泉一带，露天浴池需核实。\n山亭：云海温泉附近，步行 8 分钟。\n山城旅店：在南山老街附近，位置便利。';
const result=view(original);
assert.equal(result.title,'3 家住宿备选');
assert.equal(result.summary,'云海温泉 · 南山老街');
assert.deepEqual(result.rows?.map(row=>row.name),['月白旅馆','山亭','山城旅店']);
assert.equal(result.rows?.[0].text,'云海温泉一带，露天浴池需核实。');
assert.equal(view(original,'保留我的标题').title,'保留我的标题');
assert.equal(view('比较住宿\n'+original).rows?.length,3);
assert.equal(view('- **山亭**：云海温泉附近，步行 8 分钟。\n- **山城旅店：** 南山老街附近。').stays,true);
assert.equal(view('你想的很可能是「山城旅店」。\n可以乘船前往。').title,'山城旅店');
assert.equal(view('3 月 4 日出发、3 月 10 日返程').title,'出发与返程日期');
assert.equal(view('2.5 小时').title,'2.5 小时');
assert.equal(view('只记这一行').summary,'');
assert.deepEqual(view('清单\n第一段。\n\n第二段。').paragraphs,['第一段。','第二段。']);
assert.equal(view('负责人：检查酒店合同\n进展：等待酒店报价').stays,false);
assert.equal(view('成本：15.5 元\n交付：16:00').rows?.[1].text,'16:00');
assert.equal(view('出发：09:15\n没有标签的说明。').rows,undefined);
for(const rich of ['|字段|值|\n|---|---|\n|数量|1|','时间：**八点**\n地点：北门','<p>重点</p>','1. 有序列表','==高亮==','[地点](https://maps.apple.com/)', '地点：~~山亭~~\n时间：上午']) {
  assert.deepEqual(view(rich,'标题'),{title:'标题'});
}
for(const props of [{quoteId:'q'},{source:'chat' as const},{flight:{label:'example'}}]){
  assert.deepEqual(collectionCopy({source:'note',title:'资料',text:original,...props}),{title:'资料'});
}
