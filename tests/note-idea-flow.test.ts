import assert from 'node:assert/strict';
import {connectIdea,emptyIdeaFlow,ideaInputs,ideaInputContext} from '../src/data/noteIdeaFlow';
import {matchesNoteTaskSource,noteSelectionTaskKey} from '../src/data/noteTaskSource';
import {findIdeaPassage, newIdeaCard, noteIdeaCards, readableBlocks} from '../src/data/noteBlocks';

const ideaText = newIdeaCard('station',true).replace('{"flowTask":"1"}','{"flowTask":"1","text":"车站换乘"}');
const ideaBody = '先核对车次' + ideaText + '再确认接驳';
assert.equal(findIdeaPassage(ideaBody,'station')?.idea,'车站换乘');
assert.equal(noteIdeaCards(ideaBody).get('station')?.task,true);
assert.match(readableBlocks(ideaBody),/先核对车次\s+车站换乘\s+再确认接驳/);
assert.equal(findIdeaPassage(ideaBody + ideaText,'station'),undefined);
assert.equal(noteIdeaCards(ideaBody + ideaText).size,0,'ambiguous identities do not select another passage');

const flow=emptyIdeaFlow();
const first={id:'output',version:'v1',text:'北陆优先'};
flow.outputs.first=[first];
connectIdea(flow,'first','second',first);
connectIdea(flow,'first','second',first);
connectIdea(flow,'second','third');
assert.equal(flow.connections.length,2);
assert.throws(()=>connectIdea(flow,'third','first'),/循环引用/);
assert.throws(()=>connectIdea(flow,'first','first'),/另一张/);
assert.deepEqual(ideaInputs(flow,'third',new Set(['first','second','third'])),[]);
assert.deepEqual(ideaInputs(flow,'second',new Set(['second','third'])),[]);

const inputs=ideaInputs(flow,'second',new Set(['first','second']));
flow.outputs.first[0]={...first,version:'v2',text:'同时核对飞驒'};
assert.match(ideaInputContext(inputs),/北陆优先/);
assert.equal(inputs[0].version,'v1');

const source={noteId:'note-id',lineIndex:2,selection:{quote:'任务卡片',offset:12,before:'',after:''},
  ideaRun:{cardId:'second',inputs}};
const key=noteSelectionTaskKey(source,'核实旅馆');
assert.ok(matchesNoteTaskSource(source,'核实旅馆',key));
assert.equal(noteSelectionTaskKey({...source,lineIndex:5},'核实旅馆'),key);
assert.notEqual(noteSelectionTaskKey({...source,ideaRun:{...source.ideaRun,inputs:[{...inputs[0],version:'v2'}]}},'核实旅馆'),key);
assert.equal(matchesNoteTaskSource({...source,selection:undefined},'核实旅馆',key),false);
console.log('Note idea flow: directed links, duplicates, pending inputs, frozen versions and stable task provenance passed.');
