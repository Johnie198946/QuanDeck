import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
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
  const fixture=Uint8Array.from([1,2,3]);
  const decodeImage=bytes=>{
    assert.deepEqual([...bytes],[1,2,3]);
    return {isEmpty:()=>false,getSize:()=>({width:2,height:2})};
  };
  const bitmap={read:async()=>[{types:['image/png'],getType:async mime=>{
    assert.equal(mime,'image/png');
    return new Blob([fixture],{type:mime});
  }}],readText:async()=>''};
  const capture=await readCopiedContent(bitmap,decodeImage);
  assert.deepEqual([...new Uint8Array(capture.image)],[1,2,3]);
  assert.deepEqual(await readCopiedContent({...bitmap,readText:async()=>'区域\t价格\n北门\t12'},decodeImage),
    {text:'区域\t价格\n北门\t12'});
  const photo=await readCopiedContent({...bitmap,readText:async()=>'https://example.org/photo'},decodeImage);
  assert.deepEqual([...new Uint8Array(photo.image)],[1,2,3]);
  const copied={read:async()=>[],readText:async()=>'已复制\r\n的文字'};
  assert.deepEqual(await readCopiedContent(copied),{text:'已复制\n的文字'});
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

test('a missed selection, changed source or helper failure cannot import the previous clipboard',async()=>{
  for(const platform of ['darwin','win32']){
    let reads=0;
    const clipboard={read:async()=>{reads++;return []},readText:async()=>{reads++;return '上一条内容'}};
    const methods=[async()=>({stdout:''}),async()=>({stdout:'""'}),async()=>({stdout:'invalid'}),
      async()=>({stdout:'"  "'}),async()=>{throw Error('copy timed out')}];
    for(const run of methods)for(const anchor of [undefined,platform==='darwin'?'42:1:5:8':'42|3:-1:2/7']){
      const captured=await captureExternalSelection(platform,run,clipboard,{helper:'fixture',anchor,decodeImage:()=>{}});
      assert.match(captured.error,/收藏剪贴板/);
    }
    assert.equal(reads,0);
  }
});

test('spreadsheet leading and trailing cells survive selection and explicit clipboard collection',async()=>{
  const text='\t预算\t\r\n首行\t200\t\r\n',expected={text:'\t预算\t\n首行\t200\t'};
  assert.deepEqual(await readCopiedContent({readText:async()=>text}),expected);
  const run=async()=>({stdout:JSON.stringify(text)});
  for(const platform of ['darwin','win32'])assert.deepEqual(await captureExternalSelection(platform,run,undefined,{helper:'fixture'}),expected);
  assert.match((await readCopiedContent({readText:async()=>'x'.repeat(6000)+' '})).error,/6000/);
});

test('Windows rechecks the selected provider and window before sending Copy',async()=>{
  let command;
  const capture=await captureExternalSelection('win32',async(file,args)=>{
    command=args.at(-1);
    return {stdout:'"来自原窗口"'};
  },undefined,{anchor:'711|7:-21:98/2'});
  assert.equal(capture.text,'来自原窗口');
  assert.ok(command.includes("[long]'711'")&&command.includes("'7:-21:98'"));
  assert.ok(command.indexOf('GetRuntimeId')<command.indexOf('SendWait'));
  for(const [anchor,match] of [['711|7:-21:98/2@1:-22:30:45:64','GetBoundingRectangles'],
    ['711|7:-21:98/3/12:1/12:3','GetSelection']]){
    const recorded=await captureExternalSelection('win32',async(_file,args)=>{
      const script=args.at(-1);
      assert.ok(script.includes(match)&&script.indexOf(match)<script.indexOf('SendWait'));
      return {stdout:'"来自原窗口"'};
    },undefined,{anchor});
    assert.equal(recorded.text,'来自原窗口');
  }
  for(const anchor of ['missing-window','11|1/unknown','11|7:-21:98/2@bad-bounds','11|1/3/1:1/2:2-extra']){
    const invalid=await captureExternalSelection('win32',async()=>({stdout:'"不应复制"'}),undefined,{anchor});
    assert.ok(invalid.error);
  }
});

test('Windows PowerShell parses all native capture modes without accessing a live window', {skip:process.platform!=='win32'}, async()=>{
  const scripts=[await readFile(new URL('./app/selection-toolbar.ps1',import.meta.url),'utf8')];
  const clipboard={read:async()=>[{types:['image/png'],getType:async()=>new Blob(['test'])}]};
  const decodeImage=()=>({isEmpty:()=>false,getSize:()=>({width:1,height:1})});
  for(const anchor of [undefined,'52|1:2/2@1:1:2:3:4','52|1:2/2/1:1/1:2']){
    const result=await captureExternalSelection('win32',async(_name,args)=>{
      scripts.push(args.at(-1));
      return {stdout:'{"copy":1,"source":52}'};
    },clipboard,{anchor,decodeImage});
    assert.ok(result.image);
  }
  const parser=[
    "$ErrorActionPreference='Stop'",
    'foreach ($script in (ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd()))) {',
    '  $errors=$null',
    '  [void][System.Management.Automation.Language.Parser]::ParseInput($script,[ref]$null,[ref]$errors)',
    '  if ($errors.Count) { throw ($errors.Message -join [Environment]::NewLine) }',
    '}',
  ].join('\n');
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',parser],
    {input:JSON.stringify(scripts),windowsHide:true,timeout:30000});
});

test('bitmap copies must retain the same source and clipboard revision through decode',async()=>{
  const bytes=new Uint8Array([1,2,3]);
  const clipboard={read:async()=>[{types:['image/png'],getType:async()=>new Blob([bytes])}],readText:async()=>assert.fail()};
  const decodeImage=()=>({isEmpty:()=>false,getSize:()=>({width:10,height:10})});
  for(const platform of ['darwin','win32']){
    for(const [copy,source,ok] of [[18,42,true],[19,42,false],[18,43,false]]){
      let calls=0;
      const run=async()=>({stdout:JSON.stringify(++calls===1?{copy:18,source:42}:{copy,source})});
      const captured=await captureExternalSelection(platform,run,clipboard,{helper:'fixture',decodeImage});
      assert.equal(calls,2);
      if(ok)assert.deepEqual(new Uint8Array(captured.image),bytes);
      else assert.ok(captured.error);
    }
  }
});

test('preload preserves rapid captures across boot, bounds its backlog and never replays a decision',async()=>{
  let host;
  const handlers=new Map();
  const electron={ipcRenderer:{on:(name,cb)=>handlers.set(name,cb)},contextBridge:{exposeInMainWorld:(_,value)=>{host=value}}};
  runInNewContext(await readFile(new URL('./app/preload.cjs',import.meta.url),'utf8'),{require:()=>electron,process:{platform:'win32'},queueMicrotask});
  const emit=text=>handlers.get('external-collect')({},{text});
  emit('一');emit('二');
  const calls=[];
  const unsubscribe=host.onExternalCollect(c=>calls.push(c.text));
  emit('三');
  await Promise.resolve();
  assert.deepEqual(calls,['一','二','三']);
  unsubscribe();
  for(let i=0;i<12;i++)emit(String(i));
  const next=[];
  host.onExternalCollect(c=>next.push(c.text??c.error));
  await Promise.resolve();
  assert.equal(next.length,9);
  assert.deepEqual(next.slice(0,8),Array.from({length:8},(_,i)=>String(i)));
  assert.match(next[8],/重新收藏/);
});
