/** One-shot DSH system requests use an invocation-only patch; source config is never edited.
 * Contract: DSH 0.2 rc.2 and 0.3 rc.1 SDK profiles.
 * Keep the model/credential adapters, remove every tool producer and durable session writer.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDocument, isSeq, isMap, isScalar } from 'yaml';
import { parseDshDefaults } from './dshDefaults.mjs';
import { readDshModelConfig } from './dsh-model-source.mjs';
const executeFile = promisify(execFile);
const allowed = new Set(['cordis-plugin-timer', ...[
  'llm','deepseek-llm-api-extensions','session','session-store','session-data-persisted','session-log-deepseek','session-title',
  'user-questions','agent','agent-default-model','jobs-local','llm-retry',
  'authorization','deepseek-account-platform','deepseek-account','deepseek-auth','credentials-local',
  'llm-pi-ai','llm-deepseek','llm-deepseek-api-key','llm-deepseek-account',
  'session-projection','tools','tool-executor-native','tool-registry-native','system-prompt','agent-loop',
  'sdk-app','sdk-jsonrpc-server',
].map(name => `dsh-${name}`)].map(name => `@deepseek-ai/${name}`));
const required = ['dsh-llm','dsh-agent','dsh-tools','dsh-system-prompt','dsh-agent-loop','dsh-sdk-app','dsh-sdk-jsonrpc-server'].map(name=>`@deepseek-ai/${name}`);
const sessionPlugins = ['@deepseek-ai/dsh-session', '@deepseek-ai/dsh-session-store'];
const unavailable = () => Object.assign(new Error('此 DSH 配置暂不支持隔离检测，请检查 DSH SDK 配置后重试'), { code: 'SYSTEM_ADAPTER_UNSUPPORTED' });
const plain = node => isScalar(node) && !node.tag ? node.value : undefined;
const sessionStoragePlugin = '@deepseek-ai/dsh-session-persistence-jsonl';
function entries(source) {
  try {
    const doc = parseDocument(source, { prettyErrors:false, strict:true, uniqueKeys:true });
    if (doc.errors.length || !isSeq(doc.contents) || doc.contents.items.length > 2000) throw unavailable();
    const ids = new Set();
    return doc.contents.items.map(row => {
      if (!isMap(row) || row.has('group')) throw unavailable();
      const id=plain(row.get('id',true)), name=plain(row.get('name',true));
      if (typeof id !== 'string' || !/^[\w.-]{1,160}$/.test(id) || typeof name !== 'string' || ids.has(id)) throw unavailable();
      ids.add(id); return {id,name,row};
    });
  } catch { throw unavailable(); }
}
const resetConfig = (name, instructions, hasNativeRegistry) => ({
  '@deepseek-ai/dsh-tools': hasNativeRegistry ? {} : {mode:'native'},
  '@deepseek-ai/dsh-tool-registry-native': {},
  '@deepseek-ai/dsh-system-prompt': {personaPrefix:instructions,personaSuffix:'',includeHarnessIdentity:false,includeRuntimeContext:false},
  '@deepseek-ai/dsh-agent-loop': hasNativeRegistry ? {} : {agents:[]},
  '@deepseek-ai/dsh-sdk-jsonrpc-server': {maxTokensAsSuccess:false},
}[name]);
export function buildDshSystemPatch(source, instructions, persistent = false) {
  const rows=entries(source);
  const sessions = rows.filter(row => sessionPlugins.includes(row.name));
  if (sessions.length !== 1) throw unavailable();
  const hasNativeRegistry = rows.some(row => row.name === '@deepseek-ai/dsh-tool-registry-native');
  for (const name of [...required, sessions[0].name]) if (rows.filter(r=>r.name===name).length!==1) throw unavailable();
  return rows.map(({id,name,row}) => {
    const config = resetConfig(name, instructions, hasNativeRegistry);
    if (persistent && name === sessionStoragePlugin) return {id,disabled:false,config:{}};
    if (!allowed.has(name)) return {id,disabled:true};
    return config ? {id,disabled:false,config} : {id,disabled:plain(row.get('disabled',true))===true};
  });
}
export function verifyDshSystemConfig(source, instructions, persistent = false) {
  const rows=entries(source);
  const hasNativeRegistry = rows.some(row => row.name === '@deepseek-ai/dsh-tool-registry-native');
  for (const {name,row} of rows) {
    if (persistent && name === sessionStoragePlugin) continue;
    if (!allowed.has(name) && plain(row.get('disabled',true))!==true) throw unavailable();
    const config=resetConfig(name,instructions,hasNativeRegistry);
    if (config && (plain(row.get('disabled',true))===true || JSON.stringify(row.get('config')?.toJSON())!==JSON.stringify(config))) throw unavailable();
  }
  if (rows.filter(row => sessionPlugins.includes(row.name) && plain(row.row.get('disabled',true)) !== true).length !== 1) throw unavailable();
  for (const name of persistent ? [...required,sessionStoragePlugin] : required) if (rows.filter(r=>r.name===name&&plain(r.row.get('disabled',true))!==true).length!==1) throw unavailable();
}
export async function prepareDshSystem(connection, cwd, instructions, { runtimeInvocation, commandInvocation, execute = executeFile, signal, modelConfigDirectory, persistent = false } = {}) {
  let modelConfig;
  const dump=async (args, projectPath) => {
    modelConfig=connection.dshModelConfig ? await readDshModelConfig(connection.dshModelConfig,{storageDir:modelConfigDirectory}) : undefined;
    const invocation=await runtimeInvocation(connection,['sdk',...(modelConfig ? ['--patch',modelConfig.path] : []),...args],commandInvocation);
    try { return String((await execute(invocation.binary,invocation.args,{cwd:projectPath,signal,timeout:10000,maxBuffer:2*1024*1024,windowsHide:true,env:{...process.env,...invocation.env}})).stdout); }
    catch { throw unavailable(); }
  };
  const source=await dump(['--dump-config'],connection.projectPath);
  signal?.throwIfAborted();
  const defaults=!modelConfig&&connection.provider&&connection.model ? {provider:connection.provider,model:connection.model} : parseDshDefaults(source);
  if(modelConfig&&['provider','model','reasoningEffort'].some(key=>defaults[key]!==modelConfig[key])) throw unavailable();
  const patchPath=path.join(cwd,'system.patch.json');
  await writeFile(patchPath,JSON.stringify(buildDshSystemPatch(source,instructions,persistent)),{mode:0o600});
  signal?.throwIfAborted();
  verifyDshSystemConfig(await dump(['--patch',patchPath,'--dump-config'],cwd),instructions,persistent);
  return {patchPath,defaults};
}
