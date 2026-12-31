import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { prepareTaskWorktree } from "./runtime/task-worktree.mjs";
import { mkdtemp, mkdir, writeFile, rm, realpath, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBridgeService, createBridgeServer, resumeCommand, validDirectory, commandInvocation, resolveCodexNpmCommand, windowsResumeScript, windowsDiscussionLaunch, windowsArgument, windowsTerminalBootstrap, findBinary, toolBinaryCandidates, terminalExecutable } from "./agent-bridge.mjs";

const MAIN = "019a7d11-6213-7110-9279-000000000001";
const CHILD = "019a7d11-6213-7110-9279-000000000002";
test('macOS opens a symlinked npm Agent using the selected Node even with a minimal desktop PATH', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'qd-launcher-'));
  try {
    const cli = path.join(folder, 'cli.js'), launcher = path.join(folder, 'codex');
    await writeFile(cli, '#!/usr/bin/env node\nconsole.log(process.argv[2]);', { mode: 0o755 });
    await symlink(cli, launcher);
    const invocation = await commandInvocation(launcher, ['hello world'], 'darwin', {
      env: { PATH: '/usr/bin:/bin' }, nodePath: process.execPath,
    });
    assert.equal(invocation.binary, process.execPath);
    assert.deepEqual(invocation.args, [await realpath(cli), 'hello world']);
    assert.equal(execFileSync(invocation.binary, invocation.args, {env:invocation.env,encoding:'utf8'}).trim(), 'hello world');
    await assert.rejects(commandInvocation(launcher, [], 'darwin', {nodePath:path.join(folder,'missing')}), {code:'NODE_REQUIRED'});
  } finally { await rm(folder, {recursive:true,force:true}); }
});
function fixture(overrides = {}) {
  const opened = []; const calls = [];
  const service = createBridgeService({
    findBinary: async (tool) => tool === "codex" ? "/bin/codex" : null,
    exec: async (_binary, args) => ({ stdout: args[0] === "resume" ? "Usage: codex resume [OPTIONS]\n-C, --cd <DIR>" : "codex-cli 0.161.0\n" }),
    validDirectory: async (dir) => dir,
    platform: "darwin",
    rpc: async (_binary, _cwd, action) => action(async (method, params) => {
      calls.push([method, params]);
      if (method === "account/read") return { account: { type: "chatgpt" }, requiresOpenaiAuth: true };
      return { thread: { id: params.threadId, cwd: "/project" } };
    }),
    terminalOpen: async (...args) => opened.push(args),
    ...overrides,
  });
  return { service, opened, calls };
}

test('the Mac proxy setting is scoped to one verified Codex connection and accepts no arbitrary values', async()=>{
  let saved;
  const {service}=fixture({saveConnections:rows=>{saved=rows}});
  const input={tool:'codex',projectPath:'/work'};
  try{
    const direct=await service.test(input);
    const system=await service.test({...input,codexSystemProxy:true});
    assert.notEqual(direct.connectionId,system.connectionId);
    assert.equal((await service.test(input)).connectionId,direct.connectionId);
    assert.equal(system.codexSystemProxy,true);
    assert.equal(saved.find(c=>c.connectionId===system.connectionId).codexSystemProxy,true);
    assert.equal(saved.find(c=>c.connectionId===direct.connectionId).codexSystemProxy,undefined);
    await assert.rejects(service.test({...input,codexSystemProxy:'custom'}),/系统代理/);
    await assert.rejects(service.test({...input,tool:'dsh',codexSystemProxy:true}),/系统代理/);
  }finally{await service.runtime.close()}
});

