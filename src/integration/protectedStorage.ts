import { desktopHost } from './desktop';

// Preserve the synchronous save and storage-event semantics of existing editors.
// Only the desktop main process has key access. Browser-only workbenches keep
// their own storage contract and never attempt to interpret a desktop envelope.
const marker = 'qdv1:';
const draft = /^(?:\["quandeck\.direction-draft",|work\.draft\.|quandeck\.(?:note-draft\.v1\.|task-input\.|task-activity\.|preview\.|work-report-drafts\.|note-chat\.|receipt-edit\.|agenda-(?:outcome|progress)-draft\.|reply-draft\.|confirmation-draft\.|outline\.edits\.|new-outline\.|result-reply\.|annotation\.|pending-capture\.|noteRouteDraft\.|trip-place-(?:photos|draft)\.|note-map-selection\.|personal-knowledge\.|experience\.))/;
function codec() {
  return typeof window === 'undefined' ? undefined : desktopHost()?.protectDraft;
}
function transform(operation:'seal'|'open',key:string,raw:string) {
  const convert=codec();
  if(!convert) {
    if (operation==='open') throw Error('需要使用原桌面客户端打开草稿');
    return raw;
  }
  const value=convert(operation,key,raw);
  if(typeof value!=='string')throw Error('草稿校验失败，请检查恢复密钥。原草稿已保留。');
  return value;
}
export function readProtected(storage:Pick<Storage,'getItem'>,key:string) {
  const raw=storage.getItem(key);
  return raw?.startsWith(marker) ? transform('open',key,raw) : raw;
}
export function writeProtected(storage:Pick<Storage,'setItem'>,key:string,value:string) {
  storage.setItem(key,transform('seal',key,value));
}
export const localValues = {
  getItem:(key:string)=>readProtected(localStorage,key),
  setItem:(key:string,value:string)=>writeProtected(localStorage,key,value),
};
export const sessionValues = {
  getItem:(key:string)=>readProtected(sessionStorage,key),
  setItem:(key:string,value:string)=>writeProtected(sessionStorage,key,value),
};

// One writer per mounted composer. Only the newest unsaved edit waits behind
// an in-flight seal. Clearing or flushing invalidates even an identical edit.
export function sessionDraftWriter(key:string,report:(saved:boolean)=>void) {
  let pending:{value:string}|undefined;
  let busy=false;
  function saveNow(value:string|null) {
    const requireCodec=!!pending;
    pending=undefined;
    try{
      if(value===null)sessionStorage.removeItem(key);
      else if(requireCodec&&!codec())throw Error('无法保护桌面草稿');
      else sessionValues.setItem(key,value);
      report(true);
    }catch{report(false)}
  }
  async function drain(seal:(name:string,value:string)=>Promise<string>) {
    busy=true;
    while(pending){
      const edit=pending;
      try{
        const encrypted=await seal(key,edit.value);
        if(edit!==pending)continue;
        if(!encrypted.startsWith(marker))throw Error('草稿保护失败');
        sessionStorage.setItem(key,encrypted);
        pending=undefined;
        report(true);
      }catch{
        if(edit!==pending)continue;
        // Keep the last good envelope. Retry the live edit on blur or exit.
        report(false);
        break;
      }
    }
    busy=false;
  }
  function write(value:string|null) {
    if(value===null)return saveNow(null);
    const seal=desktopHost()?.sealDraft;
    if(!seal)return saveNow(value);
    pending={value};
    if(!busy)void drain(seal);
  }
  function flush(){
    if(pending)saveNow(pending.value);
  }
  return {write,flush};
}

export function protectLegacyDrafts() {
  if(!codec())return;
  for(const storage of [localStorage,sessionStorage]){
    for (const key of Object.keys(storage)) {
      if(!draft.test(key))continue;
      const value=storage.getItem(key);
      if(value===null||value.startsWith(marker))continue;
      const encrypted=transform('seal',key,value);
      if(transform('open',key,encrypted)!==value) throw Error('草稿加密校验失败，已保留原件');
      if(storage.getItem(key)===value)storage.setItem(key,encrypted);
    }
  }
}
