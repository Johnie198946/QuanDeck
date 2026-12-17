import { createHash } from 'node:crypto';

const policies = { codex: 'read-only-isolated', claude: 'sdk-tools-disabled', dsh: 'isolated-no-tool-plugins' };
export function configuredAnalysisConnection(profiles, connections, agentId) {
  const profile = agentId === undefined ? profiles?.[0]
    : profiles?.find(entry => (entry.agentId || entry.tool) === agentId);
  return profile?.connectionId && connections.find(row=>row.connectionId===profile.connectionId && row.tool===profile.tool && Object.hasOwn(policies,row.tool));
}
export function isAnalysisReceipt(receipt, request, contextPolicy = 'new-isolated-session') {
  const linkPolicies = {codex:'native-web-search', claude:'native-web-fetch'};
  const selection = request.kind === 'note-question' && request.noteThread?.selectionSession;
  const search = request.kind === 'guide-photos' || request.kind === 'flight-lookup' || (selection && request.noteAgentWeb);
  const expectedPolicy = request.agentRelay ? 'agent-defaults' : search && request.tool !== 'dsh'
    ? 'native-web-search' : selection && request.noteLinks?.length
    ? linkPolicies[request.tool] ?? policies[request.tool] : policies[request.tool];
  return receipt?.requestId===request.requestId && receipt.projectId===request.projectId && receipt.connectionId===request.connectionId &&
    receipt.tool===request.tool && typeof receipt.sourceSessionId==='string' && !!receipt.sourceSessionId.trim() &&
    receipt.contextPolicy===contextPolicy && Object.hasOwn(policies,request.tool) && receipt.toolPolicy===expectedPolicy;
}

export const profileKey = connection => connection && createHash('sha256')
  .update(JSON.stringify([connection.tool, connection.connectionId, connection.model ?? null])).digest('hex');

export function questionRequest({kind, requestId, projectId, connection, prompt, agentRelay, noteThread, projectResearch, noteLinks, noteImages, noteAgentWeb}) {
  return {
    kind, requestId, projectId, connectionId:connection.connectionId, tool:connection.tool,
    prompt, noteThread, timeoutMs:120000, ...(agentRelay && {agentRelay:true}),
    ...(projectResearch && {projectResearch:true}),
    ...(noteAgentWeb && {noteAgentWeb:true}),
    ...(noteLinks?.length && {noteLinks}),
    ...(noteImages?.length && {noteImages}),
  };
}

/** Session restoration belongs to the project thread. Note follow-ups can also replay. */
export function questionAnswer(request, receipt, followUp = false) {
  const project = request.kind === 'project-chat';
  let mode, allowed;
  if (project) {
    mode = receipt?.projectConversation;
    allowed = ['new', 'resumed', 'restored'];
  } else {
    mode = receipt?.noteConversation ?? 'new';
    allowed = request.noteThread.selectionSession ? ['new', 'resumed'] : followUp ? ['resumed', 'replayed'] : ['new'];
  }
  const isolation = request.agentRelay ? (mode === 'resumed' ? 'resumed-agent-session' : 'new-agent-session') : mode === 'resumed' ? 'resumed-isolated-session' : 'new-isolated-session';
  if (!allowed.includes(mode) || !isAnalysisReceipt(receipt, request, isolation) ||
      typeof receipt.output?.answer !== 'string' || !receipt.output.answer.trim()) {
    throw Error(project ? '未收到本项目会话的有效回复，请重试。' : '没有收到这次提问的回答，请重试');
  }
  return receipt.output.answer;
}

export const isQuestionRequestId = id => typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);

// The requester can cancel only an invocation that its own desktop window admitted.
// Keep the IPC receipt coupled to the settled operation, including provider cleanup.
export function createAssistantRequests() {
  const pending = new Map();
  return {
    async run(owner, id, operation) {
      if (!isQuestionRequestId(id) || pending.has(id))
        throw Error('无效或重复的项目助手请求');
      const controller = new AbortController();
      const done = Promise.resolve().then(() => operation(controller.signal));
      pending.set(id, { owner, controller, done });
      try { return await done; }
      finally { pending.delete(id); }
    },
    async stop(owner, id) {
      const entry = pending.get(id);
      if (!entry || entry.owner !== owner) return { requestId:id, stopped:false };
      const reason = Object.assign(Error('本次项目助手请求已停止'), {code:'SYSTEM_USER_CANCELLED'});
      entry.controller.abort(reason);
      try { await entry.done; }
      catch (failure) {
        if (failure?.code === reason.code) return { requestId:id, stopped:true };
        throw failure;
      }
      return { requestId:id, stopped:false };
    },
  };
}
