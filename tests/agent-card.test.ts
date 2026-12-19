import assert from 'node:assert/strict';
import {readCardDesign,readCardMedia,cardTasks,remapChecks} from '../src/data/agentCard';
import {sentenceBlock,readSentence,composedFields,cardLabel,readableCard,flipCheck,cardMarkdown,assertCardSize,sentenceFields} from '../src/data/sentenceCards';
import {cardDocumentContext,putCard,documentSpans,readableDocument,amendCard} from '../src/data/documentText';
import {asksForCard,projectSentence,inferTemplate} from '../src/data/sentenceProjection';
const design=readCardDesign({
 v:1,title:'星空课堂',label:'观测记录与课前提问',summary:'抬头观察',
 parts:[{kind:'matrix',columns:['问题','夏季','冬季'],rows:[['观察对象','织女星','猎户座']]},
 {kind:'quote',rows:[['```星河```']]},{kind:'checklist',rows:[['望远镜'],['笔记本'],['望远镜']]}],
 references:[{title:'原文',url:'https://example.org/stars'},{url:'javascript:alert(1)'},{url:'https://127.0.0.1/demo'}],provider:'example'
});
assert.ok(design);
assert.equal(design.references.length,1);
assert.equal(readCardDesign({...design,v:2}),undefined);
assert.equal(readCardDesign({...design,parts:[{kind:'script',rows:[['danger']]}]}),undefined);
const item={subject:'望远镜',page:'https://example.org/scene',url:'https://example.org/instrument.jpg',credit:'示例',license:'https://example.org/terms',lic:'授权说明'};
const media=readCardMedia({pictures:[item,item,...['http://example.org','https://local.test/?signature=abc','data:image/png;base64,123','https://a.local','https://192.168.0.1/','https://x.y@a.org/','file:///tmp/image'].map(url=>({...item,url}))],requested:['望远镜','望远镜']});
assert.equal(media?.pictures.length,1);
assert.equal(media?.pictures[0].lic,'授权说明');
const fields=composedFields('今晚观察星空',design,media);
assertCardSize(fields);
const done=flipCheck(fields,2);
assert.equal(done.checks,'001');
assert.equal(cardTasks(design).length,3);
const changed={...design,parts:[...design.parts.slice(0,2),{...design.parts[2],rows:[['望远镜'],['星图'],['望远镜'],['笔记本']]}]};
assert.equal(remapChecks(changed,design,done.checks),'0010');
const block=sentenceBlock(done,'star');
assert.equal(cardLabel(block),design.label);
assert.ok(readableCard(done).includes('- [x] 望远镜'));
const before='开场\n\n结束';
const body=putCard(before,{start:2,end:2},block,false).body;
assert.equal(cardMarkdown(block).split('\n').length,3);
const span=documentSpans(body).find(s=>s.card)!;
assert.deepEqual(span.card,block);
assert.ok(readableDocument(body).includes('猎户座'));
assert.ok(readableDocument(body).includes(item.page));
assert.ok(!readableDocument(body).includes('"design"'));
const edited=amendCard(body,span,sentenceBlock({...done,design:{...design,title:'改名'}},block.id));
assert.ok(readableDocument(edited).includes('改名'));
assert.ok(edited.startsWith('开场')&&edited.endsWith('结束'));
assert.throws(()=>amendCard(edited,span,undefined));
assert.equal(readSentence(JSON.stringify({...block,fields:{...fields,design:{v:2}}})),undefined);
assert.deepEqual(sentenceFields('旧版记录','memo'),{text:'旧版记录',template:'memo',checks:''});
const ride=projectSentence('7 月 8 日，按已收藏、尚未预订的航班 ZQ847，09:00 从甲地出发，11:30 抵达乙地。出站后坐车。');
assert.deepEqual([ride.id,ride.fields.number,ride.fields.from,ride.fields.to,ride.fields.state],['ticket','ZQ847','甲地','乙地','尚未预订']);
assert.equal(inferTemplate('请用一张「创意画布」并排比较两种活动'),'options');
assert.equal(inferTemplate('访谈：“现场反馈很及时。”'),'voice');
assert.equal(inferTemplate('AI 2027 年的计划'),'memo');

for(const input of ['做一张体验设计画布卡片，展示节奏','把我的灵感做成一张照片卡','请整理成卡片','设计一个对照卡来呈现结果'])assert.ok(asksForCard(input),input);
for(const input of ['可以用一张交通卡吗？','不要给我生成一张卡片','帮我做一张银行信用卡','出一张购物卡','做一张海报'])assert.ok(!asksForCard(input),input);
for(const input of ['AI 12 月统计','UI 3 迭代','ID2027','QR1'])assert.notEqual(inferTemplate(input),'ticket');
assert.equal(inferTemplate('搭乘 JL1 从甲飞往乙'),'ticket');
const context=cardDocumentContext(body+'\n\nhttps://example.org/private\n\n```ts\nconst SECRET = 42;\n```');
assert.match(context,/开场/);
assert.match(context,/今晚观察星空/);
assert.match(context,/织女星/);
assert.doesNotMatch(context,/https?:|quandeck|SECRET|instrument\.jpg/);
assert.ok(cardDocumentContext('起点'+'中'.repeat(4000)+'终点').endsWith('终点'));
assert.ok(cardDocumentContext('起点'+'中'.repeat(4000)+'终点').length<=2200);
