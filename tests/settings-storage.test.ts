import assert from 'node:assert/strict';
import {commitPreference} from '../src/integration/preferenceStorage';

const key='quandeck.preferences.v1';
const before='{"name":"A"}', after='{"name":"B"}', other='{"name":"C"}';
let renderer:string|null=null, disk='{}', writes=0;
let fail=false, publish=false, interrupt=false;
const host={
  async comparePreference(k:string,expected:string,value:string) {
    assert.equal(k,key);
    writes++;
    if (disk!==expected)return false;
    disk=value;
    if(publish)renderer=value;
    if(interrupt)disk=other;
    return true;
  }
};
const local={
  getItem:(k:string)=>k===key?renderer:null,
  setItem:(k:string,value:string)=>{
    assert.equal(k,key);
    if(fail)throw Error('quota');
    renderer=value;
  },
};
const shell:{quandeckDesktop?:typeof host}={quandeckDesktop:host};
Object.defineProperty(globalThis,'localStorage',{value:local,configurable:true});
Object.defineProperty(globalThis,'window',{value:shell,configurable:true});

async function test(){
  await commitPreference(key,'{}',before,'{}');
  assert.equal(renderer,before);
  assert.equal(disk,before);
  await assert.rejects(commitPreference(key,'{}',after,'{}'),/别处更新/);
  assert.equal(writes,1,'reject stale input before writing to disk');
  disk=other;
  await assert.rejects(commitPreference(key,before,after,'{}'),/别处更新/);
  assert.equal(renderer,before,'never show a rejected change');
  assert.equal(disk,other);
  disk=before;fail=true;
  await assert.rejects(commitPreference(key,before,after,'{}'),/quota/);
  assert.equal(disk,before,'roll back a durable write if the renderer cannot publish it');
  interrupt=true;
  await assert.rejects(commitPreference(key,before,after,'{}'),/可能已保存/);
  assert.equal(disk,other,'rollback cannot overwrite a concurrent change');
  interrupt=false;publish=true;disk=before;
  await commitPreference(key,before,after,'{}');
  assert.equal(renderer,after,'a host publishing directly needs no second write');
  delete shell.quandeckDesktop;
  await assert.rejects(commitPreference(key,after,before,'{}'),/quota/);
  assert.equal(renderer,after);
  fail=false;
  await commitPreference(key,after,before,'{}');
  assert.equal(renderer,before);
  console.log('PASS reviewed preference writes, stale input, concurrent changes, failed publication, compensation and web fallback');
}
test().catch(error=>{console.error(error);process.exitCode=1;});
