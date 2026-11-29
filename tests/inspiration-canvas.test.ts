import { canvasMethodPlan, isCanvasMethod, methodLookupUrl, emptyCanvasMethod } from '../src/data/canvasMethod';
import assert from "node:assert/strict";
import { appendMethodFragment, createMethodBoard, deleteMethodBoard, editableMethodBoard, methodBoards, saveMethodTemplate, switchMethodBoard } from "../src/data/methodBoards";
import {
  connectInspirations,
  createNodeConfiguration,
  describeInspiration,
  emptyInspirationBoard,
  googleMapsSearchUrl,
  insertInspiration,
  isInspirationBoard,
  isNodeConfiguration,
  NODE_CAPABILITIES,
  NODE_CONFIGURATION_LIMITS,
  NODE_HEIGHT,
  NODE_WIDTH,
  removeInspiration,
  reverseInspiration,
  type NodeConfiguration,
} from "../src/data/inspirationCanvas";
import { emptyKnowledge, knowledgeAnchorText, makeSelection, parseKnowledge, type KnowledgeNote } from "../src/data/knowledgeNotes";

import { createHotelConfiguration, createJapanTravelWorkflow } from '../src/data/japanTravelWorkflow';
import { noteLogicGroups, noteLogicPrompt, validNoteDispatch } from '../src/data/noteDispatchLogic';
import { methodFragment, type MethodPreview } from '../src/data/methodImport';

const board = emptyInspirationBoard();
insertInspiration(board, "kyoto");
insertInspiration(board, "osaka");
insertInspiration(board, "osaka");
assert.equal(board.nodes.length, 2);
board.nodes[1].x = 460;
const edge = connectInspirations(board, "kyoto", "osaka");
edge.label = "前往";
edge.detail = "到大阪后先去放下行李。";
assert.equal(connectInspirations(board, "kyoto", "osaka").id, edge.id);
assert.equal(board.links.length, 1);
assert.throws(() => connectInspirations(board, "osaka", "osaka"));
assert.throws(() => connectInspirations(board, "kyoto", "unknown"));
reverseInspiration(board, edge.id);
assert.deepEqual([edge.from, edge.to, edge.detail], ["osaka", "kyoto", ""]);
assert.match(describeInspiration("大阪", "京都", edge.label), /大阪.*前往.*京都/);
reverseInspiration(board, edge.id);
assert.equal(edge.detail, "到大阪后先去放下行李。");
connectInspirations(board, "osaka", "kyoto");
assert.throws(() => reverseInspiration(board, edge.id));
const library = { ...emptyKnowledge(), inspirationCanvas: board };
assert.deepEqual(parseKnowledge(JSON.stringify(library)).inspirationCanvas, board);
assert.equal(parseKnowledge(JSON.stringify(emptyKnowledge())).inspirationCanvas, undefined);
assert.ok(!isInspirationBoard({ nodes: [], links: board.links }));

