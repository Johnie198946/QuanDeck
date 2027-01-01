import assert from 'node:assert/strict';
import { applyDatasetSources, datasetSourceTitle, datasetLinkInfo, datasetUrl, emptyCanvasDataset, isCanvasDataset, structuredSample, type CanvasDatasetSource } from '../src/data/canvasDataset';
import { eraseKnowledgeNote, usedKnowledgeFiles } from '../src/data/deleteKnowledgeNote';
import { createMethodBoard, deleteMethodBoard, deleteMethodTemplate, saveMethodTemplate } from '../src/data/methodBoards';
import { emptyKnowledge, parseKnowledge } from '../src/data/knowledgeNotes';

const data=emptyCanvasDataset();
const csv:CanvasDatasetSource={id:'table',kind:'structured',format:'csv',text:'地点,备注\r\n奈良井宿,"资料,案内"\r\n京都,"a""b\nc"\r\n'};
const text:CanvasDatasetSource={id:'memo',kind:'text',text:'傍晚出发'};
const link:CanvasDatasetSource={id:'url',kind:'link',url:'https://example.org/guide'};
const note:CanvasDatasetSource={id:'ref',kind:'note',noteId:'travel-note'};
const file:CanvasDatasetSource={id:'picture',kind:'file',file:{id:'file-1',name:'map.png',type:'image/png',size:24}};
applyDatasetSources(data,[csv,text,link,note,file]);
assert(isCanvasDataset(data));
assert.deepEqual(structuredSample(csv.text,'csv'),{rowCount:2,rows:[['地点','备注'],['奈良井宿','资料,案内'],['京都','a"b\nc']]});
assert.deepEqual(structuredSample('出发\t抵达\n大阪\t京都','tsv').rows[1],['大阪','京都']);
assert.deepEqual(structuredSample('\uFEFF[{"地点":"奈良井宿"},{"类型":"案内"}]','json').rows,
  [['地点','类型'],['奈良井宿',''],['','案内']]);
assert.throws(()=>structuredSample('a,b\nc','csv'),/列数/);
assert.throws(()=>structuredSample('a,"b','csv'),/引号/);
assert.throws(()=>structuredSample('{','json'),/JSON/);
assert.throws(()=>structuredSample('null','json'),/数组或对象/);
assert.equal(datasetUrl('https://user:pass@example.org/'), '');
assert(!isCanvasDataset({sources:[{...link,url:'javascript:void(0)'}]}));
assert(!isCanvasDataset({sources:[{...file,file:{name:'map.png',size:24}}]}));
assert(!isCanvasDataset({sources:[text,text]}));
assert.throws(()=>applyDatasetSources(data,[{...note,id:'new'}]),/已关联/);
applyDatasetSources(data,[{...text,text:'乘末班车'}],text);
assert.throws(()=>applyDatasetSources(data,[],text),/在别处修改/);

assert.equal(datasetLinkInfo('https://www.google.co.jp/maps/place/Kansai+Airport')?.title,'Kansai Airport');
assert.equal(datasetLinkInfo('https://maps.app.goo.gl/aBcd')?.type,'Google 地图');
assert.equal(datasetLinkInfo('https://google.com.example.org/maps/place/A')?.type,'网页链接');
assert.equal(datasetLinkInfo('https://www.google.com/maps?q=京都')?.title,'京都');
assert.equal(datasetLinkInfo('在地图上找酒店'),undefined);
const nameOf=(id:string)=>id==='travel-note'?'交通提示':undefined;
assert.equal(datasetSourceTitle({id:'a',kind:'text',text:'https://goo.gl/maps/aBcd'},nameOf),'Google 地图 · 分享链接');
assert.equal(datasetSourceTitle({...csv,fileName:'地点.csv'},nameOf),'CSV · 地点.csv');
assert.equal(datasetSourceTitle(csv,nameOf),'CSV · 地点,备注');
assert.equal(datasetSourceTitle(note,nameOf),'交通提示');
assert.equal(datasetSourceTitle({...note,noteId:'gone'},nameOf),'来源笔记已移除');
assert.equal(datasetSourceTitle(link,nameOf),'https://example.org/guide');
assert.equal(datasetSourceTitle({...text,text:'开始\n'+'尾'.repeat(90_000)},nameOf),'开始');

const library=emptyKnowledge();
library.inspirationCanvas={nodes:[{noteId:'dataset',x:1,y:2,dataset:data}],links:[]};
assert.deepEqual(parseKnowledge(JSON.stringify(library)).inspirationCanvas,library.inspirationCanvas);
const templateId=saveMethodTemplate(library,'default','参考资料','');
const second=createMethodBoard(library,'第二次规划',templateId);
library.inspirationCanvas.nodes[0].dataset!.sources.shift();
assert.equal(library.methodTemplates![0].board.nodes[0].dataset!.sources.length,5);
eraseKnowledgeNote(library,note.noteId);
for (const {board} of [...library.inspirationBoards!.others,...library.methodTemplates!]) {
  assert(!board.nodes[0].dataset!.sources.some(s=>s.kind==='note' && s.noteId===note.noteId));
}
assert.deepEqual([...usedKnowledgeFiles(library)],[file.file.id]);
deleteMethodBoard(library,'default');
deleteMethodBoard(library,second);
assert.deepEqual([...usedKnowledgeFiles(library)],[file.file.id]);
deleteMethodTemplate(library,templateId);
assert.equal(usedKnowledgeFiles(library).size,0);
console.log('Dataset sources: structured samples, validation, edits, live note references and shared file lifetime passed.');
