// Run from the repository root. Uses a real ASGI app over pipes, no HTTP listener,
// no remote identity, no real codes, no network or real project data.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createOnlineClient} from '../../desktop/app/online-client.mjs';
import {keyId} from '../../desktop/app/secure-envelope.mjs';

const child=spawn(process.env.PYTHON||'python3',['-m','online.tests.interop'],{stdio:['pipe','pipe','inherit']});
const exit=once(child,'exit');
const reader=createInterface({input:child.stdout})[Symbol.asyncIterator]();
const root=await mkdtemp(path.join(tmpdir(),'qd-desktop-interop-'));
const label='Fixture 产品资料';
const name='只在设备端显示.txt';
const from=path.join(root,name),to=path.join(root,'retrieved.txt');
const bytes=Buffer.concat([Buffer.from('known-private-sample-string-786542'),randomBytes(1024*384)]);
let recovery;
async function call(data){
  child.stdin.write(JSON.stringify(data)+'\n');
  const line=await reader.next();
  if(line.done)throw Error('test backend closed unexpectedly');
  return JSON.parse(line.value);
}
function client(){
  return createOnlineClient({
    devices:{
      generate:async()=>randomBytes(32),
      async exportKey(owner,key){recovery={owner,key:Buffer.from(key)};return true;},
      async unlock(owner,id){assert.equal(owner,recovery.owner);assert.equal(id,keyId(recovery.key));return Buffer.from(recovery.key);},
    },
    project:async()=>({root,name:label}),
    dialogs:{showOpenDialog:async()=>({filePaths:[from]}),showSaveDialog:async()=>({filePath:to}),showMessageBox:async()=>({response:1})},
    async fetcher(url,{method,headers,body}){
      const path=new URL(url).pathname;
      if(path==='/api/v1/auth/phone/login')return Response.json({success:true,token:'q'.repeat(32)});
      const {data,status}=await call({path,method,headers,body});
      return Response.json(data,{status});
    },
    openExternal:()=>assert.fail('must never open a provider during a preview'),
  }).command;
}
try{
  await writeFile(from,bytes);
  const login={op:'login',phone:'13800000000',code:'000000'};
  const a=client();
  assert.equal((await a(login)).signedIn,true);
  const upload={op:'upload',projectId:'fixture'};
  await a(upload);
  const {files:[item]}=await a({op:'list'});
  assert.equal(item.revision,1);
  assert.ok((await call({op:'inspect',absent:[label,name,'known-private-sample-string-786542',recovery.key.toString('base64')]})).data.ok);
  const b=client();
  assert.equal((await b(login)).signedIn,true);
  assert.deepEqual((await b({op:'list'})).files,[item]);
  await b({op:'download',projectId:'fixture',id:item.id,revision:1});
  assert.ok((await readFile(to)).equals(bytes));
  await b({...upload,id:item.id,revision:1});
  await assert.rejects(a({...upload,id:item.id,revision:1}),/已变化/);
  assert.equal((await a({op:'list'})).files[0].revision,2);
  for(const op of ['inspiration','explore']){
    const suggestion=(await a({op,query:'旅行计划'})).cards[0];
    assert.equal(suggestion.excerpt,'旅行计划');
    assert.equal(!!suggestion.question,op==='inspiration');
  }
  const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
  const preview=await b({op:'preview',kind:'flight',from:'HKG',to:'NRT',date});
  assert.match(preview.preview.summary,/HKG.*NRT/);
  await a({op:'remove',id:item.id,revision:2});
  assert.deepEqual((await b({op:'list'})).files,[]);
  console.log('Two desktop sessions ↔ real ASGI and SQLite · encrypted bytes, recovery, edit conflict, deletion, discovery and search-only handoff passed.');
} finally {
  child.stdin.end();
  await rm(root,{recursive:true,force:true});
  const [code]=await exit;
  assert.equal(code,0);
}