// Existing note nodes and every kind of idea share the same optional configuration.
const hotel: NodeConfiguration = {
  capability: "filter",
  budget: { amount: 1000, currency: "CNY", unit: "night" },
  location: "大阪梅田车站",
  requirements: "含温泉",
  output: "列出三家预算内的酒店，并附上位置和温泉信息。",
};
board.nodes[0].configuration = structuredClone(hotel);
assert.ok(isInspirationBoard(board));
assert.deepEqual(parseKnowledge(JSON.stringify({ ...emptyKnowledge(), inspirationCanvas: board })).inspirationCanvas, board);
for (const capability of NODE_CAPABILITIES) assert.ok(isNodeConfiguration(createNodeConfiguration(capability)));
assert.notEqual(createNodeConfiguration(), createNodeConfiguration());
assert.equal(createNodeConfiguration().capability, "custom");
assert.ok(isNodeConfiguration({ capability: "plan", budget: { amount: 0, currency: "JPY", unit: "total" }, location: "", requirements: "", output: "" }));
for (const invalid of [
  null, [], {}, { capability: "execute" }, { capability: "plan", enabled: true },
  { capability: "book", budget: null },
  ...[-1, NaN, Infinity, "1000"].map(amount => ({ ...hotel, budget: { ...hotel.budget, amount } })),
  { ...hotel, budget: { amount: 1000, currency: "EUR", unit: "night" } },
  { ...hotel, budget: { amount: 1000, currency: "CNY", unit: "week" } },
  { ...hotel, budget: { amount: 1000, currency: "CNY" } },
  { ...hotel, budget: { ...hotel.budget, extra: true } },
  { ...hotel, location: 123 }, { ...hotel, requirements: [] }, { ...hotel, output: null },
]) {
  assert.equal(isNodeConfiguration(invalid), false);
  assert.equal(isInspirationBoard({ nodes: [{ noteId: "hotel", x: 0, y: 0, configuration: invalid }], links: [] }), false);
}
assert.throws(() => parseKnowledge(JSON.stringify({ ...emptyKnowledge(), inspirationCanvas: { nodes: [{ noteId: "hotel", x: 0, y: 0, configuration: { capability: "invalid" } }], links: [] } })), /画布/);
assert.equal(googleMapsSearchUrl(" \n "), undefined);
const locationUrl = new URL(googleMapsSearchUrl(" 大阪梅田车站 ")!);
assert.equal(locationUrl.origin, "https://www.google.com");
assert.equal(locationUrl.pathname, "/maps/search/");
assert.equal(locationUrl.searchParams.get("api"), "1");
assert.equal(locationUrl.searchParams.get("query"), "大阪梅田车站");
const escapedLocation = new URL(googleMapsSearchUrl("大阪 &query=东京#含温泉")!);
assert.equal(escapedLocation.searchParams.get("query"), "大阪 &query=东京#含温泉");
assert.equal(escapedLocation.searchParams.getAll("query").length, 1);
assert.equal(escapedLocation.hash, "");
assert.equal(new URL(googleMapsSearchUrl("javascript:alert(1)")!).protocol, "https:");
for (const field of ["location", "requirements", "output"] as const) {
  assert.ok(isNodeConfiguration({ capability: "research", [field]: "字".repeat(NODE_CONFIGURATION_LIMITS[field]) }));
  assert.equal(isNodeConfiguration({ capability: "research", [field]: "字".repeat(NODE_CONFIGURATION_LIMITS[field] + 1) }), false);
}

removeInspiration(board, "osaka");
assert.deepEqual(board.links, []);
assert.deepEqual(
  board.nodes.map((node) => node.noteId),
  ["kyoto"],
);
const ideas = emptyInspirationBoard();
const source = { noteId: "source", revision: 1, field: "body" as const, start: 0, end: 6, digest: "a".repeat(64) };
insertInspiration(ideas, "idea-1", {title:"预留换乘时间",detail:"",origin:"extracted",source});
insertInspiration(ideas, "idea-2", {title:"超时则换路线",detail:"",origin:"extracted",source});
insertInspiration(ideas, "mine", {title:"比较两种走法",detail:"预算内",origin:"manual"});
insertInspiration(ideas, "link", {title:"时刻表",detail:"",origin:"reference",reference:{url:"https://example.org/timetable"}});
insertInspiration(ideas, "file", {title:"地图",detail:"",origin:"reference",reference:{file:{id:"map",name:"map.png",type:"image/png",size:28}}});
for (const node of ideas.nodes) node.configuration = structuredClone(hotel);
assert.equal(ideas.nodes.length,5);
assert.ok(ideas.nodes.every((node, index) => ideas.nodes.slice(index + 1).every(other =>
  Math.abs(node.x - other.x) >= NODE_WIDTH + 16 || Math.abs(node.y - other.y) >= NODE_HEIGHT + 16)));
assert.throws(() => insertInspiration(ideas, "bad", {title:"无效",detail:"",origin:"reference",reference:{url:"javascript:void(0)"}}));
connectInspirations(ideas, "idea-1", "idea-2");
const saved = parseKnowledge(JSON.stringify({...emptyKnowledge(),inspirationCanvas:ideas}));
assert.deepEqual(saved.inspirationCanvas,ideas);

