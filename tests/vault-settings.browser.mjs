import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const output=process.env.QUANDECK_UI_OUTPUT||'output/project-memory';
await mkdir(output,{recursive:true});
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4174';
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:876},timezoneId:'Asia/Shanghai'});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(7600);
const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
const vault=page.locator('.qd-vault-settings');
const snap=async (name)=>page.screenshot({path:join(output,name+'.png')});
await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
try {
  await page.goto(url);
  await button('帮你记').waitFor();
  // Isolated bridge. Exercise the same controls without binding a user's real folder.
  await page.evaluate(()=>{
    let state={connected:false};
    window.testActions=[];
    window.quandeckDesktop={
      markdownVault:async(action,value)=>{
        window.testActions.push({action,value});
        if(action==='path')state={connected:true,folder:value.path,count:2,automatic:value.automatic};
        if(action==='preview')state={...state,matches:[{file:'指南.md',text:'价格核对要保留日期'}]};
        if(action==='automatic')state={...state,automatic:value};
        if(action==='disconnect')state={connected:false};
        return state;
      },
    };
  });
  await button('设置').first().click();
  const entry=button('本地知识库',page.locator('#qd-account-menu'));
  await entry.locator('img').evaluate(img=>img.decode());
  await entry.click();
  await vault.getByText('未连接',{exact:true}).waitFor();
  await vault.locator('img').first().evaluate(img=>img.decode());
  const storage='/example/本地资料/设计研究';
  const path=page.getByLabel('知识库路径');
  await path.fill(storage);
  await snap('vault-link');
  await path.press('Enter');
  await vault.getByText('已连接',{exact:true}).waitFor();
  assert.deepEqual((await page.evaluate(()=>window.testActions)).find(r=>r.action==='path').value,{path:storage,automatic:true});
  await page.getByLabel('试搜本地笔记').fill('价格');
  await button('查看摘录',vault).click();
  await vault.getByText('价格核对要保留日期').waitFor();
  for(const width of [1440,768,390,320]){
    await page.setViewportSize({width,height:850});
    assert.equal(await vault.evaluate(e=>e.scrollWidth>e.clientWidth+1),false,'vault overflow '+width);
    await snap('vault-'+width);
  }
  const auto=vault.getByRole('switch');
  await auto.click();
  assert(!await auto.isChecked());
  await button('断开连接',vault).click();
  await vault.getByText('未连接',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS vault settings menu, icon, folder, automatic, retrieval, disconnect and 4 widths');
}catch(error){await snap('vault-failure'); throw error;}finally{await browser.close();}
