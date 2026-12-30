import assert from 'node:assert/strict';
import {sessionDraftWriter,sessionValues} from '../src/integration/protectedStorage';

const key='quandeck.pending-capture.v1.home';
const values=new Map<string,string>();
const envelopes=new Map<string,string>();
const requests:{value:string;finish:(result?:string)=>void;fail:()=>void}[]=[];
let full=false;
const storage={
  getItem:(name:string)=>values.get(name)??null,
  setItem(name:string,value:string){
    if(full)throw Error('quota');
    values.set(name,value);
  },
  removeItem:(name:string)=>values.delete(name),
};
const protectDraft=(op:string,name:string,value:string)=>{
  assert.equal(name,key);
  if(op==='open')return envelopes.get(value)??null;
  const id='qdv1:test:'+envelopes.size;
  envelopes.set(id,value);
  return id;
};
const sealDraft=(name:string,value:string)=>new Promise<string>((resolve,reject)=>{
  requests.push({value,finish:result=>resolve(result??protectDraft('seal',name,value)!),fail:()=>reject(Error('busy'))});
});
const host:{protectDraft?:typeof protectDraft;sealDraft?:typeof sealDraft}={protectDraft,sealDraft};
Object.assign(globalThis,{window:{quandeckDesktop:host},sessionStorage:storage});
const status:boolean[]=[];
const writer=sessionDraftWriter(key,saved=>status.push(saved));
const read=()=>sessionValues.getItem(key);

async function verify(){
  sessionValues.setItem(key,'已保护');
  writer.write('首字');
  writer.write('第二版');
  writer.write('最新');
  assert.deepEqual(requests.map(r=>r.value),['首字']);
  assert.equal(read(),'已保护');
  requests[0].finish();
  await Promise.resolve();
  assert.deepEqual(requests.map(r=>r.value),['首字','最新']);
  assert.equal(read(),'已保护');
  requests[1].finish();
  await Promise.resolve();
  assert.equal(read(),'最新');
  assert.deepEqual(status,[true]);

  writer.write('同一段');
  writer.write(null);
  assert.equal(read(),null);
  writer.write('同一段');
  requests[2].finish();
  await Promise.resolve();
  assert.equal(read(),null);
  writer.write('退出前');
  writer.flush();
  assert.equal(read(),'退出前');
  const saved=storage.getItem(key);
  requests[3].fail();
  await Promise.resolve();
  writer.flush();
  assert.equal(storage.getItem(key),saved);
  assert.deepEqual(status,[true,true,true]);

  for(const cause of ['rejection','plaintext','quota']){
    const before=read();
    writer.write(cause);
    const request=requests.at(-1)!;
    full=cause==='quota';
    if(cause==='rejection')request.fail();
    else request.finish(cause==='plaintext'?cause:undefined);
    await Promise.resolve();
    assert.equal(status.at(-1),false);
    assert.equal(read(),before);
    full=false;
    writer.flush();
    assert.equal(status.at(-1),true);
    assert.equal(read(),cause);
    assert.ok(storage.getItem(key)?.startsWith('qdv1:'));
  }

  writer.write('待放弃');
  const stale=requests.at(-1)!;
  writer.write(null);
  stale.finish();
  await Promise.resolve();
  assert.equal(read(),null);

  writer.write('只能保护后保存');
  delete host.protectDraft;
  writer.flush();
  requests.at(-1)!.finish();
  await Promise.resolve();
  assert.equal(status.at(-1),false);
  assert.equal(storage.getItem(key),null);

  // Older desktops keep synchronous protection, browser sessions stay local.
  host.protectDraft=protectDraft;
  delete host.sealDraft;
  writer.write('旧版');
  assert.equal(read(),'旧版');
  assert.ok(storage.getItem(key)?.startsWith('qdv1:'));
  writer.write(null);
  delete host.protectDraft;
  writer.write('网页');
  assert.equal(storage.getItem(key),'网页');
  writer.write(null);
  assert.equal(read(),null);
}
verify().catch(error=>{console.error(error);process.exitCode=1});
