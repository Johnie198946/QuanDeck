import {existsSync,lstatSync,mkdirSync,readdirSync,readFileSync,renameSync,rmSync,
  statfsSync,writeFileSync,closeSync,openSync,fsyncSync,chmodSync} from 'node:fs';
import {open} from 'node:fs/promises';
import path from 'node:path';
import {createLocalStore} from './local-store.mjs';
import {workspaceKeyId,protectDatabase,openWorkspace,verifyDatabase} from './workspace-database.mjs';
import {fingerprintFile,recoverWorkspaceMaintenance,readBackupManifest} from './storage-maintenance.mjs';
import {keyId,subkey,seal,unseal} from './secure-envelope.mjs';
import {protectAttachment,inspectProtected} from './protected-attachments.mjs';

const invalid = () => Error('工作区升级未完成。文件已变化或校验失败，请保留原目录及升级记录并重试。');
const safe = name => /^[\w-]{1,160}$/u.test(name);
const database = dir => path.join(dir,'workspace.sqlite');
const stageFor = dir => dir + '.sealing-v4';
const marker = dir => path.join(stageFor(dir),'publish');
const ownership = dir => path.join(stageFor(dir),'owner');
const ownScope = dir => ['sealing-v4',path.resolve(dir)];
const filesIn = dir => existsSync(dir) ? readdirSync(dir) : [];
const digest = file => fingerprintFile(file).sha256;
const legacy = name => /^workspace\.json($|\.)|^workspace\.sqlite\.(?:pre-|importing-)/.test(name) && !/-(wal|shm)$/.test(name);
const protectedProjection = new Set(['project-memory.json','project-memory.md','ledger.md','blackboard.md','export.json','receipt.json']);

function regular(file,dir=false) {
  const info = lstatSync(file);
  if (dir ? !info.isDirectory() : !info.isFile() || info.nlink !== 1) throw invalid();
  return info;
}
function sync(file) {
  // Windows FlushFileBuffers requires write access. All files synced here are
  // newly staged private copies, never the live originals. Do not truncate them.
  const handle = openSync(file,process.platform === 'win32' ? 'r+' : 'r');
  try { fsyncSync(handle); } finally { closeSync(handle); }
}
function syncDirectory(dir) {
  if (process.platform !== 'win32') sync(dir);
}

function inventory(directory) {
  const names = [['workspace.sqlite']];
  for (const name of filesIn(directory)) if (legacy(name)) names.push([name]);
  for (const folder of ['attachments','projections']) {
    const root = path.join(directory,folder);
    if (!existsSync(root)) continue;
    regular(root,true);
    for (const project of filesIn(root)) {
      if (project === '.DS_Store') continue;
      if (!safe(project)) throw invalid();
      const parent = path.join(root,project);
      regular(parent,true);
      for (const entry of filesIn(parent)) {
        if (entry === '.DS_Store') continue;
        if (folder === 'attachments') {
          if (!safe(entry)) throw invalid();
          names.push([folder,project,entry]);
        } else if (entry==='current.json') {
          names.push([folder,project,entry]);
        } else if (/^[0-9a-f]{64}$/.test(entry)) {
          const child = path.join(parent,entry);
          regular(child,true);
          for (const file of filesIn(child)) {
            if (protectedProjection.has(file)) names.push([folder,project,entry,file]);
          }
        }
      }
    }
  }
  return names.map(parts=>{
    const file = path.join(directory,...parts);
    const {size} = regular(file);
    return {parts,size,before:digest(file)};
  });
}

