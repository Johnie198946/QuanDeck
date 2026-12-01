import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtemp, mkdir, rm, stat, truncate, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRuntimeDriver} from '../scripts/runtime/driver.mjs';
import {createNoteTaskAnalyzer, intakeAttachments, readIntakeReport, previewIntakeImage, selectTaskIntakeSource} from './app/note-task-intake.mjs';

const report={background:'整理街区书店访谈。',acceptancePlan:'逐项比对录音和摘录。',deliverable:'带时间戳的访谈摘录。',criteria:['每句附录音位置'],
  steps:[{title:'摘录',action:'逐段摘录',output:'逐字稿'},{title:'复核',action:'核对逐字稿',output:'带出处的摘录'}],conclusion:'先摘出说过的话，再标出它来自哪一段录音。'};
const text='书店在公交站对面，附件有真实内容';
const bytes=Buffer.from(text);
function fixture() {
  const records=new Map(), requests=[], reads=[],sources=new Map();
  let receipt=(request)=>({requestId:request.requestId,projectId:request.projectId,tool:request.tool,
    connectionId:request.connectionId,sourceSessionId:'child-'+request.requestId,toolPolicy:'read-only-isolated',contextPolicy:'new-isolated-session',output:report});
  function add(project,task){
    sources.set(project+'/'+task,{snapshot:{project},inputs:[{original:'分析笔记选段'+project}],criteria:['原标准'+project],
      files:[{id:project+'-file',name:'访谈.txt',size:bytes.length,type:'text/plain'}]});
  }
  const start=createNoteTaskAnalyzer({
    load:(project,task)=>{const source=sources.get(project+'/'+task);return source&&{...source,record:records.get(project+'/'+task)};},
    write:(project,task,record)=>{records.set(project+'/'+task,record);return true;},
    context:({project})=>{reads.push(project);return {ledger:'台账'+project,blackboard:'黑板'+project};},
    connection:()=>({tool:'codex',connectionId:'connected'}),
    materials:(_project,files)=>intakeAttachments(files,{readBytes:()=>bytes}),
    assist:(request)=>{requests.push(request);return receipt(request);},
  });
  return {add,start,records,requests,reads,sources,change:fn=>{receipt=fn;},receipt:r=>({requestId:r.requestId,projectId:r.projectId,tool:r.tool,connectionId:r.connectionId,sourceSessionId:'new',toolPolicy:'read-only-isolated',contextPolicy:'new-isolated-session',output:report})};
}

test('each new task takes one isolated project memory snapshot and the original selected material', async()=>{
  const f=fixture();f.add('A','same');f.add('B','same');
  const initial=f.start('A','same');
  assert.equal(initial,f.start('A','same',true));
  await Promise.all([initial,f.start('B','same')]);
  await f.start('A','same',true);
  assert.deepEqual(f.reads,['A','B']);
  assert.equal(f.requests.length,2);
  assert.notEqual(f.requests[0].requestId,f.requests[1].requestId);
  for(const request of f.requests){
    const id=request.projectId, other=id==='A'?'B':'A';
    for(const term of ['台账'+id,'黑板'+id,'分析笔记选段'+id,'原标准'+id,text])assert.ok(request.prompt.includes(term));
    assert.ok(!request.prompt.includes('台账'+other));
    const result=f.records.get(id+'/same');
    assert.equal(result.status,'ready');assert.deepEqual(result.report,report);assert.deepEqual(result.existingCriteria,['原标准'+id]);
  }
});

test('invalid receipt, stale inputs, interrupted requests and retry do not publish unverified results', async()=>{
  const f=fixture();f.add('A','task');f.change(r=>({...f.receipt(r),projectId:'wrong'}));
  await f.start('A','task');assert.match(f.records.get('A/task').error,/回执/);
  await f.start('A','task');assert.equal(f.requests.length,1);
  f.change(r=>{f.sources.get('A/task').inputs=[{original:'修改后'}];return f.receipt(r);});
  await f.start('A','task',true);assert.match(f.records.get('A/task').error,/资料有变更/);
  f.change(r=>({...f.receipt(r),output:{...report,criteria:[]}}));await f.start('A','task',true);
  assert.equal(f.records.get('A/task').status,'failed');
  f.records.set('A/task',{status:'working',attempt:'interrupted'});await f.start('A','task');
  assert.match(f.records.get('A/task').error,/中断/);assert.equal(f.requests.length,3);
  f.change(r=>f.receipt(r));await f.start('A','task',true);assert.equal(f.records.get('A/task').status,'ready');
  assert.throws(()=>readIntakeReport({...report,background:' '.repeat(5)}));
});

test('accepts detailed analysis that exceeded the old hidden limits and identifies the offending field', async()=>{
  const f=fixture();
  f.add('A','long');
  const detailed={...report,background:'业务案例和来源。'.repeat(70),deliverable:'交付一份带来源的对照稿。'.repeat(135),
    criteria:['每句附录音位置','分情况验收'],steps:Array.from({length:7},(_,index)=>({...report.steps[0],title:'第 '+(index+1)+' 步'}))};
  f.change(request=>({...f.receipt(request),output:detailed}));
  await f.start('A','long');
  assert.equal(f.records.get('A/long').status,'ready');
  assert.deepEqual(f.records.get('A/long').report,detailed);
  assert.match(f.requests[0].prompt,/background 1600 字/);
  assert.throws(()=>readIntakeReport({...report,criteria:[null]}),/第 1 条验收标准/);
  assert.throws(()=>readIntakeReport({...report,deliverable:'字'.repeat(8001)}),/输出物超过 8000 字/);
});

