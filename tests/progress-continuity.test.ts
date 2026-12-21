import assert from 'node:assert/strict';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {mentionedDay} from '../src/data/noteTodoDue';
import {continuationSignal} from '../src/data/progressSemantics';
import {progressSuggestions,relatedProgress} from '../src/data/projections/progressSuggestions';
import {homeAction} from '../src/data/studioCapture';
import {studioRoute} from '../src/data/studioIntents';

const clock={now:Date.parse('2032-09-13T04:00Z'),zone:'Asia/Shanghai'};
const day=86400000,at=new Date(clock.now-3600000).toISOString();
const title='青穗工坊来馆搭建',dueAt='2032-09-15T02:00:00.000Z';
const pending='已请工坊准备材料，等馆长有空再汇报';
const forecast='馆长想在周二看展，周三布置，预计周四才能给馆长看';
const update='馆长周四下午有空了，可以给他看了';
function item(id:string,texts:string[],when=at,name=title):KnowledgeNote{
  return {id,title:'布展',body:name,createdAt:when,updatedAt:when,revision:1,attachments:[],expansions:[],history:[],
    todos:[{id:'event',text:name,lineIndex:0,createdAt:when,dueAt,progress:texts.map((text,i)=>({
      id:id+i,at:when,text,
    }))}]};
}
function match(text:string,...notes:KnowledgeNote[]){
  const {choices}=progressSuggestions(notes,[],clock);
  return relatedProgress(choices,text,undefined,clock);
}
const one=item('one',[pending]),two=item('two',[pending,forecast]);
const input=['馆长周四下午有时间了，可以安排给他看了',update,'他周四有空了，能演示了'];
for(const text of input){
  for(let i=1;i<=text.length;i++){
    const value=text.slice(0,i);
    const action=homeAction(value,studioRoute(value),()=>assert.fail('reading records while typing '+value));
    if(i===text.length)assert.equal(action,'progress',text);
  }
  for(const note of [one,two]){
    const [choice,...others]=match(text,note);
    assert.equal(choice?.agenda?.title,title,text);
    assert.equal(choice.agenda.at,Date.parse(dueAt));
    assert.equal(others.length,0);
    assert.ok(choice.reason);
  }
}
assert.equal(match(update,one)[0].reason,'之前在等时间');
assert.equal(match(update,two)[0].last,forecast);
assert.equal(match(update,two)[0].evidenceText,'预计周四才能给馆长看');
assert.equal(match(update,one)[0].evidenceText,'等馆长有空再汇报');
const next=item('next',['布展准备工作已经完成']);
next.todos![0].progress![0].nextStep='等馆长确定时间再汇报';
assert.equal(match(update,next)[0].evidenceText,'等馆长确定时间再汇报');
const titleOnly=item('title',[],at,pending);
assert.deepEqual(match(update,titleOnly),[]);
assert.deepEqual(relatedProgress(progressSuggestions([next],[],clock).choices,update,{project:'elsewhere'},clock),[]);
assert.equal(match('他抽出了时间，能演示了',two).length,1);
assert.equal(match('对方点头了',item('a',['已提交材料，等甲方批复'])).length,1);
assert.equal(match('他们回消息了',item('b',['还在等供应商回信'])).length,1);
assert.equal(match('他们回消息了',item('b',['还在等供应商回信'],new Date(clock.now-2*day).toISOString())).length,0);
assert.equal(match('馆长周四同意了',two).length,0);
// These pairs describe a change in meaning with no shared characters.
for(const [before,after] of [
  ['等领导敲定档期再汇报','他有空了，可以演示了'],
  ['尚待甲方批复','他们松口啦'],
  ['等经理答复','对方有回音了'],
  ['等厂商到场再开会','他们终于抵达了'],
]){
  assert.ok(!Array.from(before).some(letter=>after.includes(letter)),before);
  const current=item('pending',[before]);
  assert.equal(homeAction(after,studioRoute(after),()=>assert.fail('queried while typing')),'progress',after);
  assert.equal(match(after,current).length,1,after);
}
const role=item('review',['上级已知情，预计周四汇报']);
assert.equal(match('领导礼拜四能抽身了，可以给他看了',role).length,1);
assert.equal(match('领导周四档期腾出来了，能让他过目了',role).length,1);
assert.equal(match('他礼拜四可以抽身了，能做个演示了',role).length,1);
assert.equal(match('领导星期四能抽身了，能面谈了',role).length,0);
assert.equal(match(update,item('conflict',['馆长要周四过目，客户预计周四来开会'])).length,0);
for(const text of ['馆长希望周三来布置，预计周四结束','馆长想看展，预计周四撤场','馆长预计周四到货']){
  assert.deepEqual(match(update,item('unrelated',[text])),[],text);
}
for(const text of ['领导不同意了','如果经理批准了','假如他有时间了','她还没回复','客户说他没空了','领导不方便了','其他人到了现场了']){
  assert.equal(continuationSignal(text),undefined,text);
}
assert.equal(match(update,item('older',[forecast,'这次取消了'])).length,0);
assert.equal(match(update,item('unresolved',['准备工作已经完成，等馆长确定时间再汇报'])).length,1);
assert.equal(match(update,item('neutral',['已有答复。等馆长确定时间再汇报。'])).length,1);
const delayed=item('earlier',[forecast],new Date(clock.now-3*3600000).toISOString());
const distractors=Array.from({length:100},(_,i)=>item('unrelated'+i,['客户还在等审批']));
assert.deepEqual(match(update,...distractors,delayed).map(v=>v.key),['note:earlier:event']);
assert.deepEqual(match(update,one,two).map(v=>v.key),['note:two:event','note:one:event']);
assert.deepEqual(match('青穗工坊的馆长有空了',one,item('other',[pending],at,'隔壁美术馆')).map(v=>v.key),['note:one:event']);
assert.deepEqual(match('远山书店的馆长有空了',one),[]);

