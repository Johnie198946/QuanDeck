import assert from 'node:assert/strict';
import {setup} from './parallel-fixture';
import {sentTaskMemory,dispatchMemory} from '../src/data/projections/dispatchMemory';
import {projectDispatchRecords,renderProjectRelayMemory} from '../src/data/projectRelayMemory';

async function run(){
  const {api,base,driver,read,projectId,taskId}=await setup('参照项目的展览调研拟定大纲');
  try{
    const add=async(title:string)=>{
      const result=await api.createTaskWithAttachments(title,[],projectId,undefined,'manual');
      assert(result.ok&&result.taskId,result.message);
      return result.taskId;
    };
    const source=await add('展览调研'),other=await add('另一组的独立调研'),prior=await add('已结束的筹备');
    const cancelled=await add('不再沿用的方案');
    for(const id of [prior,cancelled]){
      const result=await api.endTask(projectId,id,undefined,(await read()).collaboration!.tasks[id].version,
        {manual:id===prior?'complete':'discard'});
      assert(result.ok,result.message);
    }
    const at='2030-03-02T01:00:00Z',later='2030-03-02T02:00:00Z';
    base.mutateRuntimeProject(projectId,s=>{
      s.projectPlanning={revision:1,tasks:{},subprojects:[{id:'west',name:'西区'},{id:'east',name:'东区'}]};
      s.tasks[taskId].subprojectId='west';
      s.tasks[other].subprojectId='east';
      s.tasks[other].personalRecords=[{id:'other',at,text:'其他组的报价',progressOrigin:{kind:'home'}}];
      s.tasks[source].personalRecords=[{id:'private',at,text:'个人草稿不可见'}];
      s.plans.push({id:'research-plan',taskId:source,title:'现场确认',date:'2030-03-02',start:'09:00',
        minutes:60,actual:[],kind:'fixed',progress:[
          {id:'old',at,text:'撤回的旧结论'},
          {id:'point',at:later,text:'新展区已确定为两层',correctsProgressId:'old'},
        ]});
      s.project.notebookMemory={quotes:[],discussions:[],conversations:[
        {noteId:'public',turnId:'p',at,request:'有哪些展馆？',suggestion:'建议先看沿江馆'},
        {noteId:'child',turnId:'s',at,request:'保留亲子展区',sub:'west'},
        {noteId:'sibling',turnId:'t',at,request:'隔壁展区的提案',sub:'east'},
        {noteId:'private',turnId:'q',at,request:'另一项任务的备忘',tasks:[source]},
      ]};
    });
    const before=await read();
    const packet=projectDispatchRecords(before,taskId);
    const expected=dispatchMemory(packet)!;
    const history=expected.groups.find(row=>row.label==='项目历史任务')!;
    assert.equal(history.count,2);
    assert.match(history.items.join(' '),/已结束的筹备 · 已手动完成/);
    assert.match(history.items.join(' '),/展览调研 · 有进展[\s\S]*新展区已确定为两层/);
    assert.match(JSON.stringify(expected),/当时的建议.*沿江馆/);
    const sent=await api.dispatchProjectTask(projectId,taskId,'codex',undefined,false,undefined,'single');
    assert.ok(sent.ok,sent.message);
    const snapshot=await read(),session=snapshot.sessions[sent.sessionId!];
    const receipt=sentTaskMemory(snapshot,taskId,undefined,session)!.original!;
    for(const text of [renderProjectRelayMemory(packet),driver.records[0].prompt!,JSON.stringify(receipt)]){
      assert.match(text,/新展区已确定为两层/);
      assert.match(text,/建议先看沿江馆/);
      assert.match(text,/保留亲子展区/);
      assert.doesNotMatch(text,/另一组的独立调研|撤回的旧结论|个人草稿不可见|其他组的报价|隔壁展区的提案|另一项任务的备忘|不再沿用的方案/);
    }
    assert.deepEqual(receipt.groups.find(row=>row.label==='项目历史任务'),history);
    assert.doesNotMatch(JSON.stringify(receipt),/不再沿用的方案/);
    assert.deepEqual(snapshot.collaboration!.tasks[taskId].dependencies,[]);
    // An earlier client only saved request titles, and never sent today's edits.
    const old=structuredClone(session);
    const oldReceipt=old.runtime!.projectInputPin!.memoryReceipt!;
    delete oldReceipt.version;
    oldReceipt.groups=oldReceipt.groups.filter(r=>r.label!=='项目历史任务');
    snapshot.plans.find(p=>p.id==='research-plan')!.progress![1].text='今天改为三层';
    const latest=dispatchMemory(projectDispatchRecords(snapshot,taskId))!;
    assert.match(JSON.stringify(latest),/今天改为三层/);
    for(const current of [old,session]){
      const saved=sentTaskMemory(snapshot,taskId,undefined,current)!.original!;
      assert.deepEqual(saved.groups.find(g=>g.label==='项目历史任务'),history);
      assert.doesNotMatch(JSON.stringify(saved),/今天改为三层/);
    }
    old.runtime!.context.prompt=old.runtime!.context.prompt.replaceAll('新展区已确定为两层','未经核对的副本');
    assert.deepEqual(sentTaskMemory(snapshot,taskId,undefined,old)!.original,oldReceipt);
    old.dispatchPhase='rejected';
    assert.equal(sentTaskMemory(snapshot,taskId,undefined,old),undefined);
  }finally{api.dispose()}
}
run().then(()=>console.log('Scoped task history, outgoing delivery and immutable dispatch receipts passed.'))
  .catch(e=>{console.error(e);process.exitCode=1;});
