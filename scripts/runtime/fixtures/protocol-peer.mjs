// Synthetic transport contract peer; not proof that a released DSH version implements these capabilities.
import readline from 'node:readline';
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
if (process.argv.includes('--version')) { process.stdout.write('DSH 99.0.0-contract-test\n'); process.exit(0); }
if (process.argv.includes('--dump-config')) {
  console.log(JSON.stringify([{name:'@deepseek-ai/dsh-agent-default-model',config:{provider:'deepseek-official',model:'test-contract'}}]));
  process.exit(0);
}
const scenario=process.env.QUANDECK_TEST_SCENARIO;
let echoApproval = false, threadPolicy;
let session = '', tool = process.argv.includes('sdk') ? 'dsh' : 'codex';
const send = x => process.stdout.write(JSON.stringify({ jsonrpc:'2.0', ...x })+'\n');
const notify = (method, params) => send({method,params});
const finish = () => {
 if(tool==='dsh') {
  notify('session.event',{sessionId:session,event:{seq:8,type:'assistant/message',data:{message:{content:[{type:'text',text:'已完成本轮真实协议测试'}]},usage:{inputTokens:10,outputTokens:5,totalTokens:15}}}});
  notify('session.event',{sessionId:session,event:{seq:9,type:'turn/end',data:{reason:{kind:'completed'}}}});
 } else {
  notify('item/completed',{threadId:session,item:{type:'agentMessage',id:'reply1',text:'Codex 回报'}});
  notify('turn/completed',{threadId:session,turn:{id:'turn1',status:'completed'}});
 }
};
readline.createInterface({input:process.stdin}).on('line',line=>{
 const m=JSON.parse(line),p=m.params||{};
 if(process.env.QUANDECK_TEST_RPC_TRACE && m.method)appendFileSync(process.env.QUANDECK_TEST_RPC_TRACE,JSON.stringify({method:m.method,params:p})+'\n');
 if(m.method==='initialize') { if(scenario==='invalid-handshake'){send({id:m.id,error:{code:-32602,message:'Unknown model'}});return;} send({id:m.id,result: tool==='dsh'?{serverInfo:{name:'deepseek-harness-sdk-runtime',version:'test-contract'}}:{userAgent:'test'}}); }
 else if(m.method==='shutdown'){send({id:m.id,result:{}});setTimeout(()=>process.exit(0),5);}
 else if(m.method==='config/read')send({id:m.id,result:{config:{}}});
 else if(m.method==='model/list')send({id:m.id,result:{data:[]}});
 else if(m.method==='configRequirements/read')send({id:m.id,result:{requirements:null}});
 else if(m.method==='account/read')send({id:m.id,result:{account:{type:'chatgpt'}}});
 else if(m.method==='thread/read') {
  const busy = p.threadId === 'busy-thread';
  send({id:m.id,result:{thread:{id:p.threadId,status:{type:busy?'active':'idle'},turns:[{id:'previous',status:busy?'inProgress':'interrupted'}]}}});
 }
 else if(m.method==='thread/start'||m.method==='thread/resume'){
  if ('model' in p || 'modelProvider' in p || 'model_reasoning_effort' in (p.config??{})) throw Error('Unexpected thread override');
  if(m.method==='thread/resume' && scenario==='missing-on-resume'){send({id:m.id,error:{code:-32600,message:'thread not found'}});return;}
  if(m.method==='thread/resume' && scenario==='wrong-on-resume'){send({id:m.id,result:{thread:{id:randomUUID()}}});return;}
  session=p.threadId||(scenario==='reuse-source'?'019a7d11-6213-7110-9279-000000000003':randomUUID());
  threadPolicy={approvalsReviewer:p.approvalsReviewer,approvalPolicy:p.approvalPolicy,sandbox:{type:p.sandbox==='danger-full-access'?'dangerFullAccess':'workspaceWrite'}};
  send({id:m.id,result:{thread:{id:session,cwd:process.cwd()},...(scenario==='unconfirmed-approval'?{}:threadPolicy)}});
 }
 else if(m.method==='session/resume'){session=p.sessionId;send({id:m.id,result:{}});}
 else if(m.method==='session/prompt'||m.method==='turn/start'){
  if(tool==='codex'&&('model' in p||'effort' in p))throw Error('Unexpected turn override');
  session=p.sessionId||p.threadId;
  const prompt=tool==='dsh'?p.contentBlocks[0].text:p.input[0].text;
  if(prompt==='drop-resume-receipt')process.exit(2);
  send({id:m.id,result:tool==='dsh'?{messageId:'receipt'}:{turn:{id:'turn1'}}});
  if(tool==='dsh')notify('session.status',{sessionId:session,status:'running'});
  else {notify('turn/started',{threadId:session,turn:{id:'turn1'}});notify('thread/tokenUsage/updated',{threadId:session,tokenUsage:{total:{totalTokens:scenario==='revision-usage' ? Number(prompt.match(/usage=(\d+)/)?.[1]) : 25}}});notify('turn/plan/updated',{threadId:session,plan:[{step:'验证',status:'completed'},{step:'输出',status:'inProgress'}]});}
  if(prompt.includes('pause-master-test'))return;
  if(prompt.includes('worker-exit-during-master') || prompt.includes('worker-exit-between-turns')){
    if(prompt.includes('worker-exit-between-turns')){
      notify('item/completed',{threadId:session,item:{id:randomUUID(),type:'agentMessage',text:'完整回执'}});
      notify('turn/completed',{threadId:session,turn:{id:'turn1',status:'completed'}});
    }
    setTimeout(()=>process.exit(17),90);
    return;
  }
  if(tool==='codex' && prompt.includes('terminal-master-test')){
    notify('turn/completed',{threadId:session,turn:{id:'turn1',status:prompt.includes('failed')?'failed':'interrupted'}});
    return;
  }
  if(scenario==='master-dispatch' || scenario==='master-dispatch-crash'){
   const packets=prompt.split('\n').flatMap(line=>{try{return [JSON.parse(line)]}catch{return []}});
   const plan=packets.find(p=>p.roster),node=packets.find(p=>p.主责指令);
   const review=packets.find(p=>p.待评),delivery=packets.find(p=>p.多轮保留);
   const turn=packets.find(p=>p.turn)?.turn;
   let text;
   if(plan)text=JSON.stringify({turn,objective:'核实会场',actions:'各查一项',method:'逐条核对凭据',
     criteria:['有价格和容量'],overlap:'复核是否为同一场地',assignments:plan.roster.filter(r=>r.assigned).map(r=>({
       agent:r.key,instruction:r.assigned,boundary:'只核对本项',quote:plan.goal.slice(0,25)}))});
   else if(node){
    const capacity=node.主责指令.includes('容量');
    if(scenario==='master-dispatch-crash' && capacity && node.轮次===1){
      setTimeout(()=>process.exit(19),60);
      return;
    }
    text=capacity?'会场六十席':node.轮次===2?'新含税价三千二百':'场租三千，旧税价九千';
   }
   else if(review)text=JSON.stringify({turn,overall:'已对照同一场地',assessments:review.待评.map(row=>
     row.reply.includes('旧税价')?{source:row.source,verdict:'partial',reason:'旧税价有误',keep:['场租三千'],correction:'重新核对税价'}:
       {source:row.source,verdict:'full',reason:'已核对',keep:[],correction:''})});
   else if(delivery)text=delivery.多轮保留.flatMap(row=>row.保留).join('，');
   else text='协议内容缺失';
   if(tool==='dsh'){
    notify('session.event',{sessionId:session,event:{id:randomUUID(),type:'assistant/message',data:{message:{content:[{type:'text',text}]}}}});
    notify('session.event',{sessionId:session,event:{id:randomUUID(),type:'turn/end',data:{reason:{kind:'completed'}}}});
   }else{
    notify('item/completed',{threadId:session,item:{id:randomUUID(),type:'agentMessage',text}});
    notify('turn/completed',{threadId:session,turn:{id:'turn1',status:'completed'}});
   }
   return;
  }
  if(prompt==='stream-public-reply'){
   const owner={threadId:session,turnId:'turn1',itemId:'answer'};
   notify('item/started',{...owner,item:{type:'webSearch',query:'private query'}});
   notify('item/started',{...owner,item:{type:'commandExecution',command:'browser --token=private'}});
   notify('item/reasoning/textDelta',{...owner,delta:'private'});
   notify('item/agentMessage/delta',{...owner,threadId:'other',delta:'other'});
   notify('item/agentMessage/delta',{...owner,turnId:'previous',delta:'old'});
   notify('item/agentMessage/delta',{...owner,delta:'正在'});
   notify('item/agentMessage/delta',{...owner,delta:'核对'});
   notify('item/completed',{...owner,item:{type:'agentMessage',id:owner.itemId,text:'正在核对'}});
   notify('turn/completed',{threadId:session,turn:{id:'turn1',status:'completed'}});
   notify('item/agentMessage/delta',{...owner,delta:'late'});
  }
  else if(prompt==='report-input-types'){
   notify('item/completed',{threadId:session,item:{type:'agentMessage',id:'input-kinds-'+(p.input ?? []).length,text:JSON.stringify((p.input ?? []).map(item=>item.type))}});
   notify('turn/completed',{threadId:session,turn:{id:'turn1',status:'completed'}});
  }
  else if(prompt==='report-approval-policy'){
   notify('item/completed',{threadId:session,item:{type:'agentMessage',id:'policy-report',text:JSON.stringify({...threadPolicy,...(p.approvalPolicy?{approvalPolicy:p.approvalPolicy}:{}),...(p.approvalsReviewer?{approvalsReviewer:p.approvalsReviewer}:{})})}});
   notify('turn/completed',{threadId:session,turn:{id:'turn1',status:'completed'}});
  }
  else if(scenario==='sequential-approval' && threadPolicy.approvalsReviewer==='auto_review' && prompt.startsWith('请在原任务范围内继续。')){
   // Simulate two native reviewer decisions and a later business question in the same turn.
   for(const status of ['approved','denied'])notify('item/autoApprovalReview/completed',{threadId:session,decisionSource:'agent',review:{status,rationale:status}});
   send({id:89,method:'item/tool/requestUserInput',params:{threadId:session,questions:[{id:'design',question:'希望保留哪个版本？'}]}});
  }
  else if(prompt==='already-resolved') {
   send({id:88,method:'item/commandExecution/requestApproval',params:{threadId:session,reason:'等待另一窗口的处理'}});
   notify('serverRequest/resolved',{threadId:session,requestId:88});
   finish();
  }
  else if(prompt==='mixed-requests') {
   send({id:88,method:'item/commandExecution/requestApproval',params:{threadId:session,reason:'需要访问工作区'}});
   send({id:89,method:'item/tool/requestUserInput',params:{threadId:session,questions:[{id:'name',question:'选哪个名字？'}]}});
  }
  else if(prompt==='permission'){if(tool==='dsh')notify('session.event',{sessionId:session,event:{seq:1,type:'tool/call',data:{callId:'actual-call',name:'write',arguments:JSON.stringify({command:'echo TOKEN=contract-secret sk-contract-key-123456789'})}}});send({id:88,method:tool==='dsh'?'approval/request':'item/commandExecution/requestApproval',params:{sessionId:session,threadId:session,reason:'需要写入临时文件',toolName:'write',callId:'actual-call'}});}
  else if(prompt==='permission-profile'){echoApproval=true;send({id:88,method:'item/permissions/requestApproval',params:{threadId:session,reason:'读取所选项目资料',permissions:{network:null,fileSystem:{read:['/test/project'],write:null}}}});}
  else if(prompt==='permission-scopes'||prompt==='permission-restricted'||prompt==='permission-file'){
   echoApproval=true;
   const availableDecisions=prompt==='permission-restricted'?['acceptForSession','decline']:['accept','acceptForSession',{acceptWithExecpolicyAmendment:{execpolicy_amendment:['git','status']}},{applyNetworkPolicyAmendment:{network_policy_amendment:{host:'example.com',action:'allow'}}},'decline','cancel'];
   send({id:88,method:prompt==='permission-file'?'item/fileChange/requestApproval':'item/commandExecution/requestApproval',params:{threadId:session,command:'git status --short',...(prompt==='permission-file'?{grantRoot:'/test/project'}:{availableDecisions})}});
  }
  else if(prompt==='question'){send({id:89,method:tool==='dsh'?'user-question/ask':'item/tool/requestUserInput',params:{requestId:'question1',sessionId:session,questions:[{id:'days',question:'几天？'}]}});}
  else if(prompt==='retry-https'){
   notify('error',{threadId:session,willRetry:true,error:{message:'request timed out'}});
   notify('warning',{threadId:session,message:'Falling back from WebSockets to HTTPS transport. request timed out'});
   finish();
  }
  else if(prompt==='retry-hangs'||prompt==='retry-fails'){
   notify('error',{threadId:session,willRetry:true,error:{message:'request timed out'}});
   if(prompt==='retry-fails') notify('turn/completed',{threadId:session,turn:{id:'turn1',status:'failed',error:{message:'request timed out'}}});
  }
  else if(prompt==='retry-chatter'){
   notify('error',{threadId:session,willRetry:true,error:{message:'request timed out'}});
   setTimeout(()=>notify('error',{threadId:session,willRetry:true,error:{message:'request timed out'}}),30);
   setTimeout(()=>notify('thread/status/changed',{threadId:session,status:{type:'active'}}),60);
   setTimeout(finish,220);
  }
  else if(prompt==='retry'){notify('error',{threadId:session,turnId:'turn1',willRetry:true,error:{message:'Reconnecting...'}});finish();}
  else if(prompt==='child-states'){notify('item/completed',{threadId:session,item:{type:'collabAgentToolCall',agentsStates:Object.fromEntries(['pendingInit','running','interrupted','completed','errored','shutdown','notFound'].map(status=>[status,{status}]))}});finish();}
  else if(prompt==='children'){notify('subagent.started',{parentSessionId:session,childSessionId:'child-1'});notify('session.event',{sessionId:'child-1',event:{seq:1,type:'assistant/message',data:{message:{content:[{type:'text',text:'子 Agent 的公开输出'}]},usage:{totalTokens:2}}}});notify('subagent.finished',{parentSessionId:session,childSessionId:'child-1',status:'ok',lastAssistantMessage:[{type:'text',text:'子任务输出'}]});finish();}
  else if(prompt==='silent') {}
  else if(prompt==='slow-finish')setTimeout(finish,200);
  else if(prompt==='network-fail'){notify('error',{threadId:session,error:{message:'ECONNRESET token=private-token sk-test-secret-123456789'}});}
  else if(prompt==='crash')process.exit(2);
  else finish();
 }
 else if(m.method==='turn/interrupt'){send({id:m.id,result:{}});notify('turn/completed',{threadId:session,turn:{id:p.turnId,status:'interrupted'}});}
 else if(m.id===88||m.id===89){if(m.result){if(echoApproval)notify('quandeck/event',{event:{log:{kind:'tool',label:'fixture approval receipt',detail:JSON.stringify(m.result)}}});finish();}}
});