const date = "2026-11-01T00:00:00Z";
const anchorNote: KnowledgeNote = {
  id: "n", title: "出行", body: "线路", revision: 1, createdAt: date, updatedAt: date,
  attachments: [], history: [],
  expansions: [{id: "q", at: date, selection: makeSelection("线路", 0, 2),
    question: "改走哪条线路", background: "希望少换乘", answer: "试试东线", sourceIds: []}],
};
for(const [field,original] of [["question","改走哪条线路"],["background","希望少换乘"],["expansion","试试东线"]]) {
  assert.equal(knowledgeAnchorText(anchorNote,{noteId:"n",revision:1,source:field+":q",start:1,end:3,origin:"测试"}),original.slice(1,3));
}

// A long-running import or summary may finish after a different board is opened.
const shelf = emptyKnowledge();
const firstBoard = createMethodBoard(shelf, "整理方法");
assert.equal(methodBoards(shelf).length, 1);
appendMethodFragment(editableMethodBoard(shelf, firstBoard), ideas);
const originalView = JSON.stringify(editableMethodBoard(shelf, firstBoard));
const template = saveMethodTemplate(shelf, firstBoard, "出行", "选择路线", originalView);
const secondBoard = createMethodBoard(shelf, "另一趟旅行", template);
const secondNode = editableMethodBoard(shelf, secondBoard).nodes[0];
assert.deepEqual(secondNode.configuration, hotel);
secondNode.configuration!.budget!.amount = 2000;
secondNode.configuration!.requirements = "含温泉与早餐";
assert.equal(editableMethodBoard(shelf, firstBoard).nodes[0].configuration!.budget!.amount, 1000);
assert.deepEqual(shelf.methodTemplates![0].board.nodes[0].configuration, hotel);
assert.deepEqual(ideas.nodes[0].configuration, hotel);
assert.deepEqual(parseKnowledge(JSON.stringify(shelf)).methodTemplates![0].board.nodes[0].configuration, hotel);
removeInspiration(editableMethodBoard(shelf, firstBoard), "idea-2");
assert.equal(editableMethodBoard(shelf, secondBoard).nodes.length, 5);
assert.equal(shelf.methodTemplates![0].board.nodes.length, 5);
assert.throws(() => saveMethodTemplate(shelf, firstBoard, "过时的总结", "", originalView), /更新/);
switchMethodBoard(shelf, firstBoard);
deleteMethodBoard(shelf, firstBoard);
assert.throws(() => editableMethodBoard(shelf, firstBoard), /删除/);
deleteMethodBoard(shelf, secondBoard);
assert.deepEqual(methodBoards(parseKnowledge(JSON.stringify(shelf))), []);
assert.throws(() => createMethodBoard(shelf, "冒名模板", "missing"), /删除/);
assert.throws(() => parseKnowledge(JSON.stringify({...shelf, inspirationBoards:{active:null,others:[{}]}})), /画布/);
assert.throws(() => parseKnowledge(JSON.stringify({...shelf, methodTemplates:[{id:"broken"}]})), /模板/);

