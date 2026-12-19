import assert from 'node:assert/strict';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {newBlock,parseWorkAnswer,readDrawing,scopeKey,taskKey,workLinks,type WorkScope} from '../src/data/workNote';
import {adopt,markAt,paperText,readPaper,stampPaper} from '../src/data/workPaper';
import {makeOffer,requestWork,writingIntent} from '../src/data/workRequest';
import {candidates,combineUpdates,matchUpdates,type WorkDirectory,type WorkTarget} from '../src/data/projections/workWriting';

const at='2020-01-01T00:00:00.000Z';
const owner={project:'garden',sub:'roof'};
const note:KnowledgeNote={id:'garden-plan',title:'种植笔记',createdAt:at,updatedAt:at,revision:1,history:[],expansions:[],attachments:[],
 body:'# 花园\n\n## 品种选择\n### 试验组\n早春先育苗\n\n## 流程\n记录发芽时间\n\n## 进展\n',
 studio:{seed:'种植笔记',kind:'note',turns:[],favorites:[],clips:[],manual:true,work:{owner,refs:[]}}};
const project=(scope:WorkScope,title:string)=>({scope,title,id:scopeKey(scope),group:'',materials:[]});
function target(scope:WorkScope,task:string,title:string):WorkTarget{
 return {owner:scope,task,key:taskKey(scope.project,task),title,project:scope.project,group:scope.sub||'',
    personal:true,version:7,status:'待开始',progress:[],done:false,goal:title};
}
const first=target(owner,'a','检查苗床'),second=target({project:'other'},'a','安排清扫');
const dir:WorkDirectory={projects:[project(owner,'花园'),project(second.owner,'庭院')],tasks:[first,second]};
note.studio!.work!.refs.push({key:'published',title:'庭院',label:'摘录',text:'风大时注意遮挡',project:'other',stamp:'v1'});
const paper=readPaper(note);
assert.equal(paperText(paper.blocks),note.body);
stampPaper(note.studio!.work!,paper,note.revision);
assert.deepEqual(readPaper(note).blocks.map(b=>b.id),paper.blocks.map(b=>b.id));
assert.equal(markAt(paper,paper.blocks[1].id,true).after,paper.blocks[3].id);
assert.equal(writingIntent('做一张对比表','research'),'table');
assert.equal(writingIntent('帮我画一张流程图'),'flow');
assert.equal(writingIntent('生成插画'),'illustration');
const context=requestWork(note,dir,'检查苗床已完成','progress');
assert.match(context.context,/风大时注意遮挡/);
assert.ok(!context.context.includes(second.title));
assert.deepEqual(context.options,[first]);
assert.deepEqual(candidates(dir,owner,'庭院也检查一下',[]),[second,first]);

const table=parseWorkAnswer({answer:'按光照比较',section:'品种选择',sources:[
 {url:'https://example.org/garden',title:'观察',row:1,detail:'播种'},
 {url:'https://example.org/garden'},{url:'file:///example'}],
 blocks:[{type:'matrix',title:'品种',cells:[['品种','光照'],['雏菊','全日照'],['玉簪','半阴']]}]},'test')!;
assert.equal(table.links.length,1);
const p=makeOffer(requestWork(note,dir,'比较品种，做成表格'),table,'turn1')!;
const article=adopt(paper,p);
const inserted=article.blocks.find(b=>b.turn==='turn1')!;
assert.equal(article.blocks[4],inserted);
assert.throws(()=>adopt(article,p),/已经写入/);
inserted.cells![1][1]='以早晨为主';
const extended=parseWorkAnswer({answer:'补充浇水',blocks:[{type:'matrix',title:'浇水',
 cells:[['品种','光照','水分'],['玉簪','阴','湿润'],['雏菊','全天','适中']]}]},'test')!;
const next=makeOffer(requestWork(note,dir,'给原表增加一列水分','table',inserted.id,undefined,article),extended,'turn2')!;
assert.deepEqual(next.data.cells?.[1],['雏菊','以早晨为主','适中']);
const cited=makeOffer(requestWork(note,dir,'给原表增加一列水分','table',inserted.id,undefined,article),
 {...extended,blocks:[{...extended.blocks[0],sources:[{url:'https://example.org/shade',title:'半阴',row:1}]}]},'cited')!;
