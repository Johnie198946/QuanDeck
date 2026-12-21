import assert from 'node:assert/strict';
import {examples,exerciseAssociations} from './fixtures/linked-conversations.mjs';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({locale:'zh-CN',viewport:{width:1390,height:870}});
const key='quandeck.personal-knowledge.v1';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(8500);
await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
try{
  const notes=examples();
  await page.goto(url);await page.locator('.qds-start.compact').waitFor();
  await page.evaluate(({key,notes})=>{
    if(window.quandeckDesktop||localStorage.getItem(key))throw Error('Isolated profile required');
    localStorage.setItem(key,JSON.stringify({schema:1,notes,decisions:[]}));
  },{key,notes});
  await page.reload();
  await exerciseAssociations(page,notes,()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes,key),id=>page.evaluate(async({id,key})=>{
    const library=JSON.parse(localStorage.getItem(key));
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {savedProjectDiscussion}=await import('/src/data/projectBriefAgentInput.ts');
    return savedProjectDiscussion(await api.getProjectSnapshot(id),library.notes).ledger.notebook.conversations;
  },{id,key}));
  assert.deepEqual(errors,[]);
}catch(e){
  console.error((await page.locator('body').innerText()).slice(0,440));
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/conversation-error.png'});
  throw e;
}finally{await browser.close()}