const travel = createJapanTravelWorkflow();
const search = travel.nodes.find(row=>row.methodCall?.tool==='google-search')!;
const transit = travel.nodes.find(row=>row.methodCall?.tool==='google-transit')!;
assert.equal(new URL(methodLookupUrl(search.methodCall!)!).searchParams.get('q'),'奈良井宿 観光案内 観光協会');
const route = new URL(methodLookupUrl(transit.methodCall!)!);
assert.equal(route.searchParams.get('origin'),'大阪站，日本');
assert.equal(route.searchParams.get('destination'),'京都站，日本');
assert.equal(route.searchParams.get('travelmode'),'transit');
assert(!isCanvasMethod({...emptyCanvasMethod(),result:{text:'来源错误',by:'agent',at:new Date().toISOString(),sources:['javascript:alert(1)']}}));
assert.equal(canvasMethodPlan(travel,transit.noteId,[]).inputs[0].read,'接驳与入住');
assert(canvasMethodPlan(travel,search.noteId,[]).inputs.some(input=>input.urls.includes('https://www.naraijuku.com/map/')));
const travelHotel = travel.nodes.find(n => n.configuration?.capability === 'hotel')!;
assert.ok(isInspirationBoard(travel));
assert.deepEqual(travelHotel.configuration, createHotelConfiguration());
assert(travel.nodes.filter(n=>!n.dataset).every(n => n.idea?.method?.input && n.idea.method.output && n.idea.method.standard));
assert.equal(travel.nodes.length, 9);
assert.equal(travel.links.length, 9);
assert.deepEqual(travel.links.filter(e=>e.from === travelHotel.noteId).map(e=>e.label), ['接驳与入住','含餐与饭点']);
assert.ok(createJapanTravelWorkflow().nodes.every(n => !travel.nodes.some(old => old.noteId === n.noteId)));
assert.equal(isNodeConfiguration({...travelHotel.configuration, onsen:'constructor'}), false);
travelHotel.configuration = {capability:'hotel', onsen:'required', budget:{amount:18000,currency:'JPY',unit:'night'},location:'京都站', requirements:'带箱少换乘'};
const travelLib = parseKnowledge(JSON.stringify({...emptyKnowledge(), inspirationCanvas:travel}));
const group = noteLogicGroups(travelLib)[0];
assert.equal(group.steps.length, travel.links.length);
assert(validNoteDispatch({agentId:'test',logic:group.steps}));
const payload = noteLogicPrompt(group.steps);
for (const value of ['必须有温泉', '18000 JPY（每晚）', '京都站', '带箱少换乘', '已选与已订', '餐食与预约', '主表与每日详情']) assert(payload.includes(value));
const isolatedTrip = {...emptyKnowledge(), inspirationCanvas:{nodes:[travelHotel],links:[]}};
const singleton = noteLogicGroups(isolatedTrip)[0];
assert(noteLogicPrompt(singleton.steps,singleton.instructions).includes('必须有温泉'));

const preview:MethodPreview = {source:{kind:'url',url:'https://example.com',title:'行前准备'},classification:'workflow',reason:'有输入输出',
  steps:[{id:'step',component:'比较筛选',title:'比较',detail:'比较可行方案',input:'候选',output:'备选',standard:'核对差异',quote:'比较可行方案',url:'',start:0,digest:'a'.repeat(64)}],links:[]};
assert.deepEqual(methodFragment([{preview}]).nodes[0].configuration, {capability:'filter'});
assert.equal(methodFragment([{preview:{...preview,classification:'reference'}}]).nodes[0].configuration, undefined);
console.log('inspiration-canvas: travel workflow topology, independent hotel parameters, provenance, template copies and dispatch verified');

import { canvasRunIssue, canvasWorkflowPlan, saveCanvasWorkflowResults } from '../src/data/canvasWorkflow';
import { createWorkflowCard } from '../src/data/canvasCards';
{
  const lib=emptyKnowledge();
  const board=editableMethodBoard(lib,'default');
  const card=createWorkflowCard(board,'dataset','data');
  createWorkflowCard(board,'method','run');
  assert.ok(canvasRunIssue(board));
  connectInspirations(board,'data','run');
  assert.equal(canvasRunIssue(board),'');
  const first=JSON.stringify(canvasWorkflowPlan(lib,'default'));
  const outcome={text:'结果',at:'2026-01-01T00:00:00Z',by:'agent' as const,sources:['node:data']};
  card.x+=25;
  const {resultIds}=saveCanvasWorkflowResults(lib,'default',first,[outcome]);
  assert.equal(resultIds.length,1);
  assert.ok(board.links.some(link=>link.from==='run' && link.to===resultIds[0]));
  assert.ok(isInspirationBoard(board));
  const repeated=JSON.stringify(canvasWorkflowPlan(lib,'default'));
  assert.deepEqual(saveCanvasWorkflowResults(lib,'default',repeated,[outcome]).resultIds,resultIds);
  card.dataset!.sources.push({id:'last',kind:'text',text:'输入被更改。'});
  assert.throws(()=>saveCanvasWorkflowResults(lib,'default',repeated,[outcome]),/变更/);
  const second=createWorkflowCard(board,'result','out-2');
  second.resultCard!.expectation='第二份输出';
  const withTwo=JSON.stringify(canvasWorkflowPlan(lib,'default'));
  assert.throws(()=>saveCanvasWorkflowResults(lib,'default',withTwo,[outcome]),/数量/);
  saveCanvasWorkflowResults(lib,'default',withTwo,[outcome,{...outcome,text:'单独写回'}]);
  assert.equal(second.resultCard!.result?.text,'单独写回');
  assert.ok(isInspirationBoard(board));
}

