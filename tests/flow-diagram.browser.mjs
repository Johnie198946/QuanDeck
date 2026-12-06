import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4356';
const output = process.env.QUANDECK_UI_OUTPUT || '/private/tmp/quandeck-flow-diagram-ui';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'});
const page=await browser.newPage(), errors=[],requests=[];
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',route=>{if(new URL(route.request().url()).origin===new URL(url).origin)return route.continue();requests.push(route.request().url());return route.abort();});
try {
 await page.goto(url+'/tests/flow-diagram.preview.html');
 await page.getByRole('heading',{name:'执行方法与台帐流程'}).waitFor();
 const branch = page.getByRole('group',{name:'执行方法',exact:true});
 const short = page.getByRole('group',{name:'核对与交付'});
 const long = page.getByRole('group',{name:'十二个步骤'});
 assert.equal(await branch.locator('.qd-flow-map path.is-return').count(),1);
 // Both the compact graph and its SVG must inherit the host's palette.
 await branch.evaluate(el => {
   el.style.setProperty('--qr-ink', 'rgb(17, 18, 19)');
   el.style.setProperty('--qr-surface', 'rgb(250, 251, 252)');
 });
 assert.deepEqual(await branch.evaluate(el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor, getComputedStyle(el.querySelector('.qd-flow-map rect')).fill]), ['rgb(17, 18, 19)', 'rgb(250, 251, 252)', 'rgb(17, 18, 19)']);
 await branch.evaluate(el => { el.style.removeProperty('--qr-ink'); el.style.removeProperty('--qr-surface'); });
 assert.equal(await short.getByRole('listitem').count(),3);
 assert.equal(await page.locator('.qd-flow-scroll').count(),0, 'no large canvas mounted inside documents');
 assert.equal(await page.locator('script').evaluateAll(nodes=>nodes.some(n=>n.textContent.includes('window.flowUnsafe=1'))),false,'model text never becomes a script element');
 assert.equal(await page.evaluate(()=>window.flowUnsafe),undefined);
 assert.match(await page.getByText(/流程图未生成/).textContent(),/不接受/);
 for(const width of [320,768,1024,1440]) {
  await page.setViewportSize({width,height:1000});
  for(const figure of [branch,short,long]) {
    const box=await figure.boundingBox();
    assert.ok(box && box.width<=Math.min(width,640) && box.height<=175, `bounded reading preview at ${width}px: ${JSON.stringify(box)}`);
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`no page overflow ${width}`);
  await page.screenshot({path:`${output}/flow-${width}.png`,fullPage:true});
 }
 await long.getByRole('button',{name:'查看中间 9 个步骤'}).click();
 assert.equal(await page.getByRole('dialog').locator('.qd-flow-node').count(),12);
 await page.keyboard.press('Escape');
 const launch=branch.getByRole('button',{name:'放大流程图'});
 await launch.click();await page.getByRole('dialog').waitFor();
 const dialog=page.getByRole('dialog');
 assert.equal(await dialog.locator('.qd-flow-edge.is-return').count(),1);
 await dialog.locator('.qd-flow-text summary').click();
 assert.match(await dialog.locator('.qd-flow-text').textContent(),/不完整 → 未提交/);
 await dialog.locator('.qd-flow-text summary').click();
 await page.screenshot({path:`${output}/flow-expanded.png`});
 await page.setViewportSize({width:320,height:720});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const viewport=dialog.locator('.qd-flow-scroll');
 assert.ok(await viewport.evaluate(el=>el.scrollWidth>el.clientWidth),'all nodes reachable by panning');
 await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'detached'});
 assert.equal(await launch.evaluate(el=>document.activeElement===el),true,'focus restored');
 const node=branch.getByRole('button',{name:/是否完整覆盖/}).first();
 await node.focus();await page.keyboard.press('Enter');
 await page.getByText('已选择：b',{exact:true}).waitFor();

 assert.deepEqual(errors,[]);assert.deepEqual(requests,[],'no remote rendering requests');
 await writeFile(`${output}/checks.json`,JSON.stringify({ok:true,widths:[320,768,1024,1440],keyboard:true,focusRestore:true,returnEdge:true,textFallback:true,noExternalRequests:true,noScriptExecution:true},null,2));
 console.log('flow diagram responsive and accessibility checks passed');
}finally{await browser.close();}