test("detect installation/version without login secrets", async () => {
  const { service } = fixture(); const result = await service.tools();
  assert.equal(result.tools[0].version, "0.161.0");
  assert.equal(result.tools[0].login, "unknown");
  assert.equal(result.tools[1].installed, false);
});
test("connection probes expose implemented App Server adapter without dispatching a task", async () => {
  const { service, calls, opened } = fixture();
  const result = await service.test({ tool: "codex", projectPath: "/project" });
  assert.equal(result.status, "ready");
  assert.equal(result.capabilities.sourceOpen, true);
  assert.equal(result.capabilities.observe, true);
  assert.equal(result.capabilities.dispatch, true);
  assert.equal(result.cliVersion, "0.161.0");
  assert.deepEqual(calls.map(([method]) => method), ["account/read"]);
  assert.equal(opened.length, 0);
});
test('connection checks report login without selecting or saving a model for future turns', async () => {
  const {service}=fixture({rpc:async (_binary,_cwd,inspect)=>inspect(async (method,params)=>{
    assert.equal(method,'account/read');
    assert.deepEqual(params,{refreshToken:false});
    return {account:{type:'chatgpt'}};
  })});
  for(const extra of [{},{model:'old-profile'}]){
    const result=await service.test({tool:'codex',projectPath:'/project',...extra});
    assert.equal(result.status,'ready');
    assert.equal(result.model,undefined);
    assert.doesNotMatch(result.note,/old-profile/);
  }
  assert.ok(service.listConnections().connections.every(c=>!c.model));
});
test('Codex retries only one transient metadata handshake and never dispatches during connection checks', async () => {
  for (const [cause, expected] of [['workspace routing discovery timed out', 2], ['workspace routing discovery failed', 2], ['Agent 连接准备超时（account/read）', 2], ['credentials expired', 1]]) {
    let count=0;
    const {service}=fixture({rpc:async()=>{count++; throw Error(cause);}});
    await assert.rejects(service.test({tool:'codex',projectPath:'/project'}),new RegExp(cause));
    assert.equal(count,expected);
    assert.deepEqual(service.runtime.listRuns(),[]);
    assert.deepEqual(service.listConnections().connections,[]);
  }
  let count=0;
  const {service}=fixture({rpc:async (_binary,_cwd,inspect)=>{
    if (++count===1) throw Error('workspace routing discovery timed out');
    return inspect(async()=>({account:{type:'apiKey'}}));
  }});
  assert.equal((await service.test({tool:'codex',projectPath:'/project'})).status,'ready');
  assert.equal(count,2);
  assert.deepEqual(service.runtime.listRuns(),[]);
});
test("sample IDs never reach source tool", async () => {
  const { service, opened } = fixture();
  assert.equal((await service.open({ mode: "sample", sessionId: "demo-search" })).status, "unavailable");
  assert.equal(opened.length, 0);
});
test("unpaired live open is rejected", async () => {
  const { service } = fixture();
  await assert.rejects(service.open({ mode: "live", tool: "codex", connectionId: "fake", sessionId: MAIN }), /连接已失效/);
});
test("exact child session is validated then opened, request identity preserved", async () => {
  const { service, opened, calls } = fixture();
  const c = await service.test({ tool: "codex", projectPath: "/project" });
  const r = await service.open({ mode: "live", tool: "codex", connectionId: c.connectionId, sessionId: MAIN, childSessionId: CHILD, parentSessionId: MAIN, requestId: "approval-4" });
  assert.equal(r.status, "opened"); assert.equal(r.targetSessionId, CHILD); assert.equal(r.requestId, "approval-4");
  assert.equal(opened[0][2], CHILD); assert.equal(calls.at(-1)[0], "thread/read");
});
test("non-resumable child explicitly falls back to parent, no pretend anchor navigation", async () => {
  const { service, opened } = fixture({ rpc: async (_b, _p, action) => action(async (method, params) => {
    if (method === "account/read") return { account: {}, requiresOpenaiAuth: true };
    if (params.threadId === CHILD) throw new Error("not found");
    return { thread: { id: MAIN, cwd: "/project" } };
  }) });
  const c = await service.test({ tool: "codex", projectPath: "/project" });
  const r = await service.open({ mode: "live", tool: "codex", connectionId: c.connectionId, sessionId: CHILD, parentSessionId: MAIN, childCallId: "call-1" });
  assert.equal(r.status, "parent_opened"); assert.equal(r.childCallId, "call-1"); assert.equal(opened[0][2], MAIN);
});
test("cross-project threads cannot launch", async () => {
  const { service, opened } = fixture({ rpc: async (_b, _p, action) => action(async (method, params) => method === "account/read" ? { account: {} } : { thread: { id: params.threadId, cwd: "/other-project" } }) });
  const c = await service.test({ tool: "codex", projectPath: "/project" });
  await assert.rejects(service.open({ mode: "live", tool: "codex", connectionId: c.connectionId, sessionId: MAIN }), /不属于/);
  assert.equal(opened.length, 0);
});
test("bad session IDs are not interpolated into a terminal command", async () => {
  assert.throws(() => resumeCommand("/bin/codex", "/project", "$(touch /tmp/bad)"));
  const command = resumeCommand("/bin/codex", "/a'b $(touch /tmp/bad)", MAIN);
  assert.ok(command.includes("'/a'\\''b $(touch /tmp/bad)'"));
  await assert.rejects(validDirectory("relative/path"));
  await assert.rejects(validDirectory("/project\nexec bad"));
});
test("sign-in failure never creates a connection", async () => {
  const { service } = fixture({ rpc: async (_bin, _cwd, action) => action(async () => ({ account: null, requiresOpenaiAuth: true })) });
  const r = await service.test({ tool: "codex", projectPath: "/project" });
  assert.equal(r.status, "needs_login"); assert.equal(r.connectionId, undefined);
});
test("HTTP token and origin enforced; reply endpoint never accepts a permission", async () => {
  const { service } = fixture();
  const server = createBridgeServer({ token: "test-secret", origins: ["http://127.0.0.1:4173"], service });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(base + "/v1/tools")).status, 401);
    assert.equal((await fetch(base + "/v1/tools", { headers: { Authorization: "Bearer test-secret", Origin: "https://evil.example" } })).status, 403);
    const headers = { Authorization: "Bearer test-secret", Origin: "http://127.0.0.1:4173" };
    assert.equal((await fetch(base + "/v1/tools", { headers })).status, 200);
    const result = await fetch(base + "/v1/interactions/respond", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "r", response: { kind: "permission", decision: "allow_once" } }) });
    assert.equal(result.status, 501);
    for(const [path,body] of [
      ['/v1/runtime/run',{masterTurn:'a'.repeat(36)}],
      ['/v1/runtime/control',{runId:'run',action:'reply',payload:{origin:'master-turn'}}],
      ['/v1/interactions/respond',{runId:'run',origin:'master-turn'}],
    ]){
      const blocked=await fetch(base+path,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
      assert.equal(blocked.status,400);
      assert.match((await blocked.json()).error,/主会话调度/);
    }
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

const WINDOWS_SHIM = "C:\\Users\\test'Quoted & Friends\\AppData\\Roaming\\npm\\codex.cmd";
const WINDOWS_ENTRY = WINDOWS_SHIM.replace(/codex\.cmd$/, 'node_modules\\@openai\\codex\\bin\\codex.js');
const WINDOWS_NODE = 'C:\\Program Files\\nodejs\\node.exe';
function npmFixture(overrides = {}) {
  return {
    env: { PATH: 'C:\\Program Files\\nodejs' },
    readFile: async file => file.endsWith('package.json') ? '{"name":"@openai/codex"}' : '@"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*',
    isFile: async file => [WINDOWS_ENTRY, WINDOWS_NODE].includes(file),
    ...overrides,
  };
}

test('known npm Codex shim bypasses cmd.exe for RPC, metadata and arbitrary prompts', async () => {
  for (const args of [['--version'], ['app-server', '--stdio'], ['resume', '--help'], ['--cd', 'C:\\100%\\旅行', '去芭提雅\n预算 "5k" & %PATH% ! $()']]) {
    const command = await commandInvocation(WINDOWS_SHIM, args, 'win32', npmFixture());
    assert.equal(command.binary, WINDOWS_NODE);
    assert.deepEqual(command.args, [WINDOWS_ENTRY, ...args]);
  }
  const native = await commandInvocation('C:\\Tools\\codex.exe', ['--version'], 'win32');
  assert.equal(native.binary, 'C:\\Tools\\codex.exe');
});

test('npm resolution requires matching wrapper, package and a real standalone node executable', async () => {
  assert.equal(await resolveCodexNpmCommand(WINDOWS_SHIM, npmFixture({ readFile: async () => 'echo unrelated' })), null);
  assert.equal(await resolveCodexNpmCommand(WINDOWS_SHIM, npmFixture({ isFile: async file => file === WINDOWS_ENTRY })), null);
  assert.equal(await resolveCodexNpmCommand(WINDOWS_SHIM, npmFixture({ readFile: async file => file.endsWith('package.json') ? '{"name":"unrelated"}' : '@"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js"' })), null);
});

test('unknown batch wrappers retain fixed metadata probes but reject dynamic argument forwarding', async () => {
  const options = npmFixture({ isFile: async () => false });
  for (const args of [['--version'], ['app-server', '--stdio'], ['resume', '--help']]) {
    const command = await commandInvocation(WINDOWS_SHIM, args, 'win32', options);
    assert.equal(command.binary, 'powershell.exe');
    const script = Buffer.from(command.args.at(-1), 'base64').toString('utf16le');
    assert.ok(script.includes("test''Quoted & Friends"));
    assert.ok(script.endsWith(args.map(value => "'" + value + "'").join(' ')));
  }
  await assert.rejects(commandInvocation(WINDOWS_SHIM, ['resume', MAIN, '-C', 'C:\\%TEMP%'], 'win32', options), /不能安全接收/);
  await assert.rejects(commandInvocation(WINDOWS_SHIM, ['hello & calc.exe'], 'win32', options), /不能安全接收/);
});

// Independently decode CRT command lines to verify escaping produces exactly the original argv.
function parseWindowsArguments(line) {
  const args = []; let index = 0;
  while (index < line.length) {
    while (/\s/.test(line[index] || '') && index < line.length) index++;
    if (index === line.length) break;
    let value = ''; let quoted = false;
    while (index < line.length && (quoted || !/\s/.test(line[index]))) {
      let slashes = 0;
      while (line[index] === '\\') { slashes++; index++; }
      if (line[index] === '"') {
        value += '\\'.repeat(Math.floor(slashes / 2));
        if (slashes % 2) value += '"'; else quoted = !quoted;
        index++;
      } else {
        value += '\\'.repeat(slashes);
        if (index < line.length) value += line[index++];
      }
    }
    args.push(value);
  }
  return args;
}

test('Windows native process arguments round-trip Chinese, quotes, newlines and cmd metacharacters', async () => {
  const prompt = '我要去芭提雅\n预算 "5000"，路径 C:\\trip\\；%PATH% ! & | < > ^ $(calc.exe)';
  const args = ['', prompt, 'C:\\folder with spaces\\', 'two\\"quotes', "test'Quoted"];
  assert.deepEqual(parseWindowsArguments(args.map(windowsArgument).join(' ')), args);
  const prepared = await windowsDiscussionLaunch(WINDOWS_SHIM, "C:\\Work\\test'Quoted %TEMP%", 'codex', prompt, npmFixture());
  assert.equal(prepared.needsPaste, false);
  assert.ok(prepared.script.includes('ProcessStartInfo'));
  assert.ok(prepared.script.includes("$launch.FileName = 'C:\\Program Files\\nodejs\\node.exe'"));
  assert.ok(prepared.script.includes('$launch.UseShellExecute = $false'));
  assert.ok(!prepared.script.includes('codex.cmd'));
  const encodedArgs = prepared.script.match(/\$launch\.Arguments = '([\s\S]*?)'\n\$agent/)[1].replaceAll("''", "'");
  assert.deepEqual(parseWindowsArguments(encodedArgs), [WINDOWS_ENTRY, '--cd', "C:\\Work\\test'Quoted %TEMP%", prompt]);
  const resume = await windowsResumeScript(WINDOWS_SHIM, "C:\\Work\\test'Quoted $test", MAIN, npmFixture());
  assert.ok(resume.includes("Set-Location -LiteralPath 'C:\\Work\\test''Quoted $test'"));
  await assert.rejects(windowsResumeScript(WINDOWS_SHIM, 'C:\\Work', 'id;calc.exe', npmFixture()));
});

test('unknown Windows shim does not contain prompt and explicitly requests paste', async () => {
  const prompt = 'UNIQUE_PROMPT " & %TEMP%\nsecond line';
  const prepared = await windowsDiscussionLaunch('C:\\Tools\\agent.cmd', 'C:\\Project', 'cursor', prompt);
  assert.equal(prepared.needsPaste, true);
  assert.ok(!prepared.script.includes(prompt));
  assert.ok(prepared.script.endsWith("& 'C:\\Tools\\agent.cmd'"));
  assert.deepEqual(prepared.invocation, { binary: 'C:\\Tools\\agent.cmd', args: [] });
  assert.ok(prepared.script.includes('粘贴'));
});

test('unknown Codex shim retains SDK source window but does not launch unsafe terminal arguments', async () => {
  const { service } = fixture({ platform: 'win32', findBinary: async () => WINDOWS_SHIM, resolveCodexNpmCommand: async () => null });
  const c = await service.test({ tool: 'codex', projectPath: 'C:\\Project' });
  assert.equal(c.status, 'ready');
  assert.equal(c.capabilities.sourceOpen, true);
  assert.equal(c.capabilities.resume, true);
});

test('discussion API surfaces paste requirement instead of claiming prompt delivery', async () => {
  const { service } = fixture({ launchDiscussion: async () => ({ needsPaste: true }) });
  const c = await service.test({ tool: 'codex', projectPath: '/project' });
  const r = await service.discuss({ connectionId: c.connectionId, prompt: '旅行计划' });
  assert.equal(r.needsPaste, true);
  assert.match(r.message, /未自动传入/);
});

test('discussion launches only after a tested project and explicit request', async () => {
  const launches = [];
  const { service } = fixture({ launchDiscussion: async (...args) => launches.push(args) });
  await assert.rejects(service.discuss({ connectionId: 'missing', prompt: '分析旅行' }), /连接已失效/);
  const connection = await service.test({ tool: 'codex', projectPath: '/project' });
  assert.equal(launches.length, 0);
  await service.discuss({ connectionId: connection.connectionId, prompt: '先分析目的与约束，再拆解任务' });
  assert.deepEqual(launches[0], ['/bin/codex', '/project', 'codex', '先分析目的与约束，再拆解任务']);
  await assert.rejects(service.discuss({ connectionId: connection.connectionId, prompt: '' }));
});

test('interactive discussion uses documented per-tool arguments', async () => {
  const { discussionArguments } = await import('./agent-bridge.mjs');
  assert.deepEqual(discussionArguments('codex', '/project', 'hello'), ['--cd','/project','hello']);
  assert.deepEqual(discussionArguments('claude', '/project', 'hello'), ['hello']);
  assert.deepEqual(discussionArguments('cursor', '/project', 'hello'), ['hello']);
  assert.deepEqual(discussionArguments('opencode', '/project', 'hello'), ['/project']);
});

test('Windows terminal bootstrap quotes the script path and keeps prompts out of the process command line', () => {
  const file = "C:\\Users\\test'Quoted %temp%\\invocation.json";
  const outer = windowsTerminalBootstrap(file);
  const encoded = outer.match(/'-EncodedCommand','([^']+)'/)[1];
  const inner = Buffer.from(encoded, 'base64').toString('utf16le');
  assert.ok(inner.includes("Get-Content -LiteralPath 'C:\\Users\\test''Quoted %temp%\\invocation.json' -Raw -Encoding UTF8 | ConvertFrom-Json"));
  assert.ok(!inner.includes("ExecutionPolicy"));
  assert.ok(!inner.includes("Invoke-Expression"));
  assert.ok(outer.length < 3000);
});


