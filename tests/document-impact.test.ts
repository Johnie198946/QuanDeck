import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {updateNote,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {newStudio} from '../src/data/studioStore';
import {requestWork,turnOffer} from '../src/data/workRequest';
import {conversationInputs} from '../src/data/projections/conversationMemory';
import {blockLine,blockAtLine,readPaper,paperText} from '../src/data/workPaper';
import {newBlock,taskKey,type WorkReference} from '../src/data/workNote';
import type {StudioTurn} from '../src/data/travelStudio';
import type {WorkDirectory,WorkTarget} from '../src/data/projections/workWriting';
import {documentImpact,impactContext,currentRefs,impactEntry} from '../src/data/projections/documentImpact';

const at='2031-01-01T01:00:00Z';
const title='春季推广计划';
const source=(body:string):KnowledgeNote=>({...blankNote('impact'),body,title,studio:newStudio(body,false)});
const edit=(n:KnowledgeNote,body:string,editVisit='visit')=>updateNote(n,{title:n.title,body,editVisit},at);
const check=(a:string,b:string)=>documentImpact(edit(source(a),b));

// A saved draft can differ in raw Markdown but look exactly the same.
for(const variant of ['\n'+title+'  ','*'+title+'*','_'+title+'_',title+'\u200b','## '+title,'**'+title+'**',title+'\n~~~js\n9\n~~~',
  title+'\n![图片](attachment:picture-21)']){
  const result=check(title,variant);
  assert.equal(impactEntry(edit(source(title),variant)),'hidden',variant);
  assert.equal(impactEntry(source(title),undefined,0,{title,body:variant}),'hidden',variant);
  assert.deepEqual(result.edits,[],variant);
  assert.equal(result.stamp,'');
}
assert.equal(documentImpact(source(title)).stamp,'');
assert.equal(documentImpact(edit(source(''),title)).stamp,'');
const restored=edit(edit(source(title),title+'第二稿'),title);
assert.equal(documentImpact(restored).stamp,'');
const stale=edit(source('20万元'),'30万元');
stale.body='50万元';
assert.equal(documentImpact(stale).stamp,'');
const titled=updateNote(source('本周发布春季推广计划'),{body:'本周发布春季推广计划',title:'秋季推广计划',editVisit:'title'},at);
assert.deepEqual(documentImpact(titled).edits,[{section:'标题',before:title,after:'秋季推广计划'}]);
const onlyFile={...titled,changes:[{field:'附件' as const,before:'',after:'文件',at}]};
onlyFile.studio!.generated={title,body:'上一轮草稿'};
assert.equal(documentImpact(onlyFile).stamp,'');

// Undo boundaries are smaller than the interval between two checks.
const opened=source('预算 8 万元\n排期 3月13日\n摘要 8 万元，3月13日');
assert.equal(impactEntry(opened),'hidden');
assert.equal(impactEntry(source(''),undefined,0,{title,body:'第一句话'}),'hidden');
assert.equal(impactEntry(edit(source(''),title)),'hidden');
assert.equal(impactEntry(titled),'quiet');
assert.equal(impactEntry(onlyFile),'hidden');
assert.equal(impactEntry(restored),'hidden');
assert.equal(impactEntry(stale),'hidden');
const originalNote=JSON.stringify(opened);
const pending={title,body:opened.body.replace('8','9')};
assert.equal(impactEntry(opened,undefined,0,pending),'full');
assert.equal(impactEntry(opened,undefined,0,{title,body:opened.body+'。'}),'quiet');
assert.equal(impactEntry(opened,undefined,0,{title,body:opened.body}),'hidden');
assert.equal(impactEntry({...opened,studio:newStudio(opened.body,true)},undefined,0,pending),'hidden');
assert.equal(JSON.stringify(opened),originalNote);
const top=edit(opened,opened.body.replace('8','9'),'top');
const both=edit(top,top.body.replace('13','20'),'next');
const sinceOpen=documentImpact(both,undefined,0);
assert.equal(sinceOpen.edits.length,2);
assert.deepEqual(sinceOpen.related[0].matches,['8万元','3月13日']);
both.studio!.turns.push({id:'check-1',impact:{...sinceOpen.range,revision:both.revision,stamp:sinceOpen.stamp},
  result:{shape:{answer:'核对摘要'}}} as StudioTurn);
assert.equal(documentImpact(both).stamp,sinceOpen.stamp);
assert.equal(impactEntry(both),'reviewed');
assert.equal(impactEntry(both,undefined,0,{title,body:both.body},sinceOpen),'reviewed');
assert.equal(impactEntry(both,undefined,0,{title,body:both.body+'，需跟进'},sinceOpen),'quiet');
for(const failure of [{stopped:true},{error:'请求失败'},{result:undefined}]){
  const failed={...both,studio:{...both.studio!,turns:[{...both.studio!.turns[0],...failure}]}};
  assert.equal(impactEntry(failed),'full');
}
assert.equal(impactEntry(top,undefined,0,{title,body:opened.body}),'hidden');
assert.equal(impactEntry(top,undefined,0,{title,body:top.body+'，需跟进'}),'full');
const next=edit(both,both.body.replace('9','15'),'next');
assert.deepEqual(documentImpact(next).edits,[{section:'正文',before:'预算 9 万元',after:'预算 15 万元'}]);
const back=edit(next,both.body,'third');
assert.equal(documentImpact(back).stamp,'');
assert.equal(impactEntry(back),'hidden');
const blocks=[newBlock('p','摘要'),newBlock('p','两行\n第二行',{gap:'\n\n\n'}),newBlock('p','结束')];
for(const [i,b] of blocks.entries())assert.equal(blockAtLine(blocks,blockLine(blocks,i)),b);
assert.equal(blockAtLine(blocks,4),blocks[1]);
assert.equal(blockAtLine(blocks,2),undefined);

const original='## 样本\n统计 40 笔\n## 结论\n40 笔的样本\n## 历史\n140 笔';
const interim=edit(source(original),original.replace('40','4'));
const updated=edit(interim,original.replace('40','48'));
const result=documentImpact(updated);
assert.deepEqual(result.edits,[{section:'样本',before:'统计 40 笔',after:'统计 48 笔'}]);
assert.deepEqual(result.related,[{line:4,text:'40 笔的样本',section:'结论',matches:['40笔']}]);
assert.equal(documentImpact(edit(updated,updated.body.replace('历史','去年'),'later')).related.length,0);
assert.equal(check('上线前需采购\n结论沿用原计划','上线后再采购\n结论沿用原计划').edits.length,1);
assert.equal(check('100人\n三家','三家').edits[0].after,'');
assert.equal(check('三家','100人\n三家').edits[0].before,'');

for(const [was,now,same,different] of [
  ['1,200 万元','1,500 万元','1200万元','200万元、1200元'],
  ['40％','48%','４０ %','140%、40人、40个百分点'],
  ['3月13日','3月20日','3 月 13 号','4月13日、13日、2031年3月13日'],
  ['2031/03/09','2031/04/09','2031年3月9日','3月9日、2031年4月9日'],
  ['3万人','4万人','３ 万人','3万元、3万人次、3万次'],
  ['1.5小时','2小时','1.5 小时','11.5小时、1.5分钟'],
  ['09:30','10:30','9：30','09:31、19:30'],
  ['-20%','-21%','-20%','20%、120%'],
  ['8GB','9GB','8 gb','8TB、108GB'],
]){
  const before=['计划 '+was,'合计 '+same+' 和 '+same,'无关 '+different,'见 https://example.org/'+was.split(' ')[0],'~~~',was,'~~~'].join('\n');
  const report=check(before,before.replace(was,now));
  assert.deepEqual(report.related.map(row=>row.line),[2],was);
  assert.equal(report.related[0].matches.length,1);
}
const long='原有背景'.repeat(350);
const body=['## 预算',long+'预算 8 万元',long.repeat(11),'## 转化','目标 60%','## 汇总','| 成本 | 目标 |','| --- | --- |','| 8万元 | 60% |'].join('\n');
const multi=edit(source(body),body.replace('8 万元','9 万元').replace('60%','80%'));
const review=documentImpact(multi);
assert.equal(review.edits.length,2);
assert.match(review.edits[0].before,/8 万元/);
// The amount was edited under 预算, not 成本. Keep each column independent.
assert.deepEqual(review.related.map(r=>[r.line,r.matches]),[[9,['60%']]]);
const aligned=body.replace('| 成本 |','| 预算 |');
assert.deepEqual(check(aligned,aligned.replace('8 万元','9 万元').replace('60%','80%')).related.map(r=>[r.line,r.matches]),[[9,['8万元','60%']]]);
const prompt=impactContext(multi,review);
assert.ok(prompt.length<=12000);
for(const term of ['8 万元','9 万元','目标 80%','「汇总」','有省略'])assert.ok(prompt.includes(term));
const table=paperText([newBlock('matrix','年度明细',{cells:[['区域','预算'],['东区','8万元']]})]);
const card=check('原计划8万元\n'+table,'改为9万元\n'+table);
assert.ok(card.related.some(row=>row.text.includes('东区')&&row.matches.includes('8万元')));
assert.doesNotMatch(JSON.stringify(card.rows),/quandeck|attachment:|provider/);

// Only selected excerpts may cross a project boundary. Never replace a
// selected quote implicitly or match tasks from an unrelated scope.
const own={project:'a',sub:'one'};
const target=(task:string,project='a',sub='one'):WorkTarget=>({
  key:taskKey(project,task),task,owner:{project,sub},title:task,group:sub,project,status:'进行中',version:4,
  personal:false,done:false,progress:[],goal:'采集 40 笔数据'
});
const linked={...target('发布'),goal:'发布结果'};
const other={...target('外部任务','b'),goal:'采集 40 笔数据'};
const ref:WorkReference={key:'source',project:'b',title:'外部项目',label:'目标',text:'采用 40 笔',stamp:'1'};
const latest={...ref,text:'未选的新内容 48 笔',stamp:'2'};
const dir:WorkDirectory={projects:[{id:'b',title:'外部项目',group:'',scope:{project:'b'},materials:[latest]}],
  tasks:[linked,target('核对样本'),{...target('私人的提醒'),personal:true},other,target('其他分组','a','two')]};
// Adding a shortcut or preparing a separate delegation does not authorize
// using the linked task or the unsent draft for an impact review.
const shortcut=source('总计 40 笔');
shortcut.relatedWork=[{kind:'task',project:'b',task:other.task}];
shortcut.taskPreparation={goal:'未发任务目标',idea:'',method:'',data:'独立材料 40 笔',excerpts:[]};
assert.equal(impactEntry(shortcut,dir),'hidden');
const rewrite=edit(shortcut,'总计 48 笔');
assert.equal(impactEntry(rewrite,dir),'quiet');
const plain=edit(source('总计 40 笔'),'总计 48 笔');
assert.equal(documentImpact(rewrite,dir).stamp,documentImpact(plain,dir).stamp);
assert.doesNotMatch(impactContext(rewrite,documentImpact(rewrite,dir)),/未发任务目标|独立材料|外部任务/);
const scoped=source('总计 40 笔');
scoped.studio!.work={owner:own,refs:[ref],deliveries:{old:{done:true,updates:[
  {key:'sync',task:linked.key,text:'计划不变',selected:true,version:2}
]}}};
const signal=documentImpact(scoped,dir);
assert.equal(impactEntry(scoped,dir),'full');
assert.equal(impactEntry(source('总计 40 笔'),dir),'hidden');
assert.equal(signal.refs[0].latest,latest);
// An unlinked task must have more evidence than an identical quantity.
assert.deepEqual(signal.updatedTasks.map(t=>t.title),['发布']);
assert.doesNotMatch(impactContext(scoped,signal),/核对样本/);
assert.equal(signal.related.length,1);
assert.match(impactContext(scoped,signal),/采用 40 笔/);
assert.doesNotMatch(impactContext(scoped,signal),/未选的新内容|外部任务|其他分组|私人的提醒/);
assert.equal(scoped.studio.work.refs[0],ref);
assert.deepEqual(currentRefs([ref],signal.refs),[latest]);
assert.equal(documentImpact(scoped,dir).stamp,signal.stamp);
dir.projects[0].materials=[];
const unavailable=documentImpact(scoped,dir);
assert.equal(impactEntry(scoped,dir),'full');
assert.notEqual(unavailable.stamp,signal.stamp);
assert.match(impactContext(scoped,unavailable),/来源已不可用/);
assert.deepEqual(currentRefs([ref],unavailable.refs),[ref]);
assert.equal(unavailable.related.length,0);
const sent=scoped.studio.work.deliveries!.old;
sent.updates[0].version=3;
sent.updates[0].state='running';
assert.equal(documentImpact(scoped,dir).updatedTasks.length,0);
linked.version=5;
assert.equal(documentImpact(scoped,dir).updatedTasks.length,1);
scoped.studio.work.deliveries!.old.cancelled=true;
assert.equal(documentImpact(scoped,dir).updatedTasks.length,0);

// An unchanged quote and a linked task still matter when a premise changes.
dir.projects[0].materials=[ref];
assert.equal(impactEntry(scoped,dir),'hidden');
scoped.studio.work.deliveries!.old.cancelled=false;
assert.equal(impactEntry(scoped,dir),'full');
const reviewedTask=documentImpact(scoped,dir);
scoped.studio!.turns.push({id:'task-1',impact:{...reviewedTask.range,revision:scoped.revision,stamp:reviewedTask.stamp},
  result:{shape:{answer:'核对已同步的任务'}}} as StudioTurn);
assert.equal(impactEntry(scoped,dir),'reviewed');
linked.version=6;
assert.equal(impactEntry(scoped,dir),'full');
scoped.studio.work.deliveries!.old.cancelled=true;
scoped.studio.work.intake={project:'a',linked:[linked.task,other.task]};
assert.equal(documentImpact(scoped,dir).stamp,'');
const wording=edit(scoped,'总计 40 笔，不再开展采集工作');
assert.equal(impactEntry(wording,dir),'full');
const semantic=impactContext(wording,documentImpact(wording,dir));
assert.match(semantic,/采用 40 笔/);
assert.match(semantic,/发布结果/);
assert.doesNotMatch(semantic,/外部任务|其他分组|未选的新内容|核对样本/);
const follow=edit(source('春季展览照常举行'),'春季展览延期');
follow.studio!.work={refs:[]};
const checked=documentImpact(follow);
follow.studio!.turns.push({id:'earlier',mode:'note',at,question:'需要同步什么',memoryOmitted:true,
  impact:{revision:follow.revision,stamp:checked.stamp,...checked.range},
  result:{shape:{answer:'请重新确认展馆预订。',sources:[]}}} as StudioTurn);
assert.match(requestWork(follow,dir,'按刚才的意见处理').context,/请重新确认展馆预订/);
assert.doesNotMatch(requestWork(follow,dir,'写一个关于春天的故事').context,/请重新确认展馆预订/);
assert.doesNotMatch(requestWork(edit(follow,'已取消'),dir,'按刚才的意见处理').context,/请重新确认展馆预订/);
assert.deepEqual(conversationInputs(follow.studio!,own),[]);
const large=source(Array.from({length:40},(_,i)=>'第'+i+'组 '+long+' 8万元').join('\n'));
const many=edit(large,large.body.replaceAll(' 8万元',' 9万元'));
const condensed=impactContext(many,documentImpact(many));
assert.ok(condensed.length<=12000);
assert.match(condensed,/有省略/);
const history=source('可见 30 人\n备注 20 人');
history.history=[{title,revision:1,at,body:'可见 20 人\n备注 20 人'}];
assert.equal(documentImpact(history).related.length,1);
assert.equal(documentImpact(history).related[0].uncertain,true);
assert.equal(impactEntry(history),'quiet');
assert.equal(impactEntry(history,undefined,0,{title,body:history.body+'。'}),'quiet');
const turn={id:'check',impact:{revision:2,stamp:'old',from:0,through:1},result:{shape:{answer:'这是检查意见'}}} as StudioTurn;
assert.equal(turnOffer(turn,readPaper(history)),undefined);
console.log('Document impact · visible edits, complete values, scoped references and read-only answers passed');
