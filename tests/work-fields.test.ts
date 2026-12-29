import assert from 'node:assert/strict';
import {adopt,markdown,paperText,readPaper,stampPaper} from '../src/data/workPaper';
import {requestWork,makeOffer} from '../src/data/workRequest';
import {cardTarget,matrixField,replaceField} from '../src/data/workFields';
import {newBlock,parseWorkAnswer,type WorkBlock} from '../src/data/workNote';
import {sentenceFields,composedFields,readableCard,flipCheck,type SentenceFields} from '../src/data/sentenceCards';
import {templateIds,templates} from '../src/data/sentenceTemplates';
import {workPublication} from '../src/data/workPublication';
import {exportStudio,tripImageUrls} from '../src/data/studioExport';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {cardParts} from '../src/data/agentCard';

const date='2026-01-10T00:00:00.000Z';
function make(blocks:WorkBlock[]){
 const n:KnowledgeNote={title:'研究日程',id:'note',revision:8,createdAt:date,updatedAt:date,history:[],attachments:[],expansions:[],
   body:paperText(blocks),studio:{kind:'note',manual:true,work:{refs:[]},seed:'研究日程',turns:[],clips:[],favorites:[]}};
 stampPaper(n.studio!.work!,{blocks,title:n.title,adopted:{}},n.revision);
 return n;
}
const asCard=(f:SentenceFields,id='day-map')=>newBlock('card',readableCard(f),{card:f,id});
const source={subject:'金泽城',credit:'旅人 & 作者',url:'https://example.org/p.webp',page:'https://example.org/castle',
 license:'https://example.org/license',lic:'照片授权'};
const trip=sentenceFields('上午 09:00 兼六园，中午 11:00 金泽城，下午 14:00 美术馆','day');
trip.media={pictures:[source]};
const day=asCard(trip);
const matrix=newBlock('matrix','检查范围',{id:'matrix',cells:[['组件','核对次数'],['项目','36'],['成果','92']],
 sources:[{url:'https://example.org/table',title:'履历',row:1}]});
const note=make([newBlock('p','保留这段话'),day,matrix]);
const dir={tasks:[],projects:[]},p=readPaper(note);
const before=paperText(p.blocks);
assert.equal(before,note.body);
assert.equal(paperText([{...p.blocks[0],text:'仅改文字'},...p.blocks.slice(1)]),note.body.replace('保留这段话','仅改文字'));
const question='金泽城往后挪半小时，其他两站不变。';
const input=requestWork(note,dir,question);
assert.match(input.context,/金泽城 · 到达时间/);
assert.equal(input.cardTarget?.id,day.id);
assert.equal(input.cardTarget?.choices.length,1);
const reply=(value:string,target=day.id)=>parseWorkAnswer({answer:'核对本次修改',target,changes:[{index:1,text:value}]},'agent')!;
const offer=makeOffer(input,reply('11:30'),'change')!;
assert.equal(offer.to.field?.key,'time:1');
assert.equal(offer.to.field?.revision,note.revision);
assert.equal(offer.to.field?.noteId,note.id);
assert.equal(offer.to.after,day.id);
const updated=adopt(p,offer);
assert.equal(updated.blocks[1].card!.text,trip.text.replace('11:00','11:30'));
assert.deepEqual(updated.blocks[1].card!.media,p.blocks[1].card!.media);
assert.equal(updated.blocks[0],p.blocks[0]);
assert.equal(updated.blocks[2],p.blocks[2]);
assert.equal(paperText(p.blocks),before);
assert.equal(readPaper(make(updated.blocks)).blocks[1].card!.text,updated.blocks[1].card!.text);
assert.throws(()=>adopt(updated,offer),/已经写入/);
assert.throws(()=>adopt({...p,blocks:[p.blocks[2]]},offer),/已经改动/);
const mutated=structuredClone(p);
mutated.blocks[1].card!.text=trip.text.replace('14:00','14:10');
assert.throws(()=>adopt(mutated,offer),/已经改动/);
const tainted=structuredClone(offer);
tainted.data.card!.text='整张替换';
assert.deepEqual(adopt(p,tainted),updated);
assert.equal(makeOffer(input,reply('16:79'),'bad'),undefined);
assert.equal(makeOffer(input,reply('11:30','wrong'),'bad'),undefined);
assert.equal(makeOffer(input,reply('11:30，下午改到 15:00'),'bad'),undefined);
assert.equal(makeOffer(input,{...reply('11:30'),changes:[{index:1,text:'11:30'},{index:2,text:'15:00'}]},'bad'),undefined);
assert.equal(cardTarget([day,asCard(trip,'day-two')],question),undefined);
assert.equal(cardTarget([day],'金泽城几点到？'),undefined);
assert.equal(cardTarget([day],'不要改金泽城的时间'),undefined);
assert.equal(cardTarget([day],'金泽城时间往后推迟',matrix.id),undefined);
assert.equal(cardTarget([asCard(sentenceFields('上午 08:00 金泽城，中午 11:00 金泽城','day'))],question),undefined);
assert.equal(cardTarget([day],'金泽城改到 14:00')?.choices[0].before,'11:00');
assert.equal(cardTarget([day],'把晚饭改到 14:00'),undefined);
assert.equal(cardTarget([day],'把晚饭调整到 14:00'),undefined);
assert.equal(cardTarget([asCard(sentenceFields('上午 08:00 金泽城，中午 11:00 金泽城','day'))],'把上午 08:00 金泽城改到 11:00')?.choices[0].before,'08:00');
assert.equal(requestWork(note,dir,'金泽城时间改到 12:00','research').cardTarget,undefined);
assert.equal(requestWork(note,dir,question,undefined,undefined,undefined,p,undefined,{noteAction:'questions'}).cardTarget,undefined);