test('terminal paths never become Agent connections or touch a project directory', async () => {
  const touches = [];
  const { service } = fixture({
    findBinary: async () => { touches.push('locate'); return '/bin/dsh'; },
    validDirectory: async () => { touches.push('project'); return '/project'; },
    exec: async () => { touches.push('execute'); return { stdout: '' }; },
    rpc: async () => { touches.push('rpc'); return {}; },
  });
  for (const binary of ['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', 'C:\\Program Files\\PowerShell\\7\\pwsh.EXE', 'cmd.exe', '/bin/bash', '/bin/zsh', '/bin/sh', '/usr/bin/fish', 'wt.exe']) {
    await assert.rejects(service.test({ tool: 'dsh', binary, projectPath: '/not-a-project' }), /执行终端.*不是 Agent CLI/);
    await assert.rejects(commandInvocation(binary, ['sdk']), /执行终端/);
  }
  for (const nodePath of ['powershell.exe', '/bin/bash']) {
    await assert.rejects(service.test({ tool: 'dsh', binary: '/bin/dsh.js', nodePath, projectPath: '/not-a-project' }), /Node.js 路径不能/);
  }
  assert.deepEqual(touches, []);
  assert.deepEqual(service.exportConnections(), []);
  assert.equal(terminalExecutable('/opt/dsh/bin/dsh'), null, 'legitimate shell wrappers remain valid CLI candidates');
});

