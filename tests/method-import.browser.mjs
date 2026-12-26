import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { createMethodImporter } from '../desktop/app/method-import.mjs';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4684';
const out=process.env.QUANDECK_UI_OUTPUT || 'output/methods';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1350,height:888}});
const b=name=>page.getByRole('button',{name,exact:true});
const profile={tool:'codex',connectionId:'synthetic'};
const text='用日期查车票，列出车次。比较车次，输出行程表。每项票价不超过预算。';
const note={id:'walk',title:'京都灵感',body:'清晨去鸭川散步。',revision:1,attachments:[],expansions:[],history:[],createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z'};
const fullStep=(id,title,quote)=>({id,title,detail:title,quote,component:'资料检索',input:'',output:'',standard:'',url:''});
const analysis=createMethodImporter({
  readLibrary:()=>({notes:[note]}),readConfigured:()=>[profile],connections:()=>[profile],
  readWeb:async()=>{throw Error('网页没有可读取正文');},
  assist:async r=>{
    const m=JSON.parse(r.prompt.split('\n').at(-1));const complete=m.text===text;
    if(m.sections){
      const base={detail:'比较车次',quote:'比较车次',tool:'custom',query:'',origin:'',destination:'',output:'',standard:'',sectionIds:[]};
      const node=(id,kind,extra)=>({...base,id,title:id,kind,...extra});
      return {...r,sourceSessionId:'fixture',toolPolicy:'read-only-isolated',contextPolicy:'new-isolated-session',
        output:{need:'比较车次并输出行程表',nodes:[node('车次资料','dataset',{sectionIds:['s1']}),node('比较车次','method',{query:'比较车次票价',output:'筛选的车次'}),node('行程表','result',{output:'行程表',standard:'每项票价不超过预算'})],
          links:[{from:'车次资料',to:'比较车次',label:'车次',conditions:[]},{from:'比较车次',to:'行程表',label:'入选车次',conditions:[]}]}};
    }
    return {...r,sourceSessionId:'fixture',toolPolicy:'read-only-isolated',contextPolicy:'new-isolated-session',output:{
      classification:complete?'workflow':'reference',reason:complete?'有输入、步骤、产物和票价标准。':'只有散步地点和时间。',steps:complete?[
        {...fullStep('a','查车票','用日期查车票'),input:'日期',output:'车次'},
        {...fullStep('b','比较车次','比较车次'),component:'比较筛选',input:'车次',output:'行程表',standard:'每项票价不超过预算'},
      ]:[{...fullStep('r','清晨散步','清晨去鸭川散步'),component:'参考灵感'}],links:complete?[{from:'a',to:'b',label:'车次'}]:[],
    }};
  },
});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(7000);
const enter=async()=>{
  await b('展开导航').click();
  await page.getByRole('dialog',{name:'工作台导航'}).getByRole('button',{name:'帮你想'}).click();
  await page.getByRole('region',{name:'画布与方法模板'}).getByRole('button',{name:/^打开画布：/}).first().click();
  await b('灵感识别').waitFor();
};
const source=name=>page.getByRole('tab',{name,exact:true});
const key='quandeck.personal-knowledge.v1';
try {
  await page.goto(origin);
  await page.evaluate(({key,note})=>localStorage.setItem(key,JSON.stringify({schema:1,notes:[note],decisions:[],inspirationCanvas:{nodes:[],links:[]}})),{key,note});
  await enter();await b('灵感识别').click();await source('帮你记').click();await page.getByRole('checkbox',{name:'京都灵感'}).check();
  await source('文件').click();await page.getByLabel('选择识别文件').setInputFiles({name:'出行办法.md',mimeType:'text/markdown',buffer:Buffer.from(text)});
  await source('链接').click();await page.getByRole('textbox',{name:'公开网页'}).fill('https://example.org/unread');
  await page.exposeFunction('qaReadMethod',async spec=>{
    if(spec.kind==='file')spec.bytes=Uint8Array.from(spec.data).buffer;
    return analysis.analyze(spec);
  });
  await page.evaluate(()=>{window.quandeckDesktop={analyzeMethod:async input=>{
    const {bytes,...rest}=input;return window.qaReadMethod({...rest,...(bytes&&{data:Array.from(new Uint8Array(bytes))})});
  }};});
  await b('AI 识别').click();await page.getByRole('heading',{name:'画布预览'}).waitFor();
  await page.getByText('网页没有可读取正文').waitFor();
  assert.equal(await page.getByRole('checkbox',{checked:true}).count(),2);
  const firstChoice=page.locator('.qi-import-result label').first();
  const checkboxBox=await firstChoice.getByRole('checkbox').boundingBox();
  const nameBox=await firstChoice.locator('strong').boundingBox();
  assert.ok(checkboxBox.width<30 && Math.abs((checkboxBox.y+checkboxBox.height/2)-(nameBox.y+nameBox.height/2))<3,'preview selection beside the source name');
  await page.screenshot({path:path.join(out,'method-import-preview.png')});
  await page.evaluate(()=>{delete window.quandeckDesktop;});
  await b('加入画布').click();await b('画布结果「行程表」').waitFor();
  const snapshot=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  assert.equal(snapshot.inspirationCanvas.nodes.length,4);assert.equal(snapshot.inspirationCanvas.links.length,2);
  assert.equal(snapshot.inspirationCanvas.nodes.find(n=>n.resultCard).resultCard.expectation.includes('每项票价不超过预算'),true);
  assert.equal(snapshot.inspirationCanvas.nodes.filter(n=>n.idea.reference?.file).length,3);
  const ids=snapshot.inspirationCanvas.nodes.map(n=>n.idea.reference?.file?.id).filter(Boolean);assert.equal(ids[0],ids[1]);
  await page.reload();await enter();await b('画布灵感「清晨散步」').waitFor();
  assert.deepEqual(errors,[]);console.log('PASS 方法文件、碎片笔记与无法读取的网页逐项预览；可运行的资料→方法→结果与独立灵感均可重开，验收标准与原文件已保存。');
} finally{await browser.close();}
