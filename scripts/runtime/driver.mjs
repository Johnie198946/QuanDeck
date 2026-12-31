import { acpAgent, acpQuotaNotice, initializeAcp, openAcpSession } from './acp.mjs';
import { codexSessionModel } from './codex-model.mjs';
import { parallelOutputNames, prepareTaskWorktree, sameGitPath, taskWorktreeInstructions, verifyTaskWorktree } from './task-worktree.mjs';
import { openCodexThread } from './codex-approval-mode.mjs';
import { approvalChoices, chooseApproval, publicApprovalChoices } from './approval-options.mjs';
import { discussionTurnMessage } from './discussion-style.mjs';
/** Real newline JSON-RPC runtimes. No task progress is inferred from elapsed time. */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { scanDshSessions, scanCodexSessions } from './discovery.mjs';
import { createClaudeRuntime, scanClaudeSessions } from './claude.mjs';
import { createWorkBuddyRuntime, workBuddyInvocation } from './workbuddy.mjs';
import { createSystemAssistant, projectFileInstructions } from './system-assistance.mjs';
import { probeDshVersion } from './dshVersion.mjs';
import { classifyIncident, incidentMetadata, redactDiagnostic, codexHttpsFallback } from './health.mjs';
import { resolveDshDefaults } from './dshDefaults.mjs';
import { readDshModelConfig } from './dsh-model-source.mjs';

const permissionRequest = request => request.method === 'approval/request' || request.method === 'session/request_permission' || /requestApproval$/.test(request.method);
const pendingRequestStatus = run => [...run.requests.values()].some(permissionRequest) ? 'waiting_permission' : run.requests.size ? 'waiting_reply' : undefined;
const canResolveRequest = run => !run.stopping && run.rpc && !run.rpc.closed && !run.turnEnded && ['running', 'waiting_permission', 'waiting_reply'].includes(run.status);
const textBlocks = blocks => Array.isArray(blocks) ? blocks.filter(b => b.type === 'text').map(b => b.text || '').join('') : '';
const canonical = value => Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']' : value && typeof value === 'object' ? '{' + Object.keys(value).filter(key => value[key] !== undefined).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}' : JSON.stringify(value);
const dispatchIdentity = input => canonical(Object.fromEntries(['relay','dispatchId','connectionId','projectId','taskId','workItemId','parallelGroupId','masterTurn','agentId','prompt','title','purpose','sourceSessionId','resumeFromRunId','collaboration','noteImageIds'].filter(key => input[key] !== undefined).map(key => [key,input[key]])));
const taskIdentity = input => canonical([input.projectId ?? '', input.taskId ?? '', input.workItemId ?? '']);
const ownershipError = message => Object.assign(new Error(message), { rejected: true });
const RC2_RESTART_REASON = '此 DSH 版本不能恢复已关闭的会话。记录已保留，请新建执行或在 DSH 原界面继续。';
const reportedTokens = usage => {
  if (!usage || typeof usage !== 'object') return null;
  const valid = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  if (valid(usage.totalTokens)) return usage.totalTokens;
  const input = usage.inputTokens ?? usage.input, output = usage.outputTokens ?? usage.output;
  if (!valid(input) || !valid(output)) return null;
  const cacheRead = usage.cacheReadTokens ?? 0, cacheWrite = usage.cacheWriteTokens ?? 0;
  return valid(cacheRead) && valid(cacheWrite) ? input + output + cacheRead + cacheWrite : null;
};
const unknownResume = '上次继续执行尚未收到源端回执，请打开原会话核对进度。';
function resumeIssue(run) {
  if ((run.protocol ?? run.connection.protocol) === 'legacy-rc2') return RC2_RESTART_REASON;
  if (run.requests.size || run.status === 'waiting_permission') return '请先处理当前授权或问题，再继续执行。';
  if (run.acceptance !== 'acknowledged') return '原任务尚无受理回执，请打开原会话核对。';
  if (run.resumePending) return unknownResume;
  if (['done', 'cancelled'].includes(run.status)) return '这项执行已结束。';
  if (!['paused', 'failed'].includes(run.status)) return '任务当前没有暂停，不能重复恢复。';
}
const runtimeControls = run => {
  if (run.acceptance === 'rejected' && run.stoppedConfirmed && !run.acceptedAt)
    return { canResume: false, canReply: false, reason: 'Agent 未受理此次派发，可从原任务重试发送。' };
  const terminal = ['done', 'cancelled'].includes(run.status);
  const live = run.rpc && !run.rpc.closed && !run.stopping;
  const legacy = (run.protocol ?? run.connection.protocol) === 'legacy-rc2';
  if (legacy) return { canResume: false, canReply: !!live && !terminal && !['running', 'queued'].includes(run.status), ...(!live && !terminal ? { reason: RC2_RESTART_REASON } : {}) };
  const reason = resumeIssue(run);
  return { canResume: !reason, canReply: !terminal, ...(reason && ['paused', 'failed'].includes(run.status) ? {reason} : {}) };
};
const operationDetails = (value, cwd) => {
  const source = value && typeof value === 'object' ? value : {};
  return [...(cwd ? [`目录：${cwd}`] : []), ...['command', 'cmd', 'file_path', 'path', 'cwd', 'blockedPath', 'scope', 'grantRoot'].filter(key => source[key] != null).map(key => `${key}: ${Array.isArray(source[key]) ? source[key].join(' ') : String(source[key])}`)].join('\n').replace(/(?:(?<![\w-])sk-[\w-]{12,}|Bearer\s+\S+)/gi, '[redacted]').replace(/((?:API[_-]?KEY|TOKEN|PASSWORD|SECRET)\s*[=:]\s*)[^\s]+/gi, '$1[redacted]').slice(0, 8000);
};
const safeError = redactDiagnostic;
export function createRpcProcess(invocation, { cwd, spawnProcess = spawn, onNotification = () => {}, onRequest = () => {}, onExit = () => {} } = {}) {
  const child = spawnProcess(invocation.binary, invocation.args, { cwd, shell: false, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...invocation.env } });
  const pending = new Map(); const decoder = new StringDecoder('utf8'); let buffer = '', sequence = 0, closed = false, exited = false, closing;
  const exit = new Promise(resolve => { const done = () => { exited = true; resolve(); }; child.once('exit', done); child.once('close', done); });
  const waitExit = async ms => { let timer; try { await Promise.race([exit, new Promise(resolve => { timer = setTimeout(resolve, ms); })]); } finally { clearTimeout(timer); } };
  const write = value => { if (closed || child.stdin.destroyed) throw new Error('源端连接已关闭'); child.stdin.write(JSON.stringify(value) + '\n'); };
  const fail = error => { if (closed) return; closed = true; for (const waiter of pending.values()) { clearTimeout(waiter.timer); waiter.reject(error); } pending.clear(); onExit(error); };
  child.on('error', error => fail(new Error(`无法启动命令行工具：${safeError(error)}`)));
  child.on('exit', code => fail(new Error(`源端进程已退出（${code ?? 'signal'}）`)));
  child.stdin.on('error', error => fail(error)); child.stderr.on('data', () => {});
  child.stdout.on('data', chunk => {
    buffer += decoder.write(chunk);
    if (buffer.length > 8 * 1024 * 1024) { fail(new Error('源端协议帧超过 8 MB')); child.kill(); return; }
    let at;
    while ((at = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, at); buffer = buffer.slice(at + 1);
      let message; try { message = JSON.parse(line); } catch { continue; }
      if (message.method) {
        if (message.id !== undefined) onRequest(message);
        else onNotification(message.method, message.params ?? {});
      } else {
        const waiter = pending.get(message.id); if (!waiter) continue;
        pending.delete(message.id); clearTimeout(waiter.timer);
        if (message.error) waiter.reject(Object.assign(new Error(safeError(message.error)), {
          sourceRejected: true, rpcCode: Number.isInteger(message.error.code) ? message.error.code : undefined,
        }, incidentMetadata(message.error)));
        else waiter.resolve(message.result);
      }
    }
  });
  return {
    child, get closed() { return closed; },
    call(method, params = {}, timeout = 30000) {
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = timeout ? setTimeout(() => {
          pending.delete(id);
          const setup = ['initialize', 'config/read', 'account/read', 'model/list', 'thread/start', 'thread/resume', 'session/new', 'session/load', 'session/resume'].includes(method);
          reject(new Error(setup ? `Agent 连接准备超时（${method}）` : `源端 ${method} 超时，受理结果未知`));
        }, timeout) : null;
        pending.set(id, { resolve, reject, timer });
        try { write({ jsonrpc: '2.0', id, method, params }); } catch (error) { pending.delete(id); clearTimeout(timer); reject(error); }
      });
    },
    notify(method, params) { write({ jsonrpc: '2.0', method, params }); },
    reply(id, result) { write({ jsonrpc: '2.0', id, result }); },
    reject(id, message = '此请求未获用户处理') { write({ jsonrpc: '2.0', id, error: { code: -32601, message } }); },
    async close(method) {
      if (closing) return closing;
      closing = (async () => {
        if (exited) return;
        if (!closed && method) { try { await this.call(method, {}, 5000); } catch {} }
        if (!child.stdin.destroyed) child.stdin.end();
        // rc.2 acknowledges shutdown before asynchronously flushing its session store.
        await waitExit(1500);
        if (!exited) { child.kill(); await waitExit(1000); }
        if (!exited) { child.kill('SIGKILL'); await waitExit(1000); }
        if (!exited) throw new Error('源端进程尚未退出，请核对执行状态');
      })();
      return closing;
    },
  };
}

/** Supports JS CLI entries explicitly, including paths containing spaces; never a shell command string. */
export async function runtimeInvocation(connection, args, commandInvocation) {
  if (connection.tool === 'workbuddy') return workBuddyInvocation(connection, args);
  if (/\.[cm]?js$/i.test(connection.binary)) return { binary: connection.nodePath || process.execPath, args: [connection.binary, ...args], env: connection.nodePath ? {} : { ELECTRON_RUN_AS_NODE: '1' } };
  return commandInvocation ? commandInvocation(connection.binary, args, process.platform, { nodePath: connection.nodePath }) : { binary: connection.binary, args };
}

