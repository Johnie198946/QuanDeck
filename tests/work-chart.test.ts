import assert from 'node:assert/strict';
import {chartSeries,chartSvg,readWorkChart,type WorkChart} from '../src/data/workChart';
import {parseWorkAnswer,newBlock} from '../src/data/workNote';
import {paperText,readPaper} from '../src/data/workPaper';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {readableDocument} from '../src/data/documentText';
import {workPublication} from '../src/data/workPublication';
import {exportStudio} from '../src/data/studioExport';
import {publicationArt,journalPlate} from '../src/data/editionPlates';

const at='2026-05-08T00:00:00Z';
const sample:KnowledgeNote={id:'n',title:'合成样本',body:'',revision:1,history:[],attachments:[],expansions:[],createdAt:at,updatedAt:at,
 studio:{seed:'记录',kind:'note',turns:[],favorites:[],clips:[],manual:true,work:{refs:[],edition:{kind:'study',turn:'story'}}}};
const headers=['时间','份数'],cells=[headers,['甲','4'],['乙','6']];
const chart:WorkChart={kind:'bar',unit:'份',caption:'按月汇总 <script>',source:'合成记录 [1]'};
const ref={title:'实验记录',url:'https://example.org/test'};
const parse=(args:Record<string,unknown>={})=>parseWorkAnswer({blocks:[{...chart,cells,type:'chart',title:'组别分布',...args}],sources:[ref]},'synthetic')?.blocks[0];
for(const kind of ['pie','bar','line'] as const){
 const next={...chart,kind};
 const table=parse({kind,cells:[headers,['甲',4],['乙',6]]})!;
 assert.deepEqual(table.chart,next);
 assert.deepEqual(table.cells,cells);
 assert.equal(table.type,'matrix');
 const raw=paperText([newBlock('p','摘要'),newBlock('h','实验结果',{level:2}),table]);
 const note={...sample,body:raw};
 const block=readPaper(note).blocks.at(-1)!;
 assert.deepEqual(block.chart,next);
 assert.deepEqual(block.cells,cells);
 const plain=readableDocument(note.body);
 assert.match(plain,/按月汇总/);
 assert.match(plain,/合成记录/);
 assert.match(plain,/乙.*6/);
 const html=workPublication(note,{offline:true});
 assert.match(html,/<figure class="chart">/);
 assert.ok(html.includes('data-chart="'+kind+'"'));
 assert.match(html,/查看数据表/);
 assert.match(html,/<desc>甲 4份，乙 6份<\/desc>/);
 assert.match(html,/合成记录 <sup><a href="#ref-1"/);
 assert.match(html,/&lt;script&gt;/);
 assert.doesNotMatch(html,/<script>|<iframe|NaN|Infinity|onload=/);
 assert.equal(exportStudio(note,'html'),workPublication(note));
 block.cells![2][1]='8';
 assert.match(chartSvg(block.cells!,next,'修订后')!,/乙 8份/);
 assert.doesNotMatch(chartSvg(block.cells!,next,'修订后')!,/乙 6份/);
}

assert.equal(readWorkChart({kind:'toString'}),undefined);
assert.equal(parse({kind:'pie',unit:'%'})?.chart,undefined);
assert.equal(parse({kind:'pie',unit:'%'})?.cells?.[0][1],'份数（%）');
assert.equal(parse({kind:'pie',unit:'%',cells:[headers,['甲',33.3],['乙',66.6]]})?.chart,undefined);
assert.equal(parse({kind:'pie',unit:'%',cells:[headers,['甲',33.3],['乙',66.7]]})?.chart?.kind,'pie');
assert.equal(parse({type:'matrix',kind:'line'})?.chart?.kind,'line');
const evidence=(cells:string[][],extra:Record<string,unknown>={},study=true)=>parseWorkAnswer({blocks:[
 {type:'matrix',title:'调查分组',cells,source:'原始样本 [1]',...extra}],sources:[ref]},'fixture',{study})?.blocks[0];
