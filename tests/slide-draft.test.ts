import assert from 'node:assert/strict';
import {blankNote,parseKnowledge,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {newStudio,type StudioTurn,type StudioResult} from '../src/data/travelStudio';
import {legacyOutlinePages,notePages,outlinePages,pageTarget} from '../src/data/notePages';
import {pageBookEdit} from '../src/data/notePageStore';
import {numberedPages} from '../src/data/presentationOutline';
import {applySlideAnswer,draftOutline,newSlideTarget,slideTarget} from '../src/data/slideDraft';
import {pendingSlideDraft} from '../src/data/projections/noteSlideDraft';
import {planOutline,outlineOwner} from '../src/data/outlineRevision';
import type {NoteWorkGroup} from '../src/data/projections/noteWork';
import {slideDiagram} from '../src/data/slideGraphic';
import {routeRequest} from '../src/data/requestRouting';
import {selectMethod} from '../src/data/requestMethods';

const text=[
  '### 第一章 参观流程（P1–P3） · P1 预约：先选日期。 · P2 进场：按预约时间签到。 · P3 导览：讲师全程陪同。 · 素材：场地图 P01–P05。',
  '第二章 分组（P4-5） ・ P4 成人场：分组操作。 ・ P5 家庭场：家长协作。',
  '第三章 手工课（P06—10）',
  '- P6 材料分类：分出可回收的木料。保留原木纹理。',
  '- P7 看图纸：先核对尺寸。',
  '- P8 选择工具：根据工序领取。',
  '- P9 组装：由讲师示范。',
  '- P10 展示：把作品带到展台。',
  '- 素材：旧手册 P1、P14、P19。',
  '第四章 现场保障（P11–12）',
  '- P11 现场引导、安全巡检、急救用品与人员值守。',
  '- P12 核对工具管理、临时权限、API Key 管理与轮换。',
  '- 素材：旧手册 P6、P14、P16、P19。',
  '第五章 闭幕（P13–14）',
  '- P13 拍照：征得同意后合影。',
  '- P14 寄送：仅寄送已登记的成品。',
  '- 素材：快递登记表，件数待核实。',
  '三、另行提供的物料',
  '报名海报、主持词与联络人名单。',
].join('\n');
const pages=numberedPages(text);
assert.deepEqual(pages.map(p=>p.number),Array.from({length:14},(_,i)=>i+1));
assert.equal(pages[5].title,'材料分类');
assert.match(pages[5].body,/原木纹理/);
assert.match(pages[0].body,/场地图 P01–P05/);
assert.ok(pages.every(p=>p.body.trim().length>0&&!/另行提供|联络人/.test(p.body)));
assert.match(pages[11].body,/P16/);
assert.doesNotMatch(pages[10].body,/轮换|闭幕/);
assert.doesNotMatch(pages[13].body,/合影|P16/);
for(const marker of ['P1-P3','P01–03','P1—3','第 1 至 3 页','第1页-第3页','P１～P３','第一页至第三页']){
  const p=outlinePages(marker+'：入口、展区、出口');
  assert.deepEqual(p.map(v=>v.title),['入口','展区','出口'],marker);
}
assert.deepEqual(outlinePages('P1-P3 动线\n- 进门：签到\n- 陈列：讲解\n- 出口：签退').map(p=>p.body),
  ['结论：签到','结论：讲解','结论：签退']);
assert.deepEqual(numberedPages('P1-P3 开篇').map(p=>p.title),['开篇 · 1/3','开篇 · 2/3','开篇 · 3/3']);
assert.ok(numberedPages('P1-P3 开篇').every(p=>p.body.includes('待补充')));
assert.deepEqual(numberedPages('| 页码 | 标题 | 结论 | 素材 |\n|---|---|---|---|\n| P02 | 出门 | 签退 | P10 |\n| **P01** | 进门 | 签到 | P11 |'),
  [{number:1,title:'进门',body:'结论：签到\n\n素材：P11'},{number:2,title:'出门',body:'结论：签退\n\n素材：P10'}]);
assert.deepEqual(numberedPages('素材：原图 P01-P09\n1. 参考 P2 和 P3\n- P95/P99 分位数\nP1-P999 失效\n> P2 引文\n~~~\nP1 样例\nP2 样例\n~~~'),[]);
assert.deepEqual(numberedPages('P1-P3 主题\nP1 甲\nP2 乙\nP3 丙\nP2 乙').map(p=>p.title),['甲','乙','丙']);

const question='为手工课堂制作 14 页 PPT，先出大纲';
const at='2026-07-01T10:00:00.000Z',id='demo';
function mock(reply=text,key='outline',ask=question):StudioTurn{
  return {id:key,at,mode:'note',question:ask,memoryScope:'',memoryInput:true,methodPlan:selectMethod(ask,routeRequest(ask)),
    result:{requestId:key,revision:1,mode:'note',noteId:id,at,raw:reply,shape:{answer:reply}} as StudioResult};
}
function note(turn=mock()):KnowledgeNote{
  return {...blankNote(id),revision:1,body:'主笔记保留手写内容',studio:{...newStudio('手工课堂',false),turns:[turn]}};
}
const fresh=note(),base=structuredClone(fresh);
applySlideAnswer(fresh,base,fresh.studio!.turns[0]);
assert.equal(notePages(fresh).length,14);
assert.equal(fresh.revision,base.revision);
assert.equal(fresh.body,base.body);
assert.deepEqual(fresh.studio,base.studio);
const first=fresh.pageBook;
applySlideAnswer(fresh,base,fresh.studio!.turns[0]);
assert.equal(fresh.pageBook,first);
const reloaded=parseKnowledge(JSON.stringify({schema:1,notes:[fresh],decisions:[]}));
assert.deepEqual(reloaded.notes[0].pageBook,first);
assert.ok(notePages(fresh)[11].body.includes('轮换'));
assert.deepEqual(newSlideTarget(fresh,question),slideTarget(fresh));
assert.ok(newSlideTarget(base,'准备三页 PPT，不用问我，直接建页。'));
assert.deepEqual(newSlideTarget(base,question),slideTarget(base));
for(const q of ['仅讨论这份 PPT 大纲','做 PPT，不建页','不要自动拆页，给我 PPT 大纲','/本机 做一份 PPT','给我本页 SVG','请分析这份PPT','解释“做一份PPT”']){
  assert.equal(newSlideTarget(base,q),undefined,q);
}
for(const bad of [{direct:true},{stopped:true},{temporarySource:{kind:'note' as const,id,revision:1,updatedAt:at}},
  {result:{...mock().result!,stats:[{provider:'sample',model:'fixture',conversation:'case',requestId:'outline',policy:'test',interrupted:true}]}},{dismissed:true},{memoryOmitted:true},{memoryScope:'other'},{error:'failed'},{feedback:'down' as const},
  {page:pageTarget(fresh,notePages(fresh)[0].id)},{question:'只讨论这份 PPT，不建页'},{result:{...mock().result!,requestId:'previous'}},
  {result:{...mock().result!,noteId:'foreign'}},{result:{...mock().result!,revision:0}},{result:{...mock().result!,clarification:true}}]){
  const t={...mock(),...bad},target=note(t);
  applySlideAnswer(target,structuredClone(target),t);
  assert.equal(target.pageBook,undefined,JSON.stringify(Object.keys(bad)));
}
for(const text of ['1. 普通列表\n2. 第二项','P1 内容\nP3 后续','P1 只改一页','仅本机记录\nP1 开头\nP2 结尾']){
  const t=mock(text),target=note(t);
  applySlideAnswer(target,structuredClone(target),t);
  assert.equal(target.pageBook,undefined,text);
}
const stale=note();
stale.revision++;
applySlideAnswer(stale,base,stale.studio!.turns[0]);
assert.equal(stale.pageBook,undefined);
const revised=mock(text.replace('分出可回收的木料','先核对材料清单'),'next');
fresh.studio!.turns.push(revised);
applySlideAnswer(fresh,structuredClone(fresh),revised);
assert.equal(notePages(fresh).length,14);
assert.equal(notePages(fresh)[5].id,first!.items[5].id);
assert.equal(notePages(fresh)[5].version,2);
assert.match(notePages(fresh)[5].body,/材料清单/);
const p6=notePages(fresh)[5];
fresh.pageBook=pageBookEdit(fresh,fresh,{kind:'edit',id:p6.id,value:{title:'手写标题',body:'本人保留的修订'}},at);
const third=mock(text,'third');
fresh.studio!.turns.push(third);
applySlideAnswer(fresh,structuredClone(fresh),third);
assert.equal(notePages(fresh)[5].title,'手写标题');
const insertion={title:'临时插页',body:'手写',id:'manual'};
fresh.pageBook=pageBookEdit(fresh,fresh,{kind:'create',entries:[insertion],after:p6.id},at);
assert.equal(notePages(fresh)[6].id,'manual');
const originalNext=notePages(fresh)[7].id;
fresh.pageBook=pageBookEdit(fresh,fresh,{kind:'hide',id:'manual'},at);
assert.equal(notePages(fresh)[6].id,originalNext);
fresh.pageBook=pageBookEdit(fresh,fresh,{kind:'restore',id:'manual'},at);
assert.equal(notePages(fresh)[6].body,'手写');

const from={turnId:'outline'};
const old=note();
old.pageBook=pageBookEdit(old,old,{kind:'create',from,entries:legacyOutlinePages(text).map((p,i)=>({...p,id:'old'+(i+6)}))},at);
assert.equal(old.pageBook.items.length,9);
old.pageBook=pageBookEdit(old,old,{kind:'edit',id:'old8',value:{title:'手工修改',body:'保留工具说明'}},at);
assert.equal(pendingSlideDraft(old,[])?.mode,'repair');
assert.equal(draftOutline(old,text,{turnId:'not-the-origin'},'repair'),undefined);
const op=draftOutline(old,text,from,'repair')!;
assert.ok(op);
const fixed={...old,pageBook:pageBookEdit(old,old,op,at)};
assert.equal(notePages(fixed).length,14);
assert.equal(notePages(fixed)[5].id,'old6');
assert.equal(notePages(fixed)[5].title,'材料分类');
assert.equal(notePages(fixed)[7].title,'手工修改');
assert.equal(notePages(fixed)[7].body,'保留工具说明');
assert.equal(pendingSlideDraft(fixed,[]),undefined);
assert.equal(draftOutline(fixed,text,from,'repair'),undefined);
const subset={...old,pageBook:{...old.pageBook,items:old.pageBook.items.slice(1)}};
assert.equal(draftOutline(subset,text,from,'repair'),undefined);
const hidden={...old,pageBook:pageBookEdit(old,old,{kind:'hide',id:'old9'},at)};
assert.equal(draftOutline(hidden,text,from,'repair')?.entries[8].id,'old9');
assert.equal(pageBookEdit(hidden,hidden,draftOutline(hidden,text,from,'repair')!,at).items[8].hidden,true);
assert.deepEqual(slideDiagram({title:'物资',body:'结论：展示木料、颜料、工具。\n素材：手册 P2、P8、P15。'})?.data.map(p=>p.name),['木料','颜料','工具']);
assert.equal(slideDiagram({title:'工序',body:'画面：收集 → 设计 → 生产'})?.data.length,3);
assert.equal(slideDiagram({title:'对比',body:'- 现场：需预约\n- 线上：需注册'})?.type,'对比');
assert.equal(slideDiagram({title:'课程分层',body:'- 基础\n- 进阶\n- 实践'})?.type,'分层');
assert.equal(slideDiagram({title:'成本',body:'- 预算\n- 金额待核实\n画面：柱状图'}),undefined);
console.log('PPT outlines: numbered ranges, source-safe bodies, guarded drafts, repair, artwork and reversible edits passed.');

// One deck across turns, commissioned results, file imports and manual filing.
const render=(names:string[],tag='第一稿')=>names.map((name,i)=>
  '## P'+(i+1)+' '+name+'\n结论：'+name+'的'+tag+'。\n- 说明：沿街步行\n画面：路线\n素材：手册').join('\n\n');
const start=['集合地点','街角工坊','老街市集','体验记录','散场'];
const updated=['集合地点','开场动作','老街市集','街角工坊'];
const compose=(n:KnowledgeNote,keys:string[],id:string)=>{
  const t=mock(render(keys,id),id,'请给出最新的 PPT 逐页大纲');
  n.studio!.turns.push(t);applySlideAnswer(n,structuredClone(n),t);
};
const reopen=(n:KnowledgeNote)=>parseKnowledge(JSON.stringify({schema:1,notes:[n],decisions:[]})).notes[0];
type Action=Parameters<typeof pageBookEdit>[2];
function edit(n:KnowledgeNote,action:Action){
  n.pageBook=pageBookEdit(n,n,action,at);
}
const demo=note(mock(render(start),'a'));
applySlideAnswer(demo,structuredClone(demo),demo.studio!.turns[0]);
const ids=notePages(demo).map(p=>p.id);
const repeated=structuredClone(demo);
demo.studio!.turns.push(mock('不需要更改。','chat','查一下社区活动的主题'));
compose(demo,updated,'b');
assert.deepEqual(notePages(demo).map(p=>p.title),updated);
assert.equal(notePages(demo)[2].id,ids[2]);
assert.equal(notePages(demo)[3].id,ids[1]);
assert.notEqual(notePages(demo)[1].id,ids[1]);
assert.match(notePages(demo)[0].body,/的b/);
assert.equal(demo.pageBook!.previousOutline?.items.length,5);
assert.equal(reopen(demo).pageBook!.items.length,4);
const beforeReplay=demo.pageBook;
applySlideAnswer(demo,structuredClone(demo),demo.studio!.turns.at(-1)!);
assert.equal(demo.pageBook,beforeReplay);
const undo=reopen(demo);
edit(undo,{kind:'undoOutline'});
assert.deepEqual(notePages(undo).map(p=>p.title),start);
assert.deepEqual(notePages(undo).map(p=>p.id),ids);
assert.ok(notePages(undo)[0].version>notePages(demo)[0].version);
assert.deepEqual(outlineOwner(undo.pageBook),{turnId:'a'});
assert.throws(()=>edit(undo,{kind:'undoOutline'}),/更新/);
const grow=[...updated,'志愿者','收尾'];
compose(demo,grow,'c');
assert.deepEqual(notePages(demo).map(p=>p.title),grow);
assert.equal(demo.pageBook!.previousOutline!.items.length,4);
const stalePlan=planOutline(demo,start.map(title=>({title,body:''})));
edit(demo,{kind:'edit',id:ids[0],value:{title:'我的集合地点',body:'我写的第一站'}});
assert.equal(demo.pageBook!.previousOutline,undefined);
assert.throws(()=>edit(demo,stalePlan),/更新/);
assert.throws(()=>edit(demo,{kind:'undoOutline'}),/更新/);
// Synthetic stored pin. SVG parsing and insertion run in the browser suite.
const art={id:'art',name:'街区',source:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="30" cy="30" r="20"/></svg>'};
demo.pageBook!.graphics=[art];
Object.assign(notePages(demo).find(p=>p.id===ids[1])!,{graphics:[art.id],diagram:art.id});
edit(demo,{kind:'hide',id:ids[2]});
edit(demo,{kind:'create',entries:[{id:'mine',title:'我插入的故事',body:'保留这段'}],after:ids[0]});
const beforeMove=notePages(demo).map(p=>p.id);
edit(demo,{kind:'move',id:ids[1],by:-3});
assert.equal(notePages(demo)[0].id,ids[1]);
assert.equal(demo.pageBook!.items[3].hidden,true);
assert.deepEqual(notePages(demo).slice(1,4).map(p=>p.id),beforeMove.slice(0,3));
const v=demo.pageBook!.version;
edit(demo,{kind:'move',id:ids[1],by:99});assert.equal(demo.pageBook!.version,v);
compose(demo,grow,'d');
const held=reopen(demo);
assert.equal(notePages(held).length,6);
assert.equal(notePages(held)[0].id,ids[1]);
assert.deepEqual(notePages(held)[0].graphics,[art.id]);
assert.equal(notePages(held)[0].diagram,art.id);
assert.equal(notePages(held)[1].title,'我的集合地点');
assert.equal(notePages(held)[1].body,'我写的第一站');
assert.equal(notePages(held)[2].id,'mine');
assert.equal(held.pageBook!.items.find(p=>p.id===ids[2])?.hidden,true);
assert.match(notePages(held).at(-1)!.body,/的d/);
compose(held,grow,'e');
assert.deepEqual(notePages(held).map(p=>p.id),notePages(demo).map(p=>p.id));
assert.equal(notePages(held).filter(p=>p.title.includes('集合地点')).length,1);
assert.match(notePages(held).at(-1)!.body,/的e/);
assert.equal(held.body,base.body);
assert.deepEqual(held.pageBook?.graphics,[art]);
const manual=note();
const names=(titles:string[])=>titles.map(title=>({title,body:''}));
edit(manual,planOutline(manual,names(start)));
const afterFirst=manual.pageBook;
edit(manual,planOutline(manual,names(start)));
assert.equal(manual.pageBook,afterFirst);
edit(manual,planOutline(manual,names(updated)));
assert.equal(notePages(manual).length,4);
assert.deepEqual(notePages(manual).map(p=>p.title),updated);
assert.equal(notePages(manual)[3].id,afterFirst!.items[1].id);
// A change in the import preview counts as handwriting as well, including
// clearing the proposed copy. A later draft still finds the original topic.
const preview=note();
edit(preview,planOutline(preview,start.map(title=>({title,body:'原文'}))));
const beforePreview=notePages(preview)[1].id;
edit(preview,planOutline(preview,start.map((title,i)=>i===1?
  {title:'我的讲师手稿',outlineTitle:title,body:''}:{title,body:'原文'})));
assert.equal(notePages(preview)[1].id,beforePreview);
assert.equal(notePages(preview)[1].body,'');
const checked=reopen(preview);
compose(checked,updated,'reviewed');
assert.equal(notePages(checked).length,4);
assert.equal(notePages(checked)[3].id,beforePreview);
assert.equal(notePages(checked)[3].title,'我的讲师手稿');
assert.equal(notePages(checked)[3].body,'');
assert.match(notePages(checked)[2].body,/reviewed/);
const file={projectId:'work',taskId:'organise',receiptId:'received'};
const fileRows=(names:string[],version:string)=>names.map((title,i)=>({title,body:'素材来自原稿',slide:{number:i+1,fileId:'workshop',version}}));
edit(manual,planOutline(manual,fileRows(start,'1'),file));
const linked=manual.pageBook;
edit(manual,planOutline(manual,fileRows(start,'1'),file));
assert.equal(manual.pageBook,linked);
assert.equal(newSlideTarget(manual,question),undefined);
edit(manual,planOutline(manual,fileRows(updated,'2'),file));
assert.equal(notePages(manual).length,4);
assert.equal(notePages(manual)[3].slide!.number,4);
assert.equal(notePages(manual)[3].slide!.version,'2');
assert.deepEqual(notePages(manual)[3].from,file);
// Retained pages must release their previous position. In particular, a
// deleted P03 must not compete with the new P03 and reset a manual move.
const ordered=note();
const workshop=['签到','集合','休息','讲解','体验','寄送'];
edit(ordered,planOutline(ordered,names(workshop)));
const removed=notePages(ordered)[2].id;
const last=notePages(ordered)[5].id;
edit(ordered,{kind:'move',id:last,by:-3});
edit(ordered,{kind:'hide',id:removed});
const reorganised=names(['入场','集合','体验','寄送','讲解']);
edit(ordered,planOutline(ordered,reorganised));
const once=reopen(ordered);
const readyBook=once.pageBook;
assert.deepEqual(notePages(once).map(p=>p.title),['入场','集合','寄送','讲解','体验']);
assert.equal(readyBook?.items.find(p=>p.id===removed)?.outlineNumber,undefined);
edit(once,planOutline(once,reorganised));
assert.equal(once.pageBook,readyBook);
assert.equal(notePages(once)[2].id,last);
edit(once,{kind:'restore',id:removed});
assert.ok(notePages(once).some(p=>p.title==='休息'));
assert.ok(newSlideTarget(once,question));
const repeatedNames=note();
const sameNames=names(['活动','集合','活动','活动']);
edit(repeatedNames,planOutline(repeatedNames,sameNames));
edit(repeatedNames,{kind:'move',id:notePages(repeatedNames)[2].id,by:-2});
const sameBook=repeatedNames.pageBook;
edit(repeatedNames,planOutline(repeatedNames,sameNames));
assert.equal(repeatedNames.pageBook,sameBook);
const oldStack=note();
edit(oldStack,{kind:'create',from,entries:[...start,...start].map((title,i)=>({id:'old-'+i,title,body:'旧版'}))});
edit(oldStack,planOutline(oldStack,names(start)));
assert.equal(notePages(oldStack).length,5);
edit(oldStack,planOutline(oldStack,names(start)));
assert.equal(notePages(oldStack).length,5);
edit(oldStack,{kind:'undoOutline'});
assert.equal(notePages(oldStack).length,10);
const group={snapshot:{project:{id:file.projectId},tasks:{[file.taskId]:{
  noteGoal:question,inputs:[{at,noteSource:{noteId:id,slideTarget:slideTarget(repeated)}}],
}}},rows:[{taskId:file.taskId,latest:{id:file.receiptId,taskId:file.taskId,projectId:file.projectId,at},
  material:{text:render(updated,'回执')},anchor:{noteId:id}}]} as unknown as NoteWorkGroup;
assert.equal(pendingSlideDraft(repeated,[group,group]),undefined);
const candidate=pendingSlideDraft(repeated,[group])!;
assert.equal(candidate.mode,'revise');
edit(repeated,draftOutline(repeated,candidate.text,candidate.from,candidate.mode)!);
assert.equal(pendingSlideDraft(reopen(repeated),[group]),undefined);
assert.deepEqual(notePages(repeated).map(p=>p.title),updated);
assert.deepEqual(outlineOwner(repeated.pageBook),file);
const blocked=structuredClone(repeated);
edit(blocked,{kind:'edit',id:ids[0],value:{title:'集合地点',body:'稍后手改的内容'}});
assert.equal(pendingSlideDraft(blocked,[group]),undefined);
console.log('One presentation survives reissue, reduced length, moved pages, edits, inserts, exclusions, file refresh, stale plans, receipts and undo.');

// A master-note reply about just one page must never collapse the deck.
const protectedDeck=reopen(demo);
const protectedBefore=protectedDeck.pageBook;
for(const goal of ['请帮我修改这份 PPT 的第 1 页','只改封面，给出这一页的 PPT 大纲','仅点评本次 PPT 大纲','请更新 PPT 大纲，不要覆盖旧版']){
  const t=mock(render(['开场页']),goal,goal);
  t.methodPlan=mock().methodPlan;
  protectedDeck.studio!.turns.push(t);
  applySlideAnswer(protectedDeck,structuredClone(protectedDeck),t);
  assert.equal(protectedDeck.pageBook,protectedBefore);
}
const keepAll=note(mock(render(start),'keep'));
applySlideAnswer(keepAll,structuredClone(keepAll),keepAll.studio!.turns[0]);
edit(keepAll,{kind:'edit',id:notePages(keepAll)[1].id,value:{title:'讲师介绍',body:'保留现场讲师手稿'}});
compose(keepAll,start.map(t=>'新版'+t),'rewrite');
assert.equal(notePages(keepAll).length,start.length);
assert.equal(notePages(keepAll)[1].body,'保留现场讲师手稿');
const one=mock(render(['开放日总览']),'one','请把这份 PPT 大纲合并成一页');
const oneNote=note(mock(render(start),'many'));
applySlideAnswer(oneNote,structuredClone(oneNote),oneNote.studio!.turns[0]);
oneNote.studio!.turns.push(one);
applySlideAnswer(oneNote,structuredClone(oneNote),one);
assert.equal(notePages(oneNote).length,1);
