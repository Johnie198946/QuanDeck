import {signManifest,checkManifest} from './protected-backup.mjs';
import {seal,unseal,subkey} from './secure-envelope.mjs';
import { pruneTaskTodos, pruneWorkReferences } from './schedule-cleanup.mjs';
import { activityReviewKey, projectActivityPrefixes, removedNoteActivity, stripActivitySources } from './activity-review.mjs';
import { connectionIdsIn, removableProjectConnections } from './project-connection-cleanup.mjs';
import { readStoredProjectLibrary, PROJECT_PARTITIONS_FORMAT } from './project-partitions.mjs';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, lstatSync, rmSync, copyFileSync, openSync, readSync, fsyncSync, closeSync, constants, chmodSync } from 'node:fs';
import { rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import {installViews,openWorkspace,verifyDatabase,protectedField,activeMaster,workspaceKeyId} from './workspace-database.mjs';

export const PROJECTS_KEY = 'quandeck.projects.v1';
/** Coalesce overlapping drains while preserving requests made during a batch. */
export function createCoalescedDrain(drain) {
  let pending, requested = false;
  function flush() {
    requested = true;
    if (pending) return pending;
    pending = (async () => {
      do { requested = false; await drain(); } while (requested);
    })().finally(() => {
      pending = undefined;
      // A caller can arrive after the loop exits but before this microtask runs.
      if (requested) return flush();
    });
    return pending;
  }
  return flush;
}
const hash = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
export function fingerprintFile(file) {
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  const hash = createHash('sha256'), chunk = Buffer.allocUnsafe(1024 * 1024);
  let size = 0;
  try {
    for (let n; (n = readSync(fd, chunk, 0, chunk.length, null)) > 0;) {
      hash.update(chunk.subarray(0,n));
      size += n;
    }
  } finally { closeSync(fd); }
  return { size, sha256:hash.digest('hex') };
}
const safe = value => typeof value === 'string' && /^[\w-]{1,160}$/.test(value);
const atomic = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = file + '.' + randomUUID() + '.tmp', fd = openSync(temporary, 'wx', 0o600);
  try { writeFileSync(fd, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2)); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temporary, file);
};
const readJSON = (file, fallback) => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback;
const controlFiles = directory => ({ erasures: path.join(path.dirname(directory), path.basename(directory) + '.erasures.json'), backups: path.join(path.dirname(directory), path.basename(directory) + '.backups.json'), restore: path.join(path.dirname(directory), path.basename(directory) + '.restore.json') });
function assertRealTree(root) {
  if (!existsSync(root)) return;
  const info = lstatSync(root);
  if (info.isSymbolicLink()) throw new Error('数据目录不允许符号链接');
  if (info.isDirectory()) for (const entry of readdirSync(root)) assertRealTree(path.join(root, entry));
}
function copyTree(from, to) {
  assertRealTree(from);
  if (lstatSync(from).isDirectory()) { mkdirSync(to, { recursive: true, mode: 0o700 }); for (const name of readdirSync(from)) copyTree(path.join(from, name), path.join(to, name)); }
  else copyFileSync(from, to);
}
const knowledgeKey = 'quandeck.personal-knowledge.v1';
const reminderKey = 'quandeck.agenda-reminders.v1';
const experienceKey = (area,id) => 'quandeck.experience.v1:'+area+':'+id;
const ownedExperienceKeys = ids => ids.flatMap(id => [experienceKey('p',id),experienceKey('s',id)]);
const threadsKey = 'runtime.note-thread-bindings';
function removeProjectThreads(value, ids) {
  if (!value) return value;
  const rows = JSON.parse(value);
  const kept = rows.filter(([, binding]) => !ids.includes(binding.projectId));
  return kept.length === rows.length ? value : JSON.stringify(kept);
}