assert.deepEqual(cited.data.sources?.map(s=>[s.title,s.row]),[['半阴',2],['观察',1]]);
const changed=adopt(article,next);
assert.equal(changed.blocks.filter(b=>b.type==='matrix').length,1);
assert.equal(changed.blocks[4].id,inserted.id);
const dirty=structuredClone(article);
dirty.blocks[4].cells![1][1]='有改动';
assert.throws(()=>adopt(dirty,next),/原表已经改动/);
const reopened=readPaper({...note,body:paperText(changed.blocks),revision:2});
assert.deepEqual(reopened.blocks[4].cells,changed.blocks[4].cells);
assert.equal(reopened.blocks[4].sources?.[0].row,1);
assert.equal(reopened.blocks[4].turn,'turn2');

const str='松土完成。明天浇水。';
const update=(text:string,match='T1')=>({text,match,certain:true,state:'done'});
const grouped=matchUpdates([update('松土完成'),update('明天浇水')],str,[first],owner);
assert.equal(grouped.length,1);
assert.equal(grouped[0].text,str);
assert.equal(grouped[0].selected,false);
assert.equal(grouped[0].state,undefined);
const single=matchUpdates([update(str)],str,[first],owner)[0];
assert.ok(single.selected);
assert.equal(single.state,undefined);
assert.ok(!matchUpdates([update(str)],str,[{...first,done:true}],owner)[0].selected);
assert.ok(!matchUpdates([update(str)],str,[second],owner)[0].selected);
assert.ok(!matchUpdates([update(str)],str,[first,{...first,task:'b'}],owner)[0].selected);
assert.ok(!matchUpdates([update('另一项已完成')],str,[first],owner)[0].task);
const split=matchUpdates([update('松土完成'),update('明天浇水','T2')],str,[first,second],owner);
assert.equal(combineUpdates(split,str).length,2);
assert.ok(!split.some(x=>x.selected));
const joined=split.map(x=>({...x,task:first.key,selected:true}));
assert.equal(combineUpdates(joined,str)[0].text,str);
assert.equal(combineUpdates(joined,'松土完成。临时记一笔。明天浇水。')[0].text,'松土完成\n明天浇水');
assert.throws(()=>combineUpdates([joined[0],{...joined[1],version:42}],str),/版本/);
assert.throws(()=>combineUpdates([{...joined[0],state:'done'},{...joined[1],state:'running'}],str),/状态/);
const quote={id:paper.blocks[3].id,start:0,end:2,before:'早春先育苗',range:'早春'};
const progress=makeOffer(requestWork(note,dir,'写进展','progress',quote.id,quote),parseWorkAnswer({updates:[update('早春')]},'test')!,'turn3')!;
assert.equal(progress.alsoBody,false);
assert.equal(paperText(adopt(paper,progress).blocks),note.body);
assert.throws(()=>adopt(paper,{...progress,alsoBody:true}),/原句/);
const colors=['#112233','#223344','#334455'];
const paths=colors.map((c,i)=>['M0 0 L10 '+(i+1)+' Z',c,'none',1]);
const drawing=readDrawing({paths})!;
assert.equal(drawing.paths.length,3);
assert.equal(readDrawing({paths:[...paths.slice(0,2),['M0 0 <script>','#123456']]}),undefined);
assert.equal(readDrawing({paths:[...paths.slice(0,2),['M3 3Z','url(https://example.org)']]}),undefined);
assert.equal(workLinks([{title:'unsafe',url:'javascript:bad'},{url:'https://127.0.0.1'}]).length,0);
const gallery=newBlock('illustration','着色',{images:colors.map(title=>({drawing,title,caption:title+' 色卡'})),gallery:[2,0]});
assert.throws(()=>adopt(paper,{id:'empty',data:{...gallery,gallery:[]},to:markAt(paper)}),/请先选择/);
assert.throws(()=>adopt(paper,{id:'invalid',data:{...gallery,gallery:[3]},to:markAt(paper)}),/重新选择/);
const pictures=adopt(paper,{id:'pics',data:gallery,to:markAt(paper)});
const spread=readPaper({...note,body:paperText(pictures.blocks),revision:4}).blocks.slice(-2);
assert.deepEqual(spread.map(x=>x.images?.[0].title),[colors[2],colors[0]]);
assert.notEqual(spread[0].id,spread[1].id);
assert.deepEqual(spread[1].images![0].drawing,drawing);
console.log('Work notes · scoped excerpts, section anchors, document round trip, table refinement, editing, artwork, progress grouping passed');