test('large XLSX uses actual bounded cell text and does not read the whole file into memory',{skip:process.platform!=='darwin'},async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),'intake-sheet-'));
  try{
    await mkdir(path.join(directory,'xl/worksheets'),{recursive:true});
    await writeFile(path.join(directory,'xl/sharedStrings.xml'),'<sst><si><t>旧保留线车站</t></si></sst>');
    await writeFile(path.join(directory,'xl/worksheets/sheet1.xml'),'<worksheet><c r="A1" t="s"><v>0</v></c><c r="B3"><v>59</v></c></worksheet>');
    const filler=path.join(directory,'padding.bin');await writeFile(filler,'');await truncate(filler,26*1024*1024);
    const filename=path.join(directory,'行程.xlsx');
    execFileSync('/usr/bin/zip',['-q','-0',filename,'xl/sharedStrings.xml','xl/worksheets/sheet1.xml','padding.bin'],{cwd:directory});
    const file={id:'selected',name:'行程.xlsx',size:(await stat(filename)).size};
    const [actual]=await intakeAttachments([file],{readBytes:()=>assert.fail('Unexpected full read'),filePath:id=>{assert.equal(id,'selected');return filename;}});
    assert.equal(actual.status,'partial');assert.match(actual.content,/A1 旧保留线车站/);assert.match(actual.content,/B3 59/);
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('native runtime delivers verified isolated structured analysis without an execution run',async()=>{
  const binary=fileURLToPath(new URL('../scripts/runtime/fixtures/system-peer.mjs',import.meta.url));
  const profile={tool:'codex',connectionId:'connected',binary,nodePath:process.execPath,projectPath:'/unused'};
  const driver=createRuntimeDriver({getConnection:()=>profile});
  try {
    const f=fixture();f.add('native','only');
    f.sources.get('native/only').inputs=[{original:'TEST_INTAKE_TRANSPORT'}];
    f.change(request=>driver.assist(request));
    await f.start('native','only');
    const record=f.records.get('native/only');
    assert.equal(record.status,'ready',record.error);
    assert.equal(record.report.background,'TEST_INTAKE_TRANSPORT');
    assert.equal(record.report.conclusion,text);
    assert.equal(driver.listRuns().length,0);
  }finally{await driver.close();}
});

test('multiline selections, chosen methods, instructions, extra file and image-only inputs reach the source adapter',async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),'intake-pixels-'));
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jJ9sAAAAASUVORK5CYII=','base64');
  const file={id:'picture',name:'截图.png',size:png.length,type:'image/png'};
  const extra={id:'extra',name:'补充要求.txt',size:bytes.length,type:'text/plain'};
  const screenshot='![截图](attachment:pic)';
  const task={id:'task',inputs:[
    {text:'第一段\n\n第二段',noteSource:{noteId:'here'},noteLogic:[{detail:'簇内汇总'}],noteCustomTags:['保留出处'],attachments:[extra]},
    {text:screenshot,noteSource:{noteId:'another'},attachments:[file,extra]},
    {text:'不相关的执行输入',attachments:[{id:'other'}]}]};
  const source=selectTaskIntakeSource({collaboration:{tasks:{task:{specRevision:1}},specs:[{key:'task',revision:1,criteria:['已有准则']}]}},task);
  const binding={connectionId:'connected',tool:'codex',binary:fileURLToPath(new URL('../scripts/runtime/fixtures/system-peer.mjs',import.meta.url)),nodePath:process.execPath,projectPath:'/unused'};
  const driver=createRuntimeDriver({getConnection:()=>binding});
  try{
    const name=path.join(directory,'original');await writeFile(name,png);
    let saved;
    const start=createNoteTaskAnalyzer({load:()=>({...source,record:saved}),write:(_p,_t,r)=>{saved=r;return true;},
      connection:()=>binding,context:()=>({ledger:{},blackboard:{}}),
      materials:(_p,files)=>intakeAttachments(files,{readBytes:id=>{assert.equal(id,'extra');return bytes;},
        visualPreview:f=>previewIntakeImage(f,name,()=>assert.fail('original PNG should be delivered as pixels'))}),
      assist:request=>{
        assert.deepEqual(request.images,['data:image/png;base64,'+png.toString('base64')]);
        const materials=JSON.parse(request.prompt.split('\n').at(-1));
        assert.deepEqual(materials.选段与附加指令.map(input=>input.original),['第一段\n\n第二段',screenshot]);
        assert.deepEqual(materials.选段与附加指令[0].instructions,['保留出处']);
        assert.deepEqual(materials.选段与附加指令[0].selectedMethods,[{detail:'簇内汇总'}]);
        assert.deepEqual(materials.附件.map(f=>f.id),['extra','picture']);
        assert.ok(!JSON.stringify(materials).includes('base64'));
        assert.equal(materials.附件[0].content,text);
        return driver.assist({...request,prompt:'TEST_PIXELS_RECEIPT\n'+request.prompt});
      }});
    await start('p','task');assert.equal(saved.status,'ready',saved.error);assert.equal(saved.report.conclusion,'图片已传输');
  }finally{await driver.close();await rm(directory,{recursive:true,force:true});}
});
