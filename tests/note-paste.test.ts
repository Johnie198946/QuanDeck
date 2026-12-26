import assert from 'node:assert/strict';
import {shareSite,checkChatImages,chatFiles,pasteQuestion,pastedMarkdown,questionCaption,turnMedia} from '../src/data/notePaste';
import {editableParts} from '../src/data/documentText';
import {insertPaperMedia,readPaper,paperText,formattedBlock} from '../src/data/workPaper';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';

const link={label:'[简报] 第一期',url:'https://mp.weixin.qq.com/s/one#topic'};
const file={id:'local-image',size:100,name:'图 1 [封面].png',type:'image/png'};
const at='2026-12-11T01:00:00Z';
const note:KnowledgeNote={id:'article',title:'剪报',body:'## 资料\n\n左侧📎选中右侧\n\n下一段',revision:1,
  attachments:[file],history:[],expansions:[],createdAt:at,updatedAt:at};
assert.equal(shareSite(link.url),'微信');
assert.equal(shareSite('https://www.example.org/s?item=post'),'example.org');
assert.equal(shareSite('https://mp.weixin.qq.com.example.org/'),'mp.weixin.qq.com.example.org');
for(const url of ['javascript:alert(1)','file:///tmp/sample','http://local','http://localhost','https://127.1',
  'http://[::1]','https://intranet.lan','https://a.example.org:8443','https://owner:token@example.org/'])
  assert.equal(shareSite(url),undefined);
const media=turnMedia([link],[file]);
assert.deepEqual(media,{imageIds:[file.id],links:[link]});
const question=pasteQuestion('原话',[link],1);
assert.equal(question,'原话\n'+link.url);
assert.equal(questionCaption(question,media),'原话');
assert.equal(questionCaption(question),question);
assert.equal(questionCaption(pasteQuestion('',[],1),{imageIds:[file.id]}),'');
assert.equal(questionCaption(link.url,{links:[link]}),'');
assert.deepEqual(chatFiles(note,[file.id]),[file]);
assert.throws(()=>chatFiles(note,['other']),/移除/);
assert.throws(()=>chatFiles(note,[file.id,file.id]),/移除/);
assert.throws(()=>checkChatImages(Array(5).fill(file)),/4 张/);
assert.throws(()=>checkChatImages([{...file,size:8*1024*1024+1}]),/8 MB/);
checkChatImages([{...file,size:8*1024*1024}]);

const parts=pastedMarkdown([link],[file]);
assert.equal(parts.length,2);
assert.ok(parts[0].endsWith('](<'+link.url+'> "预览卡片")'));
assert.ok(parts[1].endsWith('](attachment:local-image)'));
const paper=readPaper(note),prev=paper.blocks[1],where={id:prev.id,before:prev.text,start:4,end:6};
const {next,focus}=insertPaperMedia(paper,where,parts);
assert.equal(next.blocks[1].id,prev.id);
assert.equal(next.blocks[1].text,'左侧📎');
assert.equal(next.blocks[4].text,'右侧');
assert.equal(next.blocks[4].id,focus);
assert.equal(next.blocks[5].id,paper.blocks[2].id);
assert.equal(paperText(paper.blocks),note.body);
assert.ok(next.blocks.slice(2,4).every(formattedBlock));
const body=paperText(next.blocks);
assert.equal(body,['## 资料','左侧📎',...parts,'右侧','下一段'].join('\n\n'));
assert.equal(paperText(readPaper({...note,body}).blocks),body);
assert.deepEqual(editableParts(body).filter(p=>p.media).map(s=>body.slice(s.start,s.end)),parts);
assert.equal(editableParts(['~~~md',...parts,'~~~'].join('\n')).length,1);
assert.equal(editableParts('正文中的普通 [链接](https://example.org/) 和 ![外链](https://example.org/a.png)').length,1);
const start=insertPaperMedia(paper,{...where,start:0,end:0},parts);
assert.equal(start.next.blocks[3].id,prev.id);
assert.equal(start.next.blocks[3].text,prev.text);
assert.throws(()=>insertPaperMedia(paper,{...where,before:'stale'},parts),/位置已变化/);
assert.throws(()=>insertPaperMedia(paper,{...where,end:200},parts),/位置已变化/);
console.log('PASS note paste · link / attachment identity, limits, selection and document round-trip');