async function stageFile(directory,stage,entry,master) {
  const {parts,size} = entry;
  const source = path.join(directory,...parts), target = path.join(stage,...parts);
  mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
  if (parts[0] === 'workspace.sqlite') {
    const raw = openWorkspace(source,new Map(),{readOnly:true});
    try { raw.prepare('VACUUM INTO ?').run(target); } finally { raw.close(); }
    protectDatabase(target,master);
    const db = openWorkspace(target,new Map([[keyId(master),master]]),{readOnly:true});
    try { verifyDatabase(db); } finally { db.close(); }
  } else if (parts[0] === 'attachments') {
    const key = subkey(master,'attachments');
    const out = await open(target,'wx',0o600);
    try {
      await protectAttachment(source,{size,name:parts[2],type:''},out,key,parts[1],parts[2]);
      await out.sync();
    } finally { await out.close(); }
    const check = await inspectProtected(target,key,parts[1],parts[2]);
    if (check.sha256 !== entry.before || check.size !== size) throw invalid();
  } else {
    const projection = parts[0] === 'projections';
    const key = subkey(master,projection?'projections':'history');
    const bytes = readFileSync(source);
    const format = projection ? 'QDL1' : 'QDH1';
    writeFileSync(target,seal(key,parts,bytes,format),{mode:0o600,flag:'wx'});
    if (!unseal(key,parts,readFileSync(target),format).equals(bytes)) throw invalid();
  }
  sync(target);
  entry.after = digest(target);
}

// No live file changes before every encrypted replacement has passed readback.
// The encrypted journal is the commit decision. A crash resumes at the next rename.
function publish(directory,master,afterReplace) {
  const stage = stageFor(directory);
  regular(stage,true);
  regular(marker(directory));
  const entries = JSON.parse(unseal(master,['migration',keyId(master)],readFileSync(marker(directory)).subarray(32)));
  if (entries[0]?.parts?.[0] !== 'workspace.sqlite') throw invalid();
  for (const {parts,before,after} of entries) {
    if (parts.some(name=>!name || name === '.' || name === '..' || /[\\/\0]/.test(name))) throw invalid();
    for (let i=1;i<parts.length;i++) {
      regular(path.join(directory,...parts.slice(0,i)),true);
      regular(path.join(stage,...parts.slice(0,i)),true);
    }
    const source = path.join(stage,...parts), target = path.join(directory,...parts);
    regular(target);
    if (existsSync(source)) {
      regular(source);
      if (digest(source) !== after || digest(target) !== before) throw invalid();
      renameSync(source,target);
      syncDirectory(path.dirname(target));
      afterReplace?.(parts);
    }
    if (digest(target) !== after) throw invalid();
  }
  rmSync(stage,{recursive:true});
  syncDirectory(path.dirname(directory));
}

async function migrate(directory,master,afterReplace) {
  const entries = inventory(directory);
  const stage = stageFor(directory);
  const fs = statfsSync(directory);
  if (fs.bavail * fs.bsize < entries.reduce((total,item)=>total+item.size,0)*3 + 16*1024*1024)
    throw Error('磁盘空间不足，未开始加密升级。请释放空间后重试。');
  mkdirSync(stage,{mode:0o700});
  try {
    writeFileSync(ownership(directory),Buffer.concat([Buffer.from(keyId(master)),seal(master,ownScope(directory),Buffer.from('QuanDeck'))]),{mode:0o600,flag:'wx'});
    sync(ownership(directory));
    syncDirectory(stage);
    for (const entry of entries) await stageFile(directory,stage,entry,master);
    // Refuse a stale snapshot, even if another process changed an unrelated attachment.
    const current = inventory(directory);
    if (current.length !== entries.length || entries.some((e,i)=>current[i].before !== e.before ||
        JSON.stringify(current[i].parts) !== JSON.stringify(e.parts))) throw invalid();
    const bytes = Buffer.concat([Buffer.from(keyId(master)),seal(master,['migration',keyId(master)],Buffer.from(JSON.stringify(entries)))]);
    const pending = path.join(stage,'pending');
    writeFileSync(pending,bytes,{mode:0o600,flag:'wx'});
    sync(pending);
    renameSync(pending,marker(directory));
    syncDirectory(stage);
    syncDirectory(path.dirname(directory));
  } catch (error) {
    if (!existsSync(marker(directory))) rmSync(stage,{recursive:true,force:true});
    throw error;
  }
  publish(directory,master,afterReplace);
}

