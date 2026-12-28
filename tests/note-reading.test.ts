import assert from 'node:assert/strict';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {readForTurn,readingStamp,readingChange,verifiedPoints,locateNotePoint} from '../src/data/noteReading';
import {parseWorkAnswer} from '../src/data/workNote';
import {readPaper} from '../src/data/workPaper';
import {makeOffer,requestWork} from '../src/data/workRequest';
import {checkQuestionDraft} from '../src/data/notePreparation';

const at='2021-01-01T00:00:00.000Z';
const note:KnowledgeNote={id:'test',title:'展台评审',createdAt:at,updatedAt:at,revision:1,history:[],expansions:[],attachments:[],
 body:'段首标识。\n\n'+'会议记录。'.repeat(1800)+'\n\n末尾标识。',
 studio:{seed:'展台评审',kind:'note',turns:[],favorites:[],clips:[],manual:true,work:{refs:[]}}};
const dir={tasks:[],projects:[]};
const paper=readPaper(note);
const ask=requestWork(note,dir,'有哪些问题？整理成表格','talk',undefined,undefined,paper,undefined,{noteAction:'questions'});
assert.equal(note.body.length,9014);
assert.equal(ask.selection.action,'talk');
assert.equal(ask.selection.reading?.total,3);
assert.ok(ask.selection.reading?.partial);
assert.ok(ask.excerpt!.length<=8000&&ask.context.endsWith('末尾标识。'));
assert.match(ask.context,/段首标识/);
assert.equal(readingStamp(readPaper(note)),ask.selection.reading?.stamp);
assert.equal(readingChange(ask.selection,readingStamp(paper),{refs:[]}),undefined);
assert.equal(readingChange(ask.selection,readingStamp({...paper,title:'更新'}),{refs:[]}),'正文已更新');
assert.equal(readingChange(ask.selection,readingStamp(paper),{refs:[],owner:{project:'another'}}),'项目或引用已变化');
const compact=readForTurn(paper,note.body,120);
assert.ok(compact.text.length<=120&&compact.text.includes('末尾标识')&&compact.text.includes('段首标识'));
const point={quote:'末尾标识',question:'末尾事项是否计入预算？'};
const result=parseWorkAnswer({answer:'需要核对。',notePoints:[point,point,{...point,quote:'会议记录'},{...point,quote:'材料以外'}],
 blocks:[{type:'matrix',title:'事项',cells:[['事项','依据'],['展台','未定']]}]},'test')!;
assert.deepEqual(verifiedPoints(result.notePoints,paper,ask.excerpt!),[point]);
assert.deepEqual(verifiedPoints([point],paper,'段首标识'),[]);
assert.equal(locateNotePoint(paper,point.quote)?.number,3);
assert.equal(makeOffer(ask,result,'one'),undefined);
const table=requestWork(note,dir,'有哪些问题？','talk',undefined,undefined,paper,undefined,{noteAction:'organize',referenceChars:4800});
assert.equal(table.selection.action,'table');
assert.ok(table.context.length<=7200&&table.context.includes('末尾标识'));
const offer=makeOffer(table,result,'two')!;
assert.equal(offer.data.type,'matrix');
assert.equal(offer.to.label,'文末');
assert.equal(offer.to.existing,undefined);
const short={...note,body:'展厅一层。\n\n末尾标识。'};
const draft=checkQuestionDraft(short,point);
assert.equal(draft.excerpts.length,1);
assert.deepEqual(checkQuestionDraft(short,point,draft),draft);
assert.equal(checkQuestionDraft({...short,body:'末尾标识。末尾标识。'},point).excerpts.length,0);
assert.equal(short.taskPreparation,undefined);
assert.throws(()=>requestWork({...note,body:''},dir,'梳理',undefined,undefined,undefined,undefined,undefined,{noteAction:'organize'}),/正文/);
console.log('Note scope, tail preservation, evidence, draft and explicit actions passed');
