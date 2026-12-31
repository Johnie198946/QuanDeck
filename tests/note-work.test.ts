import assert from 'node:assert/strict';
import {noteWorkThreads,workTaskKey} from '../src/data/projections/noteWorkThreads';
import {excerptMarkdown,planResultAppend,resultParts,resultPositions,resultProposal,verifyResultExcerpts} from '../src/data/noteResultExcerpts';
import {taskNotes} from '../src/data/projections/noteConnections';
import {taskFollowUp,taskReplyHistory,replyMaterial} from '../src/data/projections/taskReplyHistory';
import {workPassages} from '../src/data/noteWorkWriting';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {makeSelection,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {projectNoteReceipts,receiptSelection} from '../src/data/noteReceipts';
import {currentWorkTexts,noteWorkGroups,scheduleNoteDate,workDocuments,workReferences} from '../src/data/projections/noteWork';
import {readWorkDocument} from '../src/data/workDocument';
import {taskMaterial} from '../src/data/projectTaskMaterials';
import type {Session} from '../src/data/types';

const sourceText=['  同一行  ','    ','  同一行','```quandeck','{"kind":"idea","fields":{}}','','```','说明','- 第一点','- 第二点'].join('\n');
const sections=workPassages(sourceText);
assert.deepEqual(sections.map(it=>sourceText.slice(it.start,it.end)),['同一行','同一行','说明\n- 第一点\n- 第二点']);
assert.equal(sections[1].start,sourceText.lastIndexOf('同一行'));
assert.equal(workPassages('  \n \n').length,0);
assert.equal(workPassages('```quandeck\n{"private":"text"}').length,0);

const at='2026-09-21T09:00:00Z';
const title='比较行程建议',day='2026-09-21';
const body=['通知参会者',title,'做成网页'].join('\n');
const note:KnowledgeNote={id:'schedule-note-'+day+'-local',title:'已重命名',body,revision:1,createdAt:at,updatedAt:at,
  attachments:[],history:[],expansions:[],todos:[{id:'notice',text:'通知参会者',lineIndex:0,dueAt:at,createdAt:at,completedAt:at}]};
const project=createEmptySnapshot({id:'field',name:'实地考察'});
function task(id:string,lineIndex:number,reply:string,done:boolean){
  const text=body.split('\n')[lineIndex],start=body.indexOf(text);
  const selection=makeSelection(body,start,start+text.length);
  const source={noteId:note.id,lineIndex,selection};
  const when='2026-09-21T10:10:00Z',key='task-'+id;
  project.tasks[id]={id,title,manualLock:false,completion:null,createdAt:at,sessionIds:[id],
    inputs:[{id:key,text,at,noteSource:source},{id:key+'-copy',text,at,noteSource:source}],
    ...(done&&{manualClosure:{manual:'complete',at:when}})};
  project.sessions[id]={id,title,taskId:id,agentId:'codex',origin:'dispatch',dispatchPhase:'acknowledged',status:'waiting_reply',
    startedAt:at,lastActivity:when,tokens:null,step:null,subAgents:[],counted:true,
    runtime:{runId:'run-'+id,projectId:project.project.id,taskId:id,relay:true,purpose:'execution',
      finalReplyId:'answer',publicReplyIds:['earlier','answer'],taskInputIds:[key]} as Session['runtime'],
    rounds:[{id:'earlier',at:'2026-09-21T09:05:00Z',reply:'旧回复'},
      {id:'progress',at:'2026-09-21T10:00:00Z',reply:'未完成的草稿'},{id:'answer',at:when,reply}]};
}
task('ask',1,'请补充候选方案',false);
task('east',1,'东线 [清单](./guide.md) [相同文件](./guide.md) [参考](https://example.org/source.md) ![插图](./a.jpg) `[样例](a.txt)`',true);
task('west',1,'西线',true);
task('page',2,'[展示页](./site.html)',true);
task('removed',1,'作废的结果',true);
project.tasks.removed.manualClosure={manual:'discard',at};
assert.equal(scheduleNoteDate(note.id),day);
assert.equal(scheduleNoteDate(note.title),undefined);
const anchors=projectNoteReceipts([project],[note]).get(note.id)!;
const groups=noteWorkGroups(note,[project],anchors);
assert.equal(groups.length,1);
const rows=groups[0].rows;
assert.equal(rows.length,4,'identical titles and repeated sources must not collapse or multiply tasks');
const [ask]=rows,east=rows.find(r=>r.taskId==='east')!;
assert.equal(ask.taskId,'ask');
{
  const s=structuredClone(project),{east,west,ask}=s.tasks,projectId=s.project.id;
  delete s.tasks.removed;
  for(const child of [east,west]){
    delete child.inputs;
    child.followUp=taskFollowUp(projectId,child===east?ask.id:east.id);
    s.sessions[child.id].runtime!.taskInputIds=[];
  }
  const before=JSON.stringify(s);
  const anchors=()=>projectNoteReceipts([s],[note]).get(note.id)??[];
  const replies=()=>anchors().flatMap(a=>a.receipts.filter(r=>r.taskId===west.id));
  assert.deepEqual(replies().map(r=>r.text),['西线','旧回复']);
  const target=anchors().filter(a=>a.sources?.some(t=>t.taskId===west.id));
  assert.equal(target.length,1);
  assert.equal(target[0].selection?.quote,title,'same-source duplicates keep one unambiguous paragraph');
  assert.equal(target[0].acknowledged?.taskId,ask.id);
  assert.equal(target[0].sources?.find(t=>t.taskId===west.id)?.received,false);
  assert.equal(taskNotes([note],s,west)[0].results.length,2);
  assert.equal(noteWorkGroups(note,[s],anchors())[0].rows.filter(r=>r.taskId===west.id).length,1);
  assert.equal(JSON.stringify(s),before);
  const owner=(project:string,sub?:string)=>({...note,studio:{work:{owner:{project,sub}}}} as KnowledgeNote);
  for(const n of [owner('other'),owner(projectId,'other'),{...note,archivedAt:at}])assert.deepEqual(taskNotes([n],s,west),[]);
  const previous=taskReplyHistory(s,east.id)[0];
  west.followUp=taskFollowUp(projectId,east.id,undefined,previous);
  assert.deepEqual(replies(),[],'a reply pointer alone never authorizes an inherited source');
  west.brief={preparation:{excerpts:[replyMaterial(previous)]}} as typeof west.brief;
  assert.equal(replies().length,2);
  west.followUp.reply!.hash='superseded';
  assert.deepEqual(replies(),[]);
  west.followUp=taskFollowUp(projectId,east.id);
  east.followUp=taskFollowUp('not-this-project',ask.id);
  assert.deepEqual(replies(),[]);
  east.followUp=taskFollowUp(projectId,west.id);
  assert.deepEqual(replies(),[]);
  east.followUp=taskFollowUp(projectId,ask.id);
  east.subprojectId='elsewhere';
  assert.deepEqual(replies(),[]);
  delete east.subprojectId;
  east.manualClosure={manual:'discard',at};
  assert.deepEqual(replies(),[]);
  east.manualClosure={manual:'complete',at};
  const extra=ask.inputs![1];
  extra.noteSource={noteId:note.id,lineIndex:2,selection:makeSelection(body,body.lastIndexOf('\n')+1,body.length)};
  const multiple=anchors().filter(a=>a.sources?.some(t=>t.taskId===west.id));
  assert.equal(multiple.length,1);
  assert.equal(receiptSelection(multiple[0],body),undefined,'two source passages only identify the note');
  extra.noteSource.noteId='foreign';
  assert.deepEqual(replies(),[],'a partial library cannot resolve two different notes');
  delete extra.noteSource;
  extra.id='note-'+'a'.repeat(64);
  assert.deepEqual(replies(),[],'an unavailable legacy note cannot be ignored');
  ask.inputs!.pop();
  s.deletedTasks={[ask.id]:{task:ask,deletedAt:at}};
  assert.deepEqual(replies(),[]);
}

{
  const sample=structuredClone(project),task=sample.tasks.east;
  const heading='整理上次活动的现场反馈，给出本次工作坊的安排建议';
  task.originalTitle='目标：'+heading+'\n背景：只在需求里保留的背景';
  task.title=heading.slice(0,19)+'…';
  const reread=()=>noteWorkGroups(note,[sample],anchors)[0].rows.find(row=>row.taskId==='east')!;
  assert.equal(reread().heading,heading);
  assert.equal(reread().material!.title,task.title);
  task.titleRevision=1;
  assert.equal(reread().heading,undefined);
  task.titleRevision=0;
  task.title='自定义的名字…';
  assert.equal(reread().heading,undefined);
}
assert.equal(ask.replies,2,'public rounds appear once, excluding intermediate output');
{
  const first=makeSelection(body,0,5);
  const sample={...note,annotations:[{id:'a',at,text:'记得确认人数',selection:first}],
    receiptEdits:{[ask.latest!.id]:'笔记内修订'}};
  const question={id:'a',at,question:'需要多久？',answer:'约半天',selection:first,sourceIds:[]};
  const follow={...question,id:'b',at:'2026-09-22T10:00:00Z',parentAnswerId:'a',answer:'三小时'};
  const threads=noteWorkThreads(sample,body,[follow,question],[...anchors,...anchors],groups);
  assert.equal(threads.byId.has(workTaskKey(project.project.id,'removed')),false);
  assert.equal(threads.threads.filter(thread=>thread.kind==='task').length,rows.length);
  const task=threads.byId.get(workTaskKey(project.project.id,'ask'))!;
  assert.deepEqual(task.turns.map(t=>t.text),['旧回复','笔记内修订']);
  assert.equal(task.latest.receipt?.text,'请补充候选方案');
  assert.equal(threads.byId.get('receipt:'+ask.latest!.id),task);
  assert.equal(threads.byId.get('answer:a'),threads.byId.get('answer:b'));
  assert.equal(threads.byId.get('answer:a')?.latest.text,'三小时');
  assert.equal(threads.byId.get('manual:a')?.latest.text,'记得确认人数');
  assert.equal(threads.threads.filter(row=>row.kind==='task'&&row.title===task.title).length>=3,true);
  assert.notEqual(threads.byId.get(workTaskKey(project.project.id,'east')),task);
  assert.notEqual(workTaskKey('a:b','c'),workTaskKey('a','b:c'));
  assert.notEqual(workTaskKey('p','a'),workTaskKey('p','a','child'));
  const run={projectId:project.project.id,taskId:'ask',cardId:'sketch',inputs:[]};
  const attached=noteWorkThreads(sample,body,[],anchors,groups,[run,run]);
  assert.equal(attached.taskIdeas.get(task.key),'sketch');
  assert.equal(attached.byId.get('idea:sketch'),attached.byId.get(task.key));
  for(const other of [{taskId:'east'},{cardId:'different'}]){
    const many=noteWorkThreads(sample,body,[],anchors,groups,[run,{...run,...other}]);
    assert.equal(many.taskIdeas.size,0);
    assert.equal(many.byId.has('idea:sketch'),false);
  }
  const discussed=noteWorkThreads(sample,body,[{...question,sourceIdeaId:'sketch'}],anchors,groups,[run]);
  assert.equal(discussed.taskIdeas.size,0);
  assert.equal(discussed.byId.get('idea:sketch')?.kind,'idea');
  assert.equal(discussed.byId.get(task.key)?.kind,'task');
  const changed=noteWorkThreads(sample,'重写了正文',[question],anchors,groups);
  assert.equal(changed.byId.get('manual:a')?.latest.selection,undefined);
  assert.equal(changed.byId.get(task.key)?.latest.text,'笔记内修订');
}
assert.equal(ask.attention,true);
assert.equal(ask.done,false);
assert.equal(rows.filter(r=>r.done).length,3);
assert.equal(receiptSelection(ask.anchor,'已重写'),undefined);
assert.equal(east.files?.length,1);
assert.equal(east.files?.[0].path,'./guide.md');
const document=workDocuments(east)[0];
assert.equal(document.text,'','only a user action may load the original');
assert.equal(workDocuments(rows.find(r=>r.taskId==='page')!).length,0);
const ref=workReferences(project,[note],note.id);
assert.equal(ref.length,5);
assert.equal(ref.filter(r=>r.document).length,1);
assert(!ref.some(r=>/作废的结果|旧回复|未完成的草稿/.test(r.body)));
const original=east.material!;
const edited={...note,receiptEdits:{[original.sourceId]:'更新后的路线'}};
const ids=[original.id,document.id];
assert.equal(currentWorkTexts(project,[note],ids).length,2);
assert.equal(currentWorkTexts(project,[edited],ids).length,0);
assert.deepEqual(currentWorkTexts(project,[note],['note-work:invalid','other']),[]);
assert.deepEqual(currentWorkTexts(project,[{...note,archivedAt:at}],ids),[]);
assert.deepEqual(currentWorkTexts({...project,project:{...project.project,id:'other'}},[note],ids),[]);
assert.equal(workReferences(project,[edited],note.id).some(r=>r.body==='更新后的路线'),true);
assert.deepEqual(noteWorkGroups(note,[{...project,project:{...project.project,deletedAt:at}}],anchors),[]);
async function originals(){
  const file=document.document!;
  const full=await readWorkDocument(file,async(runId,path)=>{
    assert.equal(runId,'run-east');assert.equal(path,file.path);
    return {path,name:'guide.md',kind:'text',text:'完整清单'};
  });
  const preview={name:file.name,path:file.path,kind:'text' as const,text:full};
  await assert.rejects(readWorkDocument(file,async()=>({...preview,truncated:true})),/完整正文/);
  await assert.rejects(readWorkDocument(file,async()=>{throw Error('out of scope');}),/无法读取/);
  await assert.rejects(readWorkDocument({...file,path:'./site.html'},async()=>preview),/纯文本/);
  const pin=taskMaterial('field',{...document,text:full});
  assert.match(pin.background,/来自任务原件/);
  assert.notEqual(pin.fingerprint,taskMaterial('field',{...document,text:full+'已改变'}).fingerprint);
}
originals().catch(error=>{console.error(error);process.exitCode=1;});

async function excerpts(){
  const paragraphs='## 标题\r\n第一段\r\n\r\n第二段\n\n- 准备清单\n- 安排演练\n\n| 项目 | 时间 |\n|---|---|\n| 演练 | 周五 |\n\n第一段';
  const parts=resultParts(paragraphs);
  assert.deepEqual(parts.map(p=>p.text),['## 标题','第一段','第二段','- 准备清单','- 安排演练','| 项目 | 时间 |\n|---|---|\n| 演练 | 周五 |','第一段']);
  assert.equal(parts.at(-1)!.offset,paragraphs.lastIndexOf('第一段'));
  assert.deepEqual(resultParts('正文\n\n[资料](./detail.md)\n\n1、展开讨论\n2、准备材料').map(p=>p.text),['正文','1、展开讨论','2、准备材料']);
  assert.deepEqual(resultParts('![图片](attachment:image)\n\n[文件](<./my notes.txt>)'),[]);
  assert.equal(excerptMarkdown('[网站](<https://example.org/>) [./private.md](./private.md)'),'[网站](<https://example.org/>) 文件');
  assert.equal(resultParts(sourceText).some(p=>p.text.includes('fields')),false);
  const fenced=['说明','~~~ts','const list = [1,','', '2];','~~~','结论'].join('\n');
  assert.deepEqual(resultParts(fenced).map(p=>p.text),['说明','~~~ts\nconst list = [1,\n\n2];\n~~~','结论']);
  assert.equal(excerptMarkdown('[附件](attachment:other) [原件](./private.md) [文档](https://example.org/public)'),
    '附件 原件 [文档](https://example.org/public)');
  const first={item:original,parts:resultParts(original.text)};
  {
    const body='## 调研\n\n原始结论\n\n~~~txt\n## 示例标题\n~~~\n\n## 建议\n\n![图](attachment:image)';
    const local={...note,body,todos:undefined};
    const source=(quote:string,text=body)=>({...east.anchor,selection:makeSelection(text,text.indexOf(quote),text.indexOf(quote)+quote.length)});
    const anchor=source('原始结论');
    const positions=resultPositions(local,anchor);
    assert.deepEqual(positions.map(p=>p.label),['笔记末尾','「调研」末尾','原段之后','替换原选段']);
    const replace=positions.at(-1)!;
    const proposed=(title:string,reply:string)=>[...resultProposal(body,title,resultParts(reply),positions).values()].map(i=>positions[i].label);
    assert.deepEqual(proposed('重写调研并补充附录','## 调研\n\n一项新结论\n\n## 附录\n\n参考资料'),['替换原选段','笔记末尾','笔记末尾']);
    assert.deepEqual(proposed('补充原段','新资料'),['原段之后']);
    assert.deepEqual(proposed('不要替换原句，只补充调研','## 调研\n\n新资料'),['「调研」末尾']);
    assert.deepEqual(proposed('请改写原句','原始结论'),[]);
    assert.deepEqual(proposed('改写选中的一句','## 建议\n\n其他段落'),['笔记末尾']);
    assert.deepEqual(proposed('改写原句','- 清单'),['原段之后']);
    assert.deepEqual(proposed('改写原句','只替换这一句。'),['替换原选段']);
    assert.deepEqual([...resultProposal(body,'替换开头',resultParts('另一段'),resultPositions(local)).values()],[0]);
    const anchors=new Map([[first.item.taskId,anchor]]);
    const replacing={...first,parts:[{...first.parts[0],position:replace}]};
    const edit=planResultAppend(local,'field',[replacing],anchors);
    assert.equal(edit.body,body.replace('原始结论',first.parts[0].text));
    assert.equal(edit.added.quote,first.parts[0].text);
    assert.throws(()=>planResultAppend(local,'field',[replacing]),/写入位置/);
    assert.throws(()=>planResultAppend(local,'field',[{...first,parts:[{...first.parts[0],position:{...replace,at:0}}]}],anchors),/写入位置/);
    assert.throws(()=>planResultAppend({...local,body:body.replace('原始','更正')},'field',[replacing],anchors),/写入位置/);
    const combined=planResultAppend(local,'field',[{...first,parts:[{offset:998,text:'附录'},...replacing.parts]}],anchors);
    assert.equal(combined.body,edit.body+'\n\n附录');
    assert.deepEqual(combined.changes.map(c=>c.quote),['原始结论','']);
    assert.equal(combined.keys.length,2);
    assert.equal(combined.added.quote,edit.added.quote);
    const changed={...local,body:body+'\n\n'+first.parts[0].text,projectWritebacks:edit.keys};
    assert.throws(()=>planResultAppend(changed,'field',[{...first,parts:[...replacing.parts,{offset:999,text:'新段'}]}],anchors),/已在笔记/);
    for(const text of ['- 代办事项','| 名字 | 金额 |','~~~txt\n原始结论\n~~~','![原图](attachment:x)','[资料](https://example.org)','## 提要']){
      assert.equal(resultPositions({...local,body:text},source(text,text)).some(p=>p.quote),false,text);
    }
    assert.equal(resultPositions(note,source('通知参会者',note.body)).some(p=>p.quote),false);
    const repeated=resultPositions({...local,body:'# 计划\n\n周一\n\n# 计划\n\n周二\n\n# 结论'});
    assert.notEqual(repeated[1].label,repeated[2].label);
  }

  const second={item:ask.material!,parts:resultParts(ask.material!.text)};
  const never=async()=>{throw Error('未选择原件时不应读取文件')};
  await verifyResultExcerpts(note,project,[first,second],never);
  const plan=planResultAppend(note,'field',[first,second,second]);
  assert.ok(plan.body.startsWith(body+'\n\n东线'));
  assert.equal(plan.keys.length,2);
  assert.equal(plan.body.endsWith('\n\n请补充候选方案'),true);
  assert.doesNotMatch(plan.body,/未完成的草稿|旧回复|作废的结果|\.\/guide.md/);
  const appended={...note,body:plan.body,projectWritebacks:plan.keys};
  assert.throws(()=>planResultAppend(appended,'field',[first]),/已在笔记/);
  assert.throws(()=>planResultAppend({...note,body:'空'.repeat(49999)},'field',[first]),/超过/);
  assert.throws(()=>planResultAppend({...note,body:'~~~js\nlet a = 0;'},'field',[first]),/结束代码/);
  assert.deepEqual(planResultAppend({...appended,body},'field',[first,second]),{...plan,keys:[]});
  const repeat=planResultAppend(note,'field',[{item:original,parts:[parts[1],parts.at(-1)!]}]);
  assert.ok(repeat.body.endsWith('\n\n第一段\n\n第一段'));
  assert.equal(repeat.keys.length,2);
  await verifyResultExcerpts(note,project,[{item:original,fromSelection:true,parts:[{offset:0,text:'东线'}]}],never);
  await assert.rejects(verifyResultExcerpts(edited,project,[{...first,fromSelection:true}],never),/重新选段/);
  await assert.rejects(verifyResultExcerpts(note,project,[{item:original,fromSelection:true,parts:[{offset:0,text:'~~~js\n开始'}]}],never),/完整/);
  await assert.rejects(verifyResultExcerpts(edited,project,[first],never),/重新选段/);
  await assert.rejects(verifyResultExcerpts({...note,archivedAt:at},project,[first],never),/重新选段/);
  await assert.rejects(verifyResultExcerpts({...note,id:'other'},project,[first],never),/重新选段/);
  await assert.rejects(verifyResultExcerpts(note,createEmptySnapshot({id:'another',name:project.project.name}),[first],never),/重新选段/);
  await assert.rejects(verifyResultExcerpts(note,project,[{...first,parts:[{offset:0,text:'未选内容'}]}],never),/重新选段/);
  const version={item:{...document,text:'正文原件'},parts:resultParts('正文原件')};
  await verifyResultExcerpts(note,project,[version],async file=>{assert.equal(file.runId,'run-east');return '正文原件'});
  await assert.rejects(verifyResultExcerpts(note,project,[version],async()=>'新版本'),/原件已变化/);
  await assert.rejects(verifyResultExcerpts(note,project,[{...version,item:{...version.item,document:{...document.document!,path:'other.md'}}}],never),/重新选段/);
}
excerpts().catch(error=>{console.error(error);process.exitCode=1;});
