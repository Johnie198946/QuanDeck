import { randomUUID } from 'node:crypto';
import {openPlaceCommand} from './travel-open-config.mjs';
import {matchesTravelServer} from './travel-mcp.mjs';
import {hasTripFlights,tripServicePaused} from './trip-mcp.mjs';
import { tools, locateTool, verifyTool, reportedMissing, toolRequest, parseFeedback } from './agent-tool-library.mjs';

const key = 'runtime.agentToolkit.v1';
const runners = new Set(['codex','claude','hermes','antigravity','dsh','workbuddy']);
const feedback = {
  USER:'请在源 Agent 或系统窗口中完成引导，再重新测试。',
  DENIED:'未获得所需授权，未继续安装。',
  FAILED:'Agent 执行失败。请在源会话查看原因。',
  MISSING:'Agent 未找到命令。请检查它的安装目录和 PATH。',
  INVALID:'Agent 没有返回可核对的版本，请查看源会话后重试。'
};
const active = new Set(['sending','running','permission','checking','stopping']);
const staleRemote=(row,now)=>row.stamp!=='agent:'+row.toolId+':1'||!row.finishedAt||now-row.finishedAt>=86400000;
const scope = (target, toolId) => JSON.stringify([target.agentId,target.connectionId,toolId]);
function publicTool({id,name,summary,icon,url,check,note,remote,existingOnly,sessionDefault}, found) {
  return {id,name,summary,icon,url,check,note,present:id==='openstreetmap-mcp'?!!openPlaceCommand():!!found,...sessionDefault&&{sessionDefault:true},...(remote?{remote:true,existingOnly:!!existingOnly}:{})};
}

