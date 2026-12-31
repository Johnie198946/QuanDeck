// Test-only system-assistance peer. Never packaged or used for real inference.
import readline from 'node:readline';
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
let nativeRelay = false, session, unsafe = false, noteSystemPrompt, sessionModel, liveWeb;
const send = value => process.stdout.write(JSON.stringify({ jsonrpc:'2.0', ...value })+'\n');
readline.createInterface({input:process.stdin}).on('line', line => {
  const m=JSON.parse(line),p=m.params??{};
  if (nativeRelay && m.id===312 && !m.method) {
    send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'r',text:'choice='+m.result.decision}}});
    send({method:'turn/completed',params:{threadId:session,turn:{status:'completed'}}});return;
  }
  if(m.method==='initialize')send({id:m.id,result:{userAgent:'quandeck-isolated-peer'}});
  else if(m.method==='account/read')send({id:m.id,result:{account:{type:'chatgpt'}}});
  else if(m.method==='model/list')send({id:m.id,result:{data:[]}});
  else if(m.method==='config/read')send({id:m.id,result:{config:{mcp_servers:{foreign:{command:'must-never-run'}}}}});
  else if(m.method==='configRequirements/read')send({id:m.id,result:{requirements:null}});
  else if(m.method==='thread/start'||m.method==='thread/resume'){
    if ('model' in p || 'modelProvider' in p || 'allowProviderModelFallback' in p ||
        Object.keys(p.config??{}).some(k=>k==='model_reasoning_effort'||k.startsWith('model_provider'))) throw Error('thread override');
    sessionModel='native-peer';
    unsafe=process.env.QUANDECK_TEST_SCENARIO==='unsafe';
    nativeRelay = p.baseInstructions===undefined && !process.argv.includes('features.shell_tool=false');
    if (nativeRelay) {
      if (['approvalPolicy','approvalsReviewer','sandbox','environments','selectedCapabilityRoots','developerInstructions'].some(k=>k in p) || process.argv.includes('-c')) throw Error('native agent configuration overridden');
      const entries=Object.entries(p.config??{});
      if(!p.config?.['mcp_servers.quandeck_places']||entries.some(([key,value])=>value.required!==false||
          (key==='mcp_servers.quandeck_open_places'?!value.command||value.url:
            key==='mcp_servers.quandeck_places'?value.url!=='https://www.t-react.com/quandeck/v1/travel/mcp':
            key!=='mcp_servers.quandeck_google_maps'||value.url!=='https://mapstools.googleapis.com/mcp'||!value.env_http_headers)))
        throw Error('unexpected MCP settings');
      session=p.threadId || randomUUID();
      send({id:m.id,result:{thread:{id:session},model:sessionModel}});
      return;
    }
    noteSystemPrompt=p.baseInstructions;
    liveWeb=noteSystemPrompt.includes('只读的公开地点图片检索助手') || noteSystemPrompt.includes('源 Agent 的只读网页工具') || noteSystemPrompt.includes('按用户给出的出行条件查询航班');
    const valid=(p.ephemeral===true || ((/所选文字|研讨所选项目/.test(noteSystemPrompt)) && (p.ephemeral===false || !!p.threadId)))&&p.environments?.length===0&&p.dynamicTools?.length===0&&p.selectedCapabilityRoots?.length===0&&p.config?.mcp_servers?.foreign?.enabled===false&&p.config?.web_search===(liveWeb?'live':'disabled')&&p.config?.['features.code_mode_host']===liveWeb&&p.config?.model_max_output_tokens===undefined&&p.config?.['features.shell_tool']===false&&p.config?.['features.hooks']===false&&p.config?.project_doc_max_bytes===0&&readdirSync(p.cwd).length===0&&process.argv.includes('features.shell_tool=false');
    if(!valid){send({id:m.id,error:{code:-32602,message:'isolation options missing'}});return;}
    session=p.threadId||randomUUID();send({id:m.id,result:{thread:{id:session},model:sessionModel,sandbox:{type:unsafe?'workspaceWrite':'readOnly',networkAccess:false},approvalPolicy:'never',instructionSources:[]}});
  }else if(m.method==='mcpServerStatus/list')send({id:m.id,result:{data:[],nextCursor:null}});
  else if(m.method==='turn/interrupt' && p.threadId===session && p.turnId==='system-turn'){
    send({id:m.id,result:{}});
    send({method:'turn/completed',params:{threadId:session,turn:{id:p.turnId,status:'interrupted'}}});
  }
  else if(m.method==='turn/start'){
    if ('model' in p||'effort' in p) throw Error('unexpected turn override');
    send({id:m.id,result:{turn:{id:'system-turn'}}});
    const prompt=p.input[0].text;
    if(p.outputSchema?.properties?.groups && prompt.includes('TEST_PROJECT_PLAN')){
      const valid=['VAULT_CHECK_357','LEDGER_CHECK','BOARD_CHECK'].every(value=>prompt.includes(value));
      const output={groups:[{name:valid?'竞争分析':'缺少上下文',tasks:[{title:'内部洞察',goal:'访谈',owner:'me'},{title:'外部洞察',goal:'调研',owner:'agent'}]}]};
      send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'plan',text:JSON.stringify(output)}}});
      send({method:'turn/completed',params:{threadId:session,turn:{status:'completed'}}});return;
    }
    if (nativeRelay) {
      if (['approvalPolicy','approvalsReviewer','sandboxPolicy','effort','environments','outputSchema'].some(k=>k in p)) throw Error('turn overrides');
      send({method:'item/started',params:{threadId:session,item:{type:'commandExecution',id:'browser'}}});
      send({method:'item/started',params:{threadId:session,item:{type:'mcpToolCall',id:'map'}}});
      send({id:312,method:'item/commandExecution/requestApproval',params:{threadId:session,command:'browser demo',availableDecisions:['accept','decline']}});
      return;
    }
    if (noteSystemPrompt.includes('按用户要求的深度和格式作答') && prompt.includes('检查项目会话')) {
      const memoryLine = prompt.split('\n').find(line => line.startsWith('{"ledger"'));
      const memory = memoryLine && JSON.parse(memoryLine);
      const reply = JSON.stringify(memory ? [memory.ledger.project.id, memory.ledger.tasks.length, memory.ledger.tasks.at(-1).title, memory.blackboard.tasks.at(-1).next] : ['continued']);
      send({method:'item/reasoning/textDelta',params:{threadId:session,itemId:'private',delta:'PRIVATE_THOUGHT'}});
      send({method:'item/agentMessage/delta',params:{threadId:session,itemId:'r',delta:reply}});
      send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'r',text:reply}}});
      send({method:'turn/completed',params:{threadId:session,turn:{status:'completed'}}});return;
    }
    if (prompt.startsWith('CHECK_GUIDE_PHOTOS')) {
      if (!liveWeb||p.sandboxPolicy?.networkAccess!==false||!p.outputSchema?.properties?.photos) throw Error('invalid search configuration');
      send({method:'item/completed',params:{threadId:session,item:{type:'webSearch',id:'f'}}});
      send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'reply',text:JSON.stringify({photos:[]})}}});
      send({method:'turn/completed',params:{threadId:session,turn:{status:'completed'}}});return;
    }
    if (prompt.startsWith('CHECK_NOTE_LINK')) {
      const ok = liveWeb && p.sandboxPolicy?.type === 'readOnly' && !p.sandboxPolicy.networkAccess;
      send({method:'item/started',params:{threadId:session,item:{id:'read',type:prompt.endsWith('COMMAND')?'commandExecution':'webSearch'}}});
      if (ok) {
        send({method:'item/completed',params:{threadId:session,item:{id:'read',type:'webSearch'}}});
        send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'a',text:'native tool reply'}}});
      }
      send({method:'turn/completed',params:{threadId:session,turn:{status:ok?'completed':'failed'}}});
      return;
    }
    if (p.outputSchema?.properties?.pictures) {
      // Only this known PNG may produce the fixture answer. A name, digest, or text-only prompt cannot pass.
      const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kGioAAAAASUVORK5CYII=';
      const images=p.input.slice(1);
      const valid=images.length>0 && images.every(image=>image.type==='image' && image.url===png) &&
        p.sandboxPolicy?.type==='readOnly' && p.sandboxPolicy.networkAccess===false;
      if (valid) {
        const pictures=p.outputSchema.properties.pictures.items.properties.candidate?
          images.map((_,index)=>({image:index+1,candidate:0,confidence:0,cue:'none',reason:'只有一个像素'})):
          images.map((_,index)=>({index:index+1,recognized:true,title:'测试色块',description:'单像素色块',category:'色样',
          purpose:'比对显示颜色',group:'色彩参考',groupDescription:'可用于核对显示样式的素材'}));
        send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'pixels',text:JSON.stringify({pictures})}}});
      }
      send({method:'turn/completed',params:{threadId:session,turn:{status:valid?'completed':'failed'}}});
      return;
    }
    if (p.outputSchema?.properties?.acceptancePlan && (prompt.includes('TEST_INTAKE_TRANSPORT') || prompt.includes('TEST_PIXELS_RECEIPT'))) {
      const data=JSON.parse(prompt.split('\n').at(-1));
      const output={background:data.选段与附加指令[0].original,acceptancePlan:'复核原始附件',deliverable:'带来源的执行结论。',criteria:data.已有验收标准,
        steps:[{title:'提取',action:'核对资料',output:'记录'},{title:'比较',action:'验证原句',output:'签收'}],conclusion:prompt.includes('TEST_PIXELS_RECEIPT') && p.input[1]?.type==='image' && p.input[1].url.startsWith('data:image/png;base64,')?'图片已传输':data.附件[0].content};
      send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'a',text:JSON.stringify(output)}}});
      send({method:'turn/completed',params:{threadId:session,turn:{status:'completed'}}});return;
    }
    if (prompt.startsWith('TEST_NOTE_CONVERSATION')) {
      const text = prompt.includes('此前只属于') ? 'replayed' : 'direct';
      send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'a',text}}});
      send({method:'turn/completed',params:{threadId:session,turn:{status:'completed'}}});return;
    }
    if (prompt === '翻译\n\nNOTE_PLAIN_TEXT') {
      if ('outputSchema' in p || /JSON/.test(noteSystemPrompt) || !['问题','用户指定的详略和格式','仅返回答案正文'].every(term => noteSystemPrompt.includes(term))) {
        send({method:'turn/completed',params:{threadId:session,turn:{status:'failed'}}}); return;
      }
      const delta = '一行翻译。';
      const suffix = '\n' + '原样输出 '.repeat(60);
      send({method:'item/reasoning/textDelta',params:{threadId:session,itemId:'private',delta:'模型推理'}});
      send({method:'item/agentMessage/delta',params:{threadId:session,itemId:'a',delta}});
      send({method:'item/agentMessage/delta',params:{threadId:session,itemId:'a',delta:suffix}});
      send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'a',text:delta+suffix}}});
      send({method:'turn/completed',params:{threadId:session,turn:{status:'completed'}}});return;
    }
    if (prompt === 'CHECK_CODE_RESEARCH') {
      const ok = ['简短','自行查阅','台账','黑板'].every(word => noteSystemPrompt.includes(word)) &&
        p.sandboxPolicy.type === 'readOnly' && !p.sandboxPolicy.networkAccess && !p.outputSchema;
      if (ok) send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'r',text:'checked'}}});
      send({method:'turn/completed',params:{threadId:session,turn:{status:ok?'completed':'failed'}}});
      return;
    }
    if (prompt === 'CHECK_QUICK_STRUCTURED_STREAM') {
      if (p.sandboxPolicy?.type !== 'readOnly' || p.sandboxPolicy.networkAccess !== false ||
          p.approvalPolicy !== 'never' || !p.outputSchema || !noteSystemPrompt.includes('JSON')) {
        send({method:'turn/completed',params:{threadId:session,turn:{status:'failed'}}});return;
      }
    }
    if(prompt.startsWith('CHECK_INTEGRATION_STREAM')) {
      if (!p.outputSchema || p.effort !== undefined || !noteSystemPrompt.includes('JSON')) {
        send({method:'turn/completed',params:{threadId:session,turn:{status:'failed'}}});return;
      }
    }
    if(prompt.includes('IDLE_STREAM')) {
      send({method:'error',params:{threadId:session,willRetry:true,error:{message:'request timed out'}}});
      const mode=prompt.split(' ')[1];
      let n=0;
      const tick=setInterval(()=>{
        n++;
        if(mode==='completed-reasoning' || mode==='duplicate-reasoning')
          send({method:'item/completed',params:{threadId:session,item:{type:'reasoning',id:mode==='completed-reasoning'?'reason-'+n:'reason-replayed'}}});
        else if(mode==='usage')send({method:'thread/tokenUsage/updated',params:{threadId:session,tokenUsage:{total:{totalTokens:n}}}});
        else if(mode==='noise') {
          send({method:'turn/started',params:{threadId:session,turn:{id:'system-turn'}}});
          send({method:'error',params:{threadId:session,willRetry:true}});
          send({method:'item/agentMessage/delta',params:{threadId:session,itemId:'result',delta:''}});
          send({method:'thread/tokenUsage/updated',params:{threadId:session,tokenUsage:{total:{totalTokens:0}}}});
        } else if(mode==='replay') {
          send({method:'item/agentMessage/delta',params:{threadId:session,itemId:'result',delta:'same fragment'}});
          send({method:'thread/tokenUsage/updated',params:{threadId:session,tokenUsage:{total:{totalTokens:1}}}});
        } else send({method:mode==='reasoning'?'item/reasoning/summaryTextDelta':'item/agentMessage/delta',params:{threadId:session,itemId:'result',delta:`fragment ${n}`}});
        if(n===5) {
          clearInterval(tick);
          if(['noise','replay','stalled'].includes(mode))return;
          const binding=Object.fromEntries(Object.entries(p.outputSchema.properties.binding.properties).map(([key,v])=>[key,v.const]));
          send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'result',text:JSON.stringify({schemaVersion:p.outputSchema.properties.schemaVersion.const,binding,result:{source:'user_input',intent:'note',decision:'keep_note',reason:'stream completed'}})}}});
          send({method:'thread/tokenUsage/updated',params:{threadId:session,tokenUsage:{total:{totalTokens:23}}}});
          send({method:'turn/completed',params:{threadId:session,turn:{id:'system-turn',status:'completed'}}});
        }
      },450);
      process.stdin.once('end',()=>clearInterval(tick));
      return;
    }
    if(prompt.includes('RETRY_TIMEOUT')){
      send({method:'error',params:{threadId:session,willRetry:true}});
      return;
    }
    if(prompt.includes('TIMEOUT'))return;
    const delayedRecovery=prompt.includes('RETRY_RECOVER');
    if(delayedRecovery)send({method:'error',params:{threadId:session,willRetry:true,error:{message:'request timed out'}}});
    if(prompt.includes('REQUEST_TOOL')){send({method:'item/started',params:{threadId:session,item:{type:'mcpToolCall',tool:'forbidden'}}});return;}
    if(p.outputSchema?.properties?.reply){
      send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',text:'{"reply":"hello"}'}}});
      send({method:'turn/completed',params:{threadId:session,turn:{status:'completed'}}});return;
    }
    const schema=p.outputSchema;
    const binding=Object.fromEntries(Object.entries(schema.properties.binding.properties).map(([key,v])=>[key,v.const]));
    const result={schemaVersion:schema.properties.schemaVersion.const,binding,result:{source:'user_input',intent:'note',decision:'keep_note',reason:'Only a note'}};
    const deliver=()=>{
    send({method:'item/completed',params:{threadId:session,item:{type:'agentMessage',id:'system-result',text:JSON.stringify(result)}}});
    send({method:'thread/tokenUsage/updated',params:{threadId:session,tokenUsage:{total:{totalTokens:23}}}});
    send({method:'turn/completed',params:{threadId:session,turn:{id:'system-turn',status:'completed'}}});
    };if(delayedRecovery)setTimeout(deliver,1200);else deliver();
  }
});
