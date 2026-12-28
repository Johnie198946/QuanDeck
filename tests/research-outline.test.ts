import assert from 'node:assert/strict';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {readResearchOutline,outlineReview,researchStep,checkResearchStep,checkResearchRequest,checkResearchAdoption,
  checkedComments,updateOutlineComments,matchesResearchDraft} from '../src/data/researchOutline';
import {parseWorkAnswer,scopeKey} from '../src/data/workNote';
import {productionStep,suggestBriefing} from '../src/data/workProduction';
import {makeOffer,requestWork,turnOffer} from '../src/data/workRequest';
import {studioMethodPlan} from '../src/data/requestMethods';
import type {StudioRequest,StudioTurn} from '../src/data/travelStudio';

const at='2026-12-01T02:00:00Z',q='整理成研究报告',owner={project:'garden'};
const dir={projects:[{id:scopeKey(owner),title:'庭院',scope:owner,group:'',materials:[]}],tasks:[]};
const note:KnowledgeNote={id:'n',title:'种子样本',revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[],
 body:'保留这句原话。',studio:{seed:q,kind:'note',turns:[],clips:[],favorites:[],work:{owner,refs:[],
   production:{version:1,baseRevision:1,scope:scopeKey(owner),brief:suggestBriefing(q,'study')}}}};
const submit=(phase:'outline'|'revise'|'write',base?:string)=>requestWork(note,dir,q,'study',undefined,undefined,
 undefined,undefined,{lens:'benchmark',research:{phase,base}});
const outline={title:'种子的生长',focus:'光照与发芽的关系',sections:[
 {title:'样本口径',point:'按批次整理',evidence:'采集日志',visual:'种子插画'},
 {title:'可比的结果',point:'对照生长条件',evidence:'温湿度记录',visual:'分组柱状图'}]};
const result=parseWorkAnswer({answer:'先讨论样本',outline},'fixture')!;
const body=parseWorkAnswer({title:outline.title,answer:'先统一口径',blocks:[
 {type:'p',text:'各组的光照条件不同。'},{type:'h',title:'一、样本口径'},{type:'p',text:'按批次核对记录'},
 {type:'h',title:'可比的结果'},{type:'p',text:'补测后再比较'}]},'fixture')!;
const inserted=(id:string,input:ReturnType<typeof submit>)=>{
 const t:StudioTurn={mode:'note',id,question:q,at,work:input.selection,channel:'research',memoryScope:scopeKey(owner),
   methodPlan:studioMethodPlan(note.studio,q,{mode:'note',action:'study',channel:'research',studyPhase:input.selection.research?.phase})};
 note.studio!.turns.push(t);
 return t;
};
const wire=(turn:StudioTurn,context:string)=>({requestId:turn.id,noteId:note.id,revision:1,mode:'note',question:q,
  context,work:{action:'study',studyPhase:turn.work!.research!.phase}} as StudioRequest);
const reply=(turn:StudioTurn,work:typeof result)=>{turn.result={mode:'note',requestId:turn.id,noteId:note.id,revision:1,at,
  sourceIds:['n@1'],raw:'',stats:[],shape:{answer:'复核材料',sources:[]},work} as StudioTurn['result']};

