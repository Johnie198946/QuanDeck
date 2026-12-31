import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import {parallelView,parallelScope,type ParallelCommand} from '../src/data/parallelTask';
import type {RuntimeDriver,RuntimeRunInput,RuntimeEvent,RuntimeRunRecord,RuntimeAction} from '../src/data/runtimeContracts';

const data=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>data.set(k,v),removeItem:(k:string)=>data.delete(k),
}});

class Peer implements RuntimeDriver {
  relayTasks=true;
  turns:{runId:string;prompt:string;sourceSessionId:string}[]=[];
  inspectParallelOutputs?:RuntimeDriver['inspectParallelOutputs'];
  dispatchProfiles?:RuntimeDriver['dispatchProfiles'];
  rejectQuota=new Set<string>();
  records:RuntimeRunRecord[]=[];
  clock=Date.now()+10000;
  listener=(_e:RuntimeEvent)=>{};
  reject=new Set<string>();
  block=new Set<string>();
  started=0;
  concurrent=0;
  stopOk=true;
  subscribe(fn:(e:RuntimeEvent)=>void){this.listener=fn;return ()=>{};}
  listRuns=()=>this.records;
  scan=async()=>[];
  readRelayBrief=()=>({text:['任务卡公开说明'],files:[]});
  async run(input:RuntimeRunInput) {
    const suffix=String(this.records.length+1);
    const row:RuntimeRunRecord={...input,runId:'run-'+suffix,sessionId:'source-'+suffix,acceptance:'acknowledged',
      acceptedAt:new Date(this.clock++).toISOString(),events:[],status:'queued'};
    this.records.push(row);
    this.concurrent=Math.max(this.concurrent,++this.started);
    await new Promise(resolve=>setTimeout(resolve,5));
    this.started--;
    if(this.rejectQuota.has(input.agentId)){
      Object.assign(row,{acceptance:'rejected',status:'failed',stoppedConfirmed:true,acceptedAt:'',sessionId:''});
      row.events!.push({id:row.runId+'-rejected',runId:row.runId,sessionId:'',sequence:1,at:new Date().toISOString(),...quota,stoppedConfirmed:true});
      throw Error('连接未受理');
    }
    if(this.reject.has(input.agentId)){
      Object.assign(row,{acceptance:'rejected',status:'failed',stoppedConfirmed:true,acceptedAt:'',sessionId:''});
      throw Error('未能启动测试程序');
    }
    if(this.block.has(input.agentId)){
      Object.assign(row,{acceptance:'unknown',acceptedAt:'',status:'failed',stoppedConfirmed:true});
      throw Error('等待受理超时');
    }
    this.emit(row.runId,{status:'running'});
    return row;
  }
  emit(runId:string,patch:Partial<RuntimeEvent>){
    const run=this.records.find(row=>row.runId===runId)!;
    const sequence=run.events!.length+1;
    const event:RuntimeEvent={id:runId+'-'+sequence,sequence,runId,sessionId:run.sessionId,masterTurn:run.activeMasterTurn??run.masterTurn,at:new Date(this.clock++).toISOString(),...patch};
    run.events!.push(event);
    if(event.status)run.status=event.status;
    if(event.stoppedConfirmed!==undefined)run.stoppedConfirmed=event.stoppedConfirmed;
    this.listener(event);
  }
  reply(index:number,text:string) {
    const {runId}=this.records[index];
    this.emit(runId,{status:'waiting_reply',turnCompleted:true,reply:{id:'reply-'+runId+'-'+this.clock,text}});
  }
  async control(runId:string,action:RuntimeAction,payload?:Record<string,unknown>){
    if(action==='reply' && payload?.origin==='master-turn'){
      const run=this.records.find(r=>r.runId===runId)!;
      assert.equal(run.sessionId,payload.sourceSessionId);
      assert.equal(run.parallelGroupId,payload.groupId);
      assert.equal(run.workItemId,undefined);
      assert.equal(payload.previousTurn,run.activeMasterTurn??run.masterTurn);
      run.activeMasterTurn=String(payload.turn);
      run.masterDelivery=!!payload.delivery;
      this.turns.push({runId,prompt:String(payload.prompt),sourceSessionId:run.sessionId});
      this.emit(runId,{message:{id:'system-'+this.clock,role:'system',text:'主会话继续'},status:'running'});
    }
    if(action==='stop'){
      const run=this.records.find(r=>r.runId===runId)!;
      if(payload?.confirmReplyId){
        assert.equal(payload.sourceSessionId,run.sessionId);
        assert.equal(payload.confirmReplyId,run.events!.slice().reverse().find(e=>e.reply)?.reply?.id);
      }
      this.emit(runId,{status:'paused',stoppedConfirmed:this.stopOk,
        ...(payload?.confirmReplyId && this.stopOk ? {reviewWaitInterrupted:true}:{})});
    }
    if(action==='archive')this.emit(runId,{status:'done',stoppedConfirmed:this.stopOk});
    if(action==='cancel')this.emit(runId,{status:'cancelled',stoppedConfirmed:this.stopOk});
    return {stoppedConfirmed:this.stopOk};
  }
}
export const plan={coordinatorId:'codex',assignments:[
  {agentId:'codex',instruction:'核算独立预算'}, {agentId:'antigravity',instruction:'核实现场容量'},
]};
export function clearFixtureStorage(){data.clear();}
export async function setup(title='准备会议选址建议'){
  clearFixtureStorage();
  const base=new LocalWorkdeckDataSource(), driver=new Peer(), api=createRuntimeDataSource(base,driver);
  await api.createProject({name:'另一个项目的私有目标'});
  const projectId=(await api.createProject({name:'春季会议方案'})).projectId!;
  for (const tool of ['codex','antigravity'] as const) {
    assert((await api.registerAgent({id:tool,name:tool,short:tool,color:'#123456'})).ok);
    assert((await api.bindRuntimeConnection(tool,{tool,connectionId:'test-'+tool,projectPath:'/test'})).ok);
  }
  const taskId=(await api.createTaskWithAttachments(title,[],projectId)).taskId!;
  await api.addTaskInput(projectId,taskId,'预算不超过四千元','input');
  const read=async()=>(await base.getProjectSnapshot(projectId))!;
  const initial=await read();
  const start:ParallelCommand={kind:'start',plan,expectedScope:parallelScope(initial,initial.tasks[taskId])};
  const send=(cmd:ParallelCommand)=>api.runParallelTask(projectId,taskId,cmd);
  const view=async()=>{await api.flushRuntime();const s=await read();return parallelView(s,s.tasks[taskId])!;};
  const merge=async(allowPartial=false)=>{
    const v=await view();
    return send({kind:'merge',expectedSources:v.stamp,groupId:v.group.id,coordinatorId:'codex',allowPartial});
  };
  const master=async()=>(await read()).tasks[taskId].routing?.master!;
  const decide=async(data:object)=>{
    const m=await master();
    const id=(await read()).sessions[m.sessionId].runtime!.runId;
    driver.reply(driver.records.findIndex(r=>r.runId===id),JSON.stringify({turn:m.turn,...data}));
    await api.flushRuntime();
  };
  const assign=async(assignments=plan.assignments,quote=title.slice(0,50))=>{
    const task=(await read()).tasks[taskId];
    return decide({objective:title,actions:'各自查证，统一核对',method:'比较原始凭证',overlap:'核对同名报价表',criteria:['费用不超四千元'],
      assignments:assignments.map(a=>({agent:'A'+(task.routing!.pool.findIndex(p=>p.id===a.agentId)+1),instruction:a.instruction,
        boundary:'只查本项，不代订，不写入其他目录',quote}))});
  };
  const phase=async(name:string)=>{
    await until(async()=>{
      const m=await master();
      if(m?.issue)throw Error(m.issue);
      return m?.phase===name && !m.sending && (name!=='nodes' ||
        (await view()).rows.every(r=>r.session?.dispatchPhase!=='submitting'));
    },name);
  };
  const evaluate=async(assessments:object[])=>{
    await phase('reviewing');
    await decide({overall:'交叉项按原始凭据对照后去重',assessments});
  };
  return {driver,api,base,projectId,taskId,read,view,send,start,merge,master,decide,assign,phase,evaluate};
}
export async function until(check:()=>Promise<boolean>,name:string) {
  const end=Date.now()+5000;
  while (Date.now()<end) {
    if (await check()) return;
    await new Promise(resolve=>setTimeout(resolve,30));
  }
  assert.fail('timeout: '+name);
}

export const quota:Partial<RuntimeEvent>={status:'failed',error:'可用额度不足',incident:{
  id:'quota-1',code:'quota',kind:'failure',status:'open',title:'可用额度不足',message:'可用额度不足',detectedAt:new Date().toISOString(),
}};

export const full=(source:number)=>({source,verdict:'full',reason:'证据与要求一致',keep:[],correction:''});
export const partial=(source:number,keep:string[],correction:string)=>({source,verdict:'partial',reason:'只采用已核实部分',keep,correction});
export const reject=(source:number,correction:string)=>({source,verdict:'reject',reason:'依据不足',keep:[],correction});
