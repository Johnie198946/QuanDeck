import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import test from 'node:test';
import report, {failureLocation} from '../scripts/test-locations.mjs';

test('CI reports only the project file and line, without error contents or outside paths', async () => {
  assert.equal(failureLocation('tests/sample.test.ts'), '::error file=tests/sample.test.ts::Test failed in tests/sample.test.ts\n');
  const data = {file:resolve('scripts/runtime/run.test.mjs'), line:24, name:'private title', details:{error:'private error'}};
  const events = [
    {type:'test:pass', data},
    {type:'test:fail', data:{...data, file:resolve('../tests/other.test.mjs')}},
    {type:'test:fail', data:{...data, file:'tests/injected,command.test.mjs'}},
    {type:'test:fail', data},
  ];
  let output = '';
  for await (const line of report(events)) output += line;
  assert.equal(output, '::error file=scripts/runtime/run.test.mjs,line=24::Test failed in scripts/runtime/run.test.mjs\n');
});
