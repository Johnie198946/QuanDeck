import assert from 'node:assert/strict';
import {conversationExcerpt,conversationInputs,constraintReview,mergeConversations,priorRequirements} from '../src/data/projections/conversationMemory';
import {requirementText} from '../src/data/projections/taskRequirements';
import {studioChatHandoff} from '../src/data/chat/handoff';
import {newStudio,studioContext,type StudioTurn} from '../src/data/travelStudio';
import {blankNote} from '../src/data/knowledgeNotes';
import {scopeKey} from '../src/data/workNote';
import {requestWork} from '../src/data/workRequest';

const owner={project:'synthetic'},memoryScope=scopeKey(owner);
const answer='建议待核对。'.repeat(450);
function row(question:string,id='turn'):StudioTurn{
  return {question,id,at:'2032-01-01',mode:'note',memoryScope,memoryInput:true,
    result:{shape:{answer,sources:[],places:[],profiles:[],days:[]}} as StudioTurn['result']};
}
const current={...row('继续','now'),agentConnectionId:'next',result:undefined};
const longClause='仅限境内版，不得把名单提交到公开渠道';
const subjects=[
  '甲组必须提交样稿。乙组不得提交样稿。甲组截止改为周四，乙组不变。',
  '不是不允许试用。禁止自动续费，除非两位主管分别确认。',
  '只有验收通过才允许公开。原先预算十万作废，改为八万，甲组仍有独立额度。',
  'If the review fails, do not deliver. The EU team must wait for approval.',
  '正文'.repeat(360)+longClause+'，'+'附录'.repeat(480),
  '甲组周二改到周四。若未下雨，乙组仍在周三出发。',
  '只有成本 < 12 且样本 > 80 才能交付。否则改到周五。',
  '除非双方签字，不得替换甲组的原件。乙组只替换复印件。',
];
for(const subject of subjects){
  const question='一段背景文字。'.repeat(200)+subject+'补充说明。'.repeat(210);
  const required=subject.includes(longClause)?longClause:subject;
  assert.equal(requirementText(question),question);
  const first=row(question);
  const studio={...newStudio('材料',false),work:{owner,refs:[]},turns:[first,current]};
  const note={...blankNote(),title:'原文',body:'材料',studio};
  const project=conversationInputs(studio)[0].request;
  assert.ok(project.length<=360&&project.includes('…'));
  const single=studioChatHandoff(studio,current)!;
  const regular=studioContext(note,'note',undefined,'继续');
  const work=requestWork(note,{projects:[{id:memoryScope,scope:owner,title:'调研',group:'',materials:[]}],tasks:[]},'继续').context;
  studio.turns.splice(1,0,...Array.from({length:5},(_,i)=>row('问题'+i,String(i))));
  const six=studioChatHandoff(studio,current)!;
  studio.turns.splice(1,0,row('问候','greeting'));
  const earlier=studioChatHandoff(studio,current)!;
  assert.ok(six.length<6700&&earlier.length<6700);
  for(const [scope,text] of Object.entries({project,single,six,earlier,regular,work}))
    assert.ok(text.includes(required),scope+' missed: '+required);
  assert.equal(note.studio.turns[0].question,question);
}
// Earlier input is still usable after the reply window has moved. Keywords
// rank the limited space, never decide which explicit facts exist.
const facts=priorRequirements([
  {id:'private',question:'仅限本机参考 PRIVATE'},
  {id:'first',question:'二十位学员分两班'},
  {id:'reader',question:'读者是筹备组'},
  {id:'repeat',question:'二十位学员分两班',unanswered:true},
  {id:'update',question:'第二班改为八人'},
  {id:'mixed',question:'背景说明\n仅限本机参考 PRIVATE'},
]);
assert.match(facts,/读者是筹备组.*\n.*repeat.*二十位学员分两班.*unanswered.*\n.*第二班改为八人/);
assert.doesNotMatch(facts,/PRIVATE|"first"/);
const tight=priorRequirements([{id:'opening',question:'北组做草图，南组做校对'},
  ...Array.from({length:30},(_,i)=>({id:'q'+i,question:'比较方案'+i})),
  {id:'change',question:'北组改为校对'},{id:'pending',question:'南组呢',unanswered:true}],185);
assert.match(tight,/未列出.*回查/);
assert.match(tight,/北组做草图.*\n(?:.*\n)*.*北组改为校对.*\n.*南组呢.*unanswered/);
assert.ok(tight.slice(tight.indexOf('\n')).length<=185);
const grouped=['甲组必须提交报告。乙组不得提交报告。','甲组不得提交报告。乙组不得提交报告。'];
const review=constraintReview(grouped.map(request=>({request})));
assert.ok(grouped.every(text=>review(text)));
assert.ok(!review('乙组不得提交报告。'));
assert.ok(!review('乙组必须提交样稿。'));
assert.ok(review('并非不允许延期。'));
const scoped=constraintReview([{sub:'one',request:'甲组必须提交报告'},{sub:'two',request:'甲组不得提交报告'}]);
assert.ok(!scoped('甲组必须提交报告','one'));
assert.ok(!scoped('甲组不得提交报告','two'));
assert.ok(!constraintReview([{request:'若未验收，甲组禁止发布。'},{request:'通过验收后，甲组必须发布。'}])('若未验收，甲组禁止发布。'));
const original='甲组必须提交报告。'.repeat(80);
assert.equal(conversationExcerpt('<b>预算</b> < 1200 且样本 > 80。',120),'预算 < 1200 且样本 > 80。');
const interrupted={...row('甲组必须等到核验完成','failed'),result:undefined,error:'不要带走错误详情'};
const stopped={...row('乙组必须撤回','stopped'),result:undefined,stopped:true};
const earlierStudio={...newStudio('材料',false),work:{owner,refs:[]},
  turns:[interrupted,stopped,...Array.from({length:6},(_,i)=>row('补充'+i,'follow'+i)),current]};
const interruptedHandoff=studioChatHandoff(earlierStudio,current)!;
assert.match(interruptedHandoff,/甲组必须等到核验完成.*unanswered/);
assert.doesNotMatch(interruptedHandoff,/错误详情|乙组必须撤回/);
const merged=mergeConversations([0,1].map(i=>({request:conversationExcerpt(original,360),turnId:String(i),noteId:'a',at:'2032'})));
assert.equal(merged.length,2);
for(const limit of [100,160,180,200,350,360,800,4000]){
  const excerpt=conversationExcerpt('必须核实。'.repeat(1500),limit);
  assert.ok(excerpt.length<=limit&&excerpt.includes('…'));
}
const privateText=priorRequirements([{id:'local',question:'仅限本机核实，预算 PRIVATE_LOCAL'},
  {id:'secret',question:'必须保护密码：PRIVATE_KEY'},{id:'ok',question:'周四不得发布。'}]);
assert.doesNotMatch(privateText,/PRIVATE/);assert.match(privateText,/周四不得发布/);
console.log('Constraint excerpts passed · '+subjects.length+' long-form cases, personal and work notes, recent and earlier handoffs, independent subjects and conditions');
