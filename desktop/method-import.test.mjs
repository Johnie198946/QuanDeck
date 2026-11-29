import test from 'node:test';
import assert from 'node:assert/strict';
import { createMethodImporter,verifyMethod } from './app/method-import.mjs';
const text='用日期和预算搜索车票，列出车次。比较车次，输出行程表。每项票价不超过预算。';
const step=(id,quote)=>({id,title:quote,detail:quote,quote,component:'资料检索',input:'',output:'',standard:'',url:''});
const derivation=()=>({classification:'workflow',reason:'用明确的输入和标准选出车次。',steps:[
  {...step('one','用日期和预算搜索车票'),input:'日期和预算',output:'车次'},
  {...step('two','比较车次'),component:'比较筛选',input:'车次',output:'行程表',standard:'每项票价不超过预算'},
],links:[{from:'one',to:'two',label:'车次'}]});
const source={title:'做法',kind:'note',text};
function fixture({web,adjust}={}) {
  const profile={connectionId:'fixture',tool:'codex'},note={id:'a',revision:1,title:'方法',body:text,attachments:[]};
  const calls=[];
  return {note,calls,service:createMethodImporter({readLibrary:()=>({notes:[note]}),readConfigured:()=>[profile],connections:()=>[profile],
    readAttachment:()=>Buffer.from(text),readWeb:web,assist:async req=>{
      calls.push(req);const response={...req,sourceSessionId:'isolated-session',contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',output:derivation()};
      return adjust?adjust(response,note):response;
    }})};
}
test('recognized workflow has real source offsets, component mapping, dependencies and acceptance standard',async()=>{
  const {service,calls}=fixture(); const result=await service.analyze({kind:'note',id:'a'});
  assert.equal(result.classification,'workflow');assert.equal(result.links[0].label,'车次');
  assert.equal(text.slice(result.steps[1].start,result.steps[1].start+result.steps[1].quote.length),'比较车次');
  assert.equal(result.steps[1].standard,'每项票价不超过预算');assert.equal(result.steps[1].component,'比较筛选');assert.equal(result.source.noteId,'a');
  assert.equal(calls.length,1);
});
test('missing input, output, evidence-backed standard or connected acyclic dependencies yield reference cards',()=>{
  for (const alter of [
    o=>o.steps[0].input='', o=>o.steps[1].output='未提到的产物',o=>o.steps[1].standard='编造出来的标准',
    o=>o.links=[],o=>o.links.push({from:'two',to:'one',label:'回去'}),
    o=>o.steps.push({...step('three','行程表'),component:'整理输出'}),
  ]) {
    const o=derivation();alter(o);const v=verifyMethod(o,source);
    assert.equal(v.classification,'reference');assert.equal(v.links.length,0);assert.ok(v.steps.every(s=>s.component==='参考灵感'));
  }
});
test('a fragment stays a reference even if it mentions a famous destination; no automated itinerary',()=>{
  const data={classification:'reference',reason:'只有景点想法。',steps:[{...step('a','清晨去鸭川'),component:'参考灵感'}],links:[]};
  const result=verifyMethod(data,{kind:'file',title:'京都.md',text:'清晨去鸭川。'});
  assert.equal(result.classification,'reference');assert.deepEqual(result.links,[]);
});
test('quoted text and endpoints verified, arbitrary model URLs removed',()=>{
  let o=derivation();o.steps[0].quote='买一张车票';assert.throws(()=>verifyMethod(o,source),/引文/);
  o=derivation();o.links[0].to='elsewhere';assert.throws(()=>verifyMethod(o,source),/终点/);
  o=derivation();o.steps[0].url='https://example.com/unseen';assert.equal(verifyMethod(o,source).steps[0].url,'');
});
test('uploaded file and selected note attachment decoded from bytes, website read before Agent gets it', async()=>{
  const {service,note,calls}=fixture({web:async url=>({text,url,title:'公开攻略'})});
  const bytes=new TextEncoder().encode(text);
  assert.equal((await service.analyze({kind:'file',name:'方法.md',bytes:bytes.buffer})).source.title,'方法.md');
  note.attachments=[{id:'f',name:'方法.txt',size:bytes.byteLength}];
  assert.equal((await service.analyze({kind:'note',id:'a',fileId:'f'})).source.kind,'noteFile');
  const result=await service.analyze({kind:'url',url:'https://example.com/synthetic'});
  assert.equal(result.source.url,'https://example.com/synthetic');assert.ok(calls.every(r=>r.prompt.includes(text)));
});
test('unsupported file, inaccessible URL, bad receipt or stale note cannot create workflow',async()=>{
  const {service,calls}=fixture({web:async()=>{throw Error('网页需要登录');}});
  await assert.rejects(service.analyze({kind:'file',name:'test.bin',bytes:new ArrayBuffer(3)}),/正文/);
  await assert.rejects(service.analyze({kind:'url',url:'https://example.com'}),/登录/);
  assert.equal(calls.length,0);
  await assert.rejects(fixture({adjust:reply=>({...reply,requestId:'wrong'})}).service.analyze({kind:'note',id:'a'}),/来源/);
  await assert.rejects(fixture({adjust:(reply,note)=>{note.revision++;return reply;}}).service.analyze({kind:'note',id:'a'}),/变化/);
});
test('template summary travels via a verified selected Agent and retains directed steps',async()=>{
  const {service,calls}=fixture({adjust:reply=>({...reply,output:{summary:'依据预算筛选列车，输出行程表。'}})});
  const d=derivation();assert.equal(await service.summarize({title:'出行',steps:d.steps,links:d.links}),'依据预算筛选列车，输出行程表。');
  assert.ok(calls[0].prompt.includes('"from":"one","to":"two"'));
});

test('method page keeps its visible booking tool URL and ignores menu links',async()=>{
  const {readPublicKnowledgeSource}=await import('./app/knowledge-source.mjs');
  const text='从车站旁出发，先查询火车时刻，再对照每一步的检查标准筛选路线，最后在给出的网站购买车票，并核对车次和出发日期。';
  const opts={includeLinks:true,addressesFor:async()=>[{address:'93.184.216.34',family:4}],readPage:async()=>({
    type:'text/html',text:'<nav><a href="/not-a-step">首页</a></nav><main><p>'+text+'</p><a href="/tickets">预订车票</a></main>'
  })};
  const page=await readPublicKnowledgeSource('https://example.org/guide',opts);
  assert.match(page.text,/预订车票 \(https:\/\/example.org\/tickets\)/);
  assert.doesNotMatch(page.text,/not-a-step/);
});

function recognitionPlan(){
  const base={quote:'预算',detail:'按照资料的预算筛选车票',tool:'custom',origin:'',destination:'',query:'',output:'',standard:'',sectionIds:[]};
  const create=(id,kind,extra)=>({...base,id,kind,title:id,...extra});
  return {need:'按照预算核实车票',nodes:[
    create('资料','dataset',{sectionIds:['s1']}),
    create('检查','method',{query:'读取车次与票价',output:'候选车票'}),
    create('候选','result',{output:'候选清单',standard:'含有票价'}),
    create('核实','method',{query:'比较候选清单与预算',output:'行程表'}),
    create('最终','result',{output:'行程表',standard:'逐项核实票价'})],
    links:[['资料','检查'],['检查','候选'],['候选','核实'],['核实','最终']].map(([from,to])=>({from,to,label:'传递车票',conditions:[]}))};
}
test('recognition relays the source and actual canvas interface, accepts a result-to-method path and material-backed typed filters',async()=>{
  const table='预算：只保留票价不超过 2000 元的车次。';
  const plan=recognitionPlan();
  plan.links[2].conditions=[{field:'票价',operator:'lte',value:'2000',quote:'票价不超过 2000 元'}];
  const {service,calls}=fixture({adjust:r=>({...r,output:plan})});
  const preview=await service.analyze({kind:'file',name:'方法.txt',bytes:new TextEncoder().encode(table).buffer,intent:'canvas'});
  assert.match(calls[0].prompt,/结果卡由方法产出，可继续连下一方法/);
  assert.ok(calls[0].prompt.includes(table));
  assert.ok(calls[0].outputSchema.properties.links.items.properties.conditions);
  assert.deepEqual(preview.links[2].conditions,[{field:'票价',operator:'lte',value:2000}]);
  assert.equal(preview.steps[3].query,'比较候选清单与预算');
  assert.equal(preview.sections[0].text,table);
});
test('invalid edges, cycles, missing material and unsupported filter evidence are rejected before import',async()=>{
  const {validateRecognition}=await import('./app/canvas-recognition.mjs');
  const sections=[{id:'s1',text:'预算'}];
  for(const edit of [
    o=>o.nodes[0].sectionIds=[],o=>o.nodes[1].quote='无据',
    o=>o.links[0].to='缺失',o=>o.links.push({from:'最终',to:'核实',label:'循环'}),
    o=>o.links[1].conditions=[{field:'温泉',operator:'isTrue',value:'',quote:'编造'}]
  ]){
    const plan=recognitionPlan();edit(plan);
    assert.throws(()=>validateRecognition(plan,sections));
  }
});
test('Word recognition includes all paragraphs, table values and hyperlinks, and reports omitted media',async()=>{
  const {zipSync,strToU8}=await import('./app/node_modules/fflate/esm/index.mjs');
  const {readRecognitionDocument}=await import('./app/office-preview.mjs');
  const paragraphs=Array.from({length:550},(_,i)=>'<w:p><w:r><w:t>段落'+i+'</w:t></w:r></w:p>').join('');
  const bytes=zipSync({'word/document.xml':strToU8('<w:document><w:body>'+paragraphs+'<w:tbl><w:tr><w:tc><w:p><w:hyperlink r:id="h"><w:r><w:t>查票</w:t></w:r></w:hyperlink></w:p></w:tc></w:tr></w:tbl></w:body></w:document>'),
    'word/_rels/document.xml.rels':strToU8('<Relationships><Relationship Id="h" Target="https://example.com/rail"/></Relationships>'),'word/media/image1.png':new Uint8Array(4)});
  const result=readRecognitionDocument(bytes);
  assert.match(result.text,/段落549/);
  assert.match(result.text,/查票 \(https:\/\/example.com\/rail\)/);
  assert.match(result.coverage,/1 个嵌入媒体/);
});
test('PDF recognition preserves pages and reports missing text pages',async()=>{
 const plan=recognitionPlan();plan.nodes[0].sectionIds=['s1','s3'];
 const {service}=fixture({adjust:r=>({...r,output:plan})});
 const result=await service.analyze({kind:'pdf-text',intent:'canvas',name:'rail.pdf',pages:['预算','','行程']});
 assert.equal(result.sections[1].name,'第 3 页');assert.match(result.source.coverage,/2\/3/);
});
