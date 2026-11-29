import path from 'node:path';
import { createHash } from 'node:crypto';
import { readdir, realpath, lstat, open } from 'node:fs/promises';
import { constants } from 'node:fs';

const digest = data => createHash('sha256').update(data).digest('hex');
const correction = message => Object.assign(Error('本机客户端预验收：' + message), {code:'CLIENT_INSTALL_REQUIRED'});
const unavailable = message => Object.assign(Error('无法核对本机客户端：' + message), {code:'DELIVERY_REVIEW_UNAVAILABLE'});

/** A comparable fingerprint of the unpacked first-party client, excluding third-party dependencies. */
export async function clientFingerprint(root, distinctFrom) {
  const entries = [], identities = new Set();
  let version, bytesRead = 0;
  async function visit(directory) {
    const absolute = path.join(root, directory);
    if (await realpath(absolute) !== absolute) throw correction('构建中含有指向其他目录的链接');
    for (const entry of await readdir(absolute, {withFileTypes:true})) {
      if (!directory && ['node_modules', '.DS_Store'].includes(entry.name)) continue;
      const relative = path.join(directory, entry.name);
      if (entry.isDirectory()) { await visit(relative); continue; }
      if (!entry.isFile()) throw correction('构建中含有非普通文件');
      const file = path.join(root, relative);
      const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      try {
        const stat = await handle.stat(), identity = stat.dev + ':' + stat.ino;
        if (!stat.isFile() || entries.length >= 6000 || stat.size > 64 * 1024 * 1024 || (bytesRead += stat.size) > 300 * 1024 * 1024)
          throw correction('客户端应用目录不完整或超出可核对范围');
        if (distinctFrom?.has(identity)) throw correction('请提供独立构建的文件，安装目录的硬链接无法作为交付包');
        const content = await handle.readFile(), final = await handle.stat();
        if (stat.size !== content.length || stat.mtimeMs !== final.mtimeMs || (await lstat(file)).ino !== stat.ino || await realpath(file) !== file)
          throw correction('核对期间文件发生了变化');
        entries.push([relative.replaceAll(path.sep, '/'),digest(content)]); identities.add(identity);
        if (relative === 'package.json') {
          const pkg = JSON.parse(content.toString('utf8'));
          if (pkg.productName === 'QuanDeck' && pkg.name === 'quandeck' && typeof pkg.version === 'string') version = pkg.version;
        }
      } finally { await handle.close(); }
    }
  }
  await visit('');
  const required = ['dist/index.html','main.mjs','preload.cjs','workdeck-core.mjs','runtime/driver.mjs'];
  if (!version || !required.every(name => entries.some(([file]) => file === name))) throw correction('缺少可运行的 QuanDeck 构建');
  entries.sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
  return {version,hash:digest(JSON.stringify(entries)),identities};
}

export function createClientInstallEvidence({ installedPath, readRun, store }) {
  const baselineKey = (project,task) => 'client-install-baseline.' + digest(JSON.stringify([project,task]));
  const installed = async () => {
    if (!installedPath) throw unavailable('当前为开发环境，请用已安装的客户端核对');
    try { return await clientFingerprint(await realpath(installedPath)); }
    catch (error) { throw unavailable(error.message); }
  };
  return {
    async captureClientBaseline(project, task) {
      const key = baselineKey(project,task);
      if (!store.read(key,null)) {
        const {hash} = await installed();
        if (!store.read(key,null)) store.write(key,hash);
      }
    },
    async verifyClientInstall({runId,projectId,taskId,workItemId}) {
      const run = await readRun(runId);
      if (!run?.projectPath || run.projectId !== projectId || run.taskId !== taskId || (run.workItemId ?? undefined) !== workItemId)
        throw unavailable('找不到本次任务绑定的工作目录');
      const beforeHash = store.read(baselineKey(projectId,workItemId ? taskId+'::'+workItemId : taskId),null);
      if (!beforeHash) throw correction('缺少本轮安装前记录，需要在原会话继续核对');
      const installedBuild = await installed();
      const workspace = await realpath(run.projectPath);
      const build = path.join(workspace,'.quandeck','client-build');
      let candidate;
      try { candidate = await clientFingerprint(build, installedBuild.identities); }
      catch (error) { if (error.code === 'CLIENT_INSTALL_REQUIRED') throw error; throw correction('无法读取本次任务的独立构建目录 .quandeck/client-build'); }
      if (candidate.hash !== installedBuild.hash) throw correction('本机当前安装包与本次任务提供的构建内容不同');
      return {target:'QuanDeck',installedVersion:installedBuild.version,installedHash:installedBuild.hash,buildHash:candidate.hash,beforeHash,checkedAt:new Date().toISOString()};
    },
  };
}
