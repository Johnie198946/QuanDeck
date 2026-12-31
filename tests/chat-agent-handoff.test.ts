import assert from 'node:assert/strict';
import {projectChatHandoff,sameDiscussion,studioChatChoice,studioChatHandoff} from '../src/data/chat/handoff';
import type {Studio,StudioTurn} from '../src/data/travelStudio';
import {scopeKey} from '../src/data/workNote';
import {tripOwner} from '../src/data/tripContinuity';
import type {ProjectChatTurn} from '../src/data/projectChatRecords';

const owner={project:'one',sub:'red'},memoryScope=scopeKey(owner);
let next=0;
function row(question:string,answer:string,extra:Partial<StudioTurn>={}):StudioTurn{
  const id='t'+(++next);
  return {id,mode:'note',at:new Date().toISOString(),memoryScope,question,
    result:{raw:'PRIVATE_RAW',shape:{answer},stats:[{provider:'codex'}]} as StudioTurn['result'],...extra};
}
const current=row('请继续','',{result:undefined,agentConnectionId:'b'});
const note:Studio={kind:'note',seed:'Q',clips:[],favorites:[],work:{owner,refs:[]},turns:[
  row('确认预算','不超过十万',{agentConnectionId:'a'}),
  row('仅在本机查看','PRIVATE_LOCAL'),row('附件','PRIVATE_MEDIA',{imageCount:1}),
  row('子项目','PRIVATE_OTHER',{memoryScope:scopeKey({...owner,sub:'blue'})}),
  row('原话','PRIVATE_DIRECT',{direct:true,memoryOmitted:true}),
  row('密码：abc-12345','PRIVATE_CREDENTIAL'),row('检查','密码：PRIVATE_CREDENTIAL'),
  row('出错的要求','PRIVATE_STOPPED',{stopped:true}),row('差评','PRIVATE_DOWN',{feedback:'down'}),
  row('撤回','PRIVATE_REMOVED',{dismissed:true}),
  row('查看工作台','PRIVATE_WORKSPACE',{workspace:{localOnly:true}}),
  row('补一节','开放日安排 /Users/example/PRIVATE_PATH https://example.org/page?sig=PRIVATE_QUERY'),
  current,row('未来','PRIVATE_FUTURE'),
]};
const first=studioChatHandoff(note,current)!;
assert.match(first,/确认预算.*不超过十万.*出错的要求.*unanswered.*补一节.*开放日安排/);
assert.doesNotMatch(first,/PRIVATE|请继续/);
assert.equal(studioChatChoice(note),'b');
assert.equal(studioChatHandoff(note,{...current}),undefined);
assert.equal(studioChatHandoff(note,{...current,direct:true}),undefined);
assert.equal(studioChatChoice({...note,work:{refs:[],owner:{project:'two'}}}),undefined);
current.result=row('','最新草案').result;
const back=row('总结','',{agentConnectionId:'a',result:undefined});
note.turns.splice(-1,1,back);
assert.match(studioChatHandoff(note,back)!,/最新草案/);
assert.equal(studioChatChoice(note),'a');
const reset=row('沿用上次条件','',{agentAutomatic:true,result:undefined});
note.turns.push(reset);
assert.equal(studioChatChoice(note),undefined);
assert.match(studioChatHandoff(note,reset)!,/最新草案/);
assert.doesNotMatch(studioChatHandoff(note,reset)!,/PRIVATE/);
assert.equal(studioChatHandoff(note,{...reset,direct:true}),undefined);
reset.dismissed=true;
assert.equal(studioChatChoice(note),'a');
reset.dismissed=false;
reset.memoryScope=scopeKey({...owner,sub:'blue'});
assert.equal(studioChatChoice(note),'a');
note.turns=[...Array.from({length:15},(_,i)=>row('提问'+i,'新答复')),back];
const limited=studioChatHandoff(note,back)!;
assert.equal(limited.match(/新答复/g)?.length,6);
assert.doesNotMatch(limited,/提问8/);
note.turns=[row('必须保留编号','PRIVATE_OLD_SUGGESTION',{memoryInput:true}),
  row('禁止引用 PRIVATE_OTHER_BRANCH','PRIVATE_OTHER',{memoryInput:true,memoryScope:scopeKey({...owner,sub:'blue'})}),
  row('必须忽略 PRIVATE_WITHDRAWN','PRIVATE',{memoryInput:true,dismissed:true}),
  ...Array.from({length:19},(_,i)=>row('提问'+i,'新答复')),back];
