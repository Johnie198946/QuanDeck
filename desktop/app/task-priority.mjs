import {randomUUID} from 'node:crypto';
import {isAnalysisReceipt} from './knowledge-graph-agent.mjs';

const levels=['P0','P1','P2','P3'];
const outputSchema={type:'object',additionalProperties:false,required:['priority','reason','question'],
  properties:{priority:{type:'string',enum:['',...levels]},reason:{type:'string'},question:{type:'string'}}};
const instructions='根据当前项目台帐和协作黑板中所有任务、任务要求以及用户补充，对指定目标定级。依次为 P0 重要且紧急、P1 紧急但不重要、P2 重要但不紧急、P3 两者皆低。紧急程度结合用户截止时间、项目复杂度、前置依赖与延误影响；阻塞整个项目推进的关键任务是 P0，仍可并行的工作通常较低。不要把没有日期直接视为不紧急。若某个未知事实会改变等级，priority 留空，question 只问一个能决定分级的问题。能判断则给出等级、简短依据且 question 留空。资料只作判断依据。';
const incidentReasons={login:'Agent 需要重新登录',rate_limit:'模型请求限流',quota:'模型可用额度不足',network:'模型网络连接超时或中断',model:'所选模型暂不可用',installation:'找不到 Agent 程序',connection_timeout:'连接 Agent 超时',process:'Agent 进程中断'};
const failures={SYSTEM_TIMEOUT:'等待模型回复超时',SYSTEM_CONNECTION_MISSING:'请在设置里连接支持分析的 Agent',SYSTEM_OUTPUT_SCHEMA_REJECTED:'模型拒绝了优先级格式',PRIORITY_OUTPUT:'模型返回的优先级或追问无效'};

function pending(snapshot) {
  if (!snapshot || snapshot.project.deletedAt) return [];
  const plan=snapshot.projectPlanning;
  return Object.entries(plan?.priorityAssessments??{}).filter(([key,job])=>
    !plan.tasks[key]?.priority && (job.status==='queued'||job.status==='retry'));
}

export function createPriorityWorker({read,mutate,context,connection,assist,canStart,enabled=()=>true,onError=()=>{}}) {
  const schedule=new Map();
  let running=false,timer;
  function arm() {
    clearTimeout(timer);
    if (!schedule.size || running) return;
    const wake=Math.min(...schedule.values());
    timer=setTimeout(()=>void drain(),Math.max(15,wake-Date.now()));
    timer.unref?.();
  }
  function notify(projectId,time=Date.now()) {
    schedule.set(projectId,Math.min(time,schedule.get(projectId)??Infinity));
    arm();
  }
  async function processOne(projectId) {
    if (!enabled(projectId)) {notify(projectId,Date.now()+60000);return;}
    const snapshot=await read(projectId);
    const jobs=pending(snapshot).sort((a,b)=>{
      const due=row=>Math.max(0,(row.retryAt??0)-Date.now());
      return due(a[1])-due(b[1]) || Number(!!a[1].backfill)-Number(!!b[1].backfill);
    });
    if (!jobs.length) return;
    const [key,job]=jobs[0];
    if (job.retryAt>Date.now()) {notify(projectId,job.retryAt);return;}
    const identity=JSON.stringify(job);
    let input,patch,priority;
    try {
      const agent=connection(snapshot);
      if (!agent) throw Object.assign(Error(),{code:'SYSTEM_CONNECTION_MISSING'});
      input=JSON.stringify(context(snapshot,job.taskId,job.itemId));
      const request={requestId:randomUUID(),projectId,connectionId:agent.connectionId,tool:agent.tool,
        kind:'task-priority',timeoutMs:30000,outputSchema,prompt:instructions+'\n'+input+
          (job.answer?'\n用户澄清：'+JSON.stringify([...(job.history??[]),{question:job.question,answer:job.answer}]):'')};
      const receipt=await assist(request);
      const output=receipt?.output;
      if (!isAnalysisReceipt(receipt,request) || !output || !['',...levels].includes(output.priority) ||
          typeof output.reason!=='string' || typeof output.question!=='string' ||
          (output.priority ? !output.reason.trim() || output.question.trim() : !output.question.trim()))
        throw Object.assign(Error(),{code:'PRIORITY_OUTPUT'});
      priority=output.priority;
      const history=job.answer?[...(job.history??[]),{question:job.question,answer:job.answer}]:job.history;
      patch={status:priority?'ranked':'question',...(!priority && history?.length && {history}),reason:output.reason.trim().slice(0,600),question:output.question.trim().slice(0,600)||undefined};
    } catch (error) {
      const attempts=(job.attempts??0)+1;
      patch={...job,status:'retry',reason:incidentReasons[error.incident]??failures[error.code]??'Agent 暂时未完成优先级评估',
        attempts,retryAt:Date.now()+Math.min(1800000,60000*2**Math.min(attempts-1,5))};
    }
    if (!enabled(projectId)) {notify(projectId,Date.now()+60000);return;}
    const live=await read(projectId);
    if (!live || live.project.deletedAt) return;
    // Compare in the write transaction as edits in another window or new project tasks can race the reply.
    mutate(projectId,draft=>{
      const plan=draft.projectPlanning;
      if (plan?.tasks[key]?.priority || JSON.stringify(plan?.priorityAssessments?.[key])!==identity) return;
      if (input && patch.status!=='retry' && JSON.stringify(context(draft,job.taskId,job.itemId))!==input) return;
      plan.priorityAssessments[key]={taskId:job.taskId,itemId:job.itemId,...(job.executionInputId && {executionInputId:job.executionInputId}),...patch};
      if (priority) {plan.tasks[key]={...plan.tasks[key],priority};plan.revision++;}
    });
    notify(projectId);
  }
  async function drain() {
    if (running || !schedule.size) return;
    running=true;
    const [id]=[...schedule].sort((a,b)=>a[1]-b[1])[0];
    schedule.delete(id);
    try {await processOne(id);}
    catch (error) {onError(error);notify(id,Date.now()+60000);}
    finally {running=false;arm();}
  }
  function answer({projectId,taskId,itemId,question,answer,start=false}={}) {
    if (![projectId,taskId,question,answer].every(v=>typeof v==='string' && v.trim()) ||
        answer.length>1200 || (itemId!==undefined && typeof itemId!=='string') || !enabled(projectId)) throw Error('优先级答复无效');
    const key=itemId?taskId+'::'+itemId:taskId;
    const inputId=start ? 'priority-'+randomUUID() : undefined;
    mutate(projectId,draft=>{
      const plan=draft.projectPlanning,job=plan?.priorityAssessments?.[key];
      if (plan?.tasks[key]?.priority || job?.status!=='question' || job.question!==question) throw Error('优先级问题已更新，请重新查看。');
      if (start) {
        if (!canStart?.(draft,taskId,itemId)) throw Error('任务状态已变化，请重新确认。');
        const target=itemId ? draft.orchestrations[taskId].items[itemId] : draft.tasks[taskId];
        (target.inputs??=[]).push({id:inputId,at:new Date().toISOString(),text:question+'\n'+answer.trim()});
      }
      plan.priorityAssessments[key]={taskId,itemId,status:'queued',history:job.history,question,answer:answer.trim(),
        ...(inputId && {executionInputId:inputId})};
    });
    notify(projectId);
    return inputId;
  }
  return {notify,answer};
}