export function createAgentToolkit({runtime,store,profiles,connections,notify,configureBrowser,locate=locateTool,verify=verifyTool,
  now=Date.now,deadline=12*60*1000,canStart=()=>true}) {
  const saved = store.read(key,{});
  let suggestions = saved.suggestions !== false;
  const jobs = new Map(), seen = new Set(), offers = new Map();
  const results = new Map((Array.isArray(saved.results) ? saved.results : []).map(entry=>[scope(entry,entry.toolId),entry]));
  const refusals = new Map(saved.refusals || []);
  const persist = () => store.write(key,{suggestions,results:[...results.values()].slice(-100),refusals:[...refusals].slice(-100)});
  const update = (event={type:'change'}) => {
    try { persist(); } catch { notify({type:'notice',message:'未能保存工具测试记录。请检查本机存储。'}); }
    notify(event);
  };
  const targets = () => {
    const connected=connections();
    return profiles().flatMap(p=>{
      const id=p.agentId||p.tool;
      if (!runners.has(p.tool) || !p.connectionId || p.capabilities?.dispatch===false ||
          !connected.some(c=>c.tool===p.tool && c.connectionId===p.connectionId && (c.agentId||c.tool)===id && c.projectPath===p.projectPath)) return [];
      return [{agentId:id,tool:p.tool,connectionId:p.connectionId,displayName:p.displayName}];
    });
  };
  const targetFor = input => targets().find(p=>p.agentId===input?.agentId && p.connectionId===input?.connectionId);
  const liveConnection=target=>targetFor(target)&&connections().find(c=>c.tool===target.tool&&c.connectionId===target.connectionId&&(c.agentId||c.tool)===target.agentId);
  const save = (target,tool,job,fields) => {
    const id=scope(target,tool.id);
    const record={agentId:target.agentId,connectionId:target.connectionId,toolId:tool.id,requestId:job.requestId,
      startedAt:job.startedAt,action:job.action,runId:job.runId, ...fields};
    results.delete(id); results.set(id,record);
    if (results.size>100) results.delete(results.keys().next().value);
    return record;
  };
  // Never replay an interrupted installation on relaunch.
  for (const row of results.values()) if (active.has(row.stage)) {
    row.stage='interrupted';
    row.detail='上次执行已中断，请先核对源端状态，完成后重新测试。';
  }
  const offerFor = () => {
    for(const [id,offer] of offers) {
      if (targetFor(offer) && suggestions && !jobs.has(offer.tool.id) && now()-offer.at<15*60*1000) return offer;
      offers.delete(id);
    }
    return null;
  };
  async function observe({connectionId,agentId,tool:provider,origin,text}) {
    if (!origin || !connectionId || !text) return;
    const tool=reportedMissing(text);
    const paused=typeof text==='string' && tripServicePaused(text.slice(-6000));
    if (!tool && !paused) return;
    // Project dispatch can use a derived workspace connection. Match only the same application identity.
    const conn=connections().find(c=>c.connectionId===connectionId);
    if (!conn || (provider && provider!==conn.tool) || (agentId && agentId!==(conn.agentId||conn.tool))) return;
    const target=targets().find(p=>p.tool===conn.tool && p.agentId===(conn.agentId||conn.tool));
    if (!target) return;
    // Keep a cached capability accurate even with suggestions switched off.
    const tripId=scope(target,'trip-mcp'),trip=results.get(tripId);
    if(!jobs.has('trip-mcp')){
      if(paused){
        const pending=offers.delete(tripId);
        if(trip?.stage==='ready'){
          trip.stage='unavailable';
          trip.detail='Trip.com 暂未开放航班查询，服务恢复后可重新测试。';
          update();
        }else if(pending)update({type:'suggestion'});
      }else if(tool?.id==='trip-mcp' && ['ready','unavailable'].includes(trip?.stage)){
        trip.stage='failed';trip.detail='Agent 报告未接入，请核对连接。';update();
      }
    }
    if(!suggestions || !tool || jobs.has(tool.id) || paused && tool.id==='trip-mcp')return;
    const id=scope(target,tool.id), token=JSON.stringify([id,origin]);
    if (offers.has(id) || seen.has(token) || refusals.get(id)>now()) return;
    seen.add(token); if (seen.size>500) seen.delete(seen.values().next().value);
    const found=tool.remote?null:await locate(tool);
    if (!suggestions || !targetFor(target) || jobs.has(tool.id) || offers.has(id) || refusals.get(id)>now()) return;
    offers.set(id,{...target,provider:target.tool,offerId:randomUUID(),at:now(),tool:publicTool(tool,found)});
    const row=results.get(id);
    if (row?.stage==='ready') {row.stage='failed';row.detail='Agent 刚刚报告找不到这个工具，请重新测试。';}
    update({type:'suggestion'});
  }
  function inspect(event) {
    const failedCommand=(event.log?.kind==='command' && event.log.exitCode===127) ||
      (event.log?.kind==='tool' && event.log.label==='工具执行失败');
    if (!failedCommand && !event.turnCompleted && !event.reply && !event.error && !event.diagnostic && !event.request && !event.requestResolved && !['failed','paused','cancelled','done'].includes(event.status)) return;
    const run=runtime.read(event.runId);
    const job=jobs.get(run.toolkitId);
    if (job && job.dispatchId===run.dispatchId && run.connectionId===job.target.connectionId) {
      if (job.runId && job.runId!==run.runId) return;
      job.runId=run.runId;
      if (event.request) job.stage('permission');
      if (event.requestResolved && job.accepted) job.stage('running');
      if (event.turnCompleted || event.status==='failed' || ['cancelled','done','paused'].includes(event.status))
        job.onEnd({run,event});
      return;
    }
    if (!run.toolkitId && (failedCommand || event.error || event.diagnostic || event.reply?.text || event.turnCompleted)) {
      const text=event.diagnostic || event.error || (failedCommand ? event.log.detail : event.reply?.text) || (event.turnCompleted && run.lastReply);
      void observe({...run,origin:run.runId,text}).catch(()=>{});
    }
  }
  const unsubscribe=runtime.subscribe(event=>{try { inspect(event); } catch { /* Do not interrupt the original run. */ }});
  const unsubscribeAssists=runtime.subscribeAssistance?.(result=>{void observe(result).catch(()=>{});});

  function finish(job,stage,detail,extra={}) {
    if (jobs.get(job.tool.id)!==job) return;
    clearTimeout(job.timer);
    jobs.delete(job.tool.id);
    const record=save(job.target,job.tool,job,{stage,detail,finishedAt:now(),...extra});
    update({type:'result',record,name:job.tool.name});
  }
  async function settle(job,stage,detail,extra) {
    if (job.settling || jobs.get(job.tool.id)!==job) return;
    job.settling=true;
    if (job.runId) {
      try {
        const run=runtime.read(job.runId);
        if (run.dispatchId!==job.dispatchId || (!run.stoppedConfirmed && !(await runtime.control(job.runId,'stop'))?.stoppedConfirmed))
          return finish(job,'interrupted','尚未确认源端已停止。请先核对源会话，避免重复安装。');
      } catch { return finish(job,'interrupted','未能确认源端已停止。请核对源会话。'); }
    }
    if(stage==='ready'&&job.configure){
      const current=()=>{
        const live=liveConnection(job.target);
        return !!live&&live.projectPath===job.directory&&jobs.get(job.tool.id)===job&&!job.cancel&&canStart();
      };
      if(!current())return finish(job,'failed','Agent 或工作目录已更改，请重新选择。');
      try{
        const file=await configureBrowser({tool:job.target.tool,projectPath:job.directory},current);
        detail='测试通过，已将 Ego Lite 浏览器规则写入 '+file+'。新会话生效。';
      }catch{return finish(job,'failed','Ego Lite 测试通过，但未能确认浏览器规则。请检查所选 Agent 的规则文件及写入权限后重试。')}
    }
    finish(job,stage,detail,extra);
  }
  async function evaluate(job,{run,event}) {
    if (!job.accepted || job.settling || job.evaluating) return;
    job.evaluating=true;
    if (!event.turnCompleted || run.status==='failed') return settle(job,'failed','源 Agent 未完成操作。请检查连接或在源会话中查看原因。');
    const result=parseFeedback(run.lastReply,job.dispatchId);
    if(job.tool.remote) {
      if (!targetFor(job.target)) return settle(job,'failed','Agent 连接已更改，请重新测试。');
      if (job.tool.id==='trip-mcp' && result.code==='PAUSED')
        return settle(job,'unavailable','Trip.com 已连接，暂未开放航班查询。无需重新添加，服务恢复后可重新测试。');
      if (result.code==='USER' || (result.code==='MISSING' && job.tool.existingOnly))
        return settle(job,'user','请先在此 Agent 端配置授权连接，再回来测试。');
      if (result.code!=='OK') return settle(job,'failed',result.code==='DENIED'?feedback.DENIED:
        'Agent 未确认可用的查询工具。请检查授权和工具列表，再重新测试。');
      if (![job.tool.capability,...job.tool.alternatives||[]].includes(result.version))
        return settle(job,'failed','源端回执与请求的查询能力不符，请重新测试。');
      if ((job.tool.id==='trip-mcp'||job.tool.sessionDefault) && job.target.tool==='codex') {
        job.stage('checking');
        try {
          const matches=job.tool.sessionDefault?server=>matchesTravelServer(job.tool.id,server):hasTripFlights;
          const native=await runtime.hasToolkitMcp(job.runId,job.dispatchId,matches);
          if(!targetFor(job.target))return settle(job,'failed','Agent 连接已更改，请重新测试。');
          if(!native)return settle(job,'user','请在源 Agent 中确认 '+job.tool.name+' 连接已生效，再重新测试。');
        } catch {
          return settle(job,'user','无法核对当前 Agent 的工具清单，请确认连接后重新测试。');
        }
      }
      if(job.tool.id==='google-maps-mcp')return settle(job,'connected',
        '已发现 Google Maps 地点工具，尚未发起计费查询。',{stamp:'agent:'+job.tool.id+':1'});
      if(job.tool.id==='openstreetmap-mcp')return settle(job,'ready',
        '已核对本机 OpenStreetMap 只读检索和详情工具。',{version:'只读',stamp:'agent:'+job.tool.id+':1'});
      if(job.tool.id==='quandeck-places-mcp')return settle(job,'ready',
        'Agent 已核对公开地点检索和分页工具。',{version:'只读',stamp:'agent:'+job.tool.id+':1'});
      const label={'HOTELS+FLIGHTS':'酒店与机票',STAYS:'住宿',FLIGHTS:'机票',DINING:'餐厅'}[result.version];
      return settle(job,'ready','Agent 已核对'+label+'查询工具。实际价格和供应情况在查询时确认。',
        {version:label,stamp:'agent:'+job.tool.id+':1'});
    }
    if(result.code!=='OK') return settle(job,result.code==='USER'?'user':'failed',feedback[result.code]);
    job.stage('checking');
    try {
      const found=await locate(job.tool);
      if (!found) return settle(job,'failed','Agent 已回复，但本机未找到完整安装。请检查 PATH 或重启 QuanDeck 后再测。');
      const version=await verify(job.tool,found);
      if (version!==result.version) return settle(job,'failed','Agent 与本机的版本不一致，请检查安装位置和 PATH。');
      if (!targetFor(job.target) || (await locate(job.tool))?.stamp!==found.stamp) return settle(job,'failed','连接或安装已变更，请重新测试。');
      return settle(job,'ready',job.tool.check+'，测试通过。',{version,stamp:found.stamp});
    } catch { return settle(job,'failed','本机复测失败。请检查版本或重新安装。'); }
  }
  async function dispatch(job) {
    try {
      if (!canStart() || !targetFor(job.target)) throw Object.assign(Error(),{rejected:true});
      const run=await runtime.run({dispatchId:job.dispatchId,agentId:job.target.agentId,connectionId:job.target.connectionId,
        toolkitId:job.tool.id,relay:true,title:(job.action==='install'?'安装并测试 ':'测试 ')+job.tool.name,
        prompt:toolRequest(job.tool,job.action,job.dispatchId,job.target.tool)});
      if (run.dispatchId!==job.dispatchId || run.connectionId!==job.target.connectionId || run.acceptance!=='acknowledged' ||
          !run.runId || (job.runId && job.runId!==run.runId)) throw Error('unconfirmed');
      job.runId=run.runId; job.accepted=true;
      if(job.cancel) return settle(job,'interrupted','已停止本轮执行。已产生的安装变更不会自动撤销。');
      if(job.current!=='permission') job.stage('running');
      if (job.end) await evaluate(job,job.end);
      else {
        const event=run.events?.findLast(e=>e.turnCompleted || e.status==='failed');
        if (event) await evaluate(job,{run,event});
      }
    } catch(error) {
      if (error?.rejected) return finish(job,'failed','Agent 未受理，请在「Agent 管理」检查连接和授权。');
      return settle(job,'interrupted','未收到可核对的受理回执，请先核对源端，避免重复安装。');
    }
  }
  function cancel(job,timeout=false) {
    if (job.settling) return;
    job.cancel=true;job.stage('stopping');
    if (job.runId || job.accepted) void settle(job,'interrupted',timeout?'等待超时，已停止执行。请核对源端。':'已停止执行。已产生的安装变更不会自动撤销。');
    else if (timeout) {
      const matching=runtime.listRuns().find(run=>run.dispatchId===job.dispatchId);
      job.runId=matching?.runId;
      void settle(job,'interrupted','等待受理超时，请先核对源端。');
    }
  }
  return {
    async read() {
      const available=await Promise.all(tools.map(async tool=>publicTool(tool,tool.remote?null:await locate(tool))));
      const rows=[];
      const agents=targets();
      for (const row of results.values()) {
        if (!agents.some(p=>scope(p,row.toolId)===scope(row,row.toolId))) continue;
        const {stamp,...record}=row;
        if (row.stage==='ready'||row.stage==='connected') {
          const tool=tools.find(t=>t.id===row.toolId);
          if (tool?.remote) {
            if (staleRemote(row,now())) {
              record.stage='stale';record.detail='请让当前 Agent 重新检查查询权限。';
            }
          } else if (!tool || stamp!==(await locate(tool))?.stamp) {
            record.stage='stale'; record.detail='安装已变化，请重新测试。';
          }
        }
        rows.push(record);
      }
      return {agents,tools:available,results:rows,suggestions,active:[...jobs.keys()]};
    },
    offer:offerFor,
    tripStatus(connection) {
      if(!connection?.connectionId)return;
      const target=targets().find(t=>t.connectionId===connection.connectionId && t.tool===connection.tool);
      const row=target && results.get(scope(target,'trip-mcp'));
      if(row?.stage==='ready' && staleRemote(row,now()))return 'stale';
      return row?.stage;
    },
    setSuggestions(value) {
      if(typeof value!=='boolean') throw Error('提醒选项无效。');
      suggestions=value;
      if(!value) offers.clear(); else refusals.clear();
      update({type:'suggestion'});
    },
    dismiss(offerId) {
      const offer=offerFor();
      if(!offer || offer.offerId!==offerId) return;
      const id=scope(offer,offer.tool.id);
      offers.delete(id); refusals.set(id,now()+86400000);
      update({type:'suggestion'});
    },
    start(input) {
      const tool=tools.find(item=>item.id===input?.toolId), target=targetFor(input);
      if (!tool || !target || (tool.existingOnly && input.action!=='test') || !canStart() || !['install','test'].includes(input.action) ||
          typeof input.requestId!=='string' || !/^[a-f0-9-]{36}$/u.test(input.requestId)) throw Error('工具或 Agent 连接已变更，请重新选择。');
      const configure=input.configureBrowser===true;
      if(configure&&(tool.id!=='ego-lite'||typeof configureBrowser!=='function'))throw Error('无法配置此工具的浏览器规则。');
      const id=scope(target,tool.id), last=results.get(id);
      if (last?.requestId===input.requestId && last.action===input.action) return;
      if (jobs.has(tool.id)) throw Error('此工具正在处理，请等本次操作结束。');
      if (input.offerId) {
        const offer=offerFor();
        if (!offer || offer.offerId!==input.offerId || id!==scope(offer,offer.tool.id) ||
            input.action!==((offer.tool.present||offer.tool.existingOnly)?'test':'install')) throw Error('这条建议已失效，请在工具库中重新确认。');
      }
      const job={target,tool,configure,directory:liveConnection(target)?.projectPath,action:input.action,requestId:input.requestId,startedAt:now(),dispatchId:randomUUID(),
        stage(stage) {
          if (jobs.get(tool.id)!==job || job.settling || (job.cancel && stage!=='stopping') || job.current===stage) return;
          job.current=stage;
          save(target,tool,job,{stage}); update({type:'progress',stage});
        },
        onEnd(end) {
          if(job.end || job.settling) return;
          job.end=end;
          if (job.accepted) void evaluate(job,end);
        }};
      offers.delete(id); refusals.delete(id);
      jobs.set(tool.id,job);
      try { job.stage('sending'); }
      catch (error) { jobs.delete(tool.id); throw error; }
      job.timer=setTimeout(()=>cancel(job,true),deadline);
      job.timer.unref?.();
      void dispatch(job);
    },
    async control(runId,action,payload) {
      // Standalone operations have no project task. Only a live job may answer its own native request.
      const run=runtime.read(runId), job=jobs.get(run.toolkitId);
      if (!job || job.runId!==runId || job.dispatchId!==run.dispatchId || job.target.connectionId!==run.connectionId ||
          job.settling || job.cancel) throw Error('这次工具操作已结束。');
      if (action==='stop' || action==='cancel') {cancel(job);return {ok:true};}
      if (action!=='reply' || typeof payload?.requestId!=='string' || !payload.requestId ||
          typeof payload.requestToken!=='string' || !payload.requestToken) throw Error('请核对源 Agent 的当前请求。');
      await runtime.control(runId,action,payload);
      return {ok:true};
    },
    stop(requestId) {
      const job=[...jobs.values()].find(row=>row.requestId===requestId);
      if (!job) return;
      cancel(job);
    },
    dispose() {unsubscribe();unsubscribeAssists?.();for(const job of jobs.values())clearTimeout(job.timer);jobs.clear();}
  };
}
