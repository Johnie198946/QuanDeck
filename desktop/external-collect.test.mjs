import test from 'node:test';
import assert from 'node:assert/strict';
import { captureExternalSelection } from './app/external-collect.mjs';

test('desktop collection normalizes plain text without breaking spreadsheet cell boundaries', async () => {
  for (const [platform, command] of [['darwin','/usr/bin/osascript'],['win32','powershell.exe']]) {
    const capture = await captureExternalSelection(platform, async file => {
      assert.equal(file, command);
      return {stdout: JSON.stringify('地区\t预算\r\n迪拜\t1500') + '\r\n'};
    });
    assert.deepEqual(capture, {text:'地区\t预算\n迪拜\t1500'});
  }
});

test('empty, oversized and failed captures never open a chooser with stale text', async () => {
  for (const value of ['', '  ', 'x'.repeat(6001)]) {
    const result = await captureExternalSelection('darwin', async () => ({stdout:JSON.stringify(value)}));
    assert.ok(result.error);
    assert.equal(result.text, undefined);
  }
  const error = await captureExternalSelection('win32', async () => { throw Error('native error'); });
  assert.match(error.error,/无法读取选段/);
});