test('auto-detected terminal and missing DSH CLI never imply a working or absent Web GUI', async () => {
  const touches = [];
  const { service } = fixture({ findBinary: async tool => tool === 'dsh' ? 'powershell.exe' : null,
    exec: async () => { touches.push('execute'); return { stdout: '5.1.0' }; },
    validDirectory: async () => { touches.push('project'); return '/project'; },
  });
  const dsh = (await service.tools()).tools.find(tool => tool.tool === 'dsh');
  assert.equal(dsh.installed, false); assert.equal(dsh.adapter, 'unavailable'); assert.equal(dsh.version, null);
  assert.match(dsh.note, /执行终端/);
  await assert.rejects(service.test({ tool: 'dsh', projectPath: '/project' }), /执行终端/);
  assert.deepEqual(touches, []);
  const missing = fixture({ findBinary: async () => null }).service;
  assert.match((await missing.tools()).tools.find(tool => tool.tool === 'dsh').note, /PATH.*标准安装目录.*Web GUI/);
  await assert.rejects(missing.test({ tool: 'dsh', projectPath: '/project' }), /此结果不代表未安装/);
});

test('Windows CLI discovery accepts Path case and quoted directories in search order', () => {
  const list = toolBinaryCandidates('dsh', { platform: 'win32', home: 'C:\\Users\\test', env: {
    pAtH: '"C:\\企业工具";C:\\second;C:\\企业工具;;relative', AppData: 'C:\\Users\\test\\AppData\\Roaming',
  } });
  assert.equal(list[0], 'C:\\企业工具\\dsh.exe');
  assert(list.indexOf('C:\\企业工具\\deepseek-harness.cmd') < list.indexOf('C:\\second\\dsh.exe'));
  assert.equal(list.filter(file => file === 'C:\\企业工具\\dsh.exe').length, 1);
  assert(list.includes('C:\\Users\\test\\AppData\\Roaming\\npm\\dsh.cmd'));
  assert(!list.some(file => file.includes('relative')));
  assert(!list.some(file => file.includes('homebrew')));
  const mixed = toolBinaryCandidates('dsh', {platform:'win32',home:'C:\\User',env:{PATH:'',Path:'C:\\tools'}});
  assert.equal(mixed[0], 'C:\\tools\\dsh.exe');
});

