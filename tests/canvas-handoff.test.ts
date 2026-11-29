import assert from 'node:assert/strict';
import { canvasTaskMaterials, deliverCanvasMaterials } from '../src/data/canvasTaskMaterials';
import { emptyCanvasMethod } from '../src/data/canvasMethod';
import { emptyKnowledge } from '../src/data/knowledgeNotes';
import { connectInspirations, type InspirationBoard } from '../src/data/inspirationCanvas';
import { noteLogicGroups } from '../src/data/noteDispatchLogic';

async function check() {
  const library = emptyKnowledge();
  const image = {id:'platform',name:'站台.png',type:'image/png',size:4};
  const note = {id:'guide',revision:2,title:'车站',body:'西口集合',createdAt:'',updatedAt:'',attachments:[image],history:[],expansions:[]};
  library.notes = [note, {...note,id:'other',body:'UNSELECTED'}];
  const board: InspirationBoard = {nodes:[
    {noteId:'data',x:12,y:12,idea:{title:'行程资料',origin:'manual',detail:''},dataset:{sources:[
      {kind:'note',id:'n',noteId:'guide'}, {kind:'structured',id:'s',format:'csv',text:'站,时间\n大阪,10:00'},
      {kind:'file',id:'f',file:image}]}},
    {noteId:'route',x:320,y:12,idea:{title:'路线',origin:'manual',detail:''},methodCall:{...emptyCanvasMethod('google-transit'),
      origin:'大阪',destination:'京都',result:{at:'2026-01-02T10:00:00Z',by:'manual',text:'先核工作日',sources:['https://example.org/schedule']}}},
    {noteId:'private',x:12,y:220,idea:{title:'旁支',origin:'manual',detail:'EXCLUDED'},dataset:{sources:[]}},
  ],links:[]};
  library.inspirationCanvas = board;
  const link = connectInspirations(board,'data','route');
  assert.equal(link.label,'读取资料');
  link.conditions = [{field:'每晚价格（人民币）', operator:'lte', value:2000}];
  const group = noteLogicGroups(library).find(g=>g.steps.length)!;
  assert(group.steps[0].detail.includes('≤'));
  const scope = group.canvasScope!;
  const materials = canvasTaskMaterials(library,[scope]);
  const payload = JSON.stringify(materials);
  for (const expected of ['西口集合','大阪,10:00','先核工作日','example.org/schedule','读取资料']) assert(payload.includes(expected));
  assert(!payload.includes('UNSELECTED') && !payload.includes('EXCLUDED'));
  assert.equal(materials.files.length,1);
  const calls:string[] = [];
  let manifest = '';
  Object.assign(globalThis, {window:{quandeckDesktop:{
    copyCanvasFile: async (owner:string,id:string,project:string) => {calls.push(owner,id,project);return {...image,id:'copy'};},
    saveAttachment: async (_project:string,file:{name:string;bytes:ArrayBuffer;contentAddressed:boolean})=>{
      assert.equal(file.contentAddressed,true);
      manifest = new TextDecoder().decode(file.bytes);
      return {id:'manifest',name:file.name,size:file.bytes.byteLength,type:'application/json'};
    },
  }}});
  note.body='东口集合';
  const delivered = await deliverCanvasMaterials('target',library,[scope]);
  assert.deepEqual(calls.slice(1),['platform','target']);
  assert.deepEqual(delivered.map(f=>f.id),['manifest','copy']);
  assert(manifest.includes('东口集合') && !manifest.includes('西口集合'));
  assert.equal(JSON.parse(manifest).files[0].taskFileId,'copy');
  assert.deepEqual(JSON.parse(manifest).workflow[0].links[0].conditions, link.conditions);
  console.log('Canvas handoff: selected subgraph, complete data, latest linked note, verified file references, method output and task snapshot passed');
}
check().catch(e=>{console.error(e);process.exitCode=1;});
