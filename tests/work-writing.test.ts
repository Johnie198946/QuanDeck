import {sourceSnapshot} from '../src/data/workCitations';
import {workPublication} from '../src/data/workPublication';
import {exportStudio} from '../src/data/studioExport';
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
{
 const selected=paper.blocks.find(b=>b.text==='早春先育苗')!;
 const mark=(start:number,end:number)=>({quote:{id:selected.id,start,end,range:selected.text.slice(start,end),before:selected.text},comment:'请精简'});
 const remarks=[mark(0,2),mark(3,5)];
 const request=requestWork(note,dir,'请修订','review',undefined,undefined,paper,undefined,{remarks});
 assert.match(request.context,/早春/);
 assert.doesNotMatch(request.context,/记录发芽时间|往轮讨论/);
 const across=requestWork(note,dir,'请结合全文修订','review',undefined,undefined,paper,undefined,{remarks});
 assert.match(across.context,/记录发芽时间/);
 const changes=makeOffer(request,parseWorkAnswer({answer:'逐处修订',changes:[{index:2,text:'播种'},{index:1,text:'立春以后'}]},'test')!,'revisions')!;
 const revised=adopt(paper,changes);
 assert.equal(revised.blocks.find(b=>b.id===selected.id)?.text,'立春以后先播种');
 assert.equal(adopt(paper,{...changes,changes:changes.changes!.map((m,i)=>({...m,skip:!i}))}).blocks.find(b=>b.id===selected.id)?.text,'早春先播种');
 assert.throws(()=>adopt({...paper,blocks:revised.blocks},changes),/重新选词/);
 assert.throws(()=>requestWork(note,dir,'修订','review',undefined,undefined,paper,undefined,{remarks:[mark(1,3),mark(2,4)]}),/重叠/);
 assert.equal(makeOffer(request,parseWorkAnswer({answer:'错位',changes:[{index:1,text:'a'},{index:1,text:'b'}]},'test')!,'mismatch'),undefined);
 for(const mode of ['study','briefing','management'] as const){
   let plan=requestWork(note,dir,'使用花园资料',mode,undefined,undefined,paper,undefined,{lens:'benchmark'});
   if(mode==='study'){
     const study=structuredClone(note);
     const review=parseWorkAnswer({outline:{title:'试验窗口',focus:'如何核对种植效果？',sections:[
       {title:'利用率',point:'比较各品种',evidence:'种植记录'},
       {title:'下一步',point:'准备复查',evidence:'实地观察'},
     ]}},'test')!;
     assert.equal(makeOffer(plan,review,'outline'),undefined);
     study.studio!.turns=[{id:'outline',question:plan.question,mode:'note',at,work:plan.selection,
       result:{work:review,shape:{answer:'请核对样本',sources:[]}} as any}];
     plan=requestWork(study,dir,'按提纲写作',mode,undefined,undefined,paper,undefined,
       {lens:'benchmark',research:{phase:'write',base:'outline'}});
   }
   const answer=parseWorkAnswer({answer:'初稿完成',title:'试验 <script>窗口',blocks:[
     {type:'p',text:'种植期 [1]'},{type:'h',level:2,title:'利用率'},{type:'flow',title:'过程',items:['育苗','观察','记录']},
     {type:'illustration',title:'实验步骤',labels:['选苗','<script>','记录'],paths:[['M0 1L2 4','#aabbcc'],['M2 4L5 7','#bb1334'],['M5 7L0 1','#ff2211']]},
     {type:'matrix',title:'交付',cells:[['品种','结果'],['A','<iframe>']]},
     {type:'h',title:'下一步'},{type:'checklist',title:'下一步',items:['记录','收集']}
    ],sources:[{title:'记录',url:'https://example.org/public'}]},'test')!;
   const edit=makeOffer(plan,answer,'edition')!;
   const draft=structuredClone(note);
   draft.studio!.turns=[{id:'edition',mode:'note',question:'完成草稿',at,
     result:{work:{...answer,blocks:[]},shape:{sources:[]}} as any,work:{...plan.selection,offer:edit}}];
   const preview={...edit,data:{...edit.data,text:'当前正在修改的育苗建议'}};
   const rewrite=()=>requestWork(draft,dir,'把刚才的草稿改成周报','briefing',undefined,undefined,paper,undefined,{preview}).context;
   assert.match(rewrite(),/当前正在修改的育苗建议/);
   assert.match(rewrite(),/育苗.*观察.*记录/);
   assert.doesNotMatch(rewrite(),/早春先育苗/);
   draft.studio!.work!.adopted={edition:['first']};
   assert.match(rewrite(),/早春先育苗/);
   assert.doesNotMatch(rewrite(),/当前正在修改的育苗建议/);
   draft.studio!.work!.adopted={};
   draft.studio!.turns[0].work!.owner='different';
   assert.doesNotMatch(rewrite(),/当前正在修改的育苗建议|完成草稿/);
   const saved=adopt(paper,edit);
   const copy=structuredClone(note);
   copy.title=saved.title;copy.body=paperText(saved.blocks);copy.revision++;
   stampPaper(copy.studio!.work!,saved,copy.revision);
   copy.studio!.turns=[{id:'edition',mode:'note',question:'仅限内部草稿',at,result:{work:answer} as any,work:plan.selection}];
   const next=structuredClone(copy);
   next.studio!.work!.sourceNote=sourceSnapshot(copy);
   next.studio!.turns=[];
   assert.ok(requestWork(next,dir,'写计划','management').context.includes('https://example.org/public'));
   assert.doesNotMatch(requestWork(next,dir,'写汇报','briefing').context,/仅限内部草稿/);
   const html=workPublication(copy,{project:'花园 <script>'});
   assert.ok(html.includes('class="'+mode+'"'));
   assert.match(html,/<text [^>]*>选苗<\/text>/);
   assert.match(html,/<table>/);assert.match(html,/<ol class="track">/);assert.match(html,/href="#ref-1"/);
   assert.doesNotMatch(html,/<script>|<iframe>|仅限内部草稿|风大时注意遮挡/);
   assert.match(html,/&lt;script&gt;/);assert.match(exportStudio(copy,'html'),/<h2>/);
 }
}
console.log('Work notes · scoped excerpts, section anchors, document round trip, table refinement, editing, artwork, progress grouping passed');
