import test from 'node:test';
import assert from 'node:assert/strict';
import { captureExternalSelection, readCopiedContent, readCopiedImage } from './app/external-collect.mjs';

test('desktop collection normalizes plain text without breaking spreadsheet cell boundaries', async () => {
  for (const [platform, command] of [['darwin','/QuanDeckSelectionToolbar'],['win32','powershell.exe']]) {
    const capture = await captureExternalSelection(platform, async file => {
      assert.equal(file, command);
      return {stdout: JSON.stringify('地区\t预算\r\n迪拜\t1500') + '\r\n'};
    }, undefined, {helper:'/QuanDeckSelectionToolbar'});
    assert.deepEqual(capture, {text:'地区\t预算\n迪拜\t1500'});
  }
});

test('empty, oversized and failed captures never open a chooser with stale text', async () => {
  for (const value of ['', '  ', 'x'.repeat(6001)]) {
    const result = await captureExternalSelection('darwin', async () => ({stdout:JSON.stringify(value)}),undefined,{helper:'/QuanDeckSelectionToolbar'});
    assert.ok(result.error);
    assert.equal(result.text, undefined);
  }
  const error = await captureExternalSelection('win32', async () => { throw Error('native error'); });
  assert.match(error.error,/无法读取选段/);
});

test('explicit collection previews already copied text and bitmap images', async () => {
  const unchanged=async()=>({stdout:''});
  const fixture=Uint8Array.from([1,2,3]);
  const decodeImage=bytes=>{
    assert.deepEqual([...bytes],[1,2,3]);
    return {isEmpty:()=>false,getSize:()=>({width:2,height:2})};
  };
  const bitmap={read:async()=>[{types:['image/png'],getType:async mime=>{
    assert.equal(mime,'image/png');
    return new Blob([fixture],{type:mime});
  }}],readText:async()=>''};
  const capture=await captureExternalSelection('darwin',unchanged,bitmap,{decodeImage});
  assert.deepEqual([...new Uint8Array(capture.image)],[1,2,3]);
  const copied={read:async()=>[],readText:async()=>'已复制\r\n的文字'};
  assert.deepEqual(await captureExternalSelection('darwin',unchanged,copied),{text:'已复制\n的文字'});
  assert.deepEqual(await captureExternalSelection('darwin',async()=>({stdout:'"新的选区"'}),copied,{helper:'/QuanDeckSelectionToolbar'}),{text:'新的选区'});
});


test('Mac toolbar passes the original selection identity to the native helper', async () => {
  const anchor = '42:71:10:4';
  const result = await captureExternalSelection('darwin', async (helper,args) => {
    assert.equal(helper,'/QuanDeckSelectionToolbar');
    assert.deepEqual(args.slice(1),['--capture','6000',anchor]);
    return {stdout:JSON.stringify('选段')};
  }, undefined, {helper:'/QuanDeckSelectionToolbar',anchor});
  assert.deepEqual(result,{text:'选段'});
});

test('paste fallback reads only clipboard images, without collecting accompanying text',async()=>{
  const text={read:async()=>[{types:['text/plain']}],readText:()=>assert.fail('no text fallback on image paste')};
  assert.equal(await readCopiedImage(text,()=>assert.fail()),undefined);
  const jpeg={...text,read:async()=>[{types:['image/jpeg'],getType:async()=>new Blob([Uint8Array.of(1,2,3)])}]};
  const result=await readCopiedImage(jpeg,()=>({isEmpty:()=>false,getSize:()=>({width:10,height:10}),toPNG:()=>Buffer.from([4,5,6])}));
  assert.deepEqual([...new Uint8Array(result.image)],[4,5,6]);
});

test('a failed image read still allows collecting copied text', async () => {
  assert.deepEqual(await readCopiedContent({
    read:async () => { throw Error('unsupported image'); },
    readText:async () => '复制的文字',
  }, () => assert.fail('invalid image should not be decoded')),{text:'复制的文字'});
});
