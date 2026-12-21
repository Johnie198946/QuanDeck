// Only a validated source thread UUID can be passed to a locally installed Codex app.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, stat, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const exec = promisify(execFile);
const macApps = home => ['/Applications/Codex.app', '/Applications/ChatGPT.app', path.join(home, 'Applications/Codex.app'), path.join(home, 'Applications/ChatGPT.app')];
const signedOpenAI = 'identifier "com.openai.codex" and anchor apple generic and certificate leaf[subject.OU] = "2DC432GLL2"';

async function bundledEntry(app) {
  const root = await realpath(app);
  for (const suffix of ['codex-cli/bin/codex','codex']) {
    const binary = path.join(root, 'Contents/Resources', suffix);
    try {
      if ((await realpath(binary)) !== binary || !(await stat(binary)).isFile()) continue;
      await access(binary,constants.X_OK);
    } catch { continue; }
    // The stable entry can be a shell launcher. Check the enclosing signed
    // bundle, including its resources, before executing any probe.
    await exec('/usr/bin/codesign',['--verify','--strict','-R='+signedOpenAI,root],{timeout:6000,maxBuffer:65536});
    return binary;
  }
}

async function codexVersion(execute,binary) {
  if (!binary) return;
  try {
    const options={timeout:3000,maxBuffer:65536};
    const version=await execute(binary,['--version'],options);
    const match=/\bcodex(?:-cli| cli)?\s+(\d+)\.(\d+)\.(\d+)(-[\w.-]+)?/i.exec(version.stdout);
    if(!match) return;
    const help=await execute(binary,['app-server','--help'],options);
    if(!/--stdio\b/.test(help.stdout)) return;
    return {binary,parts:match.slice(1,4).map(Number),stable:!match[4]};
  } catch { /* An unavailable executable cannot win automatic selection. */ }
}

// An explicit program never goes through this path. Preserve PATH precedence
// on ties. Version probes do not read accounts or submit messages.
export async function preferredCodex(primary,execute,options={}) {
  if ((options.platform ?? process.platform)!=='darwin') return primary;
  const apps=options.apps ?? macApps(options.home ?? os.homedir());
  const entries=await Promise.all(apps.map(async app=>{
    try {return await (options.bundledEntry ?? bundledEntry)(app)} catch {return undefined}
  }));
  const candidates=[...new Set([primary,...entries].filter(Boolean))];
  if(!candidates.some(candidate=>candidate!==primary))return primary;
  const versions=await Promise.all(candidates.map(candidate=>codexVersion(execute,candidate)));
  const compatible=versions.filter(Boolean).sort((a,b)=>
    b.parts[0]-a.parts[0]||b.parts[1]-a.parts[1]||b.parts[2]-a.parts[2]||Number(b.stable)-Number(a.stable));
  return compatible[0]?.binary ?? primary;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function codexThreadUrl(sessionId) {
  if (typeof sessionId !== 'string' || !UUID.test(sessionId)) throw new Error('源端会话 ID 无效');
  return `codex://threads/${sessionId}`;
}
export async function openCodexDesktop(sessionId, options = {}) {
  const url = codexThreadUrl(sessionId);
  if ((options.platform ?? process.platform) !== 'darwin') return false;
  const execute = options.exec ?? exec;
  const checkExecutable = options.checkExecutable ?? (async executable => { if (!(await stat(executable)).isFile()) return false; await access(executable, constants.X_OK); return true; });
  const home = options.home ?? os.homedir();
  const apps = options.apps ?? macApps(home);
  for (const app of apps) {
    try {
      const result = await execute('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '--', path.join(app, 'Contents/Info.plist')], { timeout: 2000, maxBuffer: 65536 });
      const info = JSON.parse(result.stdout);
      const executable = info.CFBundleExecutable;
      if (info.CFBundleIdentifier !== 'com.openai.codex' || !Array.isArray(info.CFBundleURLTypes) || !info.CFBundleURLTypes.some(type => Array.isArray(type.CFBundleURLSchemes) && type.CFBundleURLSchemes.includes('codex')) || typeof executable !== 'string' || !/^[\w.-]+$/.test(executable) || ['.', '..'].includes(executable)) continue;
      if (!await checkExecutable(path.join(app, 'Contents/MacOS', executable))) continue;
      await execute('/usr/bin/open', ['-a', app, url], { timeout: 5000 });
      return true;
    } catch { /* An absent or unavailable desktop app falls back to the verified CLI. */ }
  }
  return false;
}
