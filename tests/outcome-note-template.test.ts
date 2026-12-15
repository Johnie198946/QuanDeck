import assert from 'node:assert/strict';
import { applyCollaboration } from '../src/data/collaboration';
import { declaredOutcomeTemplate, projectOutcomeTemplate } from '../src/data/outcomeNoteTemplate';
import { createEmptySnapshot } from '../src/data/projectStorage';
import { LocalWorkdeckDataSource } from '../src/data/repository';

const neutral = {name:'策划项目'};
const trip = {name:'阿布扎比旅行'};
const excerpts = [{text:'一段原文'}];
const report = {outcomeNoteTemplate:'research'} as const;
assert.equal(projectOutcomeTemplate({name:'日本行程'},[{}],excerpts,false),'travel');
assert.equal(projectOutcomeTemplate({name:'日本行程',...report},[{}],excerpts,false),'research');
assert.equal(projectOutcomeTemplate({name:'测试运行程序'},[],excerpts,false),'notebook');

assert.equal(projectOutcomeTemplate(neutral,[],[],false),'notebook');
assert.equal(projectOutcomeTemplate(trip,[],[],false),'notebook');
assert.equal(projectOutcomeTemplate(trip,[],excerpts,false),'travel');
assert.equal(projectOutcomeTemplate(neutral,[],[{text:'https://www.google.com/maps/dir/a/b'}],false),'travel');
assert.equal(projectOutcomeTemplate(neutral,[],[],true),'travel');
assert.equal(projectOutcomeTemplate({...trip,...report},[],excerpts,true),'research');
assert.equal(projectOutcomeTemplate(neutral,[report],[],false),'research');
assert.equal(declaredOutcomeTemplate({},[report,{outcomeNoteTemplate:'briefing'}]),undefined);
assert.equal(declaredOutcomeTemplate({},[report,undefined]),undefined);
assert.equal(declaredOutcomeTemplate({outcomeNoteTemplate:'notebook'},[report]),'notebook');

const htmlRequest={title:'核实官方公告并交付HTML汇报'};
assert.equal(projectOutcomeTemplate({name:'GITEX 新闻洞察'},[htmlRequest],[],false),'briefing');
assert.equal(declaredOutcomeTemplate(neutral,[htmlRequest]),'briefing');
assert.equal(projectOutcomeTemplate(neutral,[{title:'整理参展亮点',originalTitle:'生成html的笔记'}],[],false),'briefing');
assert.equal(declaredOutcomeTemplate(neutral,[{title:'对比参展商',brief:{deliverable:'HTML 格式的报告'}}]),'briefing');
assert.equal(declaredOutcomeTemplate({name:'生成 HTML 汇报'},[]),'briefing');
assert.equal(declaredOutcomeTemplate(neutral,[{title:'参考过往 HTML 汇报'}]),undefined);
assert.equal(declaredOutcomeTemplate(neutral,[{title:'不要生成HTML汇报'}]),undefined);
assert.equal(declaredOutcomeTemplate(neutral,[{title:'HTML报告里的链接已失效'}]),undefined);
assert.equal(declaredOutcomeTemplate(neutral,[{...htmlRequest,brief:{deliverable:'PDF 报告'}}]),undefined);
assert.equal(declaredOutcomeTemplate(neutral,[{...htmlRequest,brief:{deliverable:'能直接打开的完整 HTML 文件。'}}]),'briefing');
assert.equal(declaredOutcomeTemplate(neutral,[{...htmlRequest,brief:{deliverable:'一页带官方来源的洞察'}}]),'briefing');
assert.equal(declaredOutcomeTemplate(neutral,[{title:'实现用于生成 HTML 报告的编辑器'}]),undefined);
assert.equal(declaredOutcomeTemplate(neutral,[{title:'对比现有网站',brief:{deliverable:'新增 HTML 编辑器'}}]),undefined);
assert.equal(declaredOutcomeTemplate(neutral,[htmlRequest,{title:'修改展商网站'}]),undefined);
assert.equal(declaredOutcomeTemplate({name:'生成 HTML 汇报'},[report,htmlRequest]),undefined);
assert.equal(declaredOutcomeTemplate({name:'生成 HTML 汇报',outcomeNoteTemplate:'notebook'},[htmlRequest]),'notebook');
assert.equal(projectOutcomeTemplate(trip,[htmlRequest],excerpts,false),'travel');
assert.equal(projectOutcomeTemplate(neutral,[htmlRequest],[],true),'travel');
assert.equal(declaredOutcomeTemplate(trip,[htmlRequest]),undefined);
assert.equal(projectOutcomeTemplate(neutral,[],[{text:'交付 HTML 汇报'}],false),'notebook');

const memory = new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>memory.get(key)??null,setItem:(key:string,value:string)=>memory.set(key,value),
}});
const invalid='unregistered' as 'travel';

async function verify() {
  const store=new LocalWorkdeckDataSource();
  const draft={name:'示例旅行',requestId:crypto.randomUUID(),outcomeNoteTemplate:'travel'} as const;
  const project=await store.createProject(draft);
  assert.ok(project.ok,project.message);
  const id=project.projectId!;
  assert.equal((await store.getProjectSnapshot(id))?.project.outcomeNoteTemplate,'travel');
  assert.equal((await store.createProject(draft)).projectId,id);
  assert.equal((await store.createProject({...draft,outcomeNoteTemplate:'research'})).ok,false);
  assert.equal((await store.updateProject(id,{outcomeNoteTemplate:'briefing'})).ok,true);
  assert.equal((await store.updateProject(id,{description:'补充背景',outcomeNoteTemplate:undefined})).ok,true);
  assert.equal((await store.updateProject(id,{outcomeNoteTemplate:invalid})).ok,false);
  assert.equal((await new LocalWorkdeckDataSource().getProjectSnapshot(id))?.project.outcomeNoteTemplate,'briefing');
  assert.equal((await store.createProject({name:'非法模板',outcomeNoteTemplate:invalid})).ok,false);

  const snapshot=createEmptySnapshot({id:'test',name:'试验'});
  const attempt=applyCollaboration(snapshot,{projectId:'test',idempotencyKey:'bad-type',type:'create_task',
    payload:{title:'调研',owner:'me',outcomeNoteTemplate:invalid}},{kind:'human'});
  assert.equal(attempt.ok,false);
  assert.equal(Object.keys(snapshot.tasks).length,0);
}
void verify().catch(error=>{console.error(error);process.exitCode=1;});
