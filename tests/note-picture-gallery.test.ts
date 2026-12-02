import assert from 'node:assert/strict';
import {emptyKnowledge,KNOWLEDGE_STORAGE_KEY,parseKnowledge} from '../src/data/knowledgeNotes';
import {applyPictureSuggestions,defaultPictureInfo,pictureLegend,saveNotePicture,savePictureGroup,shortPictureTitle} from '../src/data/notePictureGallery';

const storage=new Map<string,string>();
Object.defineProperty(globalThis,'window',{value:new EventTarget(),configurable:true});
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value)},configurable:true});
const at='2026-12-01T03:00:00Z';
const files=['a','b','c'].map(id=>({id,name:id+'.png',type:'image/png',size:42}));
const source={id:'kyoto',createdAt:at,updatedAt:at,title:'京都',body:'街景',revision:1,attachments:files,expansions:[],history:[]};
storage.set(KNOWLEDGE_STORAGE_KEY,JSON.stringify({...emptyKnowledge(),notes:[source]}));
const read=()=>parseKnowledge(storage.get(KNOWLEDGE_STORAGE_KEY)!).notes[0];
const suggestion=(fileId:string)=>({fileId,title:'交通指示',description:'站前有东口标牌',group:'换乘',groupDescription:'用来辨认进站方向'});

async function main(){
  assert.equal(Array.from(shortPictureTitle('🗾'.repeat(30))).length,20);
  const pinned={...defaultPictureInfo('日本.png'),pins:[{id:'p',x:.3,y:.7,text:'东口会合'}]};
  await saveNotePicture('kyoto','a',undefined,pinned);
  await applyPictureSuggestions('kyoto',['a','b','c'].map(suggestion),new Map());
  const gallery=read().pictureGallery!;
  assert.equal(gallery.pictures.a.title,'日本');
  assert.equal(gallery.groups.length,1);
  assert.equal(gallery.pictures.b.groupId,gallery.pictures.c.groupId);
  assert.match(pictureLegend(gallery.pictures.a),/1 · 东口会合/);
  await assert.rejects(saveNotePicture('kyoto','a',undefined,{...pinned,title:'冲突更名'}),/其他窗口/);
  await savePictureGroup('kyoto','实地照片','现场留存',new Set(['a','b']));
  const after=read().pictureGallery!;
  assert.equal(after.pictures.a.groupId,after.pictures.b.groupId);
  assert.notEqual(after.pictures.a.groupId,after.pictures.c.groupId);
  assert.deepEqual(after.pictures.a.pins,pinned.pins);
  assert.deepEqual(read().attachments,files);
  await assert.rejects(savePictureGroup('kyoto','残缺','',new Set(['a','不存在'])),/已移除/);
  assert.equal(read().pictureGallery!.groups.length,2);
  console.log('note gallery: copy-on-edit, concurrent AI results, grouping and marker references passed');
}
void main().catch(error=>{console.error(error);process.exitCode=1;});
