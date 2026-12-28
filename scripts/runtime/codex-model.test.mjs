import test from 'node:test';
import assert from 'node:assert/strict';
import {codexSessionModel} from './codex-model.mjs';

test('Codex reports its own model without a catalog, account lookup or turn override',()=>{
  for(const model of ['native','custom/model','unknown-to-client',undefined,null]){
    const session=Object.freeze({model,modelProvider:'openai',reasoningEffort:'high'});
    assert.deepEqual(codexSessionModel(session),{effectiveModel:model??undefined});
  }
});