// A project's chat turns and task cards are stored on its analysis note. Keep
// personal notes and the actual method board when removing a task's selection.
function removeProjectWorkbenchData(raw, ids, projects = {}) {
  if (!raw) return raw;
  const library = JSON.parse(raw);
  const analysisIds = new Set(ids.map(id=>'project-analysis-'+hash(id)));
  const removed = library.notes?.filter(note=>analysisIds.has(note.id) || ids.includes(note.specProjectId)) ?? [];
  const belongsToProject = key => {
    try { const owner=JSON.parse(key); return Array.isArray(owner) && ids.includes(owner[0]); }
    catch { return false; }
  };
  const links = Object.keys(library.taskWorkflowLinks ?? {}).filter(belongsToProject);
  // Evaluate each copy against its own project membership. A personal source
  // can still belong to a different project in a registered backup.
  const owned = ids.flatMap(id => Object.values(projects[id]?.tasks ?? {}));
  const retained = Object.entries(projects).filter(([id]) => !ids.includes(id)).map(([,project]) => project);
  let changed = pruneTaskTodos(library, owned, retained);
  if (pruneWorkReferences(library, project => ids.includes(project))) changed = true;
  for (const note of library.notes ?? []) {
    for (const key of Object.keys(note.materialInsights ?? {}).filter(belongsToProject)) {
      delete note.materialInsights[key];
      changed = true;
    }
    if (ids.includes(note.studio?.work?.owner?.project)) {
      delete note.studio.work.owner;
      changed = true;
    }
    if (note.projectQuotes?.some(quote => ids.includes(quote.projectId))) {
      note.projectQuotes = note.projectQuotes.filter(quote => !ids.includes(quote.projectId));
      changed = true;
    }
  }
  if (!removed.length && !links.length && !changed) return raw;
  const noteIds = new Set(removed.map(note=>note.id));
  library.notes = library.notes.filter(note=>!noteIds.has(note.id));
  for (const note of removed) {
    if (!(library.deletedNoteIds ??= []).includes(note.id)) library.deletedNoteIds.push(note.id);
    if (note.coverId && library.coverImages && !library.notes.some(other=>other.coverId===note.coverId)) delete library.coverImages[note.coverId];
  }
  if (library.manualGraphLinks) library.manualGraphLinks = library.manualGraphLinks.filter(([from,to])=>!noteIds.has(from) && !noteIds.has(to));
  for (const key of links) delete library.taskWorkflowLinks[key];
  return JSON.stringify(library);
}
// Use identical filtering for live data, migrated copies and backup verification.
function retainedWorkbench(knowledge, activity, ids, projects, reminders) {
  const retained = removeProjectWorkbenchData(knowledge, ids, projects);
  const removed = (activity || reminders) && knowledge !== retained
    ? removedNoteActivity(JSON.parse(knowledge).notes ?? [], JSON.parse(retained).notes ?? []) : [];
  if (reminders) {
    const ledger = JSON.parse(reminders);
    const lost = new Set(removed);
    let changed = false;
    for (const key of Object.keys(ledger)) {
      if (!lost.has(key) && !ids.some(id => key.startsWith('plan:' + id + ':'))) continue;
      delete ledger[key];
      changed = true;
    }
    if (changed) reminders = JSON.stringify(ledger);
  }
  return { knowledge:retained, activity:stripActivitySources(activity, projectActivityPrefixes(ids), removed), reminders };
}
function eraseDatabase(db, ids, records=[]) {
  const libraryRow = db.prepare('SELECT value FROM readable_documents WHERE key=?').get(PROJECTS_KEY);
  const present = libraryRow ? JSON.parse(libraryRow.value) : {};
  const knowledge = db.prepare('SELECT value FROM readable_documents WHERE key=?').get(knowledgeKey)?.value;
  const source = readStoredProjectLibrary(db);
  const threads = db.prepare('SELECT value FROM readable_documents WHERE key=?').get(threadsKey)?.value;
  const retainedThreads = removeProjectThreads(threads, ids);
  const activity = db.prepare('SELECT value FROM readable_documents WHERE key=?').get(activityReviewKey)?.value;
  const reminders = db.prepare('SELECT value FROM readable_documents WHERE key=?').get(reminderKey)?.value;
  const { knowledge:retainedKnowledge, activity:retainedActivity, reminders:retainedReminders } = retainedWorkbench(knowledge, activity, ids, source?.projects, reminders);
  const runRow = db.prepare("SELECT value FROM readable_documents WHERE key='runtime.runs'").get();
  const connectionRow=db.prepare("SELECT value FROM readable_documents WHERE key='runtime.connections'").get();
  const profiles=db.prepare("SELECT value FROM readable_documents WHERE key='quandeck.configured-agents.v1'").get();
  const removeConnections=new Set(removableProjectConnections({library:source,runs:runRow?JSON.parse(runRow.value):[],profiles:profiles?JSON.parse(profiles.value):[],connections:connectionRow?JSON.parse(connectionRow.value):[],projectIds:ids,candidates:records.flatMap(record=>record.connectionIds??[]),preserve:records.flatMap(record=>record.preservedRuns??[]).filter(run=>!ids.includes(run.projectId)).map(run=>run.connectionId)}));
  const filteredConnections=connectionRow?JSON.parse(connectionRow.value).filter(connection=>!removeConnections.has(connection.connectionId)):[];
  const experienceKeys = ownedExperienceKeys(ids);
  if (!experienceKeys.some(key=>db.prepare('SELECT 1 FROM readable_documents WHERE key=?').get(key)) && reminders === retainedReminders && activity === retainedActivity && threads === retainedThreads && knowledge === retainedKnowledge && !ids.some(id => (present.projectIds ?? Object.keys(present.projects ?? {})).includes(id)) && !ids.some(id => db.prepare('SELECT 1 FROM readable_immutable_facts WHERE project=? LIMIT 1').get(id)) && !(runRow && JSON.parse(runRow.value).some(run=>ids.includes(run.projectId))) && !(connectionRow && filteredConnections.length!==JSON.parse(connectionRow.value).length)) return;
  db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE');
  try {
    db.exec('DROP TRIGGER IF EXISTS immutable_facts_delete');
    for (const key of experienceKeys) db.prepare('DELETE FROM documents WHERE key=?').run(key);
    for (const id of ids) db.prepare('DELETE FROM immutable_facts WHERE project=?').run(id);
    if (reminders !== retainedReminders) db.prepare("UPDATE documents SET value=qd_seal(?,'documents.value',key),revision=revision+1 WHERE key=?").run(retainedReminders,reminderKey);
    if (activity !== retainedActivity) db.prepare("UPDATE documents SET value=qd_seal(?,'documents.value',key),revision=revision+1 WHERE key=?").run(retainedActivity,activityReviewKey);
    if (threads !== retainedThreads) db.prepare("UPDATE documents SET value=qd_seal(?,'documents.value',key),revision=revision+1 WHERE key=?").run(retainedThreads,threadsKey);
    if (knowledge !== retainedKnowledge) db.prepare("UPDATE documents SET value=qd_seal(?,'documents.value',key),revision=revision+1 WHERE key=?").run(retainedKnowledge,knowledgeKey);
    if (libraryRow) {
      const library = JSON.parse(libraryRow.value);
      if(library.storage===PROJECT_PARTITIONS_FORMAT){
        for(const id of ids)db.prepare('DELETE FROM project_documents WHERE project=?').run(id);
        library.projectIds=library.projectIds.filter(id=>!ids.includes(id));
        if(ids.includes(library.activeProjectId))library.activeProjectId=library.projectIds[0]??null;
      }else{
        for (const id of ids) delete library.projects[id];
        if (ids.includes(library.activeProjectId)) library.activeProjectId = Object.keys(library.projects)[0] ?? null;
      }
      db.prepare("UPDATE documents SET value=qd_seal(?,'documents.value',key),revision=revision+1 WHERE key=?").run(JSON.stringify(library), PROJECTS_KEY);
    }
    // Runtime copies contain prompts and model replies; remove their project-bound rows too.
    const runs = db.prepare('SELECT value FROM readable_documents WHERE key=?').get('runtime.runs');
    if(connectionRow)db.prepare("UPDATE documents SET value=qd_seal(?,'documents.value',key),revision=revision+1 WHERE key=?").run(JSON.stringify(filteredConnections),'runtime.connections');
    if (runs) db.prepare("UPDATE documents SET value=qd_seal(?,'documents.value',key),revision=revision+1 WHERE key=?").run(JSON.stringify(JSON.parse(runs.value).filter(run => !ids.includes(run.projectId))), 'runtime.runs');
    const hasOutbox = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='outbox'").get();
    if (hasOutbox) for (const id of ids) db.prepare('DELETE FROM outbox WHERE project=?').run(id);
    db.exec("CREATE TRIGGER immutable_facts_delete BEFORE DELETE ON immutable_facts BEGIN SELECT RAISE(ABORT, 'immutable fact'); END; COMMIT;");
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  db.exec('VACUUM');
}
function scrubDirectory(directory, ids, records=[], keys) {
  const file = path.join(directory, 'workspace.sqlite');
  if (existsSync(file)) { const db = openWorkspace(file, keys); try { eraseDatabase(db, ids,records); } finally { db.close(); } }
  for (const id of ids) for (const category of ['attachments', 'projections']) rmSync(path.join(directory, category, id), { recursive: true, force: true });
  scrubMigrationCopies(directory, ids,records, keys);
}
function scrubMigrationCopies(directory, ids, records=[], keys) {
  for (const name of readdirSync(directory)) {
    if (!/^workspace\.json($|\.)|^workspace\.sqlite\.(?:pre-|importing-)/.test(name) || /-(wal|shm)$/.test(name)) continue;
    const file = path.join(directory,name);
    const master = keys?.get(workspaceKeyId(path.join(directory,'workspace.sqlite')));
    if (!master) {
      scrubHistoryFile(file,name,ids,records,keys);
      continue;
    }
    const key = subkey(master,'history');
    const temp = mkdtempSync(path.join(directory,'.history-'));
    try {
      const scratch = path.join(temp,name);
      const original = unseal(key,[name],readFileSync(file),'QDH1');
      writeFileSync(scratch,original,{mode:0o600,flag:'wx'});
      scrubHistoryFile(scratch,name,ids,records,keys);
      const cleaned = readFileSync(scratch);
      if (!original.equals(cleaned)) atomic(file,seal(key,[name],cleaned,'QDH1'));
    } finally { rmSync(temp,{recursive:true,force:true}); }
  }
}
function scrubHistoryFile(file,name,ids,records,keys) {
    if (/^workspace\.sqlite\.(pre-|importing-)/.test(name) && !/-(wal|shm)$/.test(name)) {
      const copy = openWorkspace(file, keys); try { eraseDatabase(copy,ids,records); } finally { copy.close(); }
    } else if (/^workspace\.json($|\.)/.test(name)) {
      const documents=readJSON(file,{}), raw=documents[PROJECTS_KEY];
      const library=raw && JSON.parse(raw);
      const retained = retainedWorkbench(documents[knowledgeKey], documents[activityReviewKey], ids, library?.projects, documents[reminderKey]);
      if (documents[reminderKey]) documents[reminderKey] = retained.reminders;
      if (documents[knowledgeKey]) documents[knowledgeKey] = retained.knowledge;
      if (documents[activityReviewKey]) documents[activityReviewKey] = retained.activity;
      if (library) {
        if(documents['runtime.connections']){const remove=new Set(removableProjectConnections({library,runs:JSON.parse(documents['runtime.runs']??'[]'),profiles:JSON.parse(documents['quandeck.configured-agents.v1']??'[]'),connections:JSON.parse(documents['runtime.connections']??'[]'),projectIds:ids,candidates:records.flatMap(record=>record.connectionIds??[]),preserve:records.flatMap(record=>record.preservedRuns??[]).filter(run=>!ids.includes(run.projectId)).map(run=>run.connectionId)}));documents['runtime.connections']=JSON.stringify(JSON.parse(documents['runtime.connections']).filter(connection=>!remove.has(connection.connectionId)));} for(const id of ids)delete library.projects?.[id]; if(ids.includes(library.activeProjectId))library.activeProjectId=Object.keys(library.projects??{})[0]??null; documents[PROJECTS_KEY]=JSON.stringify(library); }
      for(const key of ownedExperienceKeys(ids))delete documents[key];
      if(documents[threadsKey]) documents[threadsKey] = removeProjectThreads(documents[threadsKey],ids);
      if(documents['runtime.runs'])documents['runtime.runs']=JSON.stringify(JSON.parse(documents['runtime.runs']).filter(run=>!ids.includes(run.projectId)));
      atomic(file,documents);
    }
}
function managedRoots(snapshot) {
  return [...new Set([snapshot.project?.workspacePath,...Object.values(snapshot.runtimeConnections??{}).map(connection=>connection.projectPath)].filter(root=>typeof root==='string'&&path.isAbsolute(root)))];
}
function cleanManagedCopies(records,{validateOnly=false}={}) {
  for(const record of records)for(const root of record.managedRoots??[]) {
    if(!safe(record.projectId)||!path.isAbsolute(root))throw Error('项目托管附件目录无效');
    const parents=[root,path.join(root,'.quandeck'),path.join(root,'.quandeck','attachments')];
    for(const parent of parents)if(existsSync(parent)){const entry=lstatSync(parent);if(entry.isSymbolicLink()||!entry.isDirectory())throw Error('托管附件目录已变化，未删除用户文件');}
    const target=path.join(parents.at(-1),record.projectId);
    if(existsSync(target)){assertRealTree(target);if(!validateOnly)rmSync(target,{recursive:true,force:true});}
  }
}
function backupWitness(directory, ids, records=[], keys) {
  const check=openWorkspace(path.join(directory,'workspace.sqlite'),keys,{readOnly:true});
  try {
    const library=readStoredProjectLibrary(check), projects=Object.fromEntries(Object.entries(library?.projects??{}).filter(([id])=>!ids.includes(id)));
    const rawDocuments=check.prepare('SELECT key,value FROM readable_documents ORDER BY key').all(),raw=Object.fromEntries(rawDocuments.map(row=>[row.key,row.value]));
    const remove=new Set(removableProjectConnections({library,runs:JSON.parse(raw['runtime.runs']??'[]'),profiles:JSON.parse(raw['quandeck.configured-agents.v1']??'[]'),connections:JSON.parse(raw['runtime.connections']??'[]'),projectIds:ids,candidates:records.flatMap(record=>record.connectionIds??[]),preserve:records.flatMap(record=>record.preservedRuns??[]).filter(run=>!ids.includes(run.projectId)).map(run=>run.connectionId)}));
    const removedExperienceKeys=new Set(ownedExperienceKeys(ids));
    const retained = retainedWorkbench(raw[knowledgeKey], raw[activityReviewKey], ids, library?.projects, raw[reminderKey]);
    const documents=rawDocuments.filter(row=>row.key!==PROJECTS_KEY && !removedExperienceKeys.has(row.key)).map(row=>row.key===reminderKey ? {...row,value:retained.reminders} : row.key===activityReviewKey ? {...row,value:retained.activity} : row.key===threadsKey ? {...row,value:removeProjectThreads(row.value,ids)} : row.key===knowledgeKey ? {...row,value:retained.knowledge} : row.key==='runtime.connections'?{...row,value:JSON.stringify(JSON.parse(row.value).filter(connection=>!remove.has(connection.connectionId)))}:row.key==='runtime.runs'?{...row,value:JSON.stringify(JSON.parse(row.value).filter(run=>!ids.includes(run.projectId)))}:row);
    const facts=check.prepare('SELECT project,collection,id,payload,sha256 FROM readable_immutable_facts ORDER BY project,collection,id').all().filter(row=>!ids.includes(row.project));
    return hash({library:library?{...library,projects,activeProjectId:null}:null,documents,facts});
  } finally {check.close();}
}
function validateBackupFiles(backup, manifest) {
  if(manifest.schema!==1 || !Array.isArray(manifest.files))throw Error('备份清单无效');
  for(const entry of manifest.files) {
    if(typeof entry.path!=='string'||path.isAbsolute(entry.path)||entry.path.includes('\\')||entry.path.split('/').some(part=>!part||part==='.'||part==='..')||!(entry.path==='workspace.sqlite'||entry.path.startsWith('attachments/')))throw Error('备份文件路径无效');
    const ownAttachment=entry.path.startsWith('attachments/') && backup.scrubPendingIds?.includes(entry.path.split('/')[1]);
    if(backup.scrubPendingIds && (entry.path==='workspace.sqlite'||ownAttachment))continue;
    const copy=fingerprintFile(path.join(backup.directory,entry.path));
    if(copy.size!==entry.size||copy.sha256!==entry.sha256)throw Error('备份完整性检查失败，未重新签名：'+entry.path);
  }
}
function validateErasureBackups(control,ids,records=[],keys) {
  for(const backup of readJSON(control.backups,[])) {
    if(!existsSync(backup.directory)||backup.projectIds&&!backup.projectIds.some(id=>ids.includes(id)))continue;
    const file=path.join(backup.directory,'manifest.json'),bytes=readFileSync(file);
    if(![backup.manifestHash,backup.pendingManifestHash].includes(hash(bytes)))throw Error('备份已变化，未删除项目');
    assertRealTree(backup.directory);validateBackupFiles(backup,JSON.parse(bytes));
    if(backup.scrubWitness && backupWitness(backup.directory,backup.scrubPendingIds,backup.scrubRecords??records,keys)!==backup.scrubWitness)throw Error('备份中的其他项目已变化，未删除项目');
  }
}
function scrubBackups(control, erased, keys) {
  let backups=readJSON(control.backups,[]);
  const ids=erased.map(item=>item.projectId);
  for(let index=0;index<backups.length;index++) {
    const backup=backups[index];
    if(backup.projectIds && !backup.projectIds.some(id=>ids.includes(id)))continue;
    if(!existsSync(backup.directory)){backups.splice(index--,1);continue;}
    const file=path.join(backup.directory,'manifest.json'), bytes=existsSync(file)?readFileSync(file):null;
    if(!bytes || ![backup.manifestHash,backup.pendingManifestHash].includes(hash(bytes)))throw Error('备份已变化，未清理：'+backup.directory);
    // Existing explicit cascade erasures keep their historical all-copy semantics.
    if(erased.some(item=>item.scope!=='project' && (!backup.projectIds || backup.projectIds.includes(item.projectId)))) { rmSync(backup.directory,{recursive:true});backups.splice(index--,1);continue; }
    const manifest=JSON.parse(bytes);assertRealTree(backup.directory);
    validateBackupFiles(backup,manifest);
    checkManifest(manifest,keys?.get(manifest.keyId));
    const selected=backup.scrubPendingIds??ids;
    const scrubRecords=backup.scrubRecords??erased;
    const witness=backupWitness(backup.directory,selected,scrubRecords,keys);
    if(backup.scrubWitness && backup.scrubWitness!==witness)throw Error('备份中的其他项目已变化，未覆盖或重新签名');
    backup.scrubPendingIds=selected;backup.scrubWitness=witness;backup.scrubRecords=scrubRecords;atomic(control.backups,backups);
    scrubDirectory(backup.directory,selected,scrubRecords,keys);
    if(backupWitness(backup.directory,selected,scrubRecords,keys)!==witness)throw Error('备份清理影响了其他项目，停止提交');
    manifest.files=manifest.files.filter(entry=>existsSync(path.join(backup.directory,entry.path))).map(entry=>{
      if(path.isAbsolute(entry.path)||entry.path.split(/[\\/]/).some(part=>part==='..'))throw Error('备份文件路径无效');
      return {...entry,...fingerprintFile(path.join(backup.directory,entry.path))};
    });
    if (manifest.keyId && !keys?.has(manifest.keyId)) throw Error('缺少此备份的恢复密钥，不能更新清单');
    const rewritten=JSON.stringify(signManifest(manifest,keys?.get(manifest.keyId)),null,2)+'\n';
    // Either hash is authorized while the manifest replacement is in flight.
    // Replaying after a crash re-scrubs the SQLite transaction idempotently.
    backup.pendingManifestHash=hash(rewritten);atomic(control.backups,backups);
    atomic(file,rewritten);backup.manifestHash=backup.pendingManifestHash;delete backup.pendingManifestHash;
    backup.projectIds=backup.projectIds?.filter(id=>!selected.includes(id));delete backup.scrubPendingIds;delete backup.scrubWitness;delete backup.scrubRecords;atomic(control.backups,backups);
    if(backup.projectIds?.some(id=>ids.includes(id)))index--; // A prior interrupted deletion may predate this one.
  }
  atomic(control.backups,backups);
}
/** Called before opening the live database. A journal makes every rename restartable. */
export function recoverWorkspaceMaintenance(directory, keys) {
  const control = controlFiles(directory), journal = readJSON(control.restore, null);
  if (journal) {
    const prefix = path.resolve(directory) + '.restore-';
    if (!path.resolve(journal.stage).startsWith(prefix) || journal.previous !== directory + '.before-restore') throw new Error('恢复日志路径无效');
    if (existsSync(journal.stage)) {
      if (existsSync(directory)) {
        if (existsSync(journal.previous)) throw new Error('恢复回滚目录已存在，未覆盖');
        renameSync(directory, journal.previous);
      }
      renameSync(journal.stage, directory);
    }
    if (!existsSync(path.join(directory, 'workspace.sqlite'))) throw new Error('恢复数据库缺失，原数据已保留');
    rmSync(control.restore);
  }
  const erased = readJSON(control.erasures, { schema: 1, projects: [] }).projects;
  if (!erased.length) return;
  const ids = erased.map(x => x.projectId);
  if (existsSync(directory)) scrubDirectory(directory, ids,erased,keys);
  const previous = directory + '.before-restore';
  if (existsSync(previous)) scrubDirectory(previous, ids,erased,keys);
  cleanManagedCopies(erased);
  scrubBackups(control,erased,keys);
  if(erased.some(record=>record.managedRoots?.length))atomic(control.erasures,{schema:1,projects:erased.map(({managedRoots,...record})=>record)});
}
// Read the key identifier from the manifest. SQLite should only open a
// verified private copy, never the selected external database directly.
export function readBackupManifest(source) {
  const index = path.join(source,'manifest.json');
  if (!lstatSync(source,{throwIfNoEntry:false})?.isDirectory()) throw Error('备份清单无效，请选择含 manifest.json 的 QuanDeck 备份目录。');
  const info = lstatSync(index,{throwIfNoEntry:false});
  if (!info?.isFile() || info.size > 64 * 1024 * 1024) throw Error('备份清单无效，请选择含 manifest.json 的 QuanDeck 备份目录。');
  let manifest;
  try { manifest = readJSON(index,null); }
  catch { throw Error('备份清单无法读取，请检查文件和读取权限。'); }
  if (manifest?.schema !== 1 || !Array.isArray(manifest.files) || !manifest.files.some(x => x?.path === 'workspace.sqlite')) throw Error('备份清单无效');
  return manifest;
}

export function createStorageMaintenance(directory, db, getLibrary, collectFacts, keys) {
  const control = controlFiles(directory), previews = new Map();
  const erasedIds = () => new Set(readJSON(control.erasures, { schema: 1, projects: [] }).projects.map(x => x.projectId));
  const validateErase = ({ token, confirmation } = {}) => {
    const plan = previews.get(token);
    if (!plan || confirmation !== plan.projectId || Date.parse(plan.expiresAt) < Date.now() || plan.fingerprint !== hash(plan.scope==='project'?getLibrary().projects?.[plan.projectId]:getLibrary())) throw new Error('清除确认已过期或数据已变化，请重新预览');
    return structuredClone(plan);
  };
  return {
    validateErase,
    erasedIds,
    assertNotErased(library) { for (const id of Object.keys(library.projects ?? {})) if (erasedIds().has(id)) throw new Error('此项目已按用户要求永久清除，拒绝旧快照恢复'); },
    registerBackup(target) {
      const backups = readJSON(control.backups, []);
      backups.push({ directory: path.resolve(target), manifestHash: hash(readFileSync(path.join(target, 'manifest.json'))), projectIds: Object.keys(getLibrary().projects ?? {}) });
      atomic(control.backups, backups);
    },
    previewErase(projectId, {scope = 'cascade', preservedRuns=[]} = {}) {
      if(!['cascade','project'].includes(scope))throw Error('清除范围无效');
      if (!safe(projectId)) throw new Error('项目标识无效');
      const library = getLibrary(); if (!library.projects?.[projectId]) throw new Error('项目不存在');
      // A derived project's prose may include private facts. Explicitly include dependent
      // projects rather than pretending deleting a source reference erases their prose.
      const affected = new Set([projectId]);
      let changed = true;
      while (scope==='cascade' && changed) { changed = false; for (const [id, snapshot] of Object.entries(library.projects)) {
        if (affected.has(id)) continue;
        const content = JSON.stringify(snapshot);
        if ([...affected].some(source => content.includes(JSON.stringify(source)))) { affected.add(id); changed = true; }
      } }
      const affectedProjectIds = [...affected], token = randomUUID();
      const counts = { projects: affected.size, tasks: 0, artifacts: 0, sessions: 0, attachments: 0 };
      for (const id of affected) {
        const project = library.projects[id]; counts.tasks += Object.keys(project.tasks ?? {}).length; counts.artifacts += (project.collaboration?.artifacts ?? []).length; counts.sessions += Object.keys(project.sessions ?? {}).length;
        const files = path.join(directory, 'attachments', id); if (existsSync(files)) counts.attachments += readdirSync(files).length;
      }
      const plan = { token, scope, preservedRuns, projectId, projectName: library.projects[projectId].project?.name ?? projectId, affectedProjectIds, affectedProjects: affectedProjectIds.map(id => ({ id, name: library.projects[id].project?.name ?? id })), counts, backupCount: readJSON(control.backups, []).filter(x => existsSync(x.directory) && (!x.projectIds || x.projectIds.some(id => affected.has(id)))).length, expiresAt: new Date(Date.now() + 300000).toISOString(), fingerprint: hash(scope==='project'?library.projects[projectId]:library) };
      previews.set(token, plan); return structuredClone(plan);
    },
    erase({ token, confirmation }) {
      const plan = validateErase({ token, confirmation });
      const ledger = readJSON(control.erasures, { schema: 1, projects: [] });
      const originals=getLibrary().projects;
      if(plan.scope==='project')validateErasureBackups(control,plan.affectedProjectIds,[],keys);
      cleanManagedCopies(plan.affectedProjectIds.map(projectId=>({projectId,managedRoots:managedRoots(originals[projectId])})),{validateOnly:true});
      for (const projectId of plan.affectedProjectIds) if (!ledger.projects.some(x => x.projectId === projectId)) ledger.projects.push({ projectId, erasedAt: new Date().toISOString(), receiptId: randomUUID(), scope:plan.scope, managedRoots:managedRoots(originals[projectId]), connectionIds:[...connectionIdsIn(originals[projectId])], preservedRuns:plan.preservedRuns });
      // Tombstone first; a crash at every later step will replay this erasure on startup.
      atomic(control.erasures, ledger);
      eraseDatabase(db, plan.affectedProjectIds,ledger.projects);
      for (const id of plan.affectedProjectIds) for (const category of ['attachments', 'projections']) rmSync(path.join(directory, category, id), { recursive: true, force: true });
      scrubMigrationCopies(directory,plan.affectedProjectIds,ledger.projects,keys);
      cleanManagedCopies(ledger.projects);
      scrubBackups(control,ledger.projects,keys);
      ledger.projects=ledger.projects.map(({managedRoots,...record})=>record);atomic(control.erasures,ledger);previews.delete(token);
      return { erasedProjectIds: plan.affectedProjectIds, restartRequired: plan.scope!=='project', externalCopies: '无法清除用户自行复制、云盘或 Agent 自身保存的副本。' };
    },
    // Verify a private copy before stopping the running workspace. Only commit
    // writes the recovery journal that activates the copy on the next launch.
    stageRestore(source) {
      const previous = directory + '.before-restore';
      const checkSlot = () => {
        if (existsSync(previous)) throw Object.assign(Error('已有恢复回滚点，请先保留并移走后再恢复'), {code:'ROLLBACK_EXISTS',previous});
        if (existsSync(control.restore)) throw Error('已有待恢复的备份，请先重启应用。');
      };
      checkSlot();
      source = path.resolve(source);
      const manifest = readBackupManifest(source);
      try { checkManifest(manifest,keys?.get(manifest.keyId)); }
      catch { throw Error('备份完整性检查失败：密钥不匹配或清单已更改。'); }
      assertRealTree(source);
      const stage = directory + '.restore-' + randomUUID();
      try {
        mkdirSync(stage, { mode: 0o700 });
        for (const file of manifest.files) {
          if (typeof file?.path !== 'string' || file.path.includes('\\') || file.path.split('/').some(x => !x || x === '.' || x === '..') || path.isAbsolute(file.path) || !(file.path === 'workspace.sqlite' || file.path.startsWith('attachments/'))) throw new Error('备份文件路径无效');
          const target = path.join(stage, file.path);
          mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
          copyFileSync(path.join(source, file.path), target, constants.COPYFILE_EXCL);
          chmodSync(target, 0o600);
          const verified = fingerprintFile(target);
          if (verified.size !== file.size || verified.sha256 !== file.sha256) throw new Error('备份完整性检查失败：' + file.path);
        }
        const check = openWorkspace(path.join(stage, 'workspace.sqlite'),keys);
        try {
          if (check.prepare('PRAGMA quick_check').get().quick_check !== 'ok' || check.prepare('PRAGMA user_version').get().user_version > 4) throw new Error('备份数据库不可用');
          checkManifest(manifest,activeMaster(check));
          verifyDatabase(check);
          const row = check.prepare('SELECT value FROM readable_documents WHERE key=?').get(PROJECTS_KEY);
          if (row) {
            const library = readStoredProjectLibrary(check); if (library.schema !== 1 || !library.projects || !Array.isArray(library.agents)) throw new Error('备份项目数据无效');
            const expected = collectFacts?.(library);
            if (expected) {
              const rows = check.prepare('SELECT * FROM readable_immutable_facts').all();
              if (rows.length !== expected.size || rows.some(f => expected.get(JSON.stringify([f.project, f.collection, f.id]))?.payload !== f.payload || hash(f.payload) !== f.sha256)) throw new Error('备份事实索引与项目记录不一致');
            }
          }
          if (check.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='outbox'").get()) check.exec("UPDATE outbox SET state='unknown', owner=NULL, lease_until=0 WHERE state='delivering'");
          // Restored work never resumes automatically. Tool side effects must be reconciled.
          const runs = check.prepare("SELECT value FROM readable_documents WHERE key='runtime.runs'").get();
          if (runs) check.prepare("UPDATE documents SET value=qd_seal(?,'documents.value',key) WHERE key='runtime.runs'").run(JSON.stringify(JSON.parse(runs.value).map(run => ['done','completed','failed','cancelled','stopped'].includes(run.status) ? run : { ...run, status: 'paused', restoreReconciliationRequired: true })));
        } finally { check.close(); }
        const ids = [...erasedIds()]; if (ids.length) scrubDirectory(stage, ids,readJSON(control.erasures,{projects:[]}).projects,keys);
        let state = 'ready';
        const discard = () => {
          if (state !== 'ready') return;
          state = 'discarded';
          rmSync(stage, {recursive:true,force:true});
        };
        return {
          discard,
          commit() {
            if (state !== 'ready') throw Error('本次恢复已结束，请重新选择备份。');
            try {
              checkSlot();
              atomic(control.restore, {stage, previous, preparedAt:new Date().toISOString()});
              state = 'committed';
              return {restartRequired:true, rollbackPoint:previous, files:manifest.files.length, replayedErasureCount:ids.length};
            } catch (error) { discard(); throw error; }
          },
        };
      } catch (error) { rmSync(stage, { recursive: true, force: true }); throw error; }
    },
  };
}

/** Internal projection delivery: reconcile interrupted file writes before retrying. */
export function createDurableOutbox(db, { clock = Date.now } = {}) {
  installViews(db);
  db.exec(`CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, project TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL, fingerprint TEXT NOT NULL, state TEXT NOT NULL, epoch INTEGER NOT NULL DEFAULT 0, owner TEXT, lease_until INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, receipt TEXT, error TEXT);`);
  const read = id => { const row = db.prepare('SELECT * FROM readable_outbox WHERE id=?').get(id); return row ? { ...row, payload: JSON.parse(row.payload), receipt: row.receipt ? JSON.parse(row.receipt) : null } : null; };
  return {
    read,
    list: () => db.prepare('SELECT id FROM outbox ORDER BY rowid').all().map(x => read(x.id)),
    pending: kind => db.prepare("SELECT id FROM outbox WHERE kind=? AND state != 'done' ORDER BY rowid").all(kind).map(x => read(x.id)),
    enqueue({ id, projectId, kind, payload }) {
      if (!safe(id) || !safe(projectId) || typeof kind !== 'string' || kind.length > 100) throw new Error('投递请求无效');
      const fingerprint = hash({ projectId, kind, payload }), prior = read(id);
      if (prior) { if (prior.fingerprint !== fingerprint) throw new Error('幂等键已用于其他内容'); return prior; }
      db.prepare("INSERT INTO outbox(id,project,kind,payload,fingerprint,state) VALUES(?,?,?,?,?,'pending')").run(id, projectId, kind, protectedField(db,JSON.stringify(payload),'outbox.payload',id,projectId,kind), fingerprint);
      // These are rebuildable views, not business facts or external effects. Keep
      // only the newest queued view; never discard a claimed/uncertain delivery.
      if (kind === 'project.projection') db.prepare("DELETE FROM outbox WHERE project=? AND kind='project.projection' AND id!=? AND state IN ('pending','done')").run(projectId, id);
      return read(id);
    },
    async deliver(id, adapter, { owner = randomUUID(), leaseMs = 30000, fault } = {}) {
      let item = read(id); if (!item) throw new Error('投递不存在'); if (item.state === 'done') return item;
      if (!adapter || typeof adapter.execute !== 'function' || typeof adapter.query !== 'function') throw new Error('执行器必须提供执行和结果查询');
      if (item.state === 'delivering' && item.lease_until > clock()) return item;
      // Expired delivery means an effect may already exist.
      if (item.state === 'delivering') { db.prepare("UPDATE outbox SET state='unknown' WHERE id=? AND epoch=?").run(id, item.epoch); item = read(id); }
      const claimed = db.prepare("UPDATE outbox SET state='delivering',epoch=epoch+1,owner=?,lease_until=?,attempts=attempts+1 WHERE id=? AND epoch=? AND state IN ('pending','unknown')").run(owner, clock() + leaseMs, id, item.epoch);
      if (!claimed.changes) return read(id);
      const epoch = item.epoch + 1, fence = () => { const current = read(id); if (!current || current.epoch !== epoch || current.owner !== owner || current.state !== 'delivering' || current.lease_until <= clock()) throw new Error('执行权已过期'); };
      try {
        fence(); await adapter.validate?.(item, { epoch, fence });
        let result;
        if (item.state === 'unknown') {
          const observed = await adapter.query(item, { epoch, fence }); fence();
          if (observed?.state === 'done') result = observed.receipt ?? null;
          else if (observed?.state !== 'not_found' || adapter.idempotent !== true) throw new Error('文件投递结果仍未知，需要核对');
        }
        if (result === undefined) { fence(); await fault?.('before_execute'); result = await adapter.execute(item, { epoch, fence, idempotencyKey: item.id }); await fault?.('after_execute'); fence(); }
        db.prepare("UPDATE outbox SET state='done',receipt=qd_seal(?,'outbox.receipt',id,project,kind),error=NULL,owner=NULL,lease_until=0 WHERE id=? AND epoch=? AND owner=?").run(JSON.stringify(result ?? null), id, epoch, owner);
      } catch (error) { db.prepare("UPDATE outbox SET state='unknown',error=qd_seal(?,'outbox.error',id,project,kind),owner=NULL,lease_until=0 WHERE id=? AND epoch=? AND owner=?").run(String(error.message).slice(0, 2000), id, epoch, owner); }
      return read(id);
    },
  };
}

// The file contract stays compatible with v1 readers. The writer revision
// separately invalidates cached views without touching the canonical project.
const memoryWriter = 4;
export function refreshLegacyProjectViews(db) {
  db.prepare(`UPDATE outbox SET state='pending',receipt=NULL
    WHERE id IN (SELECT id FROM readable_outbox WHERE kind='project.projection' AND state='done' AND owner IS NULL
      AND json_valid(receipt) AND json_extract(receipt,'$.projectionSchema')='quandeck.project-memory.v1'
      AND coalesce(json_extract(receipt,'$.writerRevision'),1) < ?
      AND EXISTS(SELECT 1 FROM project_documents p WHERE p.project=readable_outbox.project))`).run(memoryWriter);
}

export function prepareProjectionFiles(exported) {
  const json = JSON.parse(exported.json);
  // The business memory hash already excludes diagnostic sequence numbers.
  // Do the same for exported bytes: otherwise every heartbeat creates a file.
  if (json.schema === 'quandeck.project-memory.v1') {
    delete json.sourceSequence; delete json.source_seq;
    delete json.generatedAt; delete json.generated_at;
  }
  const files = { 'project-memory.md': exported.memory ?? exported.ledger, 'ledger.md': exported.ledger,
    'blackboard.md': exported.blackboard, 'project-memory.json': JSON.stringify(json, null, 2) };
  if (Object.values(files).some(body => typeof body !== 'string')) throw new Error('项目记忆投影内容无效');
  return { files, contentHash: hash(files) };
}

export function projectionAdapter(directory, readSnapshot, exportSnapshot) {
  const current = item => {
    const snapshot = readSnapshot(item.project);
    return snapshot && !snapshot.project?.deletedAt && hash(snapshot) === item.payload.hash ? snapshot : undefined;
  };
  return projectionPublisher(directory, current, snapshot => prepareProjectionFiles(exportSnapshot(snapshot)));
}

// The worker prepared these bytes from one SQLite row. Recheck the row revision
// at each publication fence without copying the whole project on the main thread.
export function preparedProjectionAdapter(store, item, result) {
  const current = candidate => result && candidate.project === item.project && candidate.payload.hash === result.hash &&
    store.projectRevision(candidate.project) === result.revision;
  return projectionPublisher(store.directory, current, () => result.prepared,store.projectionKey);
}

function projectionPublisher(directory, current, prepare, key) {
  const scope = file => path.relative(directory,file).split(path.sep);
  const storeBody = (file,body) => key ? seal(key,scope(file),Buffer.from(body)) : body;
  const readBody = file => key ? unseal(key,scope(file),readFileSync(file)) : readFileSync(file);
  const readIndex = file => existsSync(file) ? JSON.parse(readBody(file).toString('utf8')) : null;
  const writeIndex = (file,value) => atomic(file,storeBody(file,JSON.stringify(value,null,2)));
  const defaultFiles = ['project-memory.md', 'ledger.md', 'blackboard.md', 'project-memory.json'];
  const paths = item => {
    if (!safe(item.project) || !/^[a-f0-9]{64}$/.test(item.payload.hash)) throw new Error('投影标识无效');
    return { root: path.join(directory, 'projections', item.project) };
  };
  const validReceipt = (generation, contentHash, files) => {
    try {
      const receipt = readIndex(path.join(generation, 'receipt.json'));
      if (receipt?.writerRevision !== memoryWriter || receipt.projectionSchema !== 'quandeck.project-memory.v1' || receipt.identity !== 'business-content-v1' ||
          receipt.contentHash !== contentHash || receipt.generation !== generation || receipt.projectId !== path.basename(path.dirname(generation)) ||
          !Array.isArray(receipt.files) || receipt.files.length !== defaultFiles.length ||
          defaultFiles.some(name => !receipt.files.includes(name)) || existsSync(path.join(generation, 'export.json'))) return null;
      for (const name of defaultFiles) if (!existsSync(path.join(generation, name)) ||
          hash(readBody(path.join(generation, name))) !== hash(files[name]) || receipt.hashes?.[name] !== hash(files[name])) return null;
      return receipt;
    } catch { return null; }
  };
  const publish = (item, root, receipt, fence) => {
    fence(); if (!current(item)) throw new Error('项目已删除或投影来源已变化');
    let prior; try { prior = readIndex(path.join(root, 'current.json')); } catch { /* repair a damaged derived pointer */ }
    if (JSON.stringify(prior) !== JSON.stringify(receipt)) writeIndex(path.join(root, 'current.json'), receipt);
  };
  return {
    idempotent: true,
    query(item, { fence }) {
      const { root } = paths(item), snapshot = current(item);
      if (!snapshot) return { state: 'done', receipt: { superseded: true } };
      const { files, contentHash } = prepare(snapshot), generation = path.join(root, contentHash);
      assertRealTree(root);
      const receipt = validReceipt(generation, contentHash, files);
      if (!receipt) return { state: 'not_found' };
      publish(item, root, receipt, fence);
      return { state: 'done', receipt };
    },
    execute(item, { fence }) {
      const { root } = paths(item), snapshot = current(item);
      // The source snapshot hash is still the concurrency/deletion fence. It is
      // deliberately independent of the business-content hash naming the files.
      if (!snapshot) return { superseded: true };
      const { files, contentHash } = prepare(snapshot), generation = path.join(root, contentHash);
      fence(); if (!current(item)) throw new Error('项目已删除或投影来源已变化');
      assertRealTree(root);
      const prior = validReceipt(generation, contentHash, files);
      if (prior) { publish(item, root, prior, fence); return prior; }
      mkdirSync(generation, { recursive: true, mode: 0o700 });
      for (const [name, body] of Object.entries(files)) atomic(path.join(generation, name), storeBody(path.join(generation,name),body));
      const receipt = { projectionSchema: 'quandeck.project-memory.v1', writerRevision: memoryWriter, identity: 'business-content-v1', contentHash,
        sourceHash: item.payload.hash, projectId: item.project, generation, generatedAt: new Date().toISOString(),
        files: Object.keys(files), hashes: Object.fromEntries(Object.entries(files).map(([name, body]) => [name, hash(body)])) };
      // Old generated audit exports are rebuildable diagnostics, never the default memory entry.
      rmSync(path.join(generation, 'export.json'), { force: true });
      writeIndex(path.join(generation, 'receipt.json'), receipt); publish(item, root, receipt, fence);
      // Keep current + one previous view for readers already holding the old path.
      // Legacy audit exports are generated data and are removed on first rebuild.
      const recent = readdirSync(root).filter(name => /^[a-f0-9]{64}$/.test(name) && name !== contentHash);
      for (const name of recent) if (existsSync(path.join(root, name, 'export.json')) || !existsSync(path.join(root, name, 'receipt.json'))) rmSync(path.join(root, name), { recursive: true, force: true });
      const previous = recent.filter(name => existsSync(path.join(root, name, 'receipt.json'))).sort((a,b) => lstatSync(path.join(root,b,'receipt.json')).mtimeMs - lstatSync(path.join(root,a,'receipt.json')).mtimeMs);
      for (const name of previous.slice(1)) rmSync(path.join(root, name), { recursive: true, force: true });
      return receipt;
    },
  };
}
export { hash as storageDigest };

/** Only a path chosen by the native Save dialog is accepted. Never truncate a previous export on a failed write. */
export async function writeWorkspaceExport(file, projects, personalKnowledge) {
  if (path.extname(file).toLowerCase() !== '.json') throw Error('请使用 .json 扩展名。');
  if (!Array.isArray(projects) || personalKnowledge?.schema !== 1 || !Array.isArray(personalKnowledge.notes) || !Array.isArray(personalKnowledge.decisions))
    throw Error('无法读取完整的项目和笔记。');
  const data = JSON.stringify({ format: 'quandeck-projects-v1', exportedAt: new Date().toISOString(), projects, personalKnowledge }, null, 2);
  const temporary = path.join(path.dirname(file), '.quandeck-' + randomUUID() + '.tmp');
  try {
    await writeFile(temporary, data, { flag: 'wx', mode: 0o600 });
    await rename(temporary, file);
    return file;
  } catch (error) {
    if (error.code !== 'EEXIST') await unlink(temporary).catch(() => {});
    throw error;
  }
}
