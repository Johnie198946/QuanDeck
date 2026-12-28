import {paperCaptions,captionParts,captionRows} from '../src/data/photoCaption';
import {readPaper,paperText} from '../src/data/workPaper';
import {checkPhotoSet} from '../src/data/photoUpload';
import assert from 'node:assert/strict';
import {checkedPhotoPages,initialPhotoBody,photoContext,photoKnowledge,photoPurpose,planningPrompt,type PhotoPage} from '../src/data/photoBrief';
import {pastedMarkdown} from '../src/data/notePaste';
import {requestWork} from '../src/data/workRequest';
import {buildKnowledgeIndex,searchKnowledge} from '../src/data/knowledgeIndex';
import {emptyKnowledge,parseKnowledge,type KnowledgeNote} from '../src/data/knowledgeNotes';
import type {StudioTurn,StudioShape} from '../src/data/travelStudio';
import {studioWaitLabel} from '../src/data/studioProgress';

const files=Array.from({length:60},(_,i)=>({id:'file-'+i,name:'照片'+(i+1)+'.jpeg',type:'image/jpeg',size:6000000}));
const single=files.slice(0,1);
assert.equal(photoPurpose('下年度的产品规划，请说明营销怎么写材料、制定方案',single),'briefing');
assert.equal(photoPurpose('这是明年的规划，帮我总结明年到底要做啥',single),'briefing');
assert.equal(photoPurpose('根据这些数据写一篇研究报告',files),'research');
assert.equal(photoPurpose('给负责人准备工作汇报',files),'briefing');
assert.equal(photoPurpose('把项目计划整理成工作汇报',single),'briefing');
assert.equal(photoPurpose('市场调研和营销',files,'management'),'management');
assert.equal(photoPurpose('产品规划',files,'research'),'research');
assert.equal(photoPurpose('产品规划',files,'travel'),undefined);
assert.equal(photoPurpose('旅行规划',single),undefined);
assert.equal(photoPurpose('这是什么？',single),undefined);
assert.equal(photoPurpose('图片内容',files),'notes');
assert.equal(photoPurpose('年度规划',files,'research',true),undefined);
assert.equal(photoPurpose(planningPrompt,[]),undefined);
assert.equal(photoPurpose(planningPrompt,single),'briefing');
assert.doesNotThrow(()=>checkPhotoSet(files));
assert.throws(()=>checkPhotoSet([]),/60/);
assert.throws(()=>checkPhotoSet([...files,...single]),/60/);
assert.throws(()=>checkPhotoSet([{...files[0],size:0}]),/25/);
assert.throws(()=>checkPhotoSet([{...files[0],type:'application/pdf'}]),/格式/);
assert.throws(()=>checkPhotoSet([{...files[0],size:25*1024*1024+1}]),/25/);
assert.throws(()=>checkPhotoSet(files.map(file=>({...file,size:10*1024*1024}))),/500/);
assert.match(studioWaitLabel({stage:'searching',readingPhotos:{done:12,total:60,method:'vision'}})!,/12 \/ 60/);
assert.match(studioWaitLabel({stage:'searching',readingPhotos:{done:60,total:60,method:'ocr'}})!,/汇总/);
const at='2026-12-20T03:00:00Z';
const pages:PhotoPage[]=files.map((file,i)=>({
  fileId:file.id,number:i+1,text:'第'+(i+1)+'页'+(i===30?'春季合作伙伴大会':'')+'文字'.repeat(660),method:'vision',
  uncertain:i===30?'数量缺单位':undefined,
}));
const turn:StudioTurn={id:'first',mode:'note',question:'请梳理重点',at,channel:'briefing',
  media:{photoBrief:'briefing',imageIds:files.map(f=>f.id)},result:{
    mode:'note',revision:1,noteId:'source',requestId:'first',at,stats:[],sourceIds:[],raw:'',
    shape:{answer:'年度业务总结〔图 1〕',sources:[]} as unknown as StudioShape,photoPages:pages}};
const original=['原始年度说明',...pastedMarkdown([],files)].join('\n\n');
const note:KnowledgeNote={id:'source',title:'营运计划',body:original,createdAt:at,updatedAt:at,revision:1,history:[],expansions:[],
  attachments:files,studio:{kind:'note',seed:'营运计划',favorites:[],turns:[turn],clips:[],work:{refs:[]}}};
