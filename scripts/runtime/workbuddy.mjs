// Use the CLI packaged by WorkBuddy, in its own login and permission context.
import {travelServers} from '#travel-mcp';
import { execFile, spawn } from 'node:child_process';
import { access, stat, mkdtemp, rm, readFile, realpath, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { nativeCliPermissionMode, verifyNativeMode } from './agent-approval-settings.mjs';
import { redactDiagnostic } from './health.mjs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const bundleId = 'com.tencent.workbuddy.mac';

async function detectWorkBuddyApp(apps) {
  for (const app of apps) {
    try {
      const { stdout } = await exec('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '--', path.join(app, 'Contents/Info.plist')], { timeout: 2000, maxBuffer: 65536 });
      const info = JSON.parse(stdout);
      const name = info.CFBundleExecutable;
      if (info.CFBundleIdentifier !== bundleId || typeof name !== 'string' || !/^[\w.-]+$/.test(name) || name === '.' || name === '..') continue;
      const executable = path.join(app, 'Contents/MacOS', name);
      if (!(await stat(executable)).isFile()) continue;
      await access(executable, constants.X_OK);
      const version = info.CFBundleShortVersionString;
      const cli = path.join(app, 'Contents/Resources/app.asar.unpacked/cli/bin/codebuddy');
      const binary = await stat(cli).then(async info => {
        if (!info.isFile()) return undefined;
        await access(cli, constants.R_OK);
        return cli;
      }).catch(() => undefined);
      return { app, ...(binary ? { binary } : {}), version: typeof version === 'string' && /^\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?$/.test(version) ? version : null };
    } catch {}
  }
  return null;
}

const npmPackage = '@tencent-ai/codebuddy-code';

async function npmWorkBuddy(root, expectedBin) {
  try {
    const base = await realpath(root);
    const manifest = JSON.parse(await readFile(path.join(base, 'package.json'), 'utf8'));
    if (manifest.name !== npmPackage || typeof manifest.bin?.codebuddy !== 'string') return null;
    const binary = await realpath(path.resolve(base, manifest.bin.codebuddy));
    if (!binary.startsWith(base + path.sep) || expectedBin && binary !== expectedBin || !(await stat(binary)).isFile()) return null;
    const file = await open(binary, 'r');
    try {
      const header = Buffer.alloc(80);
      await file.read(header, 0, header.length, 0);
      if (!/^#![^\n]*\bnode(?:\s|$)/.test(header.toString())) return null;
    } finally { await file.close(); }
    return {binary, loginBinary:binary, cliVersion:manifest.version};
  } catch { return null; }
}

export async function detectWorkBuddy({
  platform = process.platform, home = os.homedir(), env = process.env,
  apps = ['/Applications/WorkBuddy.app', path.join(home, 'Applications/WorkBuddy.app')],
  binary: selectedBinary, searchDirs,
} = {}) {
  if (!['darwin','win32','linux'].includes(platform)) return null;
  const desktop = platform === 'darwin' ? await detectWorkBuddyApp(apps) : null;
  const delimiter = platform === 'win32' ? ';' : ':';
  const dirs = searchDirs ?? [...new Set([
    ...(env.PATH || env.Path || '').split(delimiter).filter(dir => path.isAbsolute(dir)),
    ...(platform === 'win32' ? [env.APPDATA && path.join(env.APPDATA, 'npm')] :
      [path.join(home,'.local/bin'), '/opt/homebrew/bin','/usr/local/bin']),
  ].filter(Boolean))];
  const rootFromBin = async candidate => {
    try {
      const entry = await realpath(candidate);
      return npmWorkBuddy(path.dirname(path.dirname(entry)), entry);
    } catch { return null; }
  };
  if (selectedBinary && path.isAbsolute(selectedBinary)) {
    const selected = await rootFromBin(selectedBinary);
    if (selected) return {...desktop,...selected};
  }
  for (const dir of dirs) {
    const cli = await rootFromBin(path.join(dir,'codebuddy')) ||
      await npmWorkBuddy(path.join(dir, platform === 'win32' ? 'node_modules' : '../lib/node_modules', npmPackage));
    if (cli) return {...desktop,...cli};
  }
  const appData = platform === 'darwin' ? path.join(home,'Library/Application Support') :
    platform === 'win32' ? env.APPDATA : env.XDG_CONFIG_HOME || path.join(home,'.config');
  const installed = appData && await npmWorkBuddy(path.join(appData,'QuanDeck/tools/workbuddy-cli/node_modules',npmPackage));
  return installed ? {...desktop,...installed} : desktop;
}

export async function openWorkBuddy(app) {
  try { await exec('/usr/bin/open', ['-a', app], { timeout: 5000 }); }
  catch { throw new Error('无法打开 WorkBuddy，请先从“应用程序”打开客户端，再回来重试。'); }
}

// The bundled launcher is an extensionless Node script. Launch Services does
// not give packaged Electron apps the terminal's Node PATH.
export function workBuddyInvocation(connection, args) {
  return {
    binary: connection.nodePath || process.execPath,
    args: [connection.binary, ...args],
    env: {
      ...(connection.nodePath ? {} : { ELECTRON_RUN_AS_NODE: '1' }),
      CODEBUDDY_FORCE_LITE_WB_BUNDLE: /[\\/]WorkBuddy\.app[\\/]Contents[\\/]Resources[\\/]app\.asar\.unpacked[\\/]cli[\\/]bin[\\/]codebuddy$/i.test(connection.binary) ? '1' : '0',
    },
  };
}

const textOf = blocks => Array.isArray(blocks) ? blocks.filter(block => block?.type === 'text').map(block => block.text).join('') : '';
const sameInput = (received, sent) => typeof received === 'string'
  ? sent.length === 1 && received === sent[0].text
  : Array.isArray(received) && received.length === sent.length && received.every((block, index) =>
    block?.type === sent[index].type && (block.type === 'text' ? block.text === sent[index].text :
      block.source?.data === sent[index].source?.data && block.source?.media_type === sent[index].source?.media_type));

function inputBlocks(input) {
  return input.map(item => {
    if (item.type === 'text') return { type: 'text', text: item.text };
    const image = item.type === 'image' && /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(item.url);
    if (image) return { type: 'image', source: { type: 'base64', media_type: image[1], data: image[2] } };
    throw new Error('WorkBuddy 无法接收此附件格式');
  });
}

function turnTokens(event) {
  // result.usage is cumulative across resumed turns. Only sum turn-scoped facts.
  const snapshot = event._meta?.['codebuddy.ai/turnUsage'];
  if (snapshot?.scope !== 'turn' || snapshot.kind !== 'snapshot') return undefined;
  const usage = snapshot.total?.usage;
  if (!usage) return undefined;
  const counts = [usage.input_tokens, usage.output_tokens, usage.cache_read_input_tokens ?? 0, usage.cache_creation_input_tokens ?? 0];
  return counts.every(n => Number.isSafeInteger(n) && n >= 0) ? counts.reduce((sum,n) => sum+n, 0) : undefined;
}

function permissionPrompt(name, input) {
  const fileName = typeof input.file_path === 'string' && path.basename(input.file_path);
  switch (name) {
    case 'Read': return fileName ? 'WorkBuddy 想读取文件「' + fileName + '」。' : 'WorkBuddy 想读取一个文件。';
    case 'Edit':
    case 'Write': return fileName ? 'WorkBuddy 想修改文件「' + fileName + '」。' : 'WorkBuddy 想写入文件。';
    case 'Bash': {
      const description = typeof input.description === 'string' && redactDiagnostic(input.description).trim();
      return description && /[\u3400-\u9fff]/u.test(description) && description.length <= 100
        ? 'WorkBuddy 想在这台电脑上运行命令。它说明的用途是「' + description + '」。'
        : 'WorkBuddy 想在这台电脑上运行一条命令。展开操作详情可以查看具体命令。';
    }
    case 'WebSearch': return 'WorkBuddy 想上网查资料。';
    case 'WebFetch': return 'WorkBuddy 想打开网页读取资料。';
    case 'ImageGen': return 'WorkBuddy 想生成一张图片。';
    default: return 'WorkBuddy 想使用工具「' + name + '」。展开操作详情可以查看用途。';
  }
}

export function createWorkBuddyRuntime(connection, { spawnProcess = spawn, onNotification = () => {}, onRequest = () => {}, probe = false, approvalMode = 'manual' } = {}) {
  let closed = false, active, sessionId, resume = false;
  async function stop() {
    if (!active) return;
    const turn = active;
    turn.stopping = true;
    turn.child.kill();
    const force = setTimeout(() => turn.child.kill('SIGKILL'), 1500);
    let deadline;
    try {
      await Promise.race([turn.exited, new Promise((_, reject) => {
        deadline = setTimeout(() => reject(new Error('WorkBuddy 进程尚未确认退出')), 4000);
      })]);
    } finally { clearTimeout(force); clearTimeout(deadline); }
  }
  // A new stream-json process can read its own configuration while the user
  // types. Do not write a frame, accept a turn or start the admission clock
  // until the user actually sends this message.
  function launch() {
    const turnId = randomUUID();
    let content,admissionTimer;
    const invocation = workBuddyInvocation(connection, [
      '--print', '--verbose', '--output-format', 'stream-json', '--input-format', 'stream-json', '--replay-user-messages', '--include-partial-messages',
      '--permission-mode', probe ? 'default' : nativeCliPermissionMode(approvalMode), resume ? '--resume' : '--session-id', sessionId,
      ...(probe ? ['--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--no-session-persistence', '--setting-sources', 'user'] :
        ['--mcp-config',JSON.stringify({mcpServers:travelServers()})]),
    ]);
    const child = spawnProcess(invocation.binary, invocation.args, { cwd: connection.projectPath, shell: false, stdio: ['pipe','pipe','pipe'], env: { ...process.env, ...invocation.env } });
    let resolveReceipt, rejectReceipt;
    const receipt = new Promise((resolve, reject) => { resolveReceipt = resolve; rejectReceipt = reject; });
    const turn = { child, requests: new Map(), exited: new Promise(resolve => child.once('close', resolve)) };
    active = turn;
    let accepted = false, terminal, failure, trailing = '', sawInit = false, assistantText = '';
    const decoder = new StringDecoder('utf8');
    const notify = (method, data) => onNotification(method, { threadId: sessionId, ...data });
    const accept = () => {
      if (accepted) return;
      accepted = true; resume = true;
      clearTimeout(admissionTimer);
      resolveReceipt({ turn: { id: turnId } });
      notify('turn/started', { turn: { id: turnId } });
    };
    const abort = error => {
      failure ||= error;
      if (!accepted) rejectReceipt(failure);
      child.kill();
    };
    receipt.catch(()=>{});
    const tools = new Map();
    const startedTool = (id, name) => {
      if (!id || !name || tools.has(id)) return;
      tools.set(id, name);
      notify('item/started', { item: { type: 'dynamicToolCall', id, tool: name } });
    };
    let analyzing = false;
    const frame = line => {
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (turn.stopping || failure || terminal) return;
      if (event.session_id && event.session_id !== sessionId) { abort(new Error('WorkBuddy 返回了其他会话的记录')); return; }
      if (event.type === 'system' && event.subtype === 'init' && event.session_id === sessionId) {
        try { verifyNativeMode('WorkBuddy', probe ? 'manual' : approvalMode, event.permissionMode); }
        catch (error) { abort(error); return; }
        sawInit = true;
      }
      // Stdio control packets need not carry session_id. They belong to this
      // process and are only actionable after it acknowledged the actual input.
      if (!content) return;
      if (accepted && event.type === 'control_request' && typeof event.request_id === 'string') {
        const req = event.request || {}, id = event.request_id;
        if (turn.requests.has(id)) return;
        const input = req.input || {};
        if (probe || req.subtype !== 'can_use_tool' || typeof req.tool_name !== 'string') {
          child.stdin.write(JSON.stringify({ type:'control_response', response:{subtype:'error', request_id:id, error:'此请求未受理'} }) + '\n');
          return;
        }
        const isQuestion = req.tool_name === 'AskUserQuestion' && Array.isArray(input.questions);
        turn.requests.set(id, { input, isQuestion });
        onRequest({ id, method: isQuestion ? 'item/tool/requestUserInput' : 'item/commandExecution/requestApproval',
          params: { requestId:id, threadId:sessionId, toolName:req.tool_name, command:input.command, file_path:input.file_path,
            scope: redactDiagnostic(JSON.stringify(input)).slice(0, 1200),
            reason: isQuestion ? input.questions.map(q => q.question).join('\n') : permissionPrompt(req.tool_name, input),
            ...(isQuestion && { questions:input.questions.map(q => ({ ...q, id:q.question })) }) } });
        return;
      }
      if (accepted && event.type === 'control_cancel_request') {
        if (turn.requests.delete(event.request_id)) notify('serverRequest/resolved', {requestId:event.request_id});
        return;
      }
      if (!sawInit || event.session_id !== sessionId || event.parent_tool_use_id) return;
      if (event.type === 'user' && sameInput(event.message?.content, content)) accept();
      if (!accepted && !(event.type === 'result' && event.is_error)) return;
      if (event.type === 'stream_event' && event.event?.type === 'content_block_delta' &&
          event.event.delta?.type === 'text_delta' && typeof event.event.delta.text === 'string') {
        notify('item/agentMessage/delta', { itemId: turnId, delta: event.event.delta.text });
      }
      if (event.type === 'stream_event' && event.event?.type === 'content_block_start') {
        const block = event.event.content_block;
        if (block?.type === 'tool_use') {
          if (probe) { abort(new Error('WorkBuddy 在连接测试中请求工具，已中止')); return; }
          analyzing = false;
          startedTool(block.id, block.name);
        }
        if (block?.type === 'thinking' && !analyzing) {
          analyzing = true;
          notify('quandeck/event', {event:{step:{label:'正在分析任务'}}});
        }
      }
      if (event.type === 'stream_event' && event.event?.delta?.type === 'thinking_delta')
        notify('workbuddy/activity', {});
      if (event.type === 'user' && Array.isArray(event.message?.content)) {
        for (const block of event.message.content) {
          if (block.type !== 'tool_result' || !tools.has(block.tool_use_id)) continue;
          const tool = tools.get(block.tool_use_id);
          tools.delete(block.tool_use_id);
          notify('item/completed', {item:{type:'dynamicToolCall', id:block.tool_use_id, tool, success:!block.is_error}});
        }
      }
      if (event.type === 'assistant') {
        const blocks = Array.isArray(event.message?.content) ? event.message.content : [];
        const text = textOf(blocks);
        if (text) assistantText = text;
        for (const block of blocks.filter(b => b?.type === 'tool_use')) {
          if (probe) { abort(new Error('WorkBuddy 在连接测试中请求工具，已中止')); return; }
          startedTool(block.id, block.name);
        }
      }
      if (event.type === 'result') {
        child.stdin.end();
        if (event.is_error || event.subtype !== 'success') {
          const detail = (Array.isArray(event.errors) ? event.errors.filter(s => typeof s === 'string').join('\n') : '') || event.result || assistantText;
          failure = new Error(redactDiagnostic(detail || 'WorkBuddy 本轮执行失败'));
        } else {
          const reply = (typeof event.result === 'string' && event.result.trim()) ? event.result : assistantText;
          if (!reply.trim()) failure = new Error('WorkBuddy 本轮没有交回文字成果');
          else terminal = { text: reply, id: event.uuid || turnId, tokens: turnTokens(event) };
        }
      }
    };
    child.stdout.on('data', data => {
      trailing += decoder.write(data);
      let newline;
      while ((newline = trailing.indexOf('\n')) >= 0) { frame(trailing.slice(0,newline)); trailing = trailing.slice(newline+1); }
      if (trailing.length > 20 * 1024 * 1024) abort(new Error('WorkBuddy 数据帧超过限制'));
    });
    child.stderr.resume();  // Vendor diagnostics can contain authentication headers.
    child.once('error', error => { failure = error; });
    child.stdin.on('error', error => { failure ||= error; });
    child.once('close', code => {
      clearTimeout(admissionTimer);
      if (trailing) frame(trailing + decoder.end());
      for (const id of turn.requests.keys()) notify('serverRequest/resolved', {requestId:id});
      turn.requests.clear();
      active = undefined;
      const error = turn.stopping ? new Error('WorkBuddy 执行已停止') : failure || (code !== 0 || !terminal ? new Error('WorkBuddy 已退出，未交回完整成果' + (tools.size ? '。最后调用：' + [...tools.values()].at(-1) : '') + (code != null ? '（退出码 ' + code + '）' : '')) : undefined);
      if (error) {
        if (!accepted) rejectReceipt(error);
        else if (!turn.stopping) notify('turn/completed', { workBuddyProcessClosed: true, turn: { id: turnId, status: 'failed', error: { message: redactDiagnostic(error) } } });
        return;
      }
      if (terminal.tokens !== undefined)
        notify('quandeck/event', { event: { workBuddyTurnTokens: terminal.tokens } });
      notify('item/completed', { item: { type: 'agentMessage', id: terminal.id, text: terminal.text } });
      notify('turn/completed', { turn: { id: turnId, status: 'completed' } });
    });
    turn.send = blocks => {
      turn.send=undefined;
      if(failure||turn.stopping||child.stdin.destroyed)throw failure || new Error('WorkBuddy 连接已关闭，未发送消息。');
      content=blocks;
      admissionTimer=setTimeout(() => abort(new Error('WorkBuddy 未返回消息受理回执，请核对源会话')),45000);
      child.stdin.write(JSON.stringify({ type:'user',uuid:turnId,session_id:sessionId,parent_tool_use_id:null,message:{role:'user',content} })+'\n');
      return receipt;
    };
    return turn;
  }
  function start(params) {
    if (!sessionId || params.threadId!==sessionId || active && !active.send) throw new Error('WorkBuddy 会话忙或已变更');
    const blocks=inputBlocks(params.input);
    return (active || launch()).send(blocks);
  }
  const respond = (id, result) => {
    const req = active?.requests.get(id);
    if (!req || active.child.stdin.destroyed || active.child.stdin.writableEnded) throw new Error('WorkBuddy 请求已过期');
    const allow = req.isQuestion ? Boolean(result.answers) : result.decision === 'accept';
    const updatedInput = req.isQuestion && allow ? { ...req.input, answers:Object.fromEntries(
      Object.entries(result.answers).map(([key, answer]) => [key, answer.answers?.join(', ') || ''])) } : req.input;
    const response = allow ? { allowed:true, updatedInput } : { allowed:false, reason:'用户未批准本次操作', interrupt:result.decision === 'cancel' };
    active.child.stdin.write(JSON.stringify({ type:'control_response', response:{subtype:'success', request_id:id, response} }) + '\n');
    active.requests.delete(id);
  };
  return {
    get inputPrepared(){return !!active?.send&&!active.stopping},
    prepareInput(){
      if(!closed&&!active&&!resume&&sessionId&&!probe)launch();
    },
    reply:respond,
    reject(id) { if (active?.requests.has(id)) respond(id, {decision:'decline'}); },
    protocol: 'workbuddy-stream', canLoadSession: true, get closed() { return closed; },
    async call(method, params = {}) {
      if (closed) throw new Error('WorkBuddy 连接已关闭');
      if (method === 'thread/start' || method === 'thread/resume') {
        if(active)throw Error('WorkBuddy 正在使用当前会话。');
        resume = method === 'thread/resume';
        sessionId = resume ? params.threadId : randomUUID();
        return { thread: { id: sessionId } }; // The CLI must echo this ID to acknowledge the first prompt.
      }
      if (method === 'turn/start') return start(params);
      if (method === 'turn/interrupt') { await stop(); return {}; }
      throw new Error('WorkBuddy 不支持该运行操作');
    },
    async close() { closed = true; await stop(); },
  };
}

export async function probeWorkBuddy(connection, {spawnProcess, timeoutMs = 60000} = {}) {
  const projectPath = await mkdtemp(path.join(os.tmpdir(), 'quandeck-workbuddy-test-'));
  const nonce = 'QD-' + randomUUID();
  let text, timer, sessionId, resolve, reject;
  const result = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  const rpc = createWorkBuddyRuntime({ ...connection, projectPath }, { probe:true, spawnProcess,
    onNotification(method, params) {
      if (method === 'item/completed') text = params.item.text;
      if (method === 'turn/completed') {
        if (params.turn.error) reject(new Error(params.turn.error.message));
        else if (text?.trim() === nonce) resolve({ text, sessionId });
        else reject(new Error('WorkBuddy 模型回复未通过本次回显核对'));
      }
    },
  });
  try {
    sessionId = (await rpc.call('thread/start')).thread.id;
    timer = setTimeout(() => reject(new Error('WorkBuddy 模型回复超时')), timeoutMs);
    void rpc.call('turn/start', { threadId: sessionId, input: [{ type:'text', text:'Reply with exactly ' + nonce + '. Do not use any tools.' }] }).catch(reject);
    return await result;
  } finally { clearTimeout(timer); try { await rpc.close(); } finally { await rm(projectPath, { recursive: true, force: true }); } }
}