export async function initializeRuntime(connection, options = {}) {
  if (connection.tool === 'workbuddy') return createWorkBuddyRuntime(connection, options);
  if (connection.tool === 'claude') {
    if (/\.(cmd|bat)$/i.test(connection.binary)) {
      const invocation = await runtimeInvocation(connection, [], options.commandInvocation);
      if (!invocation.args?.length || !/\.[cm]?js$/i.test(invocation.args[0])) throw new Error('请使用 Claude 原生可执行文件，或已验证的 npm CLI.js 与 Node 路径');
      return createClaudeRuntime({ ...connection, binary: invocation.args[0], nodePath: invocation.binary }, options);
    }
    return createClaudeRuntime(connection, options);
  }
  if (!acpAgent(connection.tool) && !['dsh', 'codex'].includes(connection.tool)) throw new Error('此工具未提供已适配的执行协议');
  let dshVersion, dshDefaults, modelConfig;
  const modelPatches = async () => {
    modelConfig = connection.dshModelConfig ? await readDshModelConfig(connection.dshModelConfig, { storageDir: options.modelConfigDirectory }) : undefined;
    return modelConfig ? ['--patch', modelConfig.path] : [];
  };
  if (connection.tool === 'dsh') {
    // A persisted private snapshot must validate before even the version/config probe starts.
    await modelPatches();
    // Revalidate persisted connections at every process start; stale 0.5.1 receipts cannot bypass the gate.
    dshVersion = await probeDshVersion(await runtimeInvocation(connection, ['--version'], options.commandInvocation), { cwd: connection.projectPath });
    if (dshVersion.blocked) throw new Error(dshVersion.note);
    if (options.resuming && dshVersion.protocol === 'legacy-rc2') throw Object.assign(new Error(RC2_RESTART_REASON), { protocol: dshVersion.protocol });
    const patches = await modelPatches();
    dshDefaults = options.dshDefaults ?? await resolveDshDefaults(modelConfig ? { ...connection, provider: undefined, model: undefined } : connection, await runtimeInvocation(connection, ['sdk', ...patches, '--dump-config'], options.commandInvocation), { execute: options.execute });
    if (modelConfig && ['provider', 'model', 'reasoningEffort'].some(key => dshDefaults[key] !== modelConfig[key])) throw new Error('DSH 模型快照未在 SDK 配置中生效，请重新选择模型来源并测试连接');
  }
  const overrides = connection.tool === 'codex' ? Object.entries(options.configOverrides ?? {}).flatMap(([key, value]) => ['-c', `${key}=${JSON.stringify(value)}`]) : [];
  // The chosen Mac profile can ask Codex itself to honor system network
  // settings. No proxy URI, credentials or environment variables are copied.
  if (connection.tool==='codex' && connection.codexSystemProxy===true && process.platform==='darwin')
    overrides.push('--enable','respect_system_proxy');
  const acp = acpAgent(connection.tool);
  const args = acp ? [...acp.args] : connection.tool === 'dsh'
    ? ['sdk', ...await modelPatches(), ...(options.dshPatch ? ['--patch', options.dshPatch] : [])]
    : [...overrides, 'app-server', '--stdio'];
  if (connection.tool === 'antigravity' && options.approvalMode === 'full')
    args.push('--dangerously-skip-permissions');
  const invocation = await runtimeInvocation(connection, args, options.commandInvocation);
  const dshPermission = () => invocation.env?.DSH_PERMISSION_MODE ?? process.env.DSH_PERMISSION_MODE;
  if (connection.tool === 'dsh' && dshVersion.protocol !== 'legacy-rc2' && !options.dshPatch) {
    if (options.approvalMode === 'full')
      invocation.env = {...invocation.env, DSH_PERMISSION_MODE:'danger-full-access'};
    else if (options.approvalMode === 'manual' && dshPermission() === 'danger-full-access')
      invocation.env = {...invocation.env, DSH_PERMISSION_MODE:'workspace-write'};
  }
  const rpc = createRpcProcess(invocation, { ...options, cwd: connection.projectPath });
  options.onClient?.(rpc);
  try {
    if (connection.tool === 'dsh') {
      rpc.dshFullAccess = dshPermission() === 'danger-full-access';
      rpc.protocol = dshVersion.protocol; rpc.cliVersion = dshVersion.cliVersion;
      const result = await rpc.call('initialize', { cwd: connection.projectPath, ...dshDefaults, ...(rpc.protocol === 'legacy-rc2' ? {} : { approvalRequests: true, capabilities: { userQuestions: true } }) });
      if (result?.serverInfo?.name !== 'deepseek-harness-sdk-runtime') throw new Error('CLI 返回的不是 DeepSeek Harness SDK 协议');
      rpc.sourceModel = { provider: dshDefaults.provider, model: dshDefaults.model };
    } else if (acpAgent(connection.tool)) {
      await initializeAcp(rpc,connection.tool,options.initializeTimeoutMs);
    } else {
      await rpc.call('initialize', { clientInfo: { name: 'quandeck', title: 'QuanDeck', version: '0.7.3' }, capabilities: { experimentalApi: true } }, options.initializeTimeoutMs);
      rpc.notify('initialized', {});
    }
    return rpc;
  } catch (error) { await rpc.close(); throw error; }
}

