import assert from 'node:assert/strict';
import test from 'node:test';
import { installedRequirement, signingIdentity } from './mac-signing.mjs';

const first = '1'.repeat(40), second = '2'.repeat(40);
const authority = 'Apple Development: Example (ABCD000000)';
const identities = '  1) '+first+' "'+authority+'"\n';
const multiple = identities+'  2) '+second+' "Developer ID Application: Example (ABCD000000)"\n';
test('subsequent local Mac builds select a persistent identity and keep the installed designated requirement', ()=>{
  assert.equal(signingIdentity({identities}),first);
  assert.equal(signingIdentity({identities:multiple,installedAuthority:authority}),first);
  assert.throws(()=>signingIdentity({identities:multiple}),/SIGNING_IDENTITY/);
  assert.throws(()=>signingIdentity({identities:'',priorRequirement:'identifier "app.sample" and anchor apple generic'}),/SIGNING_IDENTITY/);
  assert.equal(signingIdentity({explicit:second,identities:multiple}),second);
  assert.equal(signingIdentity({ci:true,identities}),'-');
  assert.equal(signingIdentity({identities:''}),'-');
  assert.equal(installedRequirement('designated => cdhash H"123"'),undefined);
  assert.equal(installedRequirement('designated => identifier "app.sample" and anchor apple generic\n'),'identifier "app.sample" and anchor apple generic');
});
