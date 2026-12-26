import assert from 'node:assert/strict';
import {serviceUrl} from '../src/integration/serviceUrl';
import {createGateway,getGatewaySettings,saveGatewaySettings} from '../src/integration/gateway';
import {readProtected,writeProtected,protectLegacyDrafts} from '../src/integration/protectedStorage';

assert.equal(serviceUrl('https://example.org/path/'),'https://example.org/path');
assert.equal(serviceUrl('http://[::1]:8099/'),'http://[::1]:8099');
for (const invalid of ['http://example.org','file:///test','https://user@example.org','https://example.org/?token=sample','http://127.0.0.1.example.org'])
  assert.throws(()=>serviceUrl(invalid));
const storage=()=>{
  const result:Record<string,unknown>={};
  Object.defineProperties(result,{
    getItem:{value:(k:string)=>result[k]??null},
    setItem:{value:(k:string,v:string)=>{result[k]=v;}},
    removeItem:{value:(k:string)=>{delete result[k];}},
  });
  return result as Storage;
};
const local=storage(),session=storage();
const w=Object.assign(new EventTarget(),{quandeckDesktop:{
  protectDraft(op:string,key:string,value:string){
    const prefix='qdv1:'+key+':';
    return op==='seal'?prefix+btoa(value):value.startsWith(prefix)?atob(value.slice(prefix.length)):null;
  },
  agentGateway:async(path:string)=>({tools:[{tool:path}]}),
}});
Object.assign(globalThis,{window:w,localStorage:local,sessionStorage:session});
local.setItem('quandeck.task-input.1','draft');
session.setItem('quandeck.pending-capture.v1.notes','capture');
protectLegacyDrafts();
assert.equal(readProtected(local,'quandeck.task-input.1'),'draft');
assert.equal(readProtected(session,'quandeck.pending-capture.v1.notes'),'capture');
assert.ok(!JSON.stringify(local).includes('draft'));
writeProtected(local,'quandeck.task-input.1','updated');
const raw=local.getItem('quandeck.task-input.1')!;
protectLegacyDrafts();
assert.equal(local.getItem('quandeck.task-input.1'),raw);
local.setItem('quandeck.task-input.2',raw);
assert.throws(()=>readProtected(local,'quandeck.task-input.2'));

async function verify(){
  saveGatewaySettings({baseUrl:'http://127.0.0.1:4175',token:'private-pairing-sample'});
  assert.equal(getGatewaySettings().token,'private-pairing-sample');
  assert.ok(!JSON.stringify(session).includes('private-pairing-sample'));
  let calls=0;
  const bridge=createGateway(getGatewaySettings,async(_url,init)=>{
    assert.equal(init?.redirect,'error');assert.equal(init?.credentials,'omit');
    calls++;return Response.json({tools:[]});
  });
  await bridge.detectTools();
  saveGatewaySettings({native:true,baseUrl:'',token:''});
  assert.equal(getGatewaySettings().token,'');
  assert.deepEqual(await bridge.detectTools(),{tools:[{tool:'/v1/tools'}]});
  assert.equal(calls,1);
  console.log('Desktop storage migration, private gateway, and HTTPS endpoint restrictions passed.');
}
void verify();
