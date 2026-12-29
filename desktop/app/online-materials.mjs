import {createHash, createHmac, randomBytes} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat, open, realpath, unlink} from 'node:fs/promises';
import path from 'node:path';
import {indexedHeader,readIndex,materialLabels,materialPreview} from './material-index.mjs';
import {keyId, seal, subkey, unseal} from './secure-envelope.mjs';

export const maxBytes = 25*1024*1024;
const extensions = ['pdf','md','txt','csv','json','docx','xlsx','pptx','jpg','jpeg','png','webp','heic','gif','mp3','m4a','wav','mp4','mov'];
const invalid = () => Error('资料校验失败。请核对账号和同步密钥，文件未覆盖。');
const conflict = () => Error('资料版本已变化，请刷新后再操作。');
const denied = () => Error('请选择当前项目文件夹内的普通文档、图片或音视频文件。密钥、隐藏文件和应用程序不能同步。');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const validId = id => typeof id==='string' && /^[0-9a-f]{32}$/.test(id);
function allowed(name) {
  return typeof name==='string' && name.length<=240 && name.trim()===name && !/^[.]|[<>:"/\\|?*\p{Cc}\p{Cf}]|^(con|prn|aux|nul|com\d|lpt\d)\./iu.test(name) &&
    !/(?:^|[-_. ])(?:auth|credentials?|secrets?|tokens?|passwords?|id_rsa|id_ed25519|private[_-]?key|[a-z_-]+\.qdkey|keychain|\.?env)(?:[-_. ]|$)/i.test(name) &&
    extensions.includes(path.extname(name).slice(1).toLowerCase());
}
function within(root,target) {
  const relative=path.relative(root,target);
  return !!relative && !path.isAbsolute(relative) && !relative.split(path.sep).some(name=>name.startsWith('.'));
}
function key(master,scope) { return subkey(master,['materials',scope]); }
function aad(scope,record) {
  if (!/^[a-f0-9]{64}$/.test(scope) || !validId(record.id) || !validId(record.keyId) ||
      !Number.isSafeInteger(record.revision) || record.revision<1 || !Number.isSafeInteger(record.size) ||
      record.size<0 || record.size>maxBytes) throw invalid();
  return [scope,record.keyId,record.id,record.revision,record.size];
}
function decode(value,max) {
  if (typeof value!=='string' || value.length>Math.ceil((max+32)/3)*4) throw invalid();
  const bytes=Buffer.from(value,'base64');
  if(bytes.length>max+32 || bytes.toString('base64')!==value)throw invalid();
  return bytes;
}

export function encryptMaterial(master,scope,{name,project,bytes,labels},id=randomBytes(16).toString('hex'),revision=1) {
  if (!allowed(name) || !Buffer.isBuffer(bytes) || typeof project!=='string' || !project.length || project.length>256) throw denied();
  const prefix={id,revision,keyId:keyId(master),size:bytes.length};
  const identity=aad(scope,prefix), secret=key(master,scope);
  const payload=seal(secret,[...identity,'content'],bytes,'QDM1');
  const meta=indexedHeader({name,project,digest:hash(payload)},bytes,labels);
  const header=seal(secret,[...identity,'header'],meta,'QDM1');
  return {...prefix,header:header.toString('base64'),payload:payload.toString('base64')};
}

export function openMaterial(master,scope,record,content=false) {
  const identity=aad(scope,record),secret=key(master,scope);
  if (keyId(master)!==record.keyId)throw invalid();
  const metadata=unseal(secret,[...identity,'header'],decode(record.header,4096),'QDM1');
  let meta;
  try { meta=JSON.parse(metadata.toString('utf8')); } catch { throw invalid(); }
  if (!allowed(meta?.name) || typeof meta.project!=='string' || !meta.project || meta.project.length>256 ||
      !/^[a-f0-9]{64}$/.test(meta.digest)) throw invalid();
  const result={id:record.id,revision:record.revision,size:record.size,name:meta.name,project:meta.project,...readIndex(meta)};
  if (!content) return result;
  const payload=decode(record.payload,maxBytes);
  if (payload.length!==record.size+32 || hash(payload)!==meta.digest)throw invalid();
  const bytes=unseal(secret,[...identity,'content'],payload,'QDM1');
  return {...result,bytes};
}

async function readSelection(root,file) {
  if (!path.isAbsolute(file) || !allowed(path.basename(file)) || !within(root,file))throw denied();
  const canonical=await realpath(file);
  if (!within(await realpath(root),canonical) || !allowed(path.basename(canonical)) || !(await lstat(file)).isFile()) throw denied();
  const fd=await open(canonical,constants.O_RDONLY | (constants.O_NOFOLLOW??0) | (constants.O_NONBLOCK??0));
  try {
    const before=await fd.stat(), target=await lstat(file);
    if (!before.isFile() || before.nlink!==1 || before.ino!==target.ino || before.dev!==target.dev)throw denied();
    if (before.size>maxBytes) throw Error('单份资料最大为 25 MiB。');
    const bytes=Buffer.alloc(before.size);
    for(let at=0;at<bytes.length;){
      const {bytesRead}=await fd.read(bytes,at,bytes.length-at,at);
      if (!bytesRead)throw conflict();
      at+=bytesRead;
    }
    const after=await fd.stat();
    if (after.size!==before.size || after.mtimeMs!==before.mtimeMs || after.ctimeMs!==before.ctimeMs) throw conflict();
    const sample=bytes.subarray(0,65536).toString('utf8');
    if (/quandeck\.recovery\.v1|-----BEGIN [^-]*PRIVATE KEY-----|^SQLite format 3|^QD[ADHLMR]1|^#!|^\x7fELF|^MZ/.test(sample)) throw denied();
    return {name:path.basename(file),bytes};
  } finally { await fd.close(); }
}

// Never open or overwrite downloaded data. Only the native picker chooses local paths.
async function writeSelection(root,file,bytes,active) {
  if (!path.isAbsolute(file) || !within(root,file) || !allowed(path.basename(file)))throw denied();
  const parent=await realpath(path.dirname(file)), destination=path.join(parent,path.basename(file));
  if (!within(await realpath(root),destination)) throw denied();
  active();
  let fd;
  try { fd=await open(destination,'wx',0o600); }
  catch (error) { if (error.code==='EEXIST') throw Error('目标文件已存在，请选择新的文件名。'); throw error; }
  try { active(); await fd.writeFile(bytes); await fd.sync(); }
  catch (error) { await fd.close(); await unlink(destination).catch(()=>{}); throw error; }
  await fd.close();
}

export function createMaterialSession({subject,devices,dialogs,project,request,active}) {
  let master=null, records=null, creating;
  const uri='/quandeck/v1/materials';
  async function list(passive=false) {
    const {items}=await request(uri,{},2*1024*1024);
    active();
    if(!Array.isArray(items) || items.length>256 || new Set(items.map(item=>item.id)).size!==items.length)throw invalid();
    if(items.length){
      const id=items[0].keyId;
      if(!validId(id) || items.some(item=>item.keyId!==id))throw invalid();
      if(!master || keyId(master)!==id){
        let available;
        try{available=await (passive?devices.load?.(subject,id):devices.unlock(subject,id))}
        catch(error){throw Object.assign(error,{sync:'key'})}
        if(passive&&!available)throw keyNeeded();
        active();
        if(!available || keyId(available)!==id)throw invalid();
        master=available;
      }
    }
    const files=items.map(item=>openMaterial(master,subject,item));
    records=new Map(items.map(item=>[item.id,item]));
    return {files};
  }
  function keyNeeded(){
    return Object.assign(Error('请先启用账号加密同步。'),{sync:'key'});
  }
  // A manual file upload and a map save can start at the same time.
  // Provision just one recovery key and never continue after cancellation.
  async function provision(){
    if(!creating)creating=(async()=>{
      const fresh=await devices.generate(subject);
      try{
        active();
        if(!await devices.exportKey(subject,fresh))return false;
        active();
        master=Buffer.from(fresh);
        return true;
      }finally{fresh.fill(0)}
    })().finally(()=>{creating=undefined});
    return creating;
  }
  // Only the main-process map queue has access to these closures. Ordinary
  // file transfers retain their existing file selection and confirmation.
  async function mapStorage(interactive=false){
    active();
    if(!records)await list(!interactive);
    active();
    if(!master){
      if(!interactive)throw keyNeeded();
      if(!await provision().catch(()=>false))throw keyNeeded();
      active();
    }
    const secret=master;
    const check=()=>{active();if(!secret||secret!==master||!records)throw keyNeeded()};
    const identify=(kind,value)=>{
      check();
      return createHmac('sha256',subkey(secret,['map',subject,kind])).update(value).digest('hex');
    };
    async function upload(id,base,file,immutable=false){
      check();
      if(file.bytes.length>maxBytes)throw Object.assign(invalid(),{status:413});
      const contentTag=identify('content',file.bytes);
      const verify=async saved=>{
        const record=await request(uri+'/'+id,{},36*1024*1024);
        check();
        if(record.id!==id||record.revision!==saved.revision||record.header!==saved.header)throw conflict();
        const prior=openMaterial(secret,subject,record,true);
        if(!prior.bytes.equals(file.bytes))throw Object.assign(conflict(),{status:409});
        return {id,revision:record.revision};
      };
      // Content-addressed photos never overwrite an existing material.
      // Authenticate the saved bytes even when an earlier device uploaded it.
      const prior=records.get(id);
      if(immutable&&prior)return verify(prior);
      const record=encryptMaterial(secret,subject,file,id,base+1);
      const {keyId,header,payload}=record;
      const saved=await request(uri+'/'+id,{method:'PUT',revision:base,body:{keyId,header,payload,contentTag}});
      check();
      if(saved.id!==id||saved.keyId!==keyId||saved.size!==file.bytes.length)throw invalid();
      openMaterial(secret,subject,saved);
      if(saved.unchanged===true){
        if(![base,base+1].includes(saved.revision))throw conflict();
        await verify(saved);
      }else if(saved.header!==header||saved.revision!==record.revision)throw conflict();
      check();
      records.set(id,saved);
      return {id,revision:saved.revision};
    }
    return {
      async photo(bytes,extension){
        const id=identify('photo',bytes).slice(0,32);
        return upload(id,0,{bytes,project:'地图照片',name:'照片-'+id.slice(0,10)+'.'+extension},true);
      },
      async save(item,revision,bytes,name,labels){
        const id=identify('card',item).slice(0,32);
        return upload(id,revision,{name:allowed(name)?name:'地图-'+id.slice(0,10)+'.json',project:'旅行地图',bytes,labels});
      },
      async remove(item,base){
        const id=identify('card',item).slice(0,32);
        const reply=await request(uri+'/'+id,{method:'DELETE',revision:base});
        check();
        if(reply.deleted!==true||reply.revision!==base+1)throw conflict();
        records.delete(id);
      },
    };
  }
  function selected({id,revision}) {
    const record=records?.get(id);
    if(!record || record.revision!==revision || !master)throw conflict();
    return record;
  }
  async function transfer(action) {
    if(action.op==='list')return list();
    if(!records)await list();
    active();
    if(action.op==='syncKey'){
      if(!master) throw Error('首次上传时会请你另存同步恢复密钥。');
      return {ok:await devices.exportKey(subject,master)};
    }
    const previous=action.op==='upload' && action.id===undefined ? null : selected(action);
    const item=previous && openMaterial(master,subject,previous);
    if(action.op==='readMaterial'){
      const record=await request(uri+'/'+item.id,{},36*1024*1024);
      active();
      if(record.header!==previous.header || record.revision!==item.revision || record.id!==item.id)throw conflict();
      return {material:materialPreview(openMaterial(master,subject,record,true))};
    }
    if(action.op==='remove'){
      const confirm=await dialogs.showMessageBox({type:'warning',message:'移除这份在线资料？',
        detail:item.name+' · 版本 '+item.revision+'\n移除后无法从服务器恢复。本机原文件保留。',
        buttons:['取消','移除在线副本'],defaultId:0,cancelId:0});
      if(confirm.response!==1)return {canceled:true};
      active();
      const result=await request(uri+'/'+item.id,{method:'DELETE',revision:item.revision});
      if(!result.deleted || result.revision!==item.revision+1)throw conflict();
      records.delete(item.id);
      return {ok:true};
    }
    if(!['upload','download'].includes(action.op))throw invalid();
    const target=await project(action.projectId);
    active();
    if(action.op==='download'){
      const picked=await dialogs.showSaveDialog({title:'在项目文件夹保存解密副本',defaultPath:path.join(target.root,item.name)});
      if(picked.canceled || !picked.filePath)return {canceled:true};
      active();
      const record=await request(uri+'/'+item.id,{},36*1024*1024);
      if(record.header!==previous.header || record.revision!==item.revision || record.id!==item.id)throw conflict();
      const {bytes}=openMaterial(master,subject,record,true);
      if((await project(action.projectId)).root!==target.root)throw conflict();
      await writeSelection(target.root,picked.filePath,bytes,active);
      return {ok:true};
    }
    const labels=materialLabels(action.labels);
    const pick=await dialogs.showOpenDialog({title:'从当前项目文件夹选择一份资料',defaultPath:target.root,properties:['openFile'],
      filters:[{name:'文档、图片和音视频',extensions}]});
    if(pick.canceled || !pick.filePaths?.[0])return {canceled:true};
    const file=await readSelection(target.root,pick.filePaths[0]);
    active();
    const confirm=await dialogs.showMessageBox({type:'question',
      message:previous?'替换在线版本？':'加密并上传这份资料？',
      detail:target.name+' · '+file.name+'（'+file.bytes.length+' 字节）'+(item?'\n替换 '+item.project+' · '+item.name+' 的第 '+item.revision+' 版，旧版不可找回。':'')+
        (labels?'\n地点和标签 · '+labels:'')+'\n仅上传所选文件。文件内容、名称、项目名、标签和短文本索引在本机加密，服务器可见账号标识、大小与版本。',
      buttons:['取消',previous?'加密并替换':'加密并上传'],defaultId:0,cancelId:0});
    if(confirm.response!==1)return {canceled:true};
    active();
    if(!master&&!await provision())return {canceled:true};
    active();
    const current=await project(action.projectId);
    if(current.root!==target.root || current.name!==target.name)throw conflict();
    const record=encryptMaterial(master,subject,{...file,project:target.name,labels},item?.id,(item?.revision??0)+1);
    const {keyId:ref,header,payload}=record;
    active();
    const saved=await request(uri+'/'+record.id,{method:'PUT',revision:record.revision-1,body:{keyId:ref,header,payload}});
    if(saved.header!==header || saved.id!==record.id || saved.revision!==record.revision)throw conflict();
    openMaterial(master,subject,saved);
    records.set(saved.id,saved);
    return {ok:true};
  }
  return {transfer,mapStorage,clear(){master?.fill(0);master=null;records=null;}};
}