assert.equal(productionStep(note),'prepare');
assert.equal(readResearchOutline({...outline,sections:[outline.sections[0]]}),undefined);
assert.equal(readResearchOutline({...outline,sections:[outline.sections[0],outline.sections[0]]}),undefined);
assert.equal(readResearchOutline({...outline,focus:''}),undefined);
assert.equal(parseWorkAnswer({outline:{...outline,sections:[null,null]}},'fixture'),undefined);
assert.throws(()=>submit('write'),/提纲/);
const plan=submit('outline'),a=inserted('a',plan);
assert.equal(makeOffer(plan,body,a.id),undefined);
assert.equal(turnOffer(a,plan.paper),undefined);
checkResearchRequest(note,a,wire(a,plan.context));
assert.throws(()=>checkResearchRequest(note,a,{...wire(a,plan.context),work:{action:'study',studyPhase:'write'}}),/不符/);
assert.throws(()=>checkResearchRequest(note,a,wire(a,'')),/缺少/);
assert.throws(()=>checkResearchRequest(note,a,{...wire(a,plan.context),noteId:'n2'}),/不符/);
assert.throws(()=>checkResearchRequest(note,a,{...wire(a,plan.context),requestId:'b'}),/不符/);
assert.throws(()=>checkResearchRequest(note,{...a,methodPlan:{...a.methodPlan!,stage:'draft'}},wire(a,plan.context)),/不符/);
reply(a,result);
assert.equal(productionStep(note),'outline');
assert.equal(outlineReview(note)?.version,1);
assert.throws(()=>submit('revise','a'),/批注/);
assert.throws(()=>checkedComments([{section:3,text:'位置不对'}],2),/位置/);
assert.throws(()=>checkedComments([{section:1,text:'x'},{section:1,text:'y'}],2),/位置/);
assert.throws(()=>checkedComments([{section:1,text:'仅本机，请留在这里'}],2),/本机/);
assert.throws(()=>checkedComments([{section:1,text:'字'.repeat(501)}],2),/500/);
const comments=[{section:0,text:'避免外推'},{section:2,text:'比较同一批种子'}];
updateOutlineComments(note,'a',[],comments);
assert.throws(()=>updateOutlineComments(note,'a',[],[]),/更新/);
assert.deepEqual(outlineReview(JSON.parse(JSON.stringify(note)))?.comments,comments);
assert.equal(note.body,'保留这句原话。');
assert.throws(()=>submit('write','a'),/按批注/);
const revise=submit('revise','a');
assert.match(revise.context,/避免外推.*比较同一批种子/);
const failed=inserted('interrupted',revise);failed.error='中断';
assert.equal(outlineReview(note)?.id,'a');
assert.deepEqual(submit('revise','a').selection.research,revise.selection.research);
const b=inserted('b',revise);
checkResearchRequest(note,b,wire(b,revise.context));
reply(b,parseWorkAnswer({outline:{...outline,focus:'同一批种子的光照与发芽'}},'fixture')!);
assert.equal(outlineReview(note)?.version,2);
assert.deepEqual(outlineReview(note)?.comments,[]);
assert.throws(()=>submit('write','a'),/最新提纲/);
const valid=submit('write','b'),c=inserted('c',valid);
assert.match(valid.context,/作者已确认的研究提纲.*同一批种子的光照与发芽/);
const matches=checkResearchRequest(note,c,wire(c,valid.context))!;
assert.ok(matches(body));
assert.ok(!matchesResearchDraft(outline,{...body,blocks:[...body.blocks].reverse()}));
assert.ok(!matches({...body,blocks:body.blocks.slice(0,-2)}));
assert.ok(!matches({...body,blocks:body.blocks.slice(0,-1)}));
assert.ok(!matches({...body,blocks:body.blocks.filter((_,i)=>i!==2)}));
assert.ok(!matches({...body,blocks:body.blocks.filter(x=>x.type==='h')}));
assert.throws(()=>checkResearchRequest(note,c,wire(c,plan.context)),/缺少/);
assert.throws(()=>checkResearchStep(note,{...valid.selection,lens:'insight'}),/分析方法/);
for(const mutate of [
 (n:KnowledgeNote)=>n.revision++,
 (n:KnowledgeNote)=>n.studio!.work!.refs.push({key:'a',title:q,label:'示例',text:'确认直接生成',project:'garden',stamp:'1'}),
 (n:KnowledgeNote)=>n.studio!.work!.production!.version++,
 (n:KnowledgeNote)=>n.studio!.work!.owner={project:'different'},
 (n:KnowledgeNote)=>n.studio!.turns[2].result!.work!.outline!.focus='替换了原问题',
 (n:KnowledgeNote)=>updateOutlineComments(n,'b',[],comments),
]){
 const copy=structuredClone(note);mutate(copy);
 assert.throws(()=>checkResearchStep(copy,valid.selection),/提纲|批注/);
}
reply(c,body);
assert.throws(()=>checkResearchRequest(note,c,wire(c,valid.context)),/不符/);
const proposal=makeOffer(valid,body,c.id)!;
c.work!.offer=proposal;
note.studio!.work!.pending=c.id;
assert.equal(productionStep(note),'review');
assert.throws(()=>updateOutlineComments(note,'b',[],comments),/更新/);
checkResearchAdoption(note,c);
assert.throws(()=>checkResearchAdoption(note,a),/提纲/);
assert.throws(()=>checkResearchAdoption(note,undefined),/记录/);
assert.throws(()=>researchStep(note,{phase:'write',base:b.id}),/提纲/);
note.studio!.work!.edition=proposal.edition;
delete note.studio!.work!.pending;
assert.equal(outlineReview(note),undefined);
assert.equal(productionStep(note),'edit');
assert.equal(note.body,'保留这句原话。');
console.log('Research outline · approval, revision, stale receipts, comments, scope and chapter order passed');
