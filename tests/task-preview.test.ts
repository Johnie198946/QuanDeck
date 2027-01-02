import assert from 'node:assert/strict';
import type {NoteReceipt} from '../src/data/noteReceipts';
import {taskPreview,receiptPreview,type TaskView} from '../src/data/projections/taskPreview';
import {resultPictures} from '../src/data/projections/noteResultFiles';

function view<K extends TaskView['kind']>(kind:K,body:string){
  const got=taskPreview({body})?.view;
  assert.equal(got?.kind,kind);
  return got as Extract<TaskView,{kind:K}>;
}

const seatText='报名人数为 72 位来宾。\n\n场地 | 座位\n--|--\n南厅|80 席\n西厅|60 席';
const seats=view('seats',seatText);
assert.deepEqual(seats.rooms,[{name:'南厅',capacity:80},{name:'西厅',capacity:60}]);
assert.equal(seats.people,72);
assert.deepEqual(view('seats','开场需要容纳 72 位来宾。南厅 80 席，步行较远。西厅 60 席。'),seats);
assert.equal(taskPreview({body:'已报名 72 人。南厅 80 席。南厅 65 席。'}),undefined);
for(const invalid of [seatText.replace('72','待定'),seatText.replace('80 席','80 平方米'),
  seatText.replace('60 席',''),seatText+'\n\n预计到场 69 人。',seatText.replace('西厅|60 席','西厅|60~90 席')]){
  assert.equal(taskPreview({body:invalid}),undefined,'only one unambiguous attendance count and known capacities');
}

const route='|时间|地点|安排|\n|--|--|--|\n|09:30|入口|签到|\n|10:30|展厅|听讲解|';
assert.deepEqual(view('route',route).stops[1],{time:'10:30',name:'展厅',detail:'听讲解'});
assert.equal(view('route','9:15 前厅，留出一点时间。\n10:05 东厅，集合。\n10:30 展廊，讲解。').stops.length,3);
assert.equal(taskPreview({body:route.replace('10:30','25:30')}),undefined);
assert.equal(taskPreview({body:'线路预想。傍晚出发，再去南厅。'}),undefined);
assert.equal(taskPreview({body:'\x60\x60\x60md\n'+route+'\n\x60\x60\x60'}),undefined);
assert.equal(taskPreview({body:'> - [x] 不要提取引文\n    - [ ] 示例\n\x60- [ ] 伪清单\x60'}),undefined);

const table='功能 | 旧版 | 新版变化 | 差异\n:--|--|--|--\n签到 | 手工 | 扫码 | 入口分流';
const pair=view('compare','## 背景\n项目|说明\n--|--\n先看|资料\n\n## 入口\n'+table+'\n\n## 闭馆\n'+
  table.replace('签到','离场')+'\n\n'+table.replace('旧版','原稿'));
assert.equal(pair.right,'新版变化');
assert.deepEqual(pair.items.map(x=>x.name),['签到','离场']);
assert.equal(pair.items[0].note,'入口分流');
const numeric=view('compare',table.replace('旧版','2025 版本').replace('新版变化','2026 版本变化'));
assert.equal(numeric.items[0].right,'扫码');
assert.equal(taskPreview({body:table.replace(' | 入口分流','')}),undefined);
assert.equal(taskPreview({body:table.replace('手工','')}),undefined);
assert.equal(taskPreview({body:table+'\n'+'文'.repeat(80001)}),undefined,'do not project incomplete counts');

const check=view('checks','- [x] 准备标牌\n- [ ] 分发材料\n- 随时走访');
assert.equal(check.source,'回复清单');
assert.deepEqual(check.items,[{done:true,name:'准备标牌'},{done:false,name:'分发材料'}]);
assert.deepEqual(view('checks','事项|状态|负责人\n--|--|--\n巡检|受阻|阿明\n清点|已完成|阿周').items[0],
  {name:'巡检',done:false,detail:'受阻 · 阿明'});