test('real file discovery respects earlier PATH entries; explicit CLI bypasses discovery', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'quandeck-cli-detection-'));
  try {
    const first = path.join(dir, 'first'), second = path.join(dir, 'second');
    await mkdir(first); await mkdir(second);
    const extension = process.platform === 'win32' ? '.exe' : '';
    const alias = path.join(first, 'deepseek-harness' + extension), later = path.join(second, 'dsh' + extension);
    await writeFile(alias, 'fixture, never executed', { mode: 0o755 });
    await writeFile(later, 'fixture, never executed', { mode: 0o755 });
    assert.equal(await findBinary('dsh', {home:dir,env:{[process.platform === 'win32' ? 'Path' : 'PATH']:[first,second].join(path.delimiter)}}), alias);
    const { service } = fixture({findBinary:async()=>{throw Error('explicit CLI must bypass PATH search');}});
    const connection = await service.test({tool:'codex',binary:later,projectPath:dir});
    assert.equal(connection.binary,later); assert.equal(connection.status,'ready');
  } finally { await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100}); }
});


test('unknown DSH CLI version never grants capabilities or creates a connection', async () => {
  const entry=fileURLToPath(new URL('./runtime/fixtures/protocol-peer.mjs',import.meta.url));
  for (const output of ['GUI runtime', null]) {
    const metadata=[];let sdkStarts=0;
    const {service}=fixture({findBinary:async()=>entry,
      exec:async(binary,args,options)=>{metadata.push({binary,args,options});if(output===null)throw Error('version unavailable');return{stdout:output};},
      spawnProcess:()=>{sdkStarts++;throw Error('incompatible version must not start SDK');},
    });
    const result=await service.test({tool:'dsh',projectPath:'/project',nodePath:process.execPath,provider:'deepseek-official',model:'irrelevant'});
    assert.equal(result.status,'unsupported');assert.equal(result.connectionId,undefined);assert.equal(result.discussionOpen,false);
    assert(Object.values(result.capabilities).every(value=>value===false));assert.deepEqual(service.exportConnections(),[]);
    assert.equal(sdkStarts,0);assert.equal(metadata.length,1);assert.equal(metadata[0].binary,process.execPath);assert.deepEqual(metadata[0].args,[entry,'--version']);
    assert.equal(metadata[0].options.timeout,4000);
    assert.match(result.note,/无法确认.*实际版本/);
  }
});