assert.equal(evidence([['月份','到店（人）'],['3 月','6'],['4 月','10']])?.chart?.kind,'line');
assert.equal(evidence([['类别','份额'],['甲','25'],['乙','75']],{unit:'%'})?.chart?.kind,'pie');
assert.equal(evidence([['门店','销量'],['甲','25'],['乙','75']],{unit:'份'})?.chart?.kind,'bar');
assert.equal(evidence(cells,{unit:'份'},false)?.chart,undefined);
assert.equal(evidence(cells,{unit:'份',source:''})?.chart,undefined);
assert.equal(evidence(cells,{unit:'份',source:'[3]'})?.chart,undefined);
assert.equal(evidence([...cells,['总计','10']],{unit:'份'})?.chart,undefined);
assert.equal(evidence([['产品','编号'],['甲','100'],['乙','200']])?.chart,undefined);
const invalid=parse()!;
invalid.cells![1][1]='暂无记录';
const fallback=workPublication({...sample,body:paperText([invalid])});
assert.doesNotMatch(fallback,/data-chart=/);
assert.match(fallback,/组别分布（份）/);assert.match(fallback,/暂无记录/);
assert.match(fallback,/来源 · 合成记录/);
assert.ok(parse({kind:'pie',unit:'%',cells:[headers,['甲',30],['乙',70]]})?.chart);
for(const patch of [{kind:'donut'},{source:' '},{source:'未找到 [2]'},{cells:[headers,['甲','缺资料'],['乙',1]]}]){
 const block=parse(patch);
 assert.equal(block?.type,'matrix');
 assert.equal(block?.chart,undefined);
}
const pie={...chart,kind:'pie' as const};
for(const bad of [[headers,['单个','2']],[headers,['甲','1e99'],['乙','2']],
 [headers,['同名','1'],['同名','2']],[headers,['a','0'],['b','0']],[headers,['a','-2'],['b','12']],
 [headers,['a','10%'],['b','12']],[headers,['a','5元'],['b','12']],
 [headers,...Array.from({length:15},(_,i)=>['样本'+i,'2'])]]){
 assert.equal(chartSeries(bad,pie),undefined);
 assert.equal(chartSvg(bad,pie,'压测'),undefined);
}
for(const values of [['-120','88'],['0','0'],['-800,800.3','-10.03'],['0.00001','0.001'],['-5000000000000','10']]){
 const svg=chartSvg([headers,['甲',values[0]],['乙',values[1]]],chart,'组别');
 assert.ok(svg);
 assert.doesNotMatch(svg,/NaN|Infinity/);
}
const attacked=chartSvg([headers,['</text><script>','4'],['<image href="data:">','6']],{...pie,unit:'</title>'},'样本" onclick="')!;
assert.doesNotMatch(attacked,/<script|<image|onclick="/);
assert.match(attacked,/&lt;script&gt;/);
assert.equal(new Set((['study','management','briefing'] as const).map(publicationArt)).size,3);
assert.match(journalPlate(),/class="journal-art"/);
const journal={...sample,studio:{...sample.studio!,kind:'travel' as const,work:undefined}};
const portable=exportStudio(journal,'html',new Map());
assert.match(portable,/封面插画/);assert.match(portable,/class="journal-art"/);
assert.doesNotMatch(portable,/<img |<script/);
assert.doesNotMatch(portable,/href="#contents"|href="#overview"|class="field-strip"/);
const invalidPaper={mist:'https://example.org/other.webp',ink:'data:font/woff2;base64,ABC</style><script>'};
const literal=exportStudio({...journal,title:'A <寺> & JR 5'},'html',new Map(),undefined,undefined,invalidPaper);
assert.match(literal,/A &lt;寺&gt; &amp; JR 5/);
assert.doesNotMatch(literal,/<script|other\.webp|@font-face|<h1 class="field-columns"/);
const vertical=exportStudio({...journal,title:'海山 · 雨中'},'html',new Map());
assert.match(vertical,/<h1 class="field-columns" aria-label="海山 · 雨中"><span>海山<\/span>/);
assert.ok(!exportStudio(journal,'md').includes('FieldInk'));
console.log('Work charts · single editable table, accessible offline SVG, sources, validation, travel and distinct templates passed');
