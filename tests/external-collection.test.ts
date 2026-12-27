import assert from 'node:assert/strict';
import {emptyKnowledge, type KnowledgeLibrary, type KnowledgeNote} from '../src/data/knowledgeNotes';
import {externalMarkdown,externalShare,saveExternalCollection,tripDestination} from '../src/data/externalCollection';
import {readPaper,stampPaper,formattedBlock} from '../src/data/workPaper';
import {newStudio} from '../src/data/studioStore';
import {newTripDay} from '../src/data/tripPlan';
import {attributedChoices,materialNotes} from '../src/data/taskExcerpts';
import {documentSpans} from '../src/data/documentText';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';

const url='https://www.example.org/path-name?item=m_2&lang=zh#part-one';
assert.equal(externalShare(url)?.url,url);
assert.equal(externalMarkdown(url),url);
const arrays='https://example.org/search?tag[]=A&tag[]=B&filter[city]=north';
assert.equal(externalMarkdown(arrays),arrays);
assert.equal(externalMarkdown('| 资料 | 份数 |\n| :-- | ---: |\n| 示例 | 2 |'),'| 资料 | 份数 |\n| --- | --- |\n| 示例 | 2 |');
assert.equal(externalMarkdown('原文 | 不是表格'),'原文 \\| 不是表格');
assert.ok(externalMarkdown(url,true).includes('(<'+url+'> "预览卡片")'));
for(const raw of ['https://127.0.0.1/map','http://example.org','https://info.internal/',
  'https://example.org:9900/x','https://example.org/x?token=fixture-only','https://example.org/a?signature=x',
  'https://example.org/?x-amz-date=2030','https://name:fixture@example.org/','https://example.org/a\n正文',
  'javascript:void(0)','file:///tmp/fixture','https://example.org/ '+url]) {
  assert.equal(externalShare(raw),undefined);
  assert.ok(!externalMarkdown(raw,true).includes('"预览卡片"'));
}
const example=['# 示例','- [ ] 不是待办','~~~quandeck','示例','~~~','![图片](https://example.org/a.png)','<b>示例</b>','1. 序号'];
const literal=externalMarkdown(example.join('\n'));
assert.ok(!documentSpans(literal).some(span=>span.card||span.code));
assert.ok(literal.includes('\\- \\[ \\]')&&literal.includes('\\<b\\>')&&!literal.includes('![图片]'));
assert.equal(externalMarkdown('说明\r\n\r\n地点\t日期\t人数\r\n"甲|乙"\t"上午\n下午"\t\r\n'),
  '说明\n\n| 地点 | 日期 | 人数 |\n| --- | --- | --- |\n| 甲\\|乙 | 上午\u2028下午 |  |');
assert.equal(externalMarkdown('\t名称\t\n\t甲\t'),'|  | 名称 |  |\n| --- | --- | --- |\n|  | 甲 |  |');
assert.equal(externalMarkdown('a\tb\nc\td\n\n附录\n\ne\tf').split('| --- | --- |').length,3);
assert.equal(externalMarkdown('a\t"unclosed'),'a\t"unclosed');
assert.throws(()=>externalMarkdown('A\t'.repeat(500)+'A\n'+'B\tC\n'.repeat(25)),/表格较大/);

const at='2030-01-01T00:00:00Z';
function original(id='doc',body='保留原文。'):KnowledgeNote {
  return {id,title:'现场记录',body,createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[]};
}
const concealed=[{...original('archived'),archivedAt:at},original(analysisNoteId('project')),original('deleted'),
  {...original('setup'),specProjectId:'project'}];
assert.deepEqual(materialNotes({...emptyKnowledge(),notes:[...concealed,original()],deletedNoteIds:['deleted']}).map(n=>n.id),['doc']);

let raw:string,compete:((lib:KnowledgeLibrary)=>void)|undefined,attempts=0;
const read=():KnowledgeLibrary=>JSON.parse(raw);
const saved=()=>read().notes[0];
const start=(note?:KnowledgeNote)=>{
  raw=JSON.stringify({...emptyKnowledge(),notes:note?[note]:[]});
  attempts=0;
};
const dropped:string[]=[];
const host={
  readKnowledge:async()=>raw,
  compareKnowledge:async(before:string,next:string)=>{
    attempts++;
    if(compete){
      const lib=read();
      compete(lib);compete=undefined;
      raw=JSON.stringify(lib);
    }
    if(before!==raw)return false;
    raw=next;return true;
  },
  saveAttachment:async(project:string,file:{bytes:ArrayBuffer;type:string;name:string})=>{
    assert.equal(project,'personal-knowledge');
    return {id:'pending',size:file.bytes.byteLength,type:file.type,name:file.name};
  },
  removeAttachment:async(_project:string,id:string)=>{dropped.push(id)},
};
Object.defineProperty(globalThis,'window',{value:Object.assign(new EventTarget(),{quandeckDesktop:host})});