export async function openProtectedStore(directory,devices,{afterReplace}={}) {
  const keys = new Map();
  async function unlock(id) {
    if (!keys.has(id)) keys.set(id,await devices.unlock('workspace',id));
    return keys.get(id);
  }
  const loadFor = async source => {
    if (existsSync(source)) regular(source,true);
    const id = workspaceKeyId(database(source));
    if (id) await unlock(id);
  };
  if (existsSync(directory)) regular(directory,true);
  const stage = stageFor(directory);
  if (existsSync(stage)) {
    regular(stage,true);
    if (existsSync(marker(directory))) {
      regular(marker(directory));
      const id = readFileSync(marker(directory)).subarray(0,32).toString();
      publish(directory,await unlock(id),afterReplace);
    } else {
      // Never publish a half-built replacement. No live bytes were touched.
      if (!existsSync(database(directory)) || !existsSync(ownership(directory)) || workspaceKeyId(database(directory))) throw invalid();
      if (regular(ownership(directory)).size !== 72) throw invalid();
      const bytes=readFileSync(ownership(directory));
      const master=await unlock(bytes.subarray(0,32).toString());
      if (unseal(master,ownScope(directory),bytes.subarray(32)).toString()!=='QuanDeck') throw invalid();
      rmSync(stage,{recursive:true});
    }
  }
  for (const dir of [directory,directory+'.before-restore']) await loadFor(dir);
  const restore = directory+'.restore.json';
  if (existsSync(restore)) {
    const next = JSON.parse(readFileSync(restore,'utf8')).stage;
    if (typeof next !== 'string' || !path.resolve(next).startsWith(path.resolve(directory)+'.restore-')) throw invalid();
    await loadFor(next);
  }
  const ledger = directory+'.backups.json';
  if (existsSync(ledger)) {
    regular(ledger);
    for (const backup of JSON.parse(readFileSync(ledger,'utf8'))) {
      const source=backup.directory;
      if (!source || !existsSync(source)) continue;
      // Older backups on this device can belong to a workspace restored earlier.
      // A disconnected backup must never block startup unless erasure needs it.
      try {
        regular(source,true);
        const id=workspaceKeyId(database(source));
        if (id && !keys.has(id)) {
          const key=await devices.load('workspace',id);
          if (key) keys.set(id,key);
        }
      } catch { /* Actual restore or erasure performs full validation. */ }
    }
  }
  recoverWorkspaceMaintenance(directory,keys);
  mkdirSync(directory,{recursive:true,mode:0o700});
  chmodSync(directory,0o700);
  for (const name of readdirSync(directory)) {
    if (/^\.(?:unlocked|picture-preview|history)-[a-zA-Z0-9]{6}$/.test(name) ||
        /^\.note-(?:import|send)-[0-9a-f-]{36}\.tmp$/.test(name)) rmSync(path.join(directory,name),{recursive:true,force:true});
  }
  const existed = existsSync(database(directory)) || existsSync(path.join(directory,'workspace.json'));
  if (!existed && ['attachments','projections'].some(name=>filesIn(path.join(directory,name)).length)) throw invalid();
  let id = workspaceKeyId(database(directory));
  if (!id) {
    const master = await devices.generate('workspace');
    id = keyId(master);
    keys.set(id,master);
    // First complete supported legacy JSON / schema 1-2 imports, including their rollback copies.
    const store = createLocalStore(directory,keys);
    store.close();
    await migrate(directory,master,afterReplace);
  }
  const store = createLocalStore(directory,keys);
  const master = keys.get(id);
  if (!master || !store.projectionKey) {store.close();throw invalid();}
  async function stageRestore(source) {
    const {keyId:ref}=readBackupManifest(source);
    if (ref !== undefined) {
      if (typeof ref !== 'string' || !/^[0-9a-f]{32}$/.test(ref)) throw Error('备份清单无效');
      await unlock(ref);
    }
    return store.stageRestore(source);
  }
  return {
    store, keys, id, existed,
    backupKey:()=>devices.exportKey('workspace',master),
    stageRestore,
    async prepareRestore(source) { return (await stageRestore(source)).commit(); },
  };
}