const body=initialPhotoBody(note,turn)!;
const {blocks}=readPaper({...note,body});
const captions=paperCaptions(blocks,[turn]);
assert.equal(captions.size,60);
const [first,caption]=[...captions][0];
assert.equal(caption.text,pages[0].text);
assert.equal(captions.get(first+60)?.issue,'数量缺单位');
assert.equal(paperText(blocks),body);
const pair=blocks.slice(first,first+2);
assert.equal(paperCaptions(pair,[]).size,0);
assert.equal(paperCaptions([pair[0],blocks[first+3]],[turn]).size,0);
assert.equal(paperCaptions([{...pair[0],code:true},pair[1]],[turn]).size,0);
assert.equal(paperCaptions([{...pair[0],text:'图 1 新说明'},pair[1]],[turn]).get(0)?.text,'新说明');
assert.deepEqual(captionParts('规划回顾 最近修改：12月14日 10:59 【分组】试验 | 方案'),{
  title:'规划回顾',modified:'最近修改：12月14日 10:59',rest:'【分组】试验 | 方案'});
assert.equal(captionParts('正文没有明确标题').rest,'正文没有明确标题');
assert.ok(body.startsWith('年度业务总结'));
assert.ok(body.length<=50000&&body.includes('原始年度说明'));
assert.equal(body.match(/attachment:/g)?.length,60);
assert.equal(body.includes('图 60'),true);
assert.equal(initialPhotoBody({...note,studio:{...note.studio!,manual:true}},turn),undefined);
assert.equal(initialPhotoBody({...note,studio:{...note.studio!,fromExisting:true}},turn),undefined);
assert.equal(initialPhotoBody({...note,body:'已改写'},turn),undefined);
assert.equal(checkedPhotoPages({...turn,result:{...turn.result!,photoPages:[...pages].reverse()}}),undefined);
assert.equal(checkedPhotoPages({...turn,result:{...turn.result!,photoPages:pages.slice(1)}}),undefined);
assert.ok(photoKnowledge(note.studio).includes('春季合作伙伴大会'));
const follow:StudioTurn={...turn,media:undefined,id:'follow',question:'给销售写一版',result:{...turn.result!,
  photoPages:undefined,shape:{...turn.result!.shape,answer:'分销商宣讲稿'}}};
note.studio!.turns.push(follow);
assert.equal(initialPhotoBody(note,turn),undefined);
const saved=parseKnowledge(JSON.stringify({...emptyKnowledge(),notes:[note]}));
for(const q of ['年度业务总结','原始年度说明','数量缺单位','春季合作伙伴大会','分销商宣讲稿']){
  assert.equal(searchKnowledge(buildKnowledgeIndex(saved,[]),q)[0]?.noteId,note.id,q);
}
assert.equal(photoKnowledge({...note.studio!,turns:[{...turn,dismissed:true}]}),'');
assert.equal(photoKnowledge({...note.studio!,turns:[{...turn,memoryOmitted:true}]}),'');
const picked=photoContext([turn],'请核对第 31 张和图 6 的指标',4500);
assert.match(picked,/数量缺单位/);
assert.match(picked,/春季合作伙伴大会/);
assert.match(picked,/第6页/);
assert.ok(!picked.includes('第7页'));
assert.match(photoContext([turn],'第1季度怎么做？',5000),/图 60/);
assert.match(photoContext([turn],'图30至32',5000),/图 31/);
assert.match(photoContext([turn],'图61',5000),/未找到图 61/);
assert.equal(photoContext([{...turn,stopped:true}],'图31',5000),'');
assert.ok(photoContext([turn],'梳理所有照片',4000).length<=4000);
const request=()=>requestWork(note,{tasks:[],projects:[]},'根据图 31 更新行业材料','talk');
assert.match(request().context,/春季合作伙伴大会/);
assert.ok(request().context.length<=12000);
turn.memoryScope='other';
assert.ok(!request().context.includes('春季合作伙伴大会'));
console.log('Photo brief routing, limits, provenance, full-text indexing and scoped follow-ups passed.');

assert.match(studioWaitLabel({stage:'searching',source:'accepted',readingPhotos:{done:0,total:12,method:'vision',phase:'reading',first:1,last:4}})!,/正在读取图 1–4 · 共 12 张/);
assert.match(studioWaitLabel({stage:'searching',source:'output',readingPhotos:{done:8,total:12,method:'vision',phase:'reading',first:9,last:12}})!,/接收图 9–12 · 已读 8/);

assert.deepEqual(captionRows('名称 | 进度 | 时间\n项目 | | 周一'),[['名称','进度','时间'],['项目','','周一']]);
assert.equal(captionRows('零散 | 词语 | 不应成为表格'),undefined);
assert.equal(captionRows('名称 | 进度 | 时间\n项目 | 周一'),undefined);
assert.equal(captionParts('【要点】说明 【下一步】建议').title,'');