const handed=studioChatHandoff(note,back)!;
assert.match(handed,/必须保留编号/);
assert.doesNotMatch(handed,/PRIVATE/);
assert.equal(handed.match(/新答复/g)?.length,6);
note.turns=[...Array.from({length:8},()=>row('内容'.repeat(900),'正文'.repeat(900))),back];
assert(studioChatHandoff(note,back)!.length<6700);
const travel:Studio={...note,kind:'travel',membershipRevision:2,briefRevision:5};
const travelScope={tripOwner:tripOwner(travel),basedOnBrief:5,memoryScope:undefined};
const request=row('请继续','',{...travelScope,result:undefined,agentConnectionId:'b'});
travel.turns=[row('旧行程','PRIVATE_REVISION',{...travelScope,basedOnBrief:3}),
  row('旧项目','PRIVATE_PROJECT',{...travelScope,tripOwner:'other'}),row('出行','只考虑铁路',travelScope),request];
assert.match(studioChatHandoff(travel,request)!,/只考虑铁路/);
assert.doesNotMatch(studioChatHandoff(travel,request)!,/PRIVATE/);

function message(question:string,text:string,extra:Partial<ProjectChatTurn>={}):ProjectChatTurn{
  const id='p'+(++next);
  return {id,question,attempt:id,status:'answered',at:new Date().toISOString(),scope:{taskId:'task'},
    reply:{source:'desktop',sourceConnectionId:'a',text},...extra};
}
const end=message('请继续','',{status:'working',agentConnectionId:'b',reply:undefined});
const project=[message('议程','先进行实地演示'),message('项目外','PRIVATE_TASK',{scope:{taskId:'other'}}),
  message('分工','PRIVATE_PART',{scope:{taskId:'task',itemId:'part'}}),
  message('附件','PRIVATE_MATERIAL',{resourceKey:'other'}),message('撤回','PRIVATE_FEEDBACK',{feedback:'down'}),
  message('执行','PRIVATE_EXECUTION',{execution:true}),message('暂停','PRIVATE_PARTIAL',{status:'stopped'}),
  message('未完成','PRIVATE_PENDING',{status:'working'}),message('本机','',{reply:{source:'local',text:'PRIVATE_LOCAL'}}),end];
assert.equal(sameDiscussion(end,project[1]),false);
assert.match(projectChatHandoff(project,end)!,/先进行实地演示.*暂停.*unanswered/);
assert.doesNotMatch(projectChatHandoff(project,end)!,/PRIVATE|请继续/);
const history=[message('必须沿用蓝色封面','PRIVATE_OLD_SUGGESTION',{memoryInput:true}),
  message('预算 PRIVATE_OTHER_TASK','PRIVATE',{memoryInput:true,scope:{taskId:'other'}}),
  ...Array.from({length:12},(_,i)=>message('补充'+i,'建议')),end];
assert.match(projectChatHandoff(history,end)!,/必须沿用蓝色封面/);
assert.doesNotMatch(projectChatHandoff(history,end)!,/PRIVATE/);
delete end.agentConnectionId;
assert.equal(projectChatHandoff(project,end),undefined);
end.agentAutomatic=true;
assert.match(projectChatHandoff(project,end)!,/先进行实地演示/);
assert.doesNotMatch(projectChatHandoff(project,end)!,/PRIVATE/);
end.execution=true;
assert.equal(projectChatHandoff(project,end),undefined);
console.log('PASS explicit A → B → A, project and travel scopes, latest progress, direct, local and private exclusions, bounded history');
