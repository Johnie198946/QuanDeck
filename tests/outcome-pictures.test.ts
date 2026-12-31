import assert from 'node:assert/strict';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {emptyTripPlan, newTripItem} from '../src/data/tripPlan';
import {KNOWLEDGE_FILES, type KnowledgeLibrary} from '../src/data/knowledgeNotes';
import type {ChatNote} from '../src/data/projectChatRecords';
import {getProjectSpaceCollection} from '../src/data/projections/projectSpaceCollection';
import {outcomePictures, outcomePictureSources} from '../src/data/outcomePictures';

const project={id:'trip',name:'城市周末'};
const snapshot=createEmptySnapshot(project);
const other=createEmptySnapshot({id:'elsewhere',name:'其他项目'});
const at='2026-12-14T09:00:00Z';
const file=(id:string,name:string)=>({id,name,size:120,type:'image/png',projectRelativePath:'/fixtures/private/source.png'});
const station=file('station','/fixtures/private/换乘通道.png');
const library:KnowledgeLibrary={schema:1,decisions:[],notes:[]};
const note:ChatNote={id:'source-note',title:'车站平面图',body:'',createdAt:at,updatedAt:at,revision:1,history:[],expansions:[],
  attachments:[station,file('other','未归档.png')],
  projectQuotes:[{id:'quote',projectId:project.id,at,lineIndex:0,text:'换乘',markdown:'![站内图](attachment:station)'}],
  records:[
    {id:'r1',title:'西广场',body:'![正面](https://img.example.org/square.jpg)',createdAt:at,project,
      tripMap:{mode:'walking',from:{label:'广场入口',receiptPhotos:['https://img.example.org/gate.jpg']}},
      attachments:[file('west','西侧.png'),{...file('pdf','行程.pdf'),type:'application/pdf'}]},
    {id:'r2',title:'外部项目',body:'',createdAt:at,project:other.project,attachments:[file('foreign','其他项目.png')]},
    {id:'r3',title:'失效',body:'![失效](https://localhost/map) ![含密钥](https://img.example.org/map?key=hidden)',createdAt:at,project},
  ],
};
const owner:ChatNote={...note,id:analysisNoteId(project.id),records:[],projectQuotes:[],attachments:[],
  projectAnalysisChat:[{id:'chat',attempt:'1',at,status:'answered',question:'查看酒店',
    reply:{source:'local',text:'酒店大堂'},materials:[{kind:'file',file:file('hotel','大堂.png')}]}],
  projectCollectedReplies:['chat']};
const plan=emptyTripPlan('城市周末');
owner.projectTripPlan=plan;
const item=newTripItem('东门');
item.images=[
  {name:'出口.png',file:file('east','出口.png'),storageId:project.id},
  {name:'无权读取',file:file('unknown','其他项目.png'),storageId:other.project.id},
  {name:'缺失权限',file:file('other','未归档.png'),storageId:KNOWLEDGE_FILES,noteId:note.id},
  {name:'正面',url:'https://img.example.org/square.jpg'},
  {name:'危险',url:'file:///private/secret.png'},
];
plan.days[0].items.push(item);
const route={title:'东门到西门',stops:[],legs:[]};
plan.days[0].routeCard={status:'ready',signature:'route',route,artwork:{version:1,key:'route',noteId:owner.id,
  file:file('background','未标注底图.png'),nodes:[],width:800,height:600,
  diagram:{geometry:'network-v1',file:file('diagram','diagram.png'),width:800,height:600,stops:[]}}};
library.notes.push(owner,note);

const pictures=outcomePictures(library,snapshot);
assert.equal(pictures.length,7);
assert.deepEqual(outcomePictures(library,snapshot,getProjectSpaceCollection(library,project.id,snapshot)),pictures);
assert.ok(pictures.every(row=>/^P[a-f0-9]{16}$/.test(row.id) && Object.keys(row).length===2));
assert.doesNotMatch(JSON.stringify(pictures),/fixtures|private|https|source-note|其他项目|无权|危险|含密钥|未归档|未标注|失效|\.pdf/);
assert.equal(pictures.filter(row=>row.title.includes('正面')).length,1);
const id=(label:string)=>pictures.find(row=>row.title.includes(label))!.id;
const sources=outcomePictureSources(library,snapshot);
const local=(label:string)=>{
  const row=sources.get(id(label));
  assert.ok(row && 'file' in row);
  return row.file;
};
assert.equal(local('行程路线图').noteId,owner.id);
assert.equal(local('换乘通道.png').noteId,note.id);
assert.equal(local('西侧').storage,KNOWLEDGE_FILES);
assert.deepEqual(local('大堂').owner,{kind:'message',id:'chat'});
assert.deepEqual(local('出口').owner,{kind:'trip',itemId:item.id});
assert.ok(id('广场入口'));
assert.equal(outcomePictures(library,other).length,1);
assert.ok(outcomePictures(library,other).every(row=>!sources.has(row.id)));
assert.deepEqual(outcomePictures({...library,notes:[]},snapshot),[]);

item.title='出口改名';
item.images.reverse();
assert.ok(outcomePictures(library,snapshot).some(row=>row.id===id('出口.png') && row.title.includes('改名')));
plan.hiddenSourceIds=['chat'];
assert.ok(!outcomePictureSources(library,snapshot).has(id('大堂')));
note.archivedAt=at;
assert.ok(!outcomePictureSources(library,snapshot).has(id('换乘通道.png')));
library.deletedNoteIds=[owner.id];
assert.deepEqual(outcomePictures(library,snapshot),[]);
console.log('Outcome pictures · scoped project and itinerary sources, stable IDs, private metadata and stale references passed');
