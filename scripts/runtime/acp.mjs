import {acpTravelServers} from '#travel-mcp';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const agents = new Map([
  ['hermes', {name:'hermes-agent', label:'Hermes', args:['acp']}],
  ['antigravity', {name:'Antigravity ACP Server', label:'Antigravity', args:['acp','--process-per-session']}],
]);
export const acpAgent = tool => agents.get(tool);

// Some agy versions finish a quota refusal as an ordinary end_turn. Match the
// complete provider banner only, never a partial stream, quote or explanation.
export const acpQuotaNotice = (tool, text) => tool==='antigravity' && typeof text==='string' &&
  text.length<=320 && /^⚠\uFE0F?\s+Individual quota reached\.\s+Please upgrade your subscription to increase your limits\.(?:\s+Resets in (?:\d{1,5}[dhms]){1,4}\.)?$/u.test(text.trim());

export async function initializeAcp(rpc, tool, timeout) {
  const agent = agents.get(tool);
  const info = await rpc.call('initialize', {
    protocolVersion:1, clientInfo:{name:'quandeck',title:'QuanDeck',version:'1.0.0'},clientCapabilities:{},
  },timeout);
  if (info?.protocolVersion !== 1 || info.agentInfo?.name !== agent.name)
    throw new Error('CLI 未返回受支持的 ' + agent.label + ' ACP 协议');
  rpc.protocol = tool + '-acp';
  rpc.httpMcp = info.agentCapabilities?.mcpCapabilities?.http === true;
  rpc.canLoadSession = info.agentCapabilities?.loadSession === true;
  rpc.turnUsage = tool === 'hermes' || info.agentCapabilities?._meta?.antigravity?.turnUsage === true;
  const version = info.agentInfo.version;
  if (typeof version === 'string' && /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(version)) rpc.cliVersion = version;
}

export async function openAcpSession(rpc, connection, sessionId, approvalMode, probe=false) {
  const agent = agents.get(connection.tool);
  const params = {cwd:connection.projectPath, mcpServers:!probe&&rpc.httpMcp?acpTravelServers():[]};
  if (sessionId && !rpc.canLoadSession) throw new Error('当前 ' + agent.label + ' 版本不支持恢复会话');
  try {
    const result = sessionId
      ? await rpc.call('session/load',{...params,sessionId})
      : await rpc.call('session/new',params);
    if (sessionId && result?.sessionId && result.sessionId !== sessionId)
      throw new Error(agent.label + ' 返回的会话与原记录不一致');
    const id = sessionId ?? result?.sessionId;
    if (typeof id !== 'string' || !id.trim() || id.length > 512)
      throw new Error(agent.label + ' 未返回真实会话 ID');
    // Hermes advertises its reversible edit policy per session. A process-wide
    // command grant can survive session/load and cannot be revoked over ACP.
    if (connection.tool === 'hermes' && approvalMode && result?.modes) {
      const modeId = approvalMode === 'full' ? 'dont_ask' : 'default';
      const {currentModeId, availableModes} = result.modes;
      if (currentModeId !== modeId) {
        if (availableModes?.some(mode => mode.id === modeId))
          await rpc.call('session/set_mode', {sessionId:id, modeId});
        else if (currentModeId === 'dont_ask')
          throw Object.assign(new Error('Hermes 无法恢复人工审批，消息尚未发送。请更新 Hermes 或新建会话。'), {notSent:true});
      }
    }
    const model = result?.models?.currentModelId;
    return {id, ...(typeof model === 'string' && model.trim() && model.length <= 200 && {model})};
  } catch (error) {
    if (connection.tool==='hermes' && (error?.rpcCode===-32603 || /连接准备超时|control_timeout|gateway.*(?:inaccessible|unavailable|timed? out|not ready)/i.test(error?.message))) {
      const slow=/超时|timeout|timed? out/i.test(error.message);
      const message=slow?'Hermes 创建会话超时。':'Hermes 未能打开会话。';
      throw Object.assign(new Error(message+'消息尚未发送，请检查 Hermes 的网关状态后重试。'),
        {code:'HERMES_SESSION_UNAVAILABLE',incident:slow?'connection_timeout':'protocol',notSent:true});
    }
    if (connection.tool === 'antigravity' && (error?.rpcCode === -32000 || /authenticat|unauthorized|sign[ -]?in|log[ -]?in|credentials|登录/i.test(error?.message)))
      throw new Error('请先在终端运行 agy login 完成登录，再测试连接。');
    throw error;
  }
}

// Test settings in a fresh empty directory. No user data, project messages,
// cached conversations, or permission grants are involved in this round trip.
export async function probeAntigravity(connection, initialize, options) {
  const projectPath = await mkdtemp(join(tmpdir(),'quandeck-agy-'));
  const target = {...connection, projectPath};
  let rpc, session, text = '';
  try {
    rpc = await initialize(target,{
      ...options,
      onNotification(method, params) {
        if (!session || method !== 'session/update' || params.sessionId !== session.id) return;
        const {update} = params;
        if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text' && typeof update.content.text === 'string')
          text = (text + update.content.text).slice(0,1024);
      },
      onRequest(message) {
        if (message.method === 'session/request_permission') rpc?.reply(message.id,{outcome:{outcome:'cancelled'}});
        else rpc?.reject(message.id);
      },
    });
    session = await openAcpSession(rpc,target,undefined,undefined,true);
    const result = await rpc.call('session/prompt',{sessionId:session.id,prompt:[
      {type:'text',text:'Connection test from QuanDeck. Reply with exactly {"reply":"hello"}. Do not call any tools or perform other work.'},
    ]},60000);
    if(result?.stopReason==='end_turn' && acpQuotaNotice(connection.tool,text))throw new Error('Antigravity 额度不足');
    let reply;
    try { reply = JSON.parse(text.trim()); } catch {}
    if (result?.stopReason !== 'end_turn' || reply?.reply !== 'hello' || Object.keys(reply).length !== 1)
      throw new Error('Antigravity 试发回复未通过校验');
    return session.model;
  } finally {
    try { await rpc?.close(); } finally { await rm(projectPath,{recursive:true,force:true}); }
  }
}
