import {DatabaseSync} from 'node:sqlite';
import {chmodSync,existsSync,lstatSync} from 'node:fs';
import {keyId,seal,subkey,unseal} from './secure-envelope.mjs';

// Leave identifiers and revisions indexable. Encrypt every content field, including
// immutable copies, paths, runtime diagnostics and pending delivery receipts.
const columns = {
  documents: {ids:['key'], private:['value'], plain:['revision']},
  project_documents: {ids:['project'], private:['value'], plain:['revision']},
  discussion_source_directories: {ids:['project'], private:['directory'], plain:[]},
  immutable_facts: {ids:['project','collection','id'], private:['payload'], plain:['sha256']},
  outbox: {ids:['id','project','kind'], private:['payload','receipt','error'],
    plain:['fingerprint','state','epoch','owner','lease_until','attempts']},
};
const contexts = new WeakMap();
const version = db => db.prepare('PRAGMA user_version').get().user_version;
const invalid = () => Error('工作区密钥缺失、格式不符或数据损坏。原数据已保留。');

function readMarker(db) {
  const schema = version(db);
  const marker = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='qd_protection'").get();
  if (schema > 4 || Boolean(marker) !== (schema === 4)) throw invalid();
  if (!marker) return;
  const rows = db.prepare('SELECT id,proof FROM qd_protection').all();
  if (rows.length !== 1 || !/^[a-f0-9]{32}$/.test(rows[0].id)) throw invalid();
  return rows[0];
}

export function workspaceKeyId(file) {
  if (!existsSync(file)) return;
  if (!lstatSync(file).isFile()) throw invalid();
  const db = new DatabaseSync(file,{readOnly:true});
  try { db.exec('PRAGMA trusted_schema=OFF'); return readMarker(db)?.id; }
  finally { db.close(); }
}

function recordKey(key) { return subkey(key,'sqlite-values'); }

export function installViews(db, keys) {
  if (contexts.has(db)) return;
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA busy_timeout=5000;');
  const marker = readMarker(db);
  let key;
  if (marker) {
    const master = keys?.get(marker.id);
    if (!master || keyId(master) !== marker.id) throw invalid();
    key = recordKey(master);
    if (unseal(key,['database',marker.id],Buffer.from(marker.proof)).toString() !== 'QuanDeck workspace 4') throw invalid();
    db.function('qd_open',{varargs:true},(bytes,...scope)=>{
      if (bytes == null) return null;
      if (!(bytes instanceof Uint8Array)) throw invalid();
      return unseal(key, scope, Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength)).toString('utf8');
    });
  }
  // SQL parameters for updates are encrypted before reaching a table. TEMP views
  // never write cleartext, including for json_extract or the projection worker.
  db.function('qd_seal',{varargs:true,directOnly:true},(text,...scope)=>
    !key || text == null ? text : seal(key,scope,Buffer.from(text)));
  for (const [name, def] of Object.entries(columns)) {
    const fields = [...def.ids, ...def.plain, ...def.private.map(column =>
      "qd_open("+column+",'"+name+"."+column+"',"+def.ids.join(',')+") AS "+column)];
    db.exec('CREATE TEMP VIEW readable_'+name+' AS SELECT '+(key ? fields.join(',') : '*')+' FROM main.'+name);
  }
  contexts.set(db,{key,id:marker?.id,keys});
}

export function openWorkspace(file, keys, options) {
  if (existsSync(file) && !lstatSync(file).isFile()) throw invalid();
  const db = new DatabaseSync(file, options ?? {});
  try {
    installViews(db,keys);
    if (!options?.readOnly) {
      db.exec('PRAGMA secure_delete=ON');
      chmodSync(file,0o600);
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function protectedField(db, value, ...scope) {
  const key = contexts.get(db)?.key;
  return key && value != null ? seal(key,scope,Buffer.from(value)) : value;
}

export function activeMaster(db) {
  const state = contexts.get(db);
  return state?.keys?.get(state.id);
}

export function protectDatabase(file, master) {
  const db = new DatabaseSync(file);
  const id = keyId(master), key = recordKey(master);
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA temp_store=MEMORY; BEGIN EXCLUSIVE;');
    if (version(db) !== 3 || readMarker(db)) throw invalid();
    db.exec('DROP TRIGGER IF EXISTS immutable_facts_update');
    db.function('qd_migrate',{varargs:true,directOnly:true},(value,...scope)=>{
      if (value == null) return null;
      if (typeof value !== 'string') throw invalid();
      const original = Buffer.from(value);
      const encrypted = seal(key,scope,original);
      if (!unseal(key,scope,encrypted).equals(original)) throw invalid();
      return encrypted;
    });
    for (const [name, def] of Object.entries(columns)) {
      const assignments = def.private.map(column => column+"=qd_migrate("+column+",'"+name+"."+column+"',"+def.ids.join(',')+")");
      db.exec('UPDATE '+name+' SET '+assignments.join(','));
      for (const verb of ['INSERT','UPDATE']) {
        const checks = def.private.map(c => "(NEW."+c+" IS NOT NULL AND (typeof(NEW."+c+")!='blob' OR substr(NEW."+c+",1,4)!=x'51444C31'))");
        db.exec('CREATE TRIGGER guard_'+name+'_'+verb+' BEFORE '+verb+' ON '+name+' WHEN '+checks.join(' OR ')+
          " BEGIN SELECT RAISE(ABORT,'protected fields required'); END");
      }
    }
    db.exec("CREATE TRIGGER immutable_facts_update BEFORE UPDATE ON immutable_facts BEGIN SELECT RAISE(ABORT, 'immutable fact'); END;");
    db.exec('CREATE TABLE qd_protection(id TEXT PRIMARY KEY, proof BLOB NOT NULL)');
    db.prepare('INSERT INTO qd_protection VALUES(?,?)').run(id,seal(key,['database',id],Buffer.from('QuanDeck workspace 4')));
    db.exec('PRAGMA user_version=4; COMMIT; VACUUM;');
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw invalid();
    chmodSync(file,0o600);
  } finally { db.close(); }
}

export function verifyDatabase(db) {
  if (!activeMaster(db)) return;
  for (const [name, def] of Object.entries(columns)) {
    // Authenticate every field, returning a single aggregate per table. Avoid holding
    // a JS iterator across SQLite decryption callbacks and garbage collection.
    const sizes = def.private.map(column=>'total(length(CAST('+column+' AS BLOB)))');
    db.prepare('SELECT '+sizes.join(',')+' FROM readable_'+name).get();
  }
}