// An occurrence date and an earlier request are not the latest estimate.
for(const day of ['周二','周三','周五','下周四','上周四']){
  assert.deepEqual(match(update.replace('周四',day),two),[],day);
}
assert.equal(mentionedDay('明天','2032-09-15'),'2032-09-16');
assert.equal(mentionedDay('星期四','2032-09-13'),'2032-09-16');
assert.equal(mentionedDay('有时间了','2032-09-13'),undefined);
assert.equal(match(update,item('weekend',['预计下周四演示给馆长看'],'2032-09-12T15:59:00Z')).length,1);
assert.equal(match(update,item('monday',['预计下周四演示给馆长看'],'2032-09-12T16:01:00Z')).length,0);
for(const n of [
  item('a',[]),item('b',['馆长周四要开会']),item('c',['客户周四想看展，预计周四给客户看']),
  item('d',['等馆长有空开会']),item('e',[pending,'汇报结束了']),item('f',[pending,update]),
  item('g',[forecast],new Date(clock.now-8*day).toISOString()),item('h',[pending],new Date(clock.now+day).toISOString()),
  {...one,archivedAt:at},{...one,todos:[{...one.todos![0],completedAt:at}]},
])assert.deepEqual(match(update,n),[],n.id);
for(const text of ['馆长周四有空吗','馆长周四有时间了，能否安排演示','馆长有空了，帮我拟一封邀请函',
  '如果馆长有空了，给我建议','馆长有空了，安排一个会议','馆长有空了，帮我规划京都旅行',
  '馆长有空了，提醒我了吗','想安排一次展馆旅行','请问周四下午有时间吗']){
  assert.equal(homeAction(text,studioRoute(text)),'ask',text);
}
assert.equal(homeAction('写日程：'+update,studioRoute(update)),'schedule');
assert.equal(homeAction('记下：'+update,studioRoute(update)),'record');
assert.equal(homeAction(update,{mode:'note',channel:'travel'}),'ask');
console.log('Follow-up resolution, role, writing date, ambiguity, expiry, intent precedence and input cost passed');
