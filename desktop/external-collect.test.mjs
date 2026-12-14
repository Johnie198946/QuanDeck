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

test('explicit collection previews already copied text and bitmap images', async () => {
  const unchanged=async()=>({stdout:''});
  const image={isEmpty:()=>false,getSize:()=>({width:2,height:2}),toPNG:()=>Buffer.from([1,2,3])};
  const capture=await captureExternalSelection('darwin',unchanged,{readImage:()=>image,readText:()=>''});
  assert.deepEqual([...new Uint8Array(capture.image)],[1,2,3]);
  const copied={readImage:()=>({isEmpty:()=>true}),readText:()=>'已复制\r\n的文字'};
  assert.deepEqual(await captureExternalSelection('darwin',unchanged,copied),{text:'已复制\n的文字'});
  assert.deepEqual(await captureExternalSelection('darwin',async()=>({stdout:'"新的选区"'}),copied),{text:'新的选区'});
});