test('DSH JS metadata uses the Electron Node mode when no standalone Node path is given',async()=>{
  const entry=fileURLToPath(new URL('./runtime/fixtures/protocol-peer.mjs',import.meta.url));let seen;
  const {service}=fixture({findBinary:async()=>entry,exec:async(binary,args,options)=>{seen={binary,args,options};return{stdout:'unknown'};}});
  await service.test({tool:'dsh',projectPath:'/project',provider:'deepseek-official',model:'irrelevant'});
  assert.equal(seen.binary,process.execPath);assert.deepEqual(seen.args,[entry,'--version']);assert.equal(seen.options.env.ELECTRON_RUN_AS_NODE,'1');
});

test('rc2 connection exposes real dispatch but never grants unsupported recovery or approvals',async()=>{
  const entry=fileURLToPath(new URL('./runtime/fixtures/dsh-rc2-peer.mjs',import.meta.url));
  const projectPath=await mkdtemp(path.join(os.tmpdir(),'quandeck-rc2-connection-'));
  await writeFile(path.join(projectPath,'dsh-config.yml'),JSON.stringify([{name:'@deepseek-ai/dsh-agent-default-model',config:{provider:'deepseek-official',model:'source-config'}}]));
  const service=createBridgeService();
  try {
    const result=await service.test({tool:'dsh',binary:entry,nodePath:process.execPath,projectPath,provider:'deepseek-official',model:'test-contract'});
    assert.equal(result.status,'ready'); assert.equal(result.protocol,'legacy-rc2');
    assert.equal(result.sourceModel.model,'source-config');assert.equal(service.exportConnections()[0].model,undefined);
    assert.equal(result.capabilities.dispatch,true); assert.equal(result.capabilities.observe,true);
    assert.equal(result.capabilities.resume,false); assert.equal(result.capabilities.permissions,false);
    assert.equal(service.exportConnections()[0].canResume,false);
    assert.equal(service.exportConnections()[0].protocol,'legacy-rc2');
    assert.match(result.note,/停止执行或退出 QuanDeck 后无法恢复/);
  } finally {await service.runtime.close();await rm(projectPath,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});

test('opens the exact local managed DSH or Hermes session without a browser', async () => {
  for (const tool of ['dsh', 'hermes']) {
    const connectionId = `${tool}-connection`;
    const calls = [];
    const { service, opened } = fixture({
      connections: [{ connectionId, tool, projectPath: '/project', binary: '/bin/agent' }],
      initialRuns: [{ connectionId, runId: 'local-run', sessionId: MAIN, dispatchId: 'dispatched', status: 'done',
        events: [{ child: { sessionId: CHILD } }] }],
      openManagedRun: async (...args) => calls.push(args),
    });
    const request = { connectionId, tool, mode: 'live', sessionId: MAIN };
    assert.equal((await service.open(request)).status, 'opened');
    assert.equal((await service.open({ ...request, childSessionId: CHILD })).targetSessionId, CHILD);
    assert.equal((await service.open({ ...request, childSessionId: 'foreign' })).status, 'unavailable');
    const native = await service.open({ ...request, destination: 'native' });
    assert.equal(native.status, 'unavailable');
    assert.match(native.message, /原生会话跳转/);
    assert.deepEqual(calls, [['local-run', undefined], ['local-run', CHILD]]);
    assert.deepEqual(opened, []);
  }
});

test('native Codex handoff validates ownership and opens the real app without terminal or prompt', async () => {
  const appIds = [];
  const { service, opened, calls } = fixture({ openCodexDesktop: async id => { appIds.push(id); return true; } });
  const c = await service.test({ tool: 'codex', projectPath: '/project' });
  const result = await service.open({ mode: 'live', tool: 'codex', connectionId: c.connectionId, sessionId: MAIN, destination: 'native' });
  assert.equal(result.destination, 'desktop'); assert.deepEqual(appIds, [MAIN]); assert.equal(opened.length, 0);
  assert.equal(calls.filter(([method]) => method === 'thread/read').length, 1);
  assert.equal(calls.some(([method]) => method === 'turn/start'), false);
});
test('native Codex handoff falls back to exact CLI session only when desktop is unavailable', async () => {
  const { service, opened } = fixture({ openCodexDesktop: async () => false });
  const c = await service.test({ tool: 'codex', projectPath: '/project' });
  const result = await service.open({ mode: 'live', tool: 'codex', connectionId: c.connectionId, sessionId: MAIN, destination: 'native' });
  assert.equal(result.destination, 'terminal'); assert.equal(opened[0][2], MAIN);
});
test('native Codex handoff rejects a cross-project source before attempting the app', async () => {
  let launches = 0;
  const { service } = fixture({ openCodexDesktop: async () => { launches++; return true; }, rpc: async (_b, _p, action) => action(async (method, params) => method === 'account/read' ? { account: {} } : { thread: { id: params.threadId, cwd: '/other-project' } }) });
  const c = await service.test({ tool: 'codex', projectPath: '/project' });
  await assert.rejects(service.open({ mode: 'live', tool: 'codex', connectionId: c.connectionId, sessionId: MAIN, destination: 'native' }), /不属于/);
  assert.equal(launches, 0);
});


test('owned Codex and Claude defaults open the managed view; explicit native opens only the source', async () => {
  for (const tool of ['codex', 'claude']) {
    const connectionId = `${tool}-owned-connection`;
    const managed = [], native = [];
    const { service, opened } = fixture({
      connections: [{ connectionId, tool, projectPath: '/project', binary: '/bin/agent', canResume: true }],
      initialRuns: [{ connectionId, runId: `${tool}-owned-run`, sessionId: MAIN, dispatchId: 'owned-dispatch', status: 'done', events: [{ child: { sessionId: CHILD } }] }],
      openManagedRun: async (...args) => managed.push(args),
      openCodexDesktop: async id => { native.push(id); return true; },
      openSourceTool: async (_connection, id) => { native.push(id); },
    });
    const request = { connectionId, tool, mode: 'live', sessionId: MAIN };
    const main = await service.open(request);
    const child = await service.open({ ...request, childSessionId: CHILD });
    assert.equal(main.status, 'opened'); assert.equal(main.targetSessionId, MAIN);
    assert.equal(child.targetSessionId, CHILD);
    assert.deepEqual(managed, [[`${tool}-owned-run`, undefined], [`${tool}-owned-run`, CHILD]]);
    assert.deepEqual(native, []); assert.deepEqual(opened, []);
    await service.open({ ...request, destination: 'native' });
    await service.open({ ...request, sessionId: CHILD, parentSessionId: MAIN, destination: 'native' });
    assert.deepEqual(native, [MAIN, CHILD]);
    assert.equal(managed.length, 2, 'native never reopens the managed view');
    assert.deepEqual(opened, []);
  }
});

test('owned native terminals resume inside the same verified task worktree', async t => {
  const temp=await realpath(await mkdtemp(path.join(os.tmpdir(),'quandeck-native-tree-')));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const projectPath=path.join(temp,'project');await mkdir(projectPath);
  const git=(...args)=>execFileSync('git',['-C',projectPath,...args],{stdio:'ignore'});
  git('init');git('-c','user.name=fixture','-c','user.email=fixture@example.com','commit','--allow-empty','-m','fixture');
  const input={taskId:'task',projectId:'project',purpose:'execution',title:'给列表加分页'};
  const taskWorkspace=await prepareTaskWorktree(projectPath,input);
  for(const tool of ['codex','claude']){
    const connectionId=tool+'-native',native=[];
    const {service,opened}=fixture({
      connections:[{connectionId,tool,projectPath,binary:'/bin/agent',canResume:true}],
      initialRuns:[{...input,taskWorkspace,connectionId,runId:'run',sessionId:MAIN,dispatchId:'dispatch',status:'done'}],
      openCodexDesktop:async()=>false,
      openSourceTool:async c=>{native.push(c.projectPath);},
    });
    try {
      await service.open({connectionId,tool,mode:'live',sessionId:MAIN,destination:'native'});
      if(tool==='claude') assert.deepEqual(native,[taskWorkspace.directory]);
      else {assert.equal(opened[0][1],taskWorkspace.directory);assert.equal(opened[0][3].projectPath,taskWorkspace.directory);}
    } finally {await service.runtime.close();}
  }
});
test('a managed source from a different connection is never opened as the current run', async () => {
  const managed = [];
  const { service, opened } = fixture({
    connections: [{ connectionId: 'current', tool: 'codex', projectPath: '/project', binary: '/bin/codex', canResume: true }],
    initialRuns: [{ connectionId: 'other', runId: 'foreign-run', sessionId: MAIN, dispatchId: 'foreign-dispatch', status: 'done', events: [] }],
    openManagedRun: async (...args) => managed.push(args),
  });
  await service.open({ connectionId: 'current', tool: 'codex', mode: 'live', sessionId: MAIN });
  assert.deepEqual(managed, []);
  assert.equal(opened[0][2], MAIN, 'unmanaged source keeps the existing validated native fallback');
});

test('pruned connection IDs fence late probes and new project probes can reuse the folder',async()=>{
 let delay=false,release,entered;const started=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve),saved=[];
 const {service}=fixture({saveConnections:records=>saved.push(structuredClone(records)),rpc:async(_b,_p,action)=>{if(delay){entered();await gate;}return action(async()=>({account:{},requiresOpenaiAuth:true}));}});
 try{
  const original=await service.test({tool:'codex',projectPath:'/project',projectId:'old-project'});
  delay=true;const pending=service.test({tool:'codex',projectPath:'/project',projectId:'old-project'});await started;
  service.blockProjectConnections('old-project');await service.pruneConnections([original.connectionId]);release();
  await assert.rejects(pending,/删除|迟到/);assert.deepEqual(service.listConnections().connections,[]);assert.deepEqual(saved.at(-1),[]);
  delay=false;const fresh=await service.test({tool:'codex',projectPath:'/project',projectId:'new-project'});assert.equal(fresh.connectionId,original.connectionId);assert.equal(service.listConnections().connections.length,1);
  await assert.rejects(service.test({tool:'codex',projectPath:'/project',projectId:'old-project'}),/删除/);
 }finally{await service.runtime.close();}
});
test('an in-flight newly configured connection is not admitted after its project deletion',async()=>{
 let release,entered;const started=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);
 const {service}=fixture({rpc:async(_b,_p,action)=>{entered();await gate;return action(async()=>({account:{},requiresOpenaiAuth:true}));}});
 try{const pending=service.test({tool:'codex',projectPath:'/project',projectId:'old',model:'new-model'});await started;service.blockProjectConnections('old');release();await assert.rejects(pending,/删除/);assert.deepEqual(service.listConnections().connections,[]);}finally{await service.runtime.close();}
});

test('synchronous erasure pruning exempts only stopped target runs and preserves all other owners',async()=>{
 const connections=['only-a','shared','unconfirmed'].map(connectionId=>({connectionId,tool:'codex',binary:'/bin/codex',projectPath:'/fixture'}));
 const initialRuns=[['a','only-a',true],['a','shared',true],['b','shared',false],['a','unconfirmed',false]].map(([projectId,connectionId,stoppedConfirmed],index)=>({projectId,connectionId,stoppedConfirmed,runId:`r${index}`,sessionId:`s${index}`,dispatchId:`d${index}`,status:'paused',acceptance:'acknowledged',events:[]}));
 const {service}=fixture({connections,initialRuns});
 try{assert.deepEqual(await service.pruneConnections(['only-a','shared','unconfirmed'],'a'),['only-a']);assert.deepEqual(service.exportConnections().map(c=>c.connectionId),['shared','unconfirmed']);}finally{await service.runtime.close();}
});
