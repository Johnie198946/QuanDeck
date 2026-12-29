import assert from 'node:assert/strict';
import {setup} from './parallel-fixture';
import {automaticAcceptanceCriterion} from '../src/data/taskBriefFields';
import {readTaskRelayBrief} from '../src/data/workbenchTaskBrief';
import {emptyKnowledge} from '../src/data/knowledgeNotes';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import type {ChatNote} from '../src/data/projectChatRecords';
import {projectDispatchRecords,projectDiscussionRecords} from '../src/data/projectRelayMemory';
import {projectSpaceTaskActivity} from '../src/data/projections/projectSpaceTaskActivity';
import {buildProjectBranches} from '../src/data/projections/projectBranches';
import {taskExecutionStream} from '../src/data/projections/taskExecutionStream';
import type {RuntimeDriver} from '../src/data/runtimeContracts';

async function relay(){
  const request='为开放日写一段一分钟的开场白';
  const {api,base,projectId,taskId,read,driver}=await setup(request);
  try {
    const receipts:Record<string,unknown>[]=[];
    const transport:RuntimeDriver=driver,control=transport.control.bind(driver);
    transport.control=async(id,action,payload)=>{
      if(payload)receipts.push(payload);
      return control(id,action,payload);
    };
    const sample=await read();
    const explicit='正文后附编号来源';
    sample.tasks[taskId].brief={background:'',plan:'',deliverable:'',criteria:[automaticAcceptanceCriterion,explicit]};
    const brief=readTaskRelayBrief(sample,emptyKnowledge(),taskId);
    assert.deepEqual(brief.fields?.criteria,[explicit]);
    assert(brief.text.includes(explicit));
    assert(!brief.text.includes(automaticAcceptanceCriterion));
    assert.equal(sample.tasks[taskId].brief?.criteria.length,2,'never change the saved review contract');
    const first=await api.dispatchProjectTask(projectId,taskId,'codex',undefined,false,undefined,'single');
    assert(first.ok,first.message);
    assert.equal(first.dispatchReceipt,'accepted');
    assert.match(driver.records[0].prompt,/默认只给最终正文/);
    assert(!driver.records[0].prompt!.includes(automaticAcceptanceCriterion));
    driver.reply(0,'欢迎参加本届开放日。');
    driver.emit('run-1',{status:'running',step:{label:'正在运行任务工具'}});
    await api.flushRuntime();
    // The new Agent must read the current ledger, not replay the old packet.
    const at=new Date().toISOString();
    const chat:ChatNote={id:analysisNoteId(projectId),title:'公开接待方案',body:'',createdAt:at,updatedAt:at,
      revision:1,attachments:[],expansions:[],history:[],projectAnalysisChat:[
        {id:'one',attempt:'one',at,scope:{taskId},status:'answered',question:'接待重点',reply:{source:'desktop',sourceConnectionId:'first',text:'亲子体验'}},
        {id:'two',attempt:'two',at,scope:{taskId:'other-task'},status:'answered',question:'别的会议',reply:{source:'desktop',sourceConnectionId:'second',text:'无关发言'}},
      ]};
    base.mutateRuntimeProject(projectId,s=>{
      s.projectPlanning={revision:1,tasks:{},subprojects:[{id:'welcome',name:'接待组'},{id:'other',name:'设备组'}]};
      s.tasks[taskId].subprojectId='welcome';
      s.project.description='让家庭了解自然科学';
      s.project.goalSource='human';
      s.project.goalRevision=2;
      s.project.notebookMemory={quotes:[],discussions:[],conversations:[
        {noteId:'project',turnId:'project',at,request:'保持口语化'},
        {noteId:'other',turnId:'other',sub:'other',at,request:'无关的设备报价'},
        {noteId:'another',turnId:'another',tasks:['other-task'],at,request:'别的任务的提词稿'},
        {noteId:'welcome',turnId:'welcome',sub:'welcome',at,request:'围绕星空和海洋'},
        {noteId:'source',turnId:'source',tasks:[taskId],at,request:'欢迎新加入的志愿者'},
      ],chat:projectDiscussionRecords(projectId,[chat],s).chat,todoUpdates:[{at,origin:'todo',noteId:'agenda',todoId:'appointment',taskId,id:'today',
        text:'场地已改到天文馆',association:{projectId,taskId,subprojectId:'welcome'}}]};
    });
    const packet=projectDispatchRecords(await read(),taskId);
    assert.deepEqual(packet.ledger.notebook.conversations?.map(row=>row.turnId),['source','welcome','project']);
    const busy=await read();
    busy.project.notebookMemory!.conversations!.unshift(...Array.from({length:48},(_,i)=>({
      noteId:'news-'+i,turnId:'daily-'+i,at,request:'为开放日写一段一分钟的开场白，必须核对预算，接待组要确认 '+i,
    })));
    const ranked=projectDispatchRecords(busy,taskId).ledger.notebook.conversations!;
    assert.equal(ranked.length,32);
    assert.deepEqual(ranked.slice(0,2).map(r=>r.turnId),['source','welcome']);
    assert(!ranked.some(r=>r.turnId==='other' || r.turnId==='another'));
    const next=await api.handoffSession(first.sessionId!,'antigravity');
    assert(next.ok,next.message);
    assert.equal(next.dispatchReceipt,'transferred');
    assert(!next.message?.includes('备用'));
    assert.equal(driver.records.length,2);
    const run=driver.records[1];
    assert.equal(run.connectionId,'test-antigravity');
    assert(!run.sourceSessionId);
    for(const fragment of [request,'欢迎参加本届开放日','让家庭了解自然科学','围绕星空和海洋','欢迎新加入的志愿者',
      '亲子体验','场地已改到天文馆','返回完整成稿','原授权不转移','不追问是否采用','默认只给最终正文'])
      assert(run.prompt?.includes(fragment),fragment);
    assert(!run.prompt!.includes(automaticAcceptanceCriterion));
    assert.doesNotMatch(run.prompt!,/正在运行任务工具|无关发言|无关的设备报价|另一个项目的私有目标|别的任务的提词稿|请先核对现有成果与工作目录/);
    driver.emit(run.runId,{status:'running',step:{label:'核对会场更新'}});
    await api.flushRuntime();
    const after=await read();
    const branch=buildProjectBranches(after).find(row=>row.taskId===taskId)!;
    const live=taskExecutionStream(branch);
    assert.equal(live.tool,'antigravity');
    assert.equal(live.agentId,'antigravity');
    assert.deepEqual(live.steps.map(s=>s.label),['核对会场更新']);
    const events=projectSpaceTaskActivity(after,taskId);
    assert.equal(events.find(e=>e.kind==='reply')?.tool,'codex');
    assert.equal(events.find(e=>e.kind==='progress')?.tool,'antigravity');
    assert(!after.tasks[taskId].completion);
    // Explicit follow-up requests win over the default form. Sent text is
    // still the user's own prompt and the ledger is rebuilt on this turn.
    const prompt='先别起草，只给我核对结果和字数';
    base.mutateRuntimeProject(projectId,s=>{
      s.project.notebookMemory!.conversations![3].request='场馆调整为科技中心';
    });
    const reply=await api.controlSession(next.sessionId!,'reply',{prompt});
    assert(reply.ok,reply.message);
    const sent=receipts.at(-1)!;
    assert.equal(sent.displayPrompt,prompt);
    assert(String(sent.prompt).startsWith(prompt));
    assert.match(String(sent.prompt),/场馆调整为科技中心/);
    assert.match(String(sent.prompt),/除非用户要求/);
    assert(!String(sent.prompt).includes('围绕星空和海洋'));
  } finally {api.dispose();}
}
relay().then(()=>console.log('Task handoff uses current scoped evidence and preserves the real author and requested output.'))
  .catch(error=>{console.error(error);process.exitCode=1;});