const numbers='日期|到场\n--|--\n周一|1,040人\n周二|0人\n周三|800人';
assert.deepEqual(view('chart',numbers).chart.series[0].values,[1040,0,800]);
assert.equal(view('chart',numbers).unit,'人');
for(const v of ['0次','','—','可能有3人','1,3人','3~5人']){
  assert.equal(taskPreview({body:numbers.replace('|0人','|'+v)}),undefined);
}
assert.equal(taskPreview({body:numbers.replace('周一','周三')}),undefined);
const chart={type:'bar',title:'进场',labels:['一组','二组'],series:[{label:'人数',values:[-2,3]}]};
const summary='一组比上次少两人。';
const block=(data:unknown)=>'<quandeck-conclusion>'+JSON.stringify({summary,confirmed:[],open:[],charts:[data]})+'</quandeck-conclusion>';
assert.deepEqual(taskPreview({body:block(chart)}),{lead:summary,view:{kind:'chart',chart,unit:''}});
assert.equal(taskPreview({body:block({...chart,labels:['只有一组']})}),undefined);

const edits=view('edits','原文：今天 10:00 在西门集合。\n修改后：今天 09:45 在东门集合。');
assert.deepEqual(edits.changes.map(c=>[c.before,c.after]),[['10:00','09:45'],['西','东']]);
assert.equal(taskPreview({body:'原文：三十\n不属于当前修改。\n修改后：四十'}),undefined);
assert.deepEqual(view('edits','## 上一稿\n\n今天 10:00 在西门集合。\n\n## 本次建议\n今天 09:45 在东门集合。'),edits);
assert.equal(taskPreview({body:'原文：甲\n修改后：甲'}),undefined);
const receipt:NoteReceipt={id:'one',kind:'回复',title:'图集、表格、清单',projectName:'示例',projectId:'local',
  taskId:'t',at:'2026-03-20T09:00:00Z',text:'开门时间是 10:30。'};
assert.equal(receiptPreview(receipt,receipt.text),undefined,'task title cannot determine a preview');
assert.equal(receiptPreview(receipt,'开门时间是 11:30。',[],true)?.view.kind,'edits');
assert.equal(receiptPreview({...receipt,silent:true},seatText),undefined);
assert.equal(receiptPreview({...receipt,itemId:'other'},seatText),undefined);

const safe={name:'封面',path:'one.png',runId:'only'};
const images='![重复](one.png) ![图二](./b.jpeg) ![外部](https://images.example/a.webp) ![跨目录](../c.png) '+
  '![不支持](d.svg) \x60![例子](sample.jpg)\x60 ![编码穿越](%2E%2E/e.png)';
assert.deepEqual(resultPictures([safe],images,'only'),[safe,{name:'图二',path:'./b.jpeg',runId:'only'}]);
assert.equal(taskPreview({body:images}),undefined,'a Markdown link alone gives no permission to read a file');
assert.equal(resultPictures([safe,{...safe,runId:'',path:'empty.jpeg'}]).length,1);
assert.equal(receiptPreview(receipt,'改过的一句。',[safe],true)?.view.kind,'edits','never substitute stale attachments');
const refs=view('sources','先到前台登记。\n\n[来访须知](https://site.example/guide)\n[重复](https://site.example/guide)\n'+
  '[本地](./guide.pdf)\n[忽略](https://user@site.example/)\n[签名](https://site.example/?sig=example)\n'+
  '[忽略](javascript:noop)\n![图片](https://site.example/a.png)');
assert.deepEqual(refs.sources,[{label:'来访须知',url:'https://site.example/guide',host:'site.example'}]);
const guide=taskPreview({body:'# 入场\n办好签到。\n## 午后\n结论：请保留入场券。方便再次入馆。'});
assert.equal(guide?.lead,'结论：请保留入场券。');
assert.equal(guide?.view.kind,'outline');
assert.equal(taskPreview({body:'仅有一段普通回复。'}),undefined);
console.log('PASS task preview sources, comparisons, measurements, changes, file scope, outlines and conservative fallbacks.');
