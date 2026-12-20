import assert from 'node:assert/strict';
import {makeSelection,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {checkReference,referenceContext,type NoteReference} from '../src/data/noteDiscussion';
import {readPaper,workQuoteSelection} from '../src/data/workPaper';
import {studioContext} from '../src/data/travelStudio';

const body='周二核对人数\n\n## 体验活动\n\n周二核对人数';
const selection=makeSelection(body,body.lastIndexOf('周二'),body.length);
const at='2026-01-01T00:00:00Z';
const annotation={id:'chosen-note',text:'先确认小组人数。',at,selection};
const note:KnowledgeNote={id:'day',title:'筹备',body,revision:1,createdAt:at,updatedAt:at,
  attachments:[],history:[],expansions:[],studio:{kind:'note',seed:'筹备',favorites:[],turns:[],clips:[]},
  annotations:[annotation,{id:'private-note',text:'留给自己的备忘',at}]};
const reference:NoteReference={kind:'annotation',annotationId:annotation.id,selection,text:annotation.text};
const base=studioContext(note);
assert.doesNotMatch(base,/小组人数|备忘/);
assert.equal(referenceContext(base),base);
checkReference(note,reference);
const context=referenceContext(base,reference);
assert.ok(context.includes(annotation.text));
assert.ok(context.includes(selection.quote));
assert.doesNotMatch(context,/chosen-note|private-note|备忘|originalBodyHash|offset/);
assert.equal(referenceContext('无关'.repeat(9000),reference).length,12000);
assert.throws(()=>referenceContext('a'.repeat(12000),reference,11999),/过长/);
assert.throws(()=>referenceContext('',{kind:'passage',selection:{...selection,quote:'长'.repeat(12001)}}),/过长/);
assert.doesNotMatch(referenceContext('',{kind:'passage',selection}),/小组人数|体验活动|备忘/);
assert.throws(()=>checkReference({...note,annotations:[]},reference),/删除/);
assert.throws(()=>checkReference(note,{...reference,text:'另一条'}),/更改/);
assert.throws(()=>checkReference({...note,body:'已更改'},reference),/原文/);
// An orphaned comment can still be discussed without pretending to quote the new text.
checkReference({...note,body:''},{...reference,selection:undefined});
assert.doesNotMatch(referenceContext('',{...reference,selection:undefined}),/周二/);

const {blocks}=readPaper(note);
const quote={id:blocks[2].id,before:'周二核对人数',range:'周二核对人数',start:0,end:6};
assert.deepEqual(workQuoteSelection(blocks,quote),selection);
assert.equal(workQuoteSelection(blocks,{...quote,id:blocks[0].id})?.offset,0);
assert.equal(workQuoteSelection(blocks,{...quote,id:blocks[1].id,before:'体验活动',range:'活动',start:2,end:4})?.offset,body.indexOf('活动'));
assert.equal(workQuoteSelection(blocks,{...quote,start:1}),undefined);
assert.equal(workQuoteSelection(blocks,quote,'已经修改'),undefined);
assert.equal(workQuoteSelection(blocks,{...quote,id:'missing'}),undefined);
