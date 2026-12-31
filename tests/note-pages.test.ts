import assert from 'node:assert/strict';
import {blankNote,parseKnowledge,updateNote,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {newStudio,type StudioTurn,type StudioRequest} from '../src/data/travelStudio';
import {scopeKey} from '../src/data/workNote';
import {pageBookEdit} from '../src/data/notePageStore';
import {checkPage,notePageContext,notePages,outlinePages,pageTarget} from '../src/data/notePages';
import {pageExcerpt,preparationChoices} from '../src/data/taskExcerpts';
import {emptyPreparation} from '../src/data/taskPreparation';
import {checkPreparation} from '../src/data/notePreparation';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {projectDiscussionRecords,projectDispatchRecords} from '../src/data/projectRelayMemory';
import {studioChatHandoff} from '../src/data/chat/handoff';
import {checkNoteContinuation} from '../src/data/noteContinuation';
import {withoutFileLists} from '../src/data/projections/noteResultFiles';

const at='2026-05-01T05:00:00.000Z',owner={project:'craft',sub:'spring'};
const body='## 第 1 页：材料回收\n\n由讲师演示拆解。\n\n## 第 2 页：开放体验\n\n每组限四人。';
const source:KnowledgeNote={...blankNote('workshop'),body,studio:{...newStudio('春季开放日',false),work:{owner,refs:[]}}};
const entries=outlinePages(body).map((p,i)=>({...p,id:'p'+i}));
assert.deepEqual(entries,[{id:'p0',title:'材料回收',body:'由讲师演示拆解。'},{id:'p1',title:'开放体验',body:'每组限四人。'}]);
assert.deepEqual(outlinePages('P1 主题一\n\n正文\n\nP2｜主题二').map(p=>p.title),['主题一','主题二']);
assert.deepEqual(outlinePages('# 封面\n## 内容一\n## 内容二').map(p=>p.title),['内容一','内容二']);
assert.deepEqual(outlinePages('| 页码 | 标题 | 文案 |\n| --- | --- | --- |\n| 01 | 主题一 | 内容 |\n| P2 | 主题二 | 说明 |'),
  [{title:'主题一',body:'内容'},{title:'主题二',body:'说明'}]);
assert.deepEqual(outlinePages('只讨论，不要拆成页面。\n\x60\x60\x60\nP1 示例\nP2 示例二\n\x60\x60\x60'),[]);
type Edit=Parameters<typeof pageBookEdit>[2];
const change=(n:KnowledgeNote,edit:Edit,base=n)=>({...n,pageBook:pageBookEdit(n,base,edit,at)});
const revise=(id:string,text:string):Edit=>({kind:'edit',id,value:{title:entries[id==='p0'?0:1].title,body:text}});
const book=change(source,{kind:'create',entries});
assert.equal(source.pageBook,undefined);
assert.equal(book.studio,source.studio);
assert.equal(book.revision,source.revision);
assert.equal(book.body,body);
assert.throws(()=>change(book,{kind:'create',entries}),/已存在/);
assert.throws(()=>change(book,{kind:'move',id:'missing',by:1}),/更新/);
const first=change(book,revise('p0','手工修改开场。'));
const second=change(first,revise('p1','每场限十人。'),book);
assert.equal(notePages(second)[0].body,'手工修改开场。');
assert.throws(()=>change(second,revise('p0','旧窗口的文字'),book),/已在别处更新/);
assert.throws(()=>change(second,{kind:'move',id:'p0',by:1},book),/已在别处更新/);
assert.throws(()=>change({...second,archivedAt:at},revise('p0','修改')),/归属/);
assert.throws(()=>change({...second,studio:{...second.studio!,membershipRevision:2}},revise('p0','新项目'),second),/归属/);
const target=pageTarget(second,'p1');
const shifted=change(second,{kind:'move',id:'p1',by:-1});
assert.throws(()=>checkPage(shifted,target),/顺序/);
assert.equal(pageTarget(shifted,'p1').number,1);
const hidden=change(shifted,{kind:'hide',id:'p1'});
assert.throws(()=>pageTarget(hidden,'p1'),/收起/);
const restored=change(hidden,{kind:'restore',id:'p1'});
assert.equal(notePages(restored)[0].body,'每场限十人。');
assert.throws(()=>checkPage(restored,pageTarget(shifted,'p1')),/变化/);
const next=updateNote(restored,{title:'工作室',body:'主笔记的新想法。'},at);
const serialized=JSON.stringify({schema:1,decisions:[],notes:[next]});
const reopened=parseKnowledge(serialized);
assert.equal(reopened.notes.length,1);
assert.deepEqual(reopened.notes[0].pageBook,restored.pageBook);
for(const broken of [
  {...restored.pageBook,items:[entries[0],entries[0]].map(()=>restored.pageBook.items[0])},
  {...restored.pageBook,mainGraphics:['unknown']},
  {...restored.pageBook,items:[{...restored.pageBook.items[0],version:0}]},
  {...restored.pageBook,graphics:[{id:'unknown'}]},
]){
  assert.throws(()=>parseKnowledge(JSON.stringify({schema:1,decisions:[],notes:[{...next,pageBook:broken}]})),/子页或素材/);
}
assert.equal(reopened.notes[0].studio!.turns.length,0);

const current:StudioTurn={id:'ask',question:'请把这页压缩成一句话。',memoryScope:scopeKey(owner),mode:'note',at,page:target,memoryInput:true};
const request:StudioRequest={noteId:second.id,revision:second.revision,requestId:current.id,question:current.question,mode:'note',context:'不能使用客户端夹带的另一页'};
const input=notePageContext(second,current,request);
assert.match(input,/第 2 页/);
assert.match(input,/开放体验/);
assert.match(input,/每场限十人/);
assert.doesNotMatch(input,/开场|材料回收|夹带|讲师演示|每组限四人/);
for(const invalid of [{requestId:'another'},{direct:true},{noteId:'another'},{revision:4},{question:'其他要求'},{agentConnectionId:'other'},{imageIds:['other-file']}]){
  assert.throws(()=>notePageContext(second,current,{...request,...invalid}),/归属/);
}
for(const invalid of [{dismissed:true},{direct:true},{stopped:true},{memoryOmitted:true},{memoryScope:scopeKey({project:'other'})}]){
  assert.throws(()=>notePageContext(second,{...current,...invalid},request),/归属/);
}
assert.throws(()=>notePageContext(shifted,current,request),/顺序/);
const local=change(second,revise('p1','仅本机记录，真实住址不要发。'));
assert.throws(()=>notePageContext(local,{...current,page:pageTarget(local,'p1')},request),/仅本机/);
assert.throws(()=>notePageContext(local,current,request),/变化/);
const long=change(second,revise('p1','分'.repeat(14000)));
assert.throws(()=>notePageContext(long,{...current,page:pageTarget(long,'p1')},request),/拆页/);
assert.equal(pageExcerpt(notePages(local)[1],2),undefined);
assert.ok(!JSON.stringify(preparationChoices(local)).includes('住址'));
const excerpt=pageExcerpt(notePages(second)[1],2)!;
const draft={...emptyPreparation(),goal:'复核场次',excerpts:[{...excerpt,kind:'data' as const}]};
assert.match(checkPreparation(second,draft),/第 2 页 · 开放体验/);
assert.doesNotMatch(checkPreparation(second,draft),/手工修改开场|材料回收/);
for(const other of [shifted,hidden,local,restored])assert.throws(()=>checkPreparation(other,draft),/已变化/);

const previous:StudioTurn={...current,id:'outline',page:undefined,question:'材料必须可回收，不能使用塑料。',
  result:{raw:'private',shape:{answer:'用旧木料。'},stats:[{provider:'codex'}]} as StudioTurn['result']};
const story={...second.studio!,turns:[previous,
  {...previous,id:'elsewhere',memoryScope:scopeKey({project:'other'}),question:'不得传入的其他项目'},
  {...previous,id:'discarded',dismissed:true,question:'不得传入的已撤回内容'},
  {...previous,id:'local',question:'仅本机：不得传入的资料'},
  {...previous,id:'direct',direct:true,memoryOmitted:true,question:'不得传入的独立问答'},current]};
const handoff=studioChatHandoff(story,current)!;
assert.match(handoff,/不能使用塑料/);
assert.doesNotMatch(handoff,/不得传入|private/);
const project=createEmptySnapshot({id:owner.project,name:'春季工作室'});
assert.equal(projectDiscussionRecords(owner.project,[{...second,studio:story}],project).conversations,undefined,'missing subproject must not accept the page question');
project.projectPlanning={revision:1,tasks:{},subprojects:[{id:owner.sub,name:'春季'}]};
project.project.notebookMemory=projectDiscussionRecords(owner.project,[{...second,studio:{...story,turns:[previous,current]}}],project);
const records=project.project.notebookMemory;
assert.equal(records.conversations?.filter(t=>t.turnId===current.id&&t.unanswered).length,1);
const ledger=projectDispatchRecords(project);
assert.match(JSON.stringify(ledger),/压缩成一句话/);
assert.doesNotMatch(JSON.stringify(ledger),/手工修改开场|每场限十人/);
const failed={...current,error:'未连接'};
const retry={...current,id:'retry',continuation:{turnId:failed.id,text:'重试'}};
checkNoteContinuation({...story,turns:[failed,retry]},retry);
assert.throws(()=>checkNoteContinuation({...story,turns:[failed,retry]},{...retry,page:pageTarget(second,'p0')}));
assert.throws(()=>checkNoteContinuation({...story,turns:[{...failed,error:'受理状态不明'},retry]},retry));
const ref={runId:'deck',path:'./deck 2.pptx',name:'演示'};
const list='[演示](./deck 2.pptx)';
assert.equal(withoutFileLists('结论\n\n'+list,[ref]),'结论');
assert.equal(withoutFileLists('阅读 '+list+' 的第三页',[ref]),'阅读 '+list+' 的第三页');
assert.equal(withoutFileLists('~~~\n'+list+'\n~~~',[ref]),'~~~\n'+list+'\n~~~');
console.log('Shared note pages passed — one scope, page revisions, guarded handoff, opt-in materials, retry and reload');