import {enclosedRunScope, regionResultIds, dragBounds} from '../src/data/canvasRegion';
import {copyCanvasCard,readCopiedCanvasCard,pasteCanvasCard} from '../src/data/canvasClipboard';

{
  const board = emptyInspirationBoard();
  board.nodes = [
    {noteId:'saved',x:0,y:0,resultCard:{expectation:'输入记录'}},
    {noteId:'method',x:0,y:80,methodCall:emptyCanvasMethod('custom')},
    {noteId:'output',x:80,y:80,resultCard:{expectation:'新结果'}},
    {noteId:'other',x:400,y:400,methodCall:emptyCanvasMethod('google-search')},
  ];
  const a=connectInspirations(board,'saved','method').id;
  const b=connectInspirations(board,'method','output').id;
  const cards = new Map(board.nodes.map(n=>[n.noteId,{left:n.x,top:n.y,right:n.x+60,bottom:n.y+60}]));
  const wires = new Map([[a,{left:0,top:20,right:70,bottom:100}],[b,{left:60,top:90,right:80,bottom:95}]]);
  const box=dragBounds({x:150,y:160},{x:0,y:0});
  const scope=enclosedRunScope(board,box,cards,wires)!;
  assert.deepEqual(scope.nodeIds,['saved','method','output']);
  assert.deepEqual(scope.linkIds,[a,b]);
  assert.deepEqual(regionResultIds(board,scope),['output']);
  assert.equal(enclosedRunScope(board,{...box,right:139},cards,wires),undefined);
  assert.equal(enclosedRunScope(board,box,cards,new Map([[a,wires.get(a)!],[b,{...wires.get(b)!,bottom:165}]])),undefined);
  const card=board.nodes[2];
  card.resultCard!.result={text:'旧结果',at:new Date().toISOString(),by:'workflow',sources:[]};
  const token=copyCanvasCard({node:card,title:'新结果'});
  const copy=readCopiedCanvasCard(token)!;
  assert.equal(readCopiedCanvasCard('external-marker'),undefined);
  const id=pasteCanvasCard(board,copy);
  const duplicate=board.nodes.find(n=>n.noteId===id)!;
  assert.notEqual(id,card.noteId);
  assert.deepEqual(duplicate.resultCard,{expectation:'新结果'});
  assert.equal(duplicate.displayTitle,'新结果 2');
  assert.equal(board.links.length,2);
  assert.equal(card.resultCard!.result!.text,'旧结果');
}

{
  const lib=emptyKnowledge(), board=editableMethodBoard(lib,'default');
  const input=createWorkflowCard(board,'result','resolved');
  const method=createWorkflowCard(board,'method','local-method');
  const result=createWorkflowCard(board,'result','local-result');
  const outside=createWorkflowCard(board,'result','outside');
  const boundary={by:'agent' as const,at:'2026-11-29T00:00:00Z',text:'已取得的候选',sources:[]};
  input.resultCard!.result=boundary;
  connectInspirations(board,input.noteId,method.noteId);
  connectInspirations(board,method.noteId,result.noteId);
  const scope={nodeIds:[input.noteId,method.noteId,result.noteId],linkIds:board.links.map(l=>l.id)};
  const plan=canvasWorkflowPlan(lib,'default',scope);
  assert.deepEqual(plan.targets.map(t=>t.id),[result.noteId]);
  assert.ok(!plan.cards.some(c=>c.noteId===outside.noteId));
  outside.resultCard!.expectation='在另一张卡上继续编辑';
  saveCanvasWorkflowResults(lib,'default',JSON.stringify(plan),[{...boundary,text:'本轮核对'}],scope);
  assert.equal(input.resultCard!.result,boundary);
  assert.equal(outside.resultCard!.expectation,'在另一张卡上继续编辑');
  assert.equal(outside.resultCard!.result,undefined);
  assert.equal(result.resultCard!.result?.text,'本轮核对');
  assert.throws(()=>canvasWorkflowPlan(lib,'default',{...scope,linkIds:[]}),/完整框住/);
}