const headings=requestWork(note,dir,'最后一列的列名再准确一点。');
assert.equal(headings.selection.base?.id,matrix.id);
const replacement=structuredClone(matrix);
replacement.cells![0][1]='检查组合';
const table=makeOffer(headings,{...reply('无'),changes:undefined,target:matrix.id,blocks:[replacement]},'table')!;
assert.equal(table.to.field?.key,'cell:0:1');
const accepted=adopt(p,table);
assert.equal(accepted.blocks[2].cells![0][1],'检查组合');
assert.deepEqual(accepted.blocks[2].cells!.slice(1),p.blocks[2].cells!.slice(1));
assert.deepEqual(accepted.blocks[2].sources,p.blocks[2].sources);
assert.equal(accepted.blocks[2].id,matrix.id);
assert.equal(markdown(accepted.blocks[1]),markdown(p.blocks[1]));
const next=structuredClone(p.blocks[2]);
next.cells![1][1]='38';
const cell=matrixField(p.blocks[2],next,note.id,note.revision)!;
assert.equal(cell.key,'cell:1:1');
assert.deepEqual(replaceField(p.blocks[2],cell)!.cells,next.cells);
next.cells![2][1]='95';
assert.equal(matrixField(p.blocks[2],next,note.id,note.revision),undefined);
assert.equal(matrixField(matrix,{...replacement,chart:{kind:'bar',source:'z',unit:'次',caption:''}},note.id,8),undefined);
assert.equal(matrixField(matrix,{...replacement,sources:[]},note.id,8),undefined);
assert.equal(matrixField(matrix,{...replacement,cells:replacement.cells!.slice(1)},note.id,8),undefined);

const design=composedFields('原始描述',{v:1,label:'核对',provider:'设计者',title:'验收范围',summary:'内容',
 parts:[{kind:'matrix',columns:['地点','预约时间'],title:'出发',rows:[['站台','12:30']]},
 {kind:'checklist',title:'任务',columns:[],rows:[['备份']]}],references:[{title:'出处',url:'https://example.org/guide'}]},trip.media);
const combo=make([asCard(flipCheck(design,0),'combo')]);
const c=requestWork(combo,dir,'把站台的预约时间改到 13:00');
const slot=c.cardTarget!.choices.findIndex(option=>option.before==='12:30')+1;
assert.ok(slot>0,'The row name must not hide the requested time field');
const edited=makeOffer(c,parseWorkAnswer({answer:'调整时间',target:'combo',changes:[{index:slot,text:'13:00'}]},'agent')!,'offer')!;
const change=adopt(c.paper,edited).blocks[0].card!;
assert.equal(change.design!.parts[0].rows[0][1],'13:00');
assert.deepEqual(change.design!.references,design.design!.references);
assert.deepEqual(change.media,c.paper.blocks[0].card!.media);
assert.equal(change.checks,'1');

const image='data:image/webp;base64,QUJD',images=new Map([[source.url,image]]);
const all=templateIds.map((id,i)=>asCard(sentenceFields(templates[id].example,id),'card-'+i));
const edition=make(all);
for(const kind of ['study','management','briefing','travel'] as const){
 const copy=structuredClone(edition);
 if(kind==='travel')copy.studio!.kind='travel';
 else copy.studio!.work!.edition={kind,turn:'edition'};
 const text=exportStudio(copy,'html');
 assert.equal(text.match(/data-template="/g)?.length,23);
 for(const id of templateIds)assert.ok(text.includes('data-template="'+id+'"'),id+' '+kind);
 assert.match(text,/class="np-compare"|class="np-bar"/);
 assert.match(text,/class="np-stack"/);
 assert.match(text,/class="np-trail"/);
 assert.match(text,/class="np-tasks"/);
 assert.doesNotMatch(text,/<script|contenteditable|<button|<textarea|"kind":"sentence"|quandeck\n/i);
}
const mixed=make([day,asCard(flipCheck(sentenceFields('待办：检查证据；接收材料','todo'),0),'todo'),
 asCard(sentenceFields('检查 <script>alert(1)</script>','memo'),'unsafe')]);
for(const travel of [false,true]){
 const copy=structuredClone(mixed);
 if(travel)copy.studio!.kind='travel';
 const text=exportStudio(copy,'html',images);
 assert.ok(text.includes(image));
 assert.match(text,/旅人 &amp; 作者/);
 assert.match(text,/照片授权/);
 assert.match(text,/☑\s*检查证据/);
 assert.match(text,/☐\s*接收材料/);
 assert.doesNotMatch(text,/<script/);
 assert.ok(exportStudio(copy,'md').includes('[x] 检查证据'));
 if(travel)assert.ok(tripImageUrls(copy).includes(source.url));
}
assert.doesNotMatch(workPublication(mixed,{offline:true}),/<img /);
assert.doesNotMatch(workPublication(mixed,{offline:true,images:new Map([[source.url,'data:image/svg+xml;base64,QUJD']])}),/image\/svg\+xml/);
for(const kind of cardParts){
 const parts=[{kind,title:'保留'+kind,columns:kind==='matrix'?['位置','结果']:[],rows:kind==='flight'?[['NH12','航空','出发地','目的地','12:00','14:00']]:[['甲','乙']]}];
 const doc=make([asCard(composedFields('安全输出',{...design.design!,parts}))]);
 for(const travel of [true,false]){
   doc.studio!.kind=travel?'travel':'note';
   const html=exportStudio(doc,'html');
   assert.ok(html.includes('保留'+kind));
   assert.ok(html.includes('https://example.org/guide'));
 }
}