async function check(){
  start();
  const text='外站原文\n\n'+url;
  const created=await saveExternalCollection(original('new',''),true,{text});
  assert.equal(created.selection?.quote,text);
  const note=saved();
  assert.equal(note.title,'外站原文');
  assert.ok(note.studio?.manual&&note.deferStoryAnalysis&&note.studio.work);
  assert.equal(note.studio.work.bodyRevision,note.revision);
  assert.ok(formattedBlock(readPaper(note).blocks.at(-1)!));
  assert.deepEqual(note.studio.turns,[]);
  assert.ok(attributedChoices(note).some(c=>c.text===url));
  await assert.rejects(saveExternalCollection(note,true,{text}),/重新新建/);
  const firstIds=note.studio.work.ids!;
  start(note);
  compete=lib=>{
    const n=lib.notes[0];
    const p=readPaper(n);
    p.blocks[0].text='另一窗口已保存的修改。';
    n.body=p.blocks[0].text+'\n\n'+url;n.revision++;
    stampPaper(n.studio!.work!,p,n.revision);
  };
  const add='会议八点开始。';
  const result=await saveExternalCollection(note,false,{text:add});
  assert.equal(attempts,2);
  assert.equal(saved().body,'另一窗口已保存的修改。\n\n'+url+'\n\n'+add);
  assert.equal(result.selection?.offset,saved().body.lastIndexOf(add));
  assert.deepEqual(saved().studio!.work!.ids!.slice(0,firstIds.length),firstIds);
  assert.equal(saved().revision,saved().studio!.work!.bodyRevision);

  const file=new File([new Uint8Array([1,2])],'收藏图片.png',{type:'image/png'});
  for(const change of [
    (lib:KnowledgeLibrary)=>{lib.notes[0].archivedAt=at},
    (lib:KnowledgeLibrary)=>{lib.deletedNoteIds=['new']},
    (lib:KnowledgeLibrary)=>{lib.notes[0].studio!.work!.owner={project:'changed'}},
    (lib:KnowledgeLibrary)=>{lib.notes[0].studio=newStudio('新旅行',true)},
  ]){
    start(note);
    compete=change;
    const count=dropped.length;
    await assert.rejects(saveExternalCollection(note,false,{text:'',file}),/重新选择/);
    assert.equal(saved().body,note.body);
    assert.deepEqual(saved().attachments,[]);
    assert.deepEqual(dropped.slice(count),['pending']);
  }
  for(const body of ['太'.repeat(49_000),'原文\n~~~js\n未结束']){
    const full=original('long',body);
    start(full);
    await assert.rejects(saveExternalCollection(full,false,{text:add}),/长度上限|代码块/);
    assert.equal(saved().body,body);
    assert.equal(attempts,0);
  }

  const share='【北门怎么走 - 测试作者】 https://xhslink.com/a/fixture';
  const plan={title:'海湾',revision:2,ideas:[],days:[newTripDay('出发')]};
  for(const legacy of [true,false]){
    const trip={...original('trip'),projectTripPlan:plan,...!legacy&&{studio:newStudio('海湾',true)}};
    assert.ok(tripDestination(trip));
    start(trip);
    const r=await saveExternalCollection(trip,false,{text:share});
    assert.equal(r.selection,undefined);
    const n=saved();
    assert.equal(n.body,trip.body);
    assert.deepEqual(n.projectTripPlan,plan);
    assert.ok(n.deferStoryAnalysis&&n.studio?.kind==='travel');
    assert.equal(n.studio.collected?.[0].url,'https://xhslink.com/a/fixture');
    assert.equal(n.studio.collected?.[0].body,share);
    await assert.rejects(saveExternalCollection(n,false,{text:share}),/已在素材收集站/);
    assert.equal(saved().studio?.collected?.length,1);
    const count=dropped.length;
    compete=lib=>{lib.notes[0].archivedAt=at};
    await assert.rejects(saveExternalCollection(n,false,{text:'',file}),/归档/);
    assert.deepEqual(dropped.slice(count),['pending']);
    assert.deepEqual(saved().attachments,[]);
  }
  console.log('PASS external collection privacy, tables, retries, project changes, asset cleanup, travel destinations');
}
check().catch(error=>{console.error(error);process.exitCode=1});