export function createRuntimeDriver({ getConversationDirectory, markdownContext, getConnection, getCodexApprovalMode = () => undefined, getAgentApprovalMode = () => 'manual', getCodexBrowserMode = () => 'auto', findEgoBrowser = async () => null, commandInvocation, spawnProcess, onEvent, onReplyPreview, onModelFallback, initialRuns = [], saveRuns, initialNoteThreads, saveNoteThreads, onPersistenceError, initialBlockedProjectIds = [], systemSdk, modelConfigDirectory, beforeStart, fallbackConnections = () => [], now = () => Date.now(), stallAfterMs = 180000, monitorEveryMs = 15000 } = {}) {
  const approvalModeFor = run => {
    if (run.connection.tool === 'codex') return getCodexApprovalMode() ?? (run.input.relay ? undefined : 'manual');
    if (run.connection.tool === 'dsh' && (run.protocol ?? run.connection.protocol) === 'legacy-rc2') return;
    return getAgentApprovalMode(run.connection.tool);
  };
  const runs = new Map(), listeners = new Set(), dispatches = new Map(), admissions = new Map(), blockedProjects = new Set(initialBlockedProjectIds), transitions = new Set();
  // History and runs waiting for a human cannot stall. Only a live RPC
  // in a runnable state needs a health clock, shared by all such runs.
  const monitored = new Set();
  let healthTimer, closing = false;
  function updateMonitor(run) {
    const eligible = !closing && !run.stopping && run.rpc && !run.rpc.closed && !run.requests.size &&
      (run.status === 'queued' || run.status === 'running') && runs.get(run.runId) === run;
    if (eligible) monitored.add(run);
    else monitored.delete(run);
    if (!monitored.size && healthTimer) {
      clearInterval(healthTimer);
      healthTimer = undefined;
    } else if (monitored.size && !healthTimer && monitorEveryMs > 0) {
      healthTimer = setInterval(inspectHealth, monitorEveryMs);
      healthTimer.unref?.();
    }
    return eligible;
  }
  const assertProjectOpen = projectId => { if (blockedProjects.has(projectId)) throw Object.assign(new Error("项目正在删除，未启动新的执行"), {rejected:true}); };
  // A task can have several execution receipts. Only its latest admitted attempt may operate the source thread.
  const sourceOwner = (connection, sessionId) => [...runs.values()].reverse().find(run =>
    run.connection.tool === connection.tool && run.connection.connectionId === connection.connectionId &&
    run.sessionId === sessionId && (run.acceptance !== 'rejected' || admissions.has(run.input.dispatchId)));
  const assertSourceOwner = (run, sessionId = run.sessionId) => {
    const owner = sourceOwner(run.connection, sessionId);
    if (owner && owner !== run) throw ownershipError('SOURCE_SESSION_OWNED：源会话已有其他执行记录，请打开当前任务');
  };
  const system = createSystemAssistant({ getConversationDirectory, markdownContext, getConnection, getCodexApprovalMode, getAgentApprovalMode, commandInvocation, spawnProcess, initializeRuntime, runtimeInvocation, sdk: systemSdk, modelConfigDirectory, onModelFallback, initialNoteThreads, saveNoteThreads });
  const assistanceListeners=new Set();
  for(const id of blockedProjects)system.blockProject(id);
  const snapshot = run => ({ ...run.input,
    ...(run.masterTurn && {activeMasterTurn:run.masterTurn,masterDelivery:!!run.masterDelivery}),
    ...(run.nodeReleased && {nodeReleased:true}),runId: run.runId, sessionId: run.sessionId, connectionId: run.connection.connectionId, projectPath: run.taskWorkspace?.directory ?? run.connection.projectPath, ...(run.taskWorkspace ? {taskWorkspace:run.taskWorkspace} : {}), protocol: run.protocol ?? run.connection.protocol, controls: runtimeControls(run), status: run.status, acceptedAt: run.acceptedAt, acceptance: run.acceptance, tool: run.connection.tool, provider: run.effectiveProvider, model: run.effectiveModel, ...(run.modelSource && {modelSource:run.modelSource}), sequence: run.sequence, events: run.events, tokens: run.tokens, ...(run.threadTokenBase !== undefined ? {threadTokenBase:run.threadTokenBase} : {}), ...(run.threadTokenTotal !== undefined ? {threadTokenTotal:run.threadTokenTotal} : {}), lastReply: run.lastReply, resumePending: !!run.resumePending, health: run.health, fallback: run.fallback, originalConnectionId: run.input.originalConnectionId, stoppedConfirmed: !!run.stoppedConfirmed });
  let persistenceError = null, persistenceWrite = Promise.resolve();
  const failedPersistence = error => {
    if (persistenceError) return;
    persistenceError = safeError(error);
    try { onPersistenceError?.(error); } catch {}
    for (const run of runs.values()) {
      if (['done', 'cancelled', 'failed', 'paused'].includes(run.status)) continue;
      run.stopping = true;
      for (const id of run.requests.keys()) emit(run, { requestResolved: id });
      run.requests.clear();
      void run.rpc?.close(run.connection.tool === 'dsh' ? 'shutdown' : undefined).catch(() => {});
      emit(run, { status: 'paused', error: '本地记录保存失败，已停止源执行；请释放磁盘空间后重试保存' });
    }
  };
  const persist = () => {
    if (persistenceError) return;
    try { const result = saveRuns?.([...runs.values()].map(snapshot)); if (result?.then) persistenceWrite = Promise.resolve(result).catch(failedPersistence); }
    catch (error) { failedPersistence(error); }
  };
  const emit = (run, fields, activity = true) => {
    if (runs.get(run.runId) !== run) return; // Removed runs cannot recreate persisted copies.
    // Source activity must not hide another outstanding permission or question.
    if (fields.status === 'running' && run.requests.size) fields = { ...fields, status: pendingRequestStatus(run) };
    run.health ||= { lastActivityAt: new Date(now()).toISOString() };
    if (activity) {
      const progress = (fields.message && fields.message.role !== 'user') || fields.reply || typeof fields.tokens === 'number' && (run.tokens == null || fields.tokens > run.tokens) || fields.step || fields.child || fields.log || fields.request || fields.turnCompleted === true;
      if (progress || fields.message?.role === 'user' && run.health.incident?.status !== 'open') run.health.lastActivityAt = new Date(now()).toISOString();
      const incident = run.health.incident;
      if (progress && incident && (incident.status === 'recovering' || incident.status === 'open' && (incident.kind === 'attention' || (run.acceptance === 'acknowledged' && run.rpc && !run.rpc.closed)))) {
        run.health.incident = { ...run.health.incident, status: 'resolved', resolvedAt: new Date(now()).toISOString(), resolvedReason: 'activity_resumed' };
        fields = { ...fields, incident: run.health.incident };
      }
    }
    if (fields.error) {
      const issue = classifyIncident(fields.error, fields.incidentCode);
      const previous = run.health.incident;
      const incident = previous?.status === 'open' && previous.kind === 'failure' && (previous.code === issue.code || issue.code === 'process') ? previous : { ...issue, id: randomUUID(), detectedAt: new Date(now()).toISOString(), status: 'open', kind: 'failure' };
      run.health.incident = incident;
      fields = { ...fields, error: issue.message, diagnostic: safeError(fields.error), incident };
    }
    if (fields.status) run.status = fields.status;
    if (fields.status || fields.request || fields.requestResolved) updateMonitor(run);
    // A provider payload cannot choose the trusted connection/run identity or cursor.
    const event = { ...fields, ...(run.masterTurn && {masterTurn:run.masterTurn}), id: randomUUID(), sequence: ++run.sequence, at: new Date().toISOString(), runId: run.runId, sessionId: run.sessionId, stoppedConfirmed: run.stoppedConfirmed === true };
    run.events.push(event); if (run.events.length > 5000) run.events.shift();
    if (fields.reply) run.lastReply = fields.reply.text;
    if (typeof fields.tokens === 'number') run.tokens = fields.tokens;
    persist(); onEvent?.(event); for (const listener of listeners) listener(event);
    return event;
  };
  const resolveRequest = (run, id) => {
    if (!run.requests.delete(id)) return;
    emit(run, { requestResolved: id, ...(canResolveRequest(run) ? { status: pendingRequestStatus(run) || 'running' } : {}) });
  };
  const stopProcess = async run => {
    const hadLiveProcess = !!run.rpc;
    run.stopping = true;
    updateMonitor(run);
    for (const [id, request] of run.requests) {
      try {
        if (request.method === 'session/request_permission') run.rpc?.reply(request.wireId, {outcome: {outcome: 'cancelled'}});
        else run.rpc?.reject(request.wireId, '用户停止了执行');
      } catch {}
      resolveRequest(run, id);
    }
    if (run.acpTurn && run.rpc && !run.rpc.closed) {
      try { run.rpc.notify('session/cancel',{sessionId:run.sessionId}); } catch {}
    }
    await run.rpc?.close(run.connection.tool === 'dsh' ? 'shutdown' : undefined);
    run.rpc = null;
    run.stoppedConfirmed = !run.input.adopted && (!run.recovered || run.stoppedConfirmed === true || hadLiveProcess); };
  const notification = (run, method, params) => {
    if (run.stopping) return;
    const target = params.threadId || params.sessionId;
    // A follow-up reuses the thread and run. Late Codex items from its previous turn
    // must not restart the activity indicator, publish a reply, or enter its preview.
    if (run.connection.tool === 'codex' && target === run.sessionId &&
        (method.startsWith('item/') || method === 'turn/plan/updated') &&
        (run.turnEnded || (run.turnId && params.turnId && run.turnId !== params.turnId))) return;
    // Retry/error/heartbeat notifications show transport activity, not recovered model progress.
    if (target && (target === run.sessionId || run.knownSessions.has(target)) && ['item/agentMessage/delta','item/reasoning/summaryTextDelta','item/reasoning/textDelta'].includes(method) && typeof params.delta === 'string' && params.delta.length) {
      if (target===run.sessionId && method==='item/agentMessage/delta' && run.input.purpose==='execution' && (!run.masterTurn || run.masterDelivery)) {
        onReplyPreview?.({runId:run.runId,projectId:run.input.projectId,taskId:run.input.taskId,
          itemId:run.input.workItemId,messageId:params.itemId,delta:params.delta});
      }
      run.health ||= {};
      run.health.lastActivityAt = new Date(now()).toISOString();
    }
    if (run.connection.tool === 'workbuddy' && method === 'workbuddy/activity' && target === run.sessionId) {
      run.health.lastActivityAt = new Date(now()).toISOString();
      return;
    }
    if (acpAgent(run.connection.tool)) {
      if (method !== 'session/update' || target !== run.sessionId || !run.acpTurn) return;
      const update = params.update;
      if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
        const text = update.content.text;
        if (typeof text !== 'string' || !text) return;
        // Hermes can replay its full answer. Repeated agy deltas are meaningful.
        if (run.connection.tool === 'hermes' && text === run.acpTurn.text) return;
        run.acpTurn.text += text;
        run.acpTurn.acknowledge();
        run.health.lastActivityAt = new Date(now()).toISOString();
        if (run.input.purpose === 'execution' && (!run.masterTurn || run.masterDelivery)) onReplyPreview?.({
          runId:run.runId,projectId:run.input.projectId,taskId:run.input.taskId,
          itemId:run.input.workItemId,messageId:run.acpTurn.id,delta:text,
        });
      }
      if (['tool_call','tool_call_update'].includes(update?.sessionUpdate) && update.toolCallId) {
        run.acpTurn.acknowledge();
        run.health.lastActivityAt = new Date(now()).toISOString();
        if (update.sessionUpdate === 'tool_call') emit(run,{log:{kind:'tool',label:'正在使用工具'}});
      }
      if (update?.sessionUpdate === 'plan' && Array.isArray(update.entries)) {
        emit(run, { step: { total: update.entries.length, completed: update.entries.filter(entry => entry.status === 'completed').length, label: update.entries.find(entry => entry.status === 'in_progress')?.content || '执行计划' } });
        run.acpTurn.acknowledge();
      }
      return;
    }
    if (method === 'quandeck/event') {
      if (run.connection.tool === 'workbuddy' && params.event.workBuddyTurnTokens !== undefined)
        emit(run, { tokens: (run.tokens ?? 0) + params.event.workBuddyTurnTokens });
      else emit(run, params.event);
      return;
    }
    if (run.connection.tool === 'dsh') {
      if (method === 'session.status' && params.sessionId === run.sessionId && params.status === 'running') emit(run, { status: 'running' });
      if (method === 'session.event') {
        const event = params.event, data = event?.data ?? {};
        if (!event?.type || !run.knownSessions.has(params.sessionId)) return;
        const isRoot = params.sessionId === run.sessionId;
        if (event.type === 'assistant/message') {
          const text = textBlocks(data.message?.content);
          if (!isRoot && text) emit(run, { targetSessionId: params.sessionId, message: { id: String(event.id ?? event.seq ?? randomUUID()), role: 'assistant', text } });
          if (isRoot && text) publishAssistantMessage(run, {id:String(event.id ?? event.seq ?? randomUUID()),text});
          const usage = data.usage;
          if (usage && !isRoot) { const total = reportedTokens(usage); if (total !== null) { const childTokens = (run.childUsage.get(params.sessionId) || 0) + total; run.childUsage.set(params.sessionId, childTokens); emit(run, { targetSessionId: params.sessionId, childTokens }); } }
          // SDK TokenUsage: inputTokens/outputTokens/totalTokens. No estimated counters.
          if (usage && isRoot) {
            const total = reportedTokens(usage);
            if (total !== null) { run.usage += total; emit(run, { tokens: run.usage }); }
          }
        }
        if (event.type === 'tool/call' && data.callId) { run.toolCalls ||= new Map(); let args; try { args = JSON.parse(data.arguments); } catch {} run.toolCalls.set(data.callId, args); }
        if (isRoot && event.type === 'tool/call') emit(run, { status: 'running', step: { label: String(data.name || '执行工具') } });
        if (event.type === 'tool/result') emit(run, { targetSessionId: params.sessionId, log: { kind: 'tool', label: data.message?.isError ? '工具执行失败' : '工具执行完成', detail: String(data.error?.reason || textBlocks(data.message?.content) || '').slice(0, 8000) } });
        if (run.protocol === 'legacy-rc2' && event.type === 'approval/asked') emit(run, { targetSessionId: params.sessionId, log: { kind: 'tool', label: '源端请求权限', detail: `${data.toolName || '工具'}：${data.reason || '此 SDK 未提供外部权限回执通道'}` } });
        if (run.protocol === 'legacy-rc2' && event.type === 'approval/decided') {
          const outcome = ({ 'allowed-once': '源端已允许本次操作', rejected: '源端已拒绝操作', cancelled: '源端已取消操作', unavailable: '源端权限请求无人处理，操作未获允许' })[data.outcome] || '源端权限结果未知';
          emit(run, { targetSessionId: params.sessionId, ...(['unavailable', 'rejected', 'cancelled'].includes(data.outcome) ? { notice: outcome } : {}), log: { kind: 'tool', label: outcome, detail: '当前 DSH SDK 不支持 QuanDeck 回传权限决定。' } });
        }
        if (isRoot && event.type === 'step/start') emit(run, { status: 'running', step: { label: `模型步骤 ${data.step ?? ''}`.trim() } });
        if (isRoot && event.type === 'turn/end') {
          run.turnEnded = true;
          const kind = data.reason?.kind;
          if (run.pendingReply) { emit(run, { reply: run.pendingReply }); run.pendingReply = null; }
          const ended=run.input.parallelGroupId && !run.interrupting ? {turnInterrupted:true} : {};
          if (kind === 'error' || kind === 'failed') emit(run, { ...ended, status: 'failed', error: data.reason?.error ? safeError(data.reason.error) : '源端报告本轮执行失败' });
          else if (kind === 'completed') emit(run, { status: 'waiting_reply', turnCompleted: true });
          else emit(run, { ...ended, status: 'paused', notice: ({ aborted: '本轮已中止', interrupted: '本轮已被中断', blocked: '本轮被源端阻止', 'max-tokens': '本轮达到源端 Token 限制', forked: '这是分支会话的结束标记' })[kind] || '源端结束了本轮，完成原因未确认' });
        }
      }
      if ((method === 'subagent.started' || method === 'subagent.finished') && params.childSessionId && run.knownSessions.has(params.parentSessionId)) {
        run.knownSessions.add(params.childSessionId);
        const reason = typeof params.stopReason === 'string' ? params.stopReason : params.stopReason?.kind;
        const status = method.endsWith('started') ? 'running' : params.status !== 'ok' || reason === 'error' ? 'failed' : run.protocol === 'legacy-rc2' && reason !== 'completed' ? 'paused' : 'done';
        emit(run, { child: { id: params.childSessionId, parentId: params.parentSessionId === run.sessionId ? undefined : params.parentSessionId, sessionId: params.childSessionId, title: `子任务 ${String(params.childSessionId).slice(-8)}`, status, ...(method.endsWith('started') ? { start: new Date().toISOString() } : { end: new Date().toISOString() }), ...(textBlocks(params.lastAssistantMessage) ? { reply: textBlocks(params.lastAssistantMessage) } : {}) } });
      }
      if (method === 'user-question.cancelled') resolveRequest(run, String(params.requestId));
      return;
    }
    if (method === 'serverRequest/resolved') {
      for (const [id, request] of run.requests) {
        if (request.wireId === params.requestId && (request.params.threadId || run.sessionId) === params.threadId) resolveRequest(run, id);
      }
      return;
    }
    if (params.threadId && params.threadId !== run.sessionId) return;
    if (method === 'item/autoApprovalReview/completed' && params.decisionSource === 'agent') {
      const label = {approved:'AI 已允许本次操作',denied:'AI 已拒绝本次操作',timedOut:'AI 审批超时',aborted:'本次审批已停止'}[params.review?.status];
      if (label) emit(run, {log:{kind:'tool',label,detail:safeError(params.review?.rationale || label)}});
    }
    if (method === 'turn/started' && run.connection.tool === 'workbuddy') run.stoppedConfirmed = false;
    if (method === 'turn/started') { run.resumePending = false; run.turnEnded = false; run.turnId = params.turn?.id; emit(run, { status: 'running' }); }
    if (method === 'turn/completed') {
      if (params.turn?.id && run.turnId && params.turn.id !== run.turnId) return;
      if (run.connection.tool === 'workbuddy' && params.workBuddyProcessClosed === true) run.stoppedConfirmed = true;
      run.turnEnded = true;
      for (const [id, request] of run.requests) {
        if (!request.answering && (request.params.threadId || run.sessionId) === run.sessionId) resolveRequest(run, id);
      }
      run.onApprovalSwitchTurnEnd?.(params.turn);
      if (run.pendingReply) { emit(run, { reply: run.pendingReply }); run.pendingReply = null; }
      const turn = params.turn;
      const status = turn?.status === 'failed' ? 'failed' : turn?.status === 'interrupted' ? 'paused' : 'waiting_reply';
      const error = turn?.error ? safeError(turn.error) : status === 'failed' ? '源端报告本轮执行失败' : undefined;
      const ended=run.input.parallelGroupId && !run.interrupting && !run.onApprovalSwitchTurnEnd &&
        (status==='failed' || status==='paused') && turn?.id && turn.id===run.turnId;
      emit(run, { status, ...(ended && {turnInterrupted:true}), ...(turn?.status === 'completed' && !error ? { turnCompleted: true } : {}), ...(error ? { error,
        incidentCode:turn?.error ? classifyIncident(turn.error).code : run.health?.incident?.status==='open' ? run.health.incident.code : undefined } : {}) });
    }
    if (method === 'item/completed' && params.item?.type === 'agentMessage') publishAssistantMessage(run, {id:params.item.id,text:params.item.text || ''});
    if (method === 'item/started' && run.connection.tool === 'codex' && run.input.purpose === 'execution') {
      // Progress is public; command lines, tool arguments, searches and output belong to source details only.
      const labels = {commandExecution:'正在运行任务工具', fileChange:'正在更新文件',
        mcpToolCall:'正在调用任务工具', dynamicToolCall:'正在调用任务工具',
        webSearch:'正在搜索网页', collabAgentToolCall:'正在协调子任务'};
      if (Object.hasOwn(labels, params.item?.type)) emit(run, { status:'running', step:{ label:labels[params.item.type] } });
    } else if (method === 'item/started' && ['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall', 'collabAgentToolCall'].includes(params.item?.type)) emit(run, { status: 'running', step: { label: params.item.command || params.item.tool || ({ fileChange: '更新文件', collabAgentToolCall: '协调子任务' })[params.item.type] || '执行工具' } });
    if (method === 'item/completed' && params.item?.type === 'commandExecution') emit(run, { log: { kind: 'command', label: params.item.command || '运行命令', detail: String(params.item.aggregatedOutput || '').slice(0, 8000), ...(typeof params.item.exitCode === 'number' ? { exitCode: params.item.exitCode } : {}) } });
    if (method === 'item/completed' && params.item?.type === 'fileChange') emit(run, { log: { kind: 'file', label: '文件变更', detail: (params.item.changes || []).map(change => change.path).filter(Boolean).join('\n').slice(0, 8000) } });
    if (method === 'item/completed' && ['mcpToolCall', 'dynamicToolCall'].includes(params.item?.type)) emit(run, { log: { kind: 'tool', label: params.item.tool || '工具调用', detail: params.item.status || (params.item.success === false ? '失败' : '已返回') } });
    if (method === 'turn/plan/updated' && Array.isArray(params.plan)) emit(run, { step: { total: params.plan.length, completed: params.plan.filter(s => s.status === 'completed').length, label: params.plan.find(s => s.status === 'inProgress')?.step || params.explanation || '执行计划' } });
    if (method === 'thread/tokenUsage/updated' && typeof params.tokenUsage?.total?.totalTokens === 'number') {
      const total = params.tokenUsage.total.totalTokens;
      if (run.connection.tool === 'codex') {
        run.threadTokenTotal = total;
        // Codex reports the entire thread; each managed run accounts for its own increment.
        // If the previous observation is missing or the source counter reset, keep usage unknown.
        const base = run.input.resumeFromRunId ? run.threadTokenBase : 0;
        if (Number.isFinite(base) && total >= base) emit(run, {tokens:total-base});
        else persist();
      } else emit(run, {tokens:total});
    }
    // The CLI labels the HTTPS switch as a warning even when the turn subsequently succeeds.
    if (method === 'warning' && target === run.sessionId && codexHttpsFallback(params.message)) {
      emit(run, { notice: 'Codex 已切换为 HTTPS，正在等待模型回复。' }, false);
    }
    if (method === 'error') {
      if (params.willRetry) {
        const issue = classifyIncident(params.error);
        const previous = run.health?.incident;
        if (previous?.status === 'open' || previous?.status === 'recovering' && previous.code === issue.code) return;
        // Codex owns this retry. A terminal error or a lack of model progress is actionable.
        const incident = { ...issue, id: randomUUID(), detectedAt: new Date(now()).toISOString(), status: 'recovering', kind: 'attention' };
        run.health ||= {};
        run.health.incident = incident;
        const notice = issue.code === 'network' ? '模型连接暂时中断，Codex 正在重试。' : `${issue.title}，Codex 正在重试。`;
        emit(run, { incident, notice }, false);
      } else emit(run, { status: 'failed', error: safeError(params.error), incidentCode: classifyIncident(params.error).code });
    }
    // Tool calls report true receiver thread IDs when the installed Codex provides collab events.
    if (method === 'item/completed' && params.item?.type === 'collabAgentToolCall') {
      const item = params.item;
      const states = { pendingInit: 'queued', running: 'running', interrupted: 'paused', completed: 'done', errored: 'failed', shutdown: 'cancelled', notFound: 'failed' };
      for (const [id, state] of Object.entries(item.agentsStates || {})) emit(run, { child: { id, sessionId: id, title: item.prompt || `子任务 ${id.slice(-8)}`, status: states[state.status] || 'paused', reply: state.message } });
    }
  };
  const serverRequest = (run, message) => {
    if (acpAgent(run.connection.tool)) {
      if (message.method !== 'session/request_permission') { run.rpc?.reject(message.id, 'QuanDeck 未开放该客户端能力'); return; }
      if (!run.acpTurn || run.stopping || run.turnEnded || message.params?.sessionId !== run.sessionId) {
        run.rpc?.reply(message.id, { outcome: { outcome: 'cancelled' } });
        return;
      }
      run.acpTurn.acknowledge();
    }
    if (run.protocol === 'legacy-rc2') { run.rpc?.reject(message.id, '此 DSH 版本未提供已适配的外部交互协议'); emit(run, { log: { kind: 'tool', label: '源端交互未接入', detail: '未发送权限批准或结构化问题回答。' } }); return; }
    if (run.stopping || run.turnEnded || ['paused', 'failed', 'done', 'cancelled'].includes(run.status)) { run.rpc?.reject(message.id, '本轮已停止或结束，请重新发起请求'); return; }
    const p = message.params ?? {}, id = String(p.requestId ?? message.id), targetSessionId = p.sessionId || p.threadId || run.sessionId;
    const details = operationDetails(run.toolCalls?.get(p.callId) || p.toolCall?.rawInput || p, run.connection.projectPath);
    const permission = permissionRequest(message);
    const question = message.method === 'user-question/ask' || message.method === 'item/tool/requestUserInput';
    if (!permission && !question) { run.rpc?.reject(message.id, '此源端请求未适配'); return; }
    const approvals = permission ? approvalChoices(run.connection.tool, message.method, p).map(option => ({ ...option, id: `${randomUUID()}:${option.id}` })) : undefined;
    const canDelegateToAI = run.supportsApprovalSwitch &&
      targetSessionId === run.sessionId && approvals?.some(option => ['once', 'session', 'turn'].includes(option.scope));
    const token = randomUUID();
    const request = { id, token, targetSessionId, details, kind: permission ? 'permission' : 'question',
      prompt: p.reason || p.command || p.toolName || p.toolCall?.title || p.questions?.map(q => q.question || q.title || q.header).join('\n') || '源端需要你的输入',
      questions: p.questions, options: approvals?.map(option => option.label),
      ...(permission && { permissionOptions: publicApprovalChoices(approvals), permissionSource: run.connection.tool, ...(canDelegateToAI && {canDelegateToAI:true}) }) };
    run.requests.set(id, { token, wireId: message.id, method: message.method, params: p, approvals, request });
    emit(run, { targetSessionId, status: pendingRequestStatus(run), request });
  };
  function publishAssistantMessage(run, reply) {
    if (run.input.relay) emit(run, {message:reply,reply});
    else { run.pendingReply = reply; emit(run, {message:reply}); }
  }
  // Keep a checked ACP / DSH process with its one pending admission. A
  // manual health check, a different run or a worktree cannot take it.
  const reserved=new WeakMap(), checkedSources=new WeakMap();
  function checkSource(run) {
    const original=checkedSources.get(run);
    if(original&&getConnection(original.connectionId)!==original)
      throw Object.assign(Error('Agent 连接已变化，本次消息未发送。请重新连接。'),{notSent:true});
  }
  async function releaseCheck(run) {
    const ready=reserved.get(run);
    if(!ready)return;
    reserved.delete(run);
    await ready.rpc.close(ready.connection.tool==='dsh'?'shutdown':undefined);
  }
  async function checkForRun(run,connection) {
    if(!acpAgent(connection.tool)&&connection.tool!=='dsh')return beforeStart(connection.connectionId);
    const registered=getConnection(connection.connectionId);
    const ready={connection};
    const handoff={
      handlers:{
        onNotification:(m,p)=>ready.listeners?.onNotification(m,p),
        onRequest:message=>{
          if(ready.listeners)return ready.listeners.onRequest(message);
          ready.invalid=true;
        },
        onExit:error=>ready.listeners?.onExit(error),
      },
      take(checked,rpc){
        if(checked!==connection||rpc.closed||ready.invalid||reserved.has(run))return false;
        ready.rpc=rpc;
        reserved.set(run,ready);
        return true;
      },
    };
    try{
      const report=await beforeStart(connection.connectionId,handoff);
      if(!report.canStart)await releaseCheck(run);
      else if(registered===connection||reserved.has(run)){
        checkedSources.set(run,connection);
        checkSource(run);
      }
      return report;
    }catch(error){await releaseCheck(run);throw error}
  }
  const attach = async (run, resume, expectedApprovalMode) => {
    assertSourceOwner(run);
    if (run.taskWorkspace) {
      if (run.taskWorkspace.role === 'release') {
        const other = [...runs.values()].find(peer => peer !== run && peer.taskWorkspace?.role === 'release' &&
          sameGitPath(peer.taskWorkspace.source, run.taskWorkspace.source) &&
          (admissions.has(peer.input.dispatchId) || transitions.has(peer.runId) || peer.acceptance === 'unknown' ||
            peer.acceptance === 'acknowledged' && !peer.stoppedConfirmed));
        if (other) throw ownershipError('此项目已有集成发布任务正在执行。待其停止后，按最新项目基线重试。');
      }
      const origin = getConnection(run.connection.connectionId);
      await prepareTaskWorktree(origin.projectPath, run.input, run.taskWorkspace);
      run.connection = {...origin, projectPath:run.taskWorkspace.directory};
    }
    run.browserMode = run.connection.tool === 'codex' && !run.input.relay ? getCodexBrowserMode() : 'auto';
    const mode = approvalModeFor(run);
    if (resume && !admissions.has(run.input.dispatchId) && beforeStart) { const report = await checkForRun(run,run.connection); if (!report.canStart) throw new Error(report.issue?.message || 'Agent 暂时不可用，请检查连接'); }
    run.stopping = false; run.stoppedConfirmed = false;
    let rpc;
    const listeners={onNotification:(m,p)=>notification(run,m,p),onRequest:message=>serverRequest(run,message),
      onExit:error=>{
        if(run.stopping || rpc && run.rpc!==rpc)return;
        // A closed pipe alone does not prove an exit. A confirmed local exit
        // can resume the exact master source, never a replacement thread.
        const child=rpc?.child;
        if(run.masterTurn && run.acceptance==='acknowledged' && run.sessionId && !run.requests.size &&
           !run.resumePending && rpc?.closed && (child?.exitCode!=null || child?.signalCode!=null) &&
           (run.status==='running' || run.status==='waiting_reply' && run.turnEnded)){
          run.stoppedConfirmed=true;
          emit(run,run.status==='waiting_reply' ? {status:'paused',reviewWaitInterrupted:true} :
            {status:'paused',executionInterrupted:true,error:safeError(error)});
          return;
        }
        emit(run,{status:'failed',error:safeError(error)});
      }};
    try {
      checkSource(run);
      const ready=reserved.get(run);
      // A health check never starts a privileged process. Antigravity and
      // DSH require the user's full-access choice at process startup.
      const needsLaunchMode = (mode === 'full' && ['antigravity','dsh'].includes(run.connection.tool)) ||
        (mode === 'manual' && ready?.rpc.dshFullAccess);
      if(!needsLaunchMode&&ready&&ready.connection===run.connection&&!ready.invalid&&!ready.rpc.closed&&
          !(resume&&ready.rpc.protocol==='legacy-rc2')&&getConnection(run.connection.connectionId)===run.connection){
        reserved.delete(run);
        ready.listeners=listeners;
        rpc=ready.rpc;
      }else{
        await releaseCheck(run);
        rpc=await initializeRuntime(run.connection,{commandInvocation,spawnProcess,modelConfigDirectory,
          approvalMode:mode,resuming:resume,...listeners});
      }
    }
    catch (error) { await releaseCheck(run); if (error.protocol) { run.protocol = error.protocol; persist(); } throw error; }
    run.rpc = rpc;
    run.protocol = rpc.protocol;
    updateMonitor(run);
    if (run.connection.tool === 'dsh') {
      run.effectiveModel = rpc.sourceModel.model;
      run.effectiveProvider = rpc.sourceModel.provider;
      if (resume) await rpc.call('session/resume', { sessionId: run.sessionId });
    } else if (acpAgent(run.connection.tool)) {
      const session = await openAcpSession(rpc,run.connection,resume ? run.sessionId : undefined,mode);
      if (!resume) {
        assertSourceOwner(run,session.id);
        run.sessionId = session.id;
        run.knownSessions.add(session.id);
      }
      if (session.model) run.effectiveModel = session.model;
    } else {
      const isCodex = run.connection.tool === 'codex';
      let response;
      try {
        if (expectedApprovalMode && mode !== expectedApprovalMode) throw Error('审批方式已变更，任务已暂停。');
        // A model reported by an earlier run is evidence, never a routing instruction.
        const method = resume ? 'thread/resume' : 'thread/start';
        const params = {
          ...(resume ? { threadId: run.sessionId } : {}),
          cwd: run.connection.projectPath,
        };
        response = isCodex ? await openCodexThread(rpc, method, params, mode) : await rpc.call(method, params);
        if (!response?.thread?.id) throw Error('Agent 未返回真实会话标识');
        if (resume && response.thread.id !== run.sessionId)
          throw ownershipError('SOURCE_SESSION_MISMATCH：恢复回执不是原执行的源会话');
        assertSourceOwner(run, response.thread.id);
        if (isCodex) {
          const selected = codexSessionModel(response);
          run.effectiveModel = selected.effectiveModel;
          run.modelSource = undefined;
          run.codexApprovalMode = mode;
          run.supportsApprovalSwitch = mode === 'manual' && response.sandbox?.type === 'workspaceWrite' &&
            response.approvalsReviewer === 'user' && response.approvalPolicy === 'on-request';
        }
      } catch (error) {
        // A failed resume must not leave a live, unverified RPC usable on retry.
        await stopProcess(run);
        if (resume && /(?:thread|session|rollout).*not found|no rollout found|unknown (?:thread|session)|找不到.*会话/i.test(error.message))
          throw new Error('原 Agent 会话已找不到，请在原工具中核对会话记录。');
        throw error;
      }
      run.sessionId = response.thread.id;
      run.knownSessions.add(response.thread.id);
    }
    run.agentApprovalMode = run.protocol === 'legacy-rc2' ? undefined : mode;
    return rpc;
  };
  const prompt = async (run, message, userText, images = [], beforeSend, role = 'user', commitTurn) => {
    if (typeof message !== 'string' || !message.trim()) throw new Error('任务内容不能为空');
    // Managed project turns include the complete ledger and board. Preserve the
    // ordinary direct-message limit and reject oversized packets without truncating.
    const maxChars = run.input.collaboration || run.input.parallelGroupId ? 4 * 1024 * 1024 : 100000;
    if (message.length > maxChars) throw Object.assign(new Error(run.input.relay ? '消息超过当前 Agent 连接的传输容量' : '任务及完整项目记忆超过本次传输容量，未发送'),{notSent:true});
    if (run.agentApprovalMode !== approvalModeFor(run) ||
        (run.connection.tool === 'codex' && !run.input.relay && run.browserMode !== getCodexBrowserMode())) {
      if (!run.turnEnded || run.requests.size) throw Object.assign(new Error('工具设置已更新，本次内容未发送。请在本轮结束后重试。'),{notSent:true});
      await stopProcess(run);
      await attach(run, true);
    }
    if (beforeSend) await beforeSend();
    const displayed = typeof userText === 'string' && message.startsWith(userText + '\n\n') ? userText : message;
    if (!run.input.relay) message = discussionTurnMessage(run.input, message);
    if (getConversationDirectory && run.input.relay && role === 'user' && !(run.input.parallelGroupId && run.input.workItemId))
      message = projectFileInstructions + '\n\n' + message;
    // Preserve the original dispatch identity, transcript and complete ledger.
    // Only the agent-bound turn sees relevant excerpts from the selected vault.
    if(!run.input.relay && markdownContext && role==='user'){
      const excerpt=await markdownContext([run.input.title,userText||message].filter(Boolean).join('\n'));
      if(excerpt && message.length+excerpt.length+2<=maxChars)message=excerpt+'\n\n'+message;
    }
    if (run.browserMode === 'ego-lite') {
      const executable = await findEgoBrowser();
      const browserInstructions = executable
        ? '本次网页工具为 ego-lite。需要搜索或操作网页时，使用本机 ego-browser，程序路径为 ' +
          JSON.stringify(executable) + '。先运行该程序的 skill 子命令，再按指引运行 nodejs。只有实际浏览成功才报告已核实，并附来源。'
        : '本次指定的 ego-lite 未在本机找到。若任务需要浏览网页，请说明浏览器不可用和未核实的信息。';
      message = browserInstructions + ' 浏览器不可用或访问失败时说明具体原因。仅需解释或讨论时直接回答。\n\n' + message;
    }
    checkSource(run);
    // Preferences may change while restoring a session or loading context.
    // Do not record a sent message or use a previous grant in that case.
    if (run.agentApprovalMode !== approvalModeFor(run))
      throw Object.assign(new Error('工具授权方式已更改，本次内容未发送。请重新发送。'), {notSent:true});
    commitTurn?.();
    emit(run, { message: { id: randomUUID(), role, text: displayed } });
    run.turnEnded = false;
    if (run.connection.tool === 'dsh') {
      const result = await run.rpc.call('session/prompt', { sessionId: run.sessionId, contentBlocks: [{ type: 'text', text: message }] });
      if (run.protocol === 'legacy-rc2' && (typeof result?.messageId !== 'string' || !result.messageId)) throw new Error('DSH 未返回持久化消息回执，受理结果未知');
      return result;
    }
    if (acpAgent(run.connection.tool)) {
      const {label} = acpAgent(run.connection.tool);
      if (run.acpTurn) throw new Error(label + ' 正在处理上一条消息');
      const rpc = run.rpc;
      return new Promise((resolve, reject) => {
        // Limit the admission wait only. An acknowledged long turn may be waiting
        // for a user permission and must not time out behind the user's back.
        const timer = setTimeout(() => reject(Error(label + ' 暂无受理回执，请核对原会话。')), 90000);
        const turn = { id:randomUUID(), text: '', acknowledge() {
          if (turn.acknowledged || run.stopping || rpc !== run.rpc) return;
          clearTimeout(timer);
          turn.acknowledged = true; resolve({}); emit(run, { status: 'running' });
        } };
        run.acpTurn = turn;
        void rpc.call('session/prompt', { sessionId: run.sessionId, prompt: [{ type: 'text', text: message }] }, run.connection.tool === 'antigravity' ? 0 : 180000).then(result => {
          if (run.stopping || run.rpc !== rpc) throw new Error(label + ' 执行已停止');
          if (result?.stopReason === 'cancelled') throw new Error(label + ' 已取消本轮');
          if (!run.input.relay && /^Error:/i.test(turn.text.trim())) throw new Error(turn.text.trim());
          if (result?.stopReason !== 'end_turn' || !turn.text.trim()) throw new Error(label + ' 未返回有效结果，请检查模型配置或原会话');
          turn.acknowledge();
          const total = result.usage?.totalTokens;
          if (Number.isFinite(total) && total >= 0) emit(run, { tokens: (run.tokens ?? 0) + total });
          run.turnEnded = true;
          if (acpQuotaNotice(run.connection.tool,turn.text)) {
            emit(run,{status:'failed',error:label+' 额度不足',incidentCode:'quota',
              ...(run.input.parallelGroupId && {turnInterrupted:true})});
            return;
          }
          const reply = { id: turn.id, text: turn.text };
          emit(run, { message: reply, reply, status: 'waiting_reply', turnCompleted: true });
        }).catch(error => {
          if (!turn.acknowledged) reject(error);
          else if (!run.stopping && run.rpc === rpc) emit(run, { status: 'failed', error: safeError(error) });
        }).finally(() => {
          clearTimeout(timer);
          if (run.acpTurn !== turn) return;
          run.acpTurn = null;
          for (const [id, request] of run.requests) {
            if (request.method === 'session/request_permission') resolveRequest(run, id);
          }
        });
      });
    }
    const result = await run.rpc.call('turn/start', { threadId: run.sessionId, input: [{ type: 'text', text: message }, ...images.map(image=>({type:'image',url:image.url}))] });
    if (!result?.turn?.id) throw new Error('源端没有返回本轮执行标识，受理结果未知。');
    run.turnId = result.turn.id;
    return result;
  };
  // The native reviewer is fixed during a turn. Stop the pending operation without
  // granting it, wait for the source, then resume the same thread with its reviewer.
  const switchPendingTurnToAI = async (run, request, token) => {
    const rpc = run.rpc, turnId = run.turnId, stopVersion = run.userStopVersion;
    if (!run.supportsApprovalSwitch || getCodexApprovalMode() !== 'ai' ||
        !token || token !== request.token || !turnId || !canResolveRequest(run)) throw Error('授权方式或请求已变化，请查看当前任务。');
    if (![...run.requests.values()].every(item => permissionRequest(item) &&
        (item.params.threadId || item.params.sessionId || run.sessionId) === run.sessionId &&
        item.approvals?.some(option => ['once','session','turn'].includes(option.scope)))) {
      throw Error('请先处理当前问题或指定给你的授权，再交给 AI 审批。');
    }
    let timer;
    const ended = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error('尚未收到 Codex 停止本轮的回执，请查看原会话。')), 12000);
      run.onApprovalSwitchTurnEnd = turn => resolve(turn);
    });
    try {
      const [, turn] = await Promise.all([rpc.call('turn/interrupt', {threadId:run.sessionId,turnId}), ended]);
      if (turn?.id !== turnId || turn.status !== 'interrupted' || run.stopping || run.rpc !== rpc)
        throw Error('本轮已结束或状态已变化，请查看原会话。');
    } finally {
      clearTimeout(timer);
      delete run.onApprovalSwitchTurnEnd;
    }
    await stopProcess(run);
    assertProjectOpen(run.input.projectId);
    if (run.userStopVersion !== stopVersion) throw Error('任务已停止。');
    if (getCodexApprovalMode() !== 'ai') throw Error('审批方式已变更，任务已暂停。');
    await attach(run, true, 'ai');
    if (run.userStopVersion !== stopVersion || run.stopping || run.codexApprovalMode !== 'ai' || getCodexApprovalMode() !== 'ai') {
      await stopProcess(run);
      throw Error('审批方式已变更，任务已暂停。');
    }
    await prompt(run, '请在原任务范围内继续。先核对已完成的工作，避免重复操作；需要工具权限时交给 Codex 审批。');
    return snapshot(run);
  };
  // This read-only process can check the durable thread without claiming that it stopped.
  const verifyInterruptedCodex = async run => {
    const probe = await initializeRuntime(run.connection, {commandInvocation, spawnProcess, modelConfigDirectory});
    let thread;
    try {
      const result = await probe.call('thread/read', {threadId:run.sessionId, includeTurns:true});
      thread = result?.thread;
    } catch (error) {
      throw Error('暂时无法读取原 Codex 会话，请检查原会话后重试。' + safeError(error));
    } finally { await probe.close(); }
    if (thread?.id !== run.sessionId) throw Error('无法核实原 Codex 会话，请打开原会话查看进度。');
    const last = thread.turns?.at(-1)?.status;
    if (thread.status?.type === 'active' || last === 'inProgress')
      throw Error('原 Codex 会话仍在执行，请打开原会话查看进度。');
    if (!['interrupted', 'failed', 'completed'].includes(last) && thread.status?.type !== 'idle')
      throw Error('暂时无法核实原会话是否已暂停，请查看原会话后重试。');
  };
  const scan = async connectionId => {
    const connection = getConnection(connectionId); if (!connection) throw new Error('连接不存在');
    if (connection.tool === 'dsh') return scanDshSessions(connection);
    if (connection.tool === 'claude') return scanClaudeSessions(connection);
    if (connection.tool === 'workbuddy') return { sessions: [], coverage: '可查看 QuanDeck 发起的 WorkBuddy 任务' };
    if (acpAgent(connection.tool)) return { sessions: [], coverage: '可查看 QuanDeck 发起的 ' + acpAgent(connection.tool).label + ' 任务' };
    if (connection.tool !== 'codex') throw new Error('此工具尚未提供已适配的会话读取协议');
    const rpc = await initializeRuntime(connection, { commandInvocation, modelConfigDirectory, spawnProcess });
    const managedSessionIds = new Set([...runs.values()]
      .filter(run => run.connection.connectionId === connectionId)
      .flatMap(run => [...run.knownSessions]));
    try { return await scanCodexSessions(connection, rpc, { managedSessionIds }); } finally { await rpc.close(); }
  };
  const recover = record => {
    const connection = getConnection(record.connectionId); if (!connection) return null;
    const originalInput = { ...record, connectionId: record.originalConnectionId || record.fallback?.fromConnectionId || record.connectionId };
    const run = { input: originalInput, runId: record.runId, sessionId: record.sessionId, effectiveModel:record.model, effectiveProvider:record.provider, modelSource:record.modelSource, protocol: record.protocol ?? connection.protocol, knownSessions: new Set([record.sessionId]), connection, acceptedAt: record.acceptedAt, acceptance: record.acceptance || (record.acceptedAt ? 'acknowledged' : 'unknown'), sequence: record.sequence || 0, events: structuredClone(record.events || []), status: ['done', 'cancelled', 'failed'].includes(record.status) ? record.status : 'paused', tokens: record.tokens, threadTokenBase:record.threadTokenBase, threadTokenTotal:record.threadTokenTotal, usage: record.tokens || 0, lastReply: record.lastReply, requests: new Map(), rpc: null, stopping: true, recovered: true, resumePending: record.resumePending === true, stoppedConfirmed: record.stoppedConfirmed === true && !record.adopted, health: structuredClone(record.health || { lastActivityAt: record.events?.at(-1)?.at || record.acceptedAt || new Date(now()).toISOString() }), fallback: record.fallback };
    run.masterTurn=record.activeMasterTurn??record.masterTurn;
    run.masterDelivery=record.masterDelivery===true;
    run.nodeReleased=record.nodeReleased===true;
    // Older WorkBuddy adapters emitted this local diagnostic exclusively on child close.
    // A generic source failure or a failure before a subsequent turn is insufficient.
    if (connection.tool === 'workbuddy' && record.protocol === 'workbuddy-stream' && !record.adopted &&
        record.status === 'failed' && record.acceptance === 'acknowledged' && !record.resumePending) {
      const last = run.events.at(-1);
      if (last?.runId === run.runId && last.sessionId === run.sessionId && last.status === 'failed' &&
          last.sequence === run.sequence && last.diagnostic === 'WorkBuddy 已退出，未交回完整成果') run.stoppedConfirmed = true;
    }
    if (record.taskWorkspace) {
      run.taskWorkspace = structuredClone(record.taskWorkspace);
      // Commands validate this durable binding before starting a source process.
    }
    // Older builds recorded Codex's willRetry notice as an open owner incident.
    // Preserve the history and only reclassify a notice we can identify from its own receipt.
    const previous = run.health.incident;
    // Old metadata timeouts were labeled like lost turn receipts. Require the
    // original stopped rejection and retain the unmodified event for diagnosis.
    if (connection.tool === 'codex' && run.acceptance === 'rejected' && !run.acceptedAt &&
        run.stoppedConfirmed && run.status === 'failed' && previous?.code === 'unknown_acceptance' && previous.status === 'open') {
      const last = run.events.at(-1);
      const method = /^源端 (account\/read|config\/read|model\/list) 超时，受理结果未知$/.exec(last?.diagnostic)?.[1];
      if (method && last.runId === run.runId && last.sessionId === run.sessionId && last.status === 'failed' &&
          last.stoppedConfirmed && last.sequence === run.sequence && last.incident?.id === previous.id)
        run.health.incident = { ...previous, ...classifyIncident('', 'connection_timeout') };
    }
    if (previous?.kind === 'attention' && previous.status === 'open') {
      const retry = run.events.find(event => event.incident?.id === previous.id && event.notice?.includes('Codex 正在重试'));
      if (retry) {
        const failed = record.status === 'failed' || run.events.some(event => event.sequence >= retry.sequence && event.status === 'failed');
        run.health.incident = failed ? { ...previous, kind: 'failure' } : { ...previous, status: 'recovering' };
      }
    }
    if (previous?.code === 'unknown' && previous.status === 'open') {
      const evidence = run.events.findLast(event => event.incident?.id === previous.id && event.diagnostic);
      if (evidence) {
        const issue = classifyIncident(evidence.diagnostic);
        if (issue.code === 'process') run.health.incident = { ...previous, ...issue };
      }
    }
    run.childUsage = new Map();
    for (const event of run.events) {
      if (event.child?.sessionId) run.knownSessions.add(event.child.sessionId);
      if (event.targetSessionId && typeof event.childTokens === 'number') run.childUsage.set(event.targetSessionId, event.childTokens);
    }
    runs.set(run.runId, run); if (record.dispatchId) dispatches.set(record.dispatchId, run.runId);
    const stale = new Set(); for (const event of run.events) { if (event.request) stale.add(event.request.id); if (event.requestResolved) stale.delete(event.requestResolved); }
    for (const id of stale) emit(run, { requestResolved: id });
    return snapshot(run);
  };
  for (const record of initialRuns) recover(record);
  function inspectHealth() {
    for (const run of monitored) {
      if (!updateMonitor(run)) continue;
      const last = Date.parse(run.health?.lastActivityAt || run.acceptedAt || '');
      const incidentStatus = run.health?.incident?.status;
      if (run.health?.incident?.kind === 'attention' && (incidentStatus === 'recovering' || incidentStatus === 'open') && last > Date.parse(run.health.incident.detectedAt)) {
        run.health.incident = { ...run.health.incident, status: 'resolved', resolvedAt: new Date(now()).toISOString(), resolvedReason: 'activity_resumed' };
        emit(run, { incident: run.health.incident }, false);
      }
      if (!Number.isFinite(last) || now() - last < stallAfterMs || run.health?.incident?.status === 'open') continue;
      const incident = { ...classifyIncident('', 'suspected_stall'), id: randomUUID(), detectedAt: new Date(now()).toISOString(), status: 'open', kind: 'attention' };
      run.health.incident = incident;
      emit(run, { incident }, false);
    }
  }
  return {
    inspectHealth,
    async releaseNode({projectId,taskId,groupId,memberId,runId,dispatchId}) {
      const run=runs.get(runId);
      if(!run?.stoppedConfirmed || !groupId || !memberId || run.requests.size ||
         run.input.dispatchId!==dispatchId || run.input.projectId!==projectId || run.input.taskId!==taskId ||
         run.input.parallelGroupId!==groupId || run.input.workItemId!==memberId)
        throw Error('未核对分工停止回执，无法释放会话。');
      // On a failed WorkBuddy turn the child's close event confirms exit,
      // while the reusable adapter remains open. Never close an active turn.
      if(run.rpc && !run.rpc.closed && run.connection.tool==='workbuddy' &&
          run.status==='failed' && run.turnEnded)await stopProcess(run);
      if(!run.stoppedConfirmed || run.requests.size || run.rpc && !run.rpc.closed)
        throw Error('分工尚未停止，无法释放会话。');
      if(run.nodeReleased){
        if(persistenceError)persist();
        await persistenceWrite;
        if(persistenceError)throw Error('分工清理回执保存失败。');
        return;
      }
      // Keep the admission tombstone and workspace for conflict inspection. The
      // public result is already frozen on the owning task. No replayable transcript.
      run.nodeReleased=true;
      run.input={...run.input,prompt:'',events:[],lastReply:undefined};
      run.events=[];
      run.lastReply=undefined;
      run.pendingReply=undefined;
      run.rpc=null;
      run.acpTurn=undefined;
      run.childUsage?.clear();
      persist();
      await persistenceWrite;
      if(persistenceError)throw Error('分工清理回执保存失败。');
    },
    async inspectParallelOutputs({projectId,taskId,groupId,memberId,runId,dispatchId}) {
      const run=runs.get(runId);
      if (!run?.stoppedConfirmed || !run.taskWorkspace || run.acceptance!=='acknowledged' ||
          run.input.dispatchId!==dispatchId || run.input.projectId!==projectId || run.input.taskId!==taskId ||
          run.input.parallelGroupId!==groupId || run.input.workItemId!==memberId)
        throw Error('无法核对分工目录归属或停止回执。');
      const origin=getConnection(run.connection.connectionId);
      if (!origin) throw Error('分工连接已失效。');
      return parallelOutputNames(origin.projectPath,run.input,run.taskWorkspace);
    },
    async verifyTaskWorkspace(runId) {
      const run = runs.get(runId);
      if (!run?.taskWorkspace) throw Error('执行未绑定代码工作树');
      const origin = getConnection(run.connection.connectionId);
      if (!origin) throw Error('代码任务的项目连接已失效');
      await verifyTaskWorktree(origin.projectPath,run.input,run.taskWorkspace);
    },
    // Read-only completion observers never alter prompts, provider decisions or the original promise.
    subscribeAssistance(listener) { assistanceListeners.add(listener); return ()=>assistanceListeners.delete(listener); },
    // Only the live toolkit operation can inspect its own source thread.
    // Do not expose the inventory through snapshots, logs or the renderer.
    async hasToolkitMcp(runId, dispatchId, matches) {
      const run=runs.get(runId);
      if (!run?.input.toolkitId || run.input.dispatchId!==dispatchId || !run.sessionId ||
          run.connection.tool!=='codex' || !run.rpc) return false;
      const {rpc,sessionId}=run;
      // A cold native inventory can take more than five seconds while
      // remote servers connect. Share one budget across pages, only for
      // an explicit toolkit check. Chat and place reads never wait here.
      const deadline=performance.now()+15000;
      let cursor;
      for(let page=0;page<5;page++){
        const remaining=Math.ceil(deadline-performance.now());
        if(remaining<=0)return false;
        const result=await rpc.call('mcpServerStatus/list',{threadId:sessionId,detail:'toolsAndAuthOnly',limit:100,cursor},remaining);
        if (run.rpc!==rpc || sessionId!==run.sessionId || !Array.isArray(result?.data)) return false;
        if (result.data.some(matches)) return true;
        if (!result.nextCursor) return false;
        cursor=result.nextCursor;
      }
      return false;
    },
    assist(input,...args) {
      const promise=system.assist(input,...args);
      if (assistanceListeners.size) {
        const report=output=>{
          const text=typeof output==='string' ? output :
            [output?.answer,output?.result?.answer,output?.error,output?.message].find(value=>typeof value==='string');
          if (!text) return;
          for(const listener of assistanceListeners) {
            try { listener({origin:input.requestId,connectionId:input.connectionId,tool:input.tool,text}); } catch {}
          }
        };
        void promise.then(receipt=>report(receipt?.output),error=>report(error?.message));
      }
      return promise;
    },
    prepareConversation: system.prepareConversation,
    prepareTravelIdeas: system.prepareTravelIdeas,
    forgetNote: system.forgetNote,
    blockProject(projectId) { blockedProjects.add(projectId); system.blockProject(projectId); },
    unblockProject(projectId) { blockedProjects.delete(projectId); system.unblockProject(projectId); },
    async stopProject(projectId) {
      blockedProjects.add(projectId); system.blockProject(projectId);
      const selected = [...runs.values()].filter(run => run.input.projectId === projectId);
      if (selected.some(run => admissions.has(run.input.dispatchId) || transitions.has(run.runId) || run.acceptance === 'unknown')) throw Error('项目仍有受理结果未知或正在提交的执行，未删除；请核对源 Agent 状态后重试');
      await system.stopProject(projectId);
      for (const run of selected) {
        if (run.stoppedConfirmed === true) continue;
        await this.control(run.runId, 'cancel');
        if (run.stoppedConfirmed !== true) throw Error('尚未确认本项目源 Agent 已停止，未删除任何项目数据');
      }
      return selected.map(snapshot);
    },
    forgetProject(projectId) {
      const selected = [...runs.values()].filter(run => run.input.projectId === projectId);
      if (selected.some(run => admissions.has(run.input.dispatchId) || run.stoppedConfirmed !== true)) throw Error('仍有未停止的执行，不能移除运行记录');
      for (const run of selected) { runs.delete(run.runId); updateMonitor(run); dispatches.delete(run.input.dispatchId); }
      system.forgetProject(projectId); persist();
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async run(input, images = []) {
      assertProjectOpen(input.projectId);
      if (!input.dispatchId) throw new Error('缺少幂等派发 ID');
      if(input.masterTurn!==undefined && (!input.parallelGroupId || input.workItemId ||
          typeof input.masterTurn!=='string' || !/^[a-f\d-]{36}$/.test(input.masterTurn)))
        throw ownershipError('主会话必须绑定同一任务和分工组。');
      if (input.parallelGroupId !== undefined && (!input.relay || !input.taskId || !input.projectId ||
          input.purpose !== 'execution' || !/^team-[\da-f-]{36}$/.test(input.parallelGroupId) ||
          (input.workItemId !== undefined && !/^part-[\da-f-]{36}$/.test(input.workItemId))))
        throw ownershipError('并行分工标识不正确');
      if (!Array.isArray(images) || images.length>4 || images.some((image,index)=>!image || image.id!==input.noteImageIds?.[index] ||
          typeof image.url!=='string' || !/^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/u.test(image.url)) ||
          images.reduce((sum,image)=>sum+image.url.length,0)>11200000 || images.length!==(input.noteImageIds?.length ?? 0))
        throw ownershipError('首轮原文图片清单或内容与任务不符');
      const prior = dispatches.has(input.dispatchId) ? runs.get(dispatches.get(input.dispatchId)) : null;
      if (prior?.nodeReleased) throw ownershipError('已完成分工不能重开。');
      if (prior && dispatchIdentity(prior.input) !== dispatchIdentity(input)) throw Object.assign(new Error('IDEMPOTENCY_CONFLICT：同一派发 ID 的内容不能变化'), { rejected: true });
      if (admissions.has(input.dispatchId)) return admissions.get(input.dispatchId);
      if (dispatches.has(input.dispatchId)) {
        const existing = runs.get(dispatches.get(input.dispatchId));
        if (existing.acceptance === 'acknowledged') return snapshot(existing);
        const error = new Error(existing.acceptance === 'rejected' ? '源端未受理此派发，请重新提交' : '上次派发受理结果未知，请核对源会话后重试');
        error.rejected = existing.acceptance === 'rejected'; throw error;
      }
      const previous = runs.get(input.resumeFromRunId);
      if (input.resumeFromRunId) {
        if (!previous || previous.nodeReleased || previous.masterTurn || input.parallelGroupId && input.workItemId || !input.sourceSessionId || !input.projectId || !input.taskId ||
            previous.sessionId !== input.sourceSessionId || previous.input.parallelGroupId !== input.parallelGroupId || taskIdentity(previous.input) !== taskIdentity(input) ||
            previous.connection.connectionId !== input.connectionId ||
            (previous.input.agentId !== input.agentId && previous.fallback?.toConnectionId !== input.connectionId) ||
            (previous.input.purpose ?? 'execution') !== (input.purpose ?? 'execution') ||
            previous.acceptance !== 'acknowledged' || previous.stoppedConfirmed !== true ||
            transitions.has(previous.runId) || sourceOwner(previous.connection,input.sourceSessionId) !== previous)
          throw ownershipError('SOURCE_SESSION_MISMATCH：无法核对原任务的会话与停止回执。请在原会话中核对后重试。');
      } else if (input.sourceSessionId) throw ownershipError('NEW_SOURCE_SESSION_REQUIRED：新派发不能复用源会话；继续原任务请使用原执行记录');
      const unsettled = [...runs.values()].find(run => input.taskId && taskIdentity(run.input) === taskIdentity(input) && (admissions.has(run.input.dispatchId) || run.acceptance === 'unknown' || run.acceptance === 'acknowledged' && !run.stoppedConfirmed));
      if (unsettled) throw ownershipError('TASK_EXECUTION_UNSETTLED：原执行尚未确认停止或受理结果未知，请核对原执行，未重复派发');
      const connection = getConnection(input.connectionId); if (!connection) throw Object.assign(new Error('Agent 连接已失效，请重新配置'), { rejected: true });
      if (Object.hasOwn(input,'taskWorkspace')) throw ownershipError('工作目录由本机运行服务绑定');
      if (previous && (previous.connection.tool !== connection.tool ||
          !sameGitPath(previous.taskWorkspace?.source ?? previous.input.projectPath ?? previous.connection.projectPath,connection.projectPath)))
        throw ownershipError('原会话的 Agent 或任务目录已变化，请恢复原连接后继续。');
      const run = { input: { ...input }, runId: randomUUID(), sessionId: previous?.sessionId ?? randomUUID(), connection, acceptedAt: null, acceptance: 'rejected', sequence: 0, events: [], status: 'queued', tokens: null, usage: 0, requests: new Map(), rpc: null, stopping: false };
      if (previous && connection.tool === 'codex')
        run.threadTokenBase = previous.threadTokenTotal ?? (previous.input.resumeFromRunId ? null : previous.tokens);
      run.knownSessions = new Set([run.sessionId]);
      run.childUsage = new Map();
      runs.set(run.runId, run); dispatches.set(input.dispatchId, run.runId);
      // Register this admission before its first ownership check, even when no worktree is needed.
      const admission = Promise.resolve().then(async () => {
        try {
          if (beforeStart) {
            const report = await checkForRun(run,run.connection);
            if (!report.canStart) {
              const allowed = new Set(Array.isArray(input.allowedFallbackConnectionIds) ? input.allowedFallbackConnectionIds : []);
              const candidates = !input.sourceSessionId && !input.parallelGroupId ? fallbackConnections(connection.connectionId).filter(id => allowed.has(id)) : [];
              let replacement;
              for (const id of candidates) {
                const candidate = getConnection(id);
                if (!candidate || candidate.projectPath !== connection.projectPath || !['dsh', 'codex', 'claude', 'hermes', 'antigravity', 'workbuddy'].includes(candidate.tool) || (candidate.tool === 'workbuddy' && !candidate.binary)) continue;
                const checked = await checkForRun(run,candidate);
                if (checked.canStart) { replacement = candidate; break; }
              }
              if (!replacement) throw Object.assign(new Error(report.issue?.message || 'Agent 连接暂时不可用，请检查连接'), { incidentCode: report.issue?.code });
              run.fallback = { fromConnectionId: connection.connectionId, toConnectionId: replacement.connectionId, reason: report.issue?.title || '原 Agent 暂时不可用', acceptanceNotSent: true };
              run.input.originalConnectionId = connection.connectionId;
              run.connection = replacement;
              emit(run, { fallback: run.fallback });
            }
          }
          const predecessor = previous ?? (input.purpose === 'execution' && [...runs.values()].find(prior => prior !== run && prior.taskWorkspace && prior.input.parallelGroupId === input.parallelGroupId && sameGitPath(prior.taskWorkspace.source,run.connection.projectPath) && taskIdentity(prior.input) === taskIdentity(input)));
          // Resuming a task originally started without a managed worktree must keep that same cwd.
          if ((input.parallelGroupId || !input.relay) && (!previous || previous.taskWorkspace))
            run.taskWorkspace = await prepareTaskWorktree(run.connection.projectPath,input,predecessor?.taskWorkspace);
          if (run.taskWorkspace) persist();
          run.masterTurn=input.masterTurn;
          await attach(run, !!previous);
          assertProjectOpen(input.projectId);
          run.acceptance = 'unknown'; persist(); await prompt(run, run.taskWorkspace ? taskWorktreeInstructions(run.taskWorkspace, input.parallelGroupId)+'\n\n'+input.prompt : input.prompt, undefined, ['codex','workbuddy'].includes(run.connection.tool) ? images : []);
          run.acceptance = 'acknowledged'; run.acceptedAt = new Date().toISOString();
          if (run.fallback) emit(run, { fallback: run.fallback, fallbackAccepted: true }, false);
        } catch (error) {
          if (error.notSent) run.acceptance = 'rejected';
          try { await releaseCheck(run); await stopProcess(run); } catch (stopError) { error = new Error('源端尚未确认停止，受理结果未知，请查看原会话，暂不重派'); run.acceptance = 'unknown'; }
          emit(run, { status: 'failed', error: safeError(error), incidentCode: error.incidentCode });
          error.rejected = run.acceptance === 'rejected'; throw error;
        }
        // Receipt follows source enqueue acknowledgement, never process spawn alone.
        persist(); return snapshot(run);
      });
      admissions.set(input.dispatchId, admission);
      try { return await admission; } finally { admissions.delete(input.dispatchId); }
    },
    resolveIncident(runId, { reason, successorRunId } = {}) {
      const run = runs.get(runId), next = runs.get(successorRunId);
      if (reason !== 'handed_off' || !run || !run.stoppedConfirmed || !next || next === run || next.acceptance !== 'acknowledged' || !run.input.projectId || !run.input.taskId || run.input.projectId !== next.input.projectId || run.input.taskId !== next.input.taskId) throw new Error('尚未确认新 Agent 已接手这项任务');
      if (run.health?.incident?.status === 'open') {
        run.health.incident = { ...run.health.incident, status: 'resolved', resolvedAt: new Date(now()).toISOString(), resolvedReason: 'handed_off', successorRunId };
        emit(run, { incident: run.health.incident }, false);
      }
      return snapshot(run);
    },
    get lastPersistenceError() { return persistenceError; },
    async flush() { await persistenceWrite; try { await saveRuns?.([...runs.values()].map(snapshot)); persistenceError = null; } catch (error) { failedPersistence(error); throw error; } },
    listRuns() { return [...runs.values()].map(snapshot); },
    listPendingPermissionRuns() {
      return [...runs.values()].filter(canResolveRequest).flatMap(run => {
        const pendingPermissions = [...run.requests.values()].filter(permissionRequest).map(entry => entry.request);
        if (!pendingPermissions.length) return [];
        return [{runId: run.runId, projectId: run.input.projectId, taskId: run.input.taskId, title: run.input.title,
          tool: run.connection.tool, sessionId: run.sessionId, status: run.status, sequence: run.sequence, events: [], pendingPermissions}];
      });
    },
    read(runId) { const run = runs.get(runId); if (!run) throw new Error('执行不存在'); return snapshot(run); },
    recover,
    scan,
    async adopt(input) {
      if (Object.hasOwn(input,'taskWorkspace')) throw ownershipError('工作目录由本机运行服务绑定');
      assertProjectOpen(input.projectId);
      if (!input.sourceSessionId || !input.dispatchId) throw new Error('缺少准确源会话或幂等 ID');
      const connection = getConnection(input.connectionId);
      if (!connection) throw ownershipError('Agent 连接已失效，请重新配置');
      const existing = () => {
        const owned = sourceOwner(connection, input.sourceSessionId);
        const dispatched = dispatches.has(input.dispatchId) ? runs.get(dispatches.get(input.dispatchId)) : null;
        if (dispatched && (dispatched !== owned || taskIdentity(dispatched.input) !== taskIdentity(input))) throw ownershipError('IDEMPOTENCY_CONFLICT：导入 ID 已属于另一条执行记录');
        if (owned && (owned.connection.connectionId !== input.connectionId || taskIdentity(owned.input) !== taskIdentity(input))) throw ownershipError('SOURCE_SESSION_OWNED：源会话已属于另一项任务，不能转移或复用');
        return owned;
      };
      const owned = existing();
      if (owned) return snapshot(owned);
      const { sessions } = await scan(input.connectionId);
      assertProjectOpen(input.projectId);
      const admitted = existing();
      if (admitted) return snapshot(admitted);
      const session = sessions.find(s => s.sessionId === input.sourceSessionId);
      if (!session) throw new Error('在当前连接目录未找到此源会话');
      if (session.status === 'running') throw new Error('该会话仍在原工具执行，请先在原工具暂停');
      const runId = randomUUID(), events = [], replies = session.replies || [];
      for (const reply of replies) {
        events.push({ id: randomUUID(), sequence: events.length + 1, at: reply.at, runId, sessionId: session.sessionId, message: { id: reply.id, role: 'assistant', text: reply.text } });
        events.push({ id: randomUUID(), sequence: events.length + 1, at: reply.at, runId, sessionId: session.sessionId, reply: { id: reply.id, text: reply.text } });
      }
      const record = { ...input, adopted: true, runId, sessionId: session.sessionId, acceptedAt: new Date().toISOString(), acceptance: 'acknowledged', status: 'paused', sequence: events.length, events, tokens: session.tokens, lastReply: replies.at(-1)?.text };
      const result = recover(record); persist(); return result;
    },
    async control(runId, action, payload = {}) {
      const run = runs.get(runId); if (!run) throw new Error('执行不存在');
      const starting=!['stop','cancel','archive'].includes(action);
      const answering=action==='reply' && payload.requestId && run.requests.has(String(payload.requestId));
      if(run.nodeReleased || starting && run.input.parallelGroupId && run.input.workItemId && !answering)
        throw Object.assign(Error('分工只接受本次指令，结束后不可继续。'),{notSent:true});
      if(starting && run.masterTurn && !answering && payload.origin!=='master-turn' &&
         (!run.masterDelivery || !run.events.some(e=>e.masterTurn===run.masterTurn && e.turnCompleted && !e.error)))
        throw Object.assign(Error('请先等待主 Agent 完成调度。'),{notSent:true});
      if(starting){assertProjectOpen(run.input.projectId);assertSourceOwner(run);if(transitions.has(runId))throw Error('该执行仍在处理上一个操作');transitions.add(runId);}
      try {
      if (action === 'stop' || action === 'cancel' || action === 'archive') {
        const replyId = payload?.confirmReplyId ?? payload?.discardReplyId;
        const reviewing = action === 'stop' && replyId !== undefined;
        if (reviewing && (!run.input.relay || run.input.projectId !== payload.projectId || run.input.taskId !== payload.taskId ||
            run.input.workItemId || run.sessionId !== payload.sourceSessionId || run.status !== 'waiting_reply' ||
            !run.turnEnded || run.requests.size || run.stopping || transitions.has(runId) ||
            run.events.findLast(event => event.reply)?.reply.id !== replyId))
          throw Error('会话已更新，请查看最新回复后再操作。');
        run.userStopVersion = (run.userStopVersion || 0) + 1;
        run.onApprovalSwitchTurnEnd?.(null);
        if (!reviewing && ['codex', 'claude'].includes(run.connection.tool) && run.turnId && run.rpc && !run.rpc.closed) {
          run.interrupting=true;
          try { await run.rpc.call('turn/interrupt', { threadId: run.sessionId, turnId: run.turnId }); } catch {}
          finally { delete run.interrupting; }
        }
        await stopProcess(run);
        if (!run.stoppedConfirmed) {
          // Detaching our record cannot prove that a recovered/external source stopped.
          // Never let archive/cancel turn this uncertainty into a terminal ledger state.
          emit(run, { status: 'paused' });
          if (action !== 'stop') throw new Error('尚未确认源 Agent 已停止，未归档或取消。请在源 Agent 中停止执行并核对状态，再重试。');
          return snapshot(run);
        }
        emit(run, { status: action === 'archive' ? 'done' : action === 'cancel' ? 'cancelled' : 'paused',
          ...(reviewing && {reviewWaitInterrupted:true}) }); return snapshot(run);
      }
      if (action === 'resume') {
        const referenceCorrection = payload.origin === 'reference-correction';
        if (referenceCorrection && (payload.sourceSessionId !== run.sessionId || run.requests.size)) throw Object.assign(Error('原会话或授权已变化'),{notSent:true});
        const issue = resumeIssue(run);
        if (issue) throw Object.assign(Error(issue),{notSent:true});
        const stopVersion = run.userStopVersion;
        if (!run.rpc || run.rpc.closed) {
          if (!run.stoppedConfirmed && run.connection.tool === 'codex') await verifyInterruptedCodex(run);
          if (run.userStopVersion !== stopVersion) throw Error('已停止恢复操作。');
          await attach(run, true);
        }
        const checkResume = () => {
          if (run.userStopVersion !== stopVersion || run.stopping) throw Error('已停止恢复操作。');
          const issue = resumeIssue(run);
          if (issue) throw Error(issue);
        };
        checkResume();
        try {
          await prompt(run, payload.prompt || '请继续尚未完成的任务。', payload.displayPrompt, [], async () => {
            checkResume();
            run.resumePending = true;
            persist();
            await persistenceWrite;
            if (persistenceError) throw Error('本地记录保存失败，请恢复保存后重试。');
            if (run.userStopVersion !== stopVersion || run.stopping) { run.resumePending = false; throw Error('已停止恢复操作。'); }
          }, referenceCorrection ? 'system' : 'user');
          if (referenceCorrection && typeof payload.referenceIssueId === 'string') emit(run,{referenceCorrectionAck:payload.referenceIssueId});
        } catch (error) {
          if (error.sourceRejected || error.notSent || persistenceError) run.resumePending = false;
          persist();
          if (run.resumePending) throw Error(unknownResume);
          throw error;
        }
        run.resumePending = false;
        if (['paused', 'failed'].includes(run.status) && !run.turnEnded) emit(run, {status:'running'});
        else persist();
        return snapshot(run);
      }
      if (action !== 'reply') throw new Error('不支持的执行操作');
      const request = run.requests.get(String(payload.requestId));
      if (payload.requestToken && payload.requestToken !== request?.token) throw Error('该请求已更新，请核对当前请求。');
      if (request) {
        if (!canResolveRequest(run)) throw new Error('该请求已过期或执行已停止，未发送回答');
        if (payload.delegateToAI === true) return await switchPendingTurnToAI(run, request, payload.requestToken);
        let answer, approval;
        if (permissionRequest(request)) {
          approval = chooseApproval(request.approvals ?? approvalChoices(run.connection.tool, request.method, request.params), payload);
          answer = approval.response;
        } else { if (!payload.answer || typeof payload.answer !== 'object') throw new Error('请填写源端问题的回答'); answer = payload.answer; }
        request.answering = true;
        try { run.rpc.reply(request.wireId, answer); }
        finally { request.answering = false; }
        emit(run, { message: { id: randomUUID(), role: 'user', text: approval ? `${approval.label}${approval.rule ? `：${safeError(approval.rule)}` : ''}` : JSON.stringify(answer) } }); resolveRequest(run, String(payload.requestId)); return snapshot(run);
      }
      if (payload.requestId) throw new Error('该请求已过期，未发送回答');
      if (run.resumePending) throw Error(unknownResume);
      if (run.requests.size) throw Object.assign(Error('请先处理当前授权或问题，不能用普通消息跳过源端请求'),{notSent:true});
      if(payload.origin==='master-turn'){
        const previous=run.masterTurn, stopVersion=run.userStopVersion;
        const last=run.events.findLast(e=>e.status);
        const suspended=run.status==='paused' && run.stoppedConfirmed && last?.reviewWaitInterrupted===true;
        const interrupted=payload.resumeInterrupted===true && run.acceptance==='acknowledged' &&
          last?.masterTurn===previous && last?.runId===run.runId && last.sessionId===run.sessionId &&
          last.status===run.status && (run.status==='paused' && last.executionInterrupted && last.stoppedConfirmed && run.stoppedConfirmed ||
            last.turnInterrupted && ['failed','paused'].includes(run.status) &&
              (run.stoppedConfirmed || run.turnEnded && run.rpc && !run.rpc.closed && !run.stopping));
        const verify=()=>{
          const emptyDelivery=run.masterDelivery && payload.delivery===true && payload.retryEmpty===true &&
            run.events.some(e=>e.masterTurn===previous && e.turnCompleted && !e.error) &&
            !run.events.some(e=>e.masterTurn===previous && (e.reply?.text?.trim() ||
              e.message?.role==='assistant' && e.message.text?.trim()));
          if(!previous || run.masterTurn!==previous || run.masterDelivery && !emptyDelivery && !(interrupted && payload.delivery===true) ||
             !!payload.resumeInterrupted!==!!interrupted || previous!==payload.previousTurn ||
             !/^[a-f\d-]{36}$/.test(payload.turn) || payload.turn===previous ||
             payload.projectId!==run.input.projectId || payload.taskId!==run.input.taskId ||
             payload.groupId!==run.input.parallelGroupId || payload.sourceSessionId!==run.sessionId ||
             run.requests.size || run.userStopVersion!==stopVersion ||
             !(suspended && run.status==='paused' || interrupted && run.status===last.status ||
               run.status==='waiting_reply' && run.turnEnded && !run.stopping))
            throw Object.assign(Error('主会话或轮次已变化，未发送。'),{notSent:true});
        };
        verify();
        if(!run.rpc || run.rpc.closed)await attach(run,true);
        await prompt(run,payload.prompt,undefined,[],undefined,'system',()=>{
          verify();
          run.masterTurn=payload.turn;
          run.masterDelivery=payload.delivery===true;
        });
        return snapshot(run);
      }
      const automaticRepair = ['evidence-preflight','partial-continuation','reference-correction'].includes(payload.origin), stopVersion = run.userStopVersion;
      const checkRepair = () => {
        if (payload.sourceSessionId !== run.sessionId || run.status !== 'waiting_reply' || !run.turnEnded ||
            run.userStopVersion !== stopVersion || run.stopping || run.requests.size)
          throw Object.assign(Error('原会话已停止或有新的待处理请求，自动返工未发送'),{notSent:true});
      };
      if (automaticRepair) checkRepair();
      if (!run.rpc || run.rpc.closed) await attach(run, true);
      if (run.requests.size) throw Object.assign(Error('源端出现新的授权或问题，请先处理当前请求'),{notSent:true});
      if (automaticRepair) await prompt(run, payload.prompt, payload.displayPrompt, [], checkRepair, 'system');
      else await prompt(run, payload.prompt, payload.displayPrompt);
      if (payload.origin === 'reference-correction' && typeof payload.referenceIssueId === 'string') emit(run,{referenceCorrectionAck:payload.referenceIssueId});
      return snapshot(run);
      } finally {if(starting)transitions.delete(runId);}
    },
    async close() {
      closing = true;
      clearInterval(healthTimer);
      healthTimer = undefined;
      monitored.clear();
      await system.close();
      await Promise.all([...runs.values()].map(async run => {
        const lastStatus = run.events.findLast(event => event.status);
        const suspendedWait = run.status === 'waiting_reply' && !run.requests.size ||
          run.status === 'paused' && lastStatus?.reviewWaitInterrupted === true;
        await stopProcess(run);
        if(lastStatus?.turnInterrupted && !lastStatus.stoppedConfirmed && run.stoppedConfirmed && run.masterTurn &&
           lastStatus.masterTurn===run.masterTurn && lastStatus.status===run.status)
          emit(run,{status:run.status,turnInterrupted:true});
        if (!['done','cancelled','failed','paused'].includes(run.status))
          emit(run,{status:'paused',notice:suspendedWait ? '本轮已交回，等待处理成果。' : '客户端已退出，本轮执行已暂停。可在任务抽屉继续原会话。',
            ...(run.stoppedConfirmed && (suspendedWait ? {reviewWaitInterrupted:true} :
              run.input.parallelGroupId && {executionInterrupted:true}))});
      }));
    },
  };
}
