import {codexTravelServers} from '#travel-mcp';

// These preferences are read from the desktop host. Dispatch payloads and project
// imports cannot select a broader permission policy.
export function codexApprovalPolicy(mode) {
  switch (mode) {
    case 'manual':
      return { approvalPolicy: 'on-request', approvalsReviewer: 'user', sandbox: 'workspace-write' };
    case 'ai':
      return { approvalPolicy: 'on-request', approvalsReviewer: 'auto_review', sandbox: 'workspace-write' };
    case 'full':
      return { approvalPolicy: 'never', approvalsReviewer: 'user', sandbox: 'danger-full-access' };
    default:
      throw new Error('请选择有效的 Codex 工具授权方式');
  }
}

export function checkCodexApprovalReceipt(mode, response) {
  const policy = codexApprovalPolicy(mode);
  const sandbox = response?.sandbox?.type;
  const reviewer = response?.approvalsReviewer;
  // Pre-reviewer clients omitted receipt fields. Only the historical manual
  // configuration is compatible with their original handshake.
  if (mode === 'manual' && response && (!sandbox || sandbox === 'workspaceWrite' || sandbox === 'readOnly') &&
      (!reviewer || reviewer === 'user') && (!response.approvalPolicy || response.approvalPolicy === 'on-request')) return;
  if (response?.approvalPolicy === policy.approvalPolicy && (
    mode === 'ai' && ['auto_review', 'guardian_subagent'].includes(reviewer) && sandbox === 'workspaceWrite' ||
    mode === 'full' && sandbox === 'dangerFullAccess'
  )) return;
  throw Object.assign(new Error('Codex 未确认所选工具授权方式，本次内容未发送。请检查本机 Codex 版本和托管权限，或在「设置 → 工具授权」切换为人工逐次审批后重试。'), {codexPreflight:true});
}

// Apply an explicit host choice at the provider boundary. Even in full mode
// a live source request still needs its own response from the user.
export async function openCodexThread(rpc, method, params, mode, settings) {
  // Only user sessions come through this boundary. Passive connectivity and
  // isolated system probes keep their existing empty server sets.
  if(params.cwd){
    const {config}=await (settings??rpc.call('config/read',{includeLayers:false,cwd:params.cwd},900).catch(()=>null))??{};
    if(config&&typeof config==='object'&&!Array.isArray(config)&&
        (config.mcp_servers==null||typeof config.mcp_servers==='object'&&!Array.isArray(config.mcp_servers))){
      params={...params,config:{...codexTravelServers(config.mcp_servers),...params.config}};
    }
  }
  if (mode === undefined) return rpc.call(method, params);
  let session;
  try {
    session = await rpc.call(method, {...params, ...codexApprovalPolicy(mode)});
  } catch (error) {
    if (/unknown (field|variant).*(approval|reviewer|sandbox|auto_review|danger.full.access)|unsupported.*reviewer/i.test(error.message))
      throw Object.assign(new Error('本机 Codex 不支持所选工具授权方式，本次内容未发送。请更新 Codex，或在「设置 → 工具授权」选择人工逐次审批。'), {codexPreflight:true});
    throw error;
  }
  checkCodexApprovalReceipt(mode, session);
  return session;
}
