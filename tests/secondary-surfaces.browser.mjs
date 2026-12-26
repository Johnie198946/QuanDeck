import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4321';
const browser=await chromium.launch({headless:true,channel:'chrome'});
const page=await browser.newPage({viewport:{width:360,height:720},reducedMotion:'reduce'});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const button=name=>page.getByRole('button',{name,exact:true});
const dialog=name=>page.getByRole('dialog',{name,exact:true});
const focus=async locator=>{
  await locator.waitFor();
  await page.waitForFunction(node=>document.activeElement===node,await locator.elementHandle(),{timeout:4000});
};
try {
  await page.goto(base+'/tests/secondary-surfaces.preview.html');
  const outer=dialog('编辑记录'),input=page.getByRole('textbox',{name:'草稿'});
  await button('编辑记录').click();
  await focus(input);
  await input.fill('保留这段文字');
  const composing=await input.evaluate(node=>!node.dispatchEvent(new KeyboardEvent('keydown',
    {key:'Escape',bubbles:true,cancelable:true,isComposing:true})));
  assert.ok(composing && await outer.isVisible(),'Escape during IME composition cannot close the panel');
  await button('选项').click();
  await focus(button('正文'));
  await page.keyboard.press('Escape');
  await dialog('排版').waitFor({state:'hidden'});
  await focus(button('选项'));
  await button('移除附件').click();
  const inner=dialog('移除附件？');
  await focus(button('取消'));
  for (const width of [360,1280,320,360]) {
    await page.setViewportSize({width,height:720});
    await page.waitForFunction(({node,width})=>innerWidth===width && node.offsetWidth<=Math.min(424,width-32),
      {node:await inner.elementHandle(),width},{timeout:3000});
    assert.ok(await inner.evaluate(node=>{
      const parts=Array.from(node.children).map(child=>child.getBoundingClientRect()).filter(box=>box.height);
      return node.scrollWidth<=node.clientWidth+1 && node.offsetWidth<=Math.min(424,innerWidth-32) &&
        parts.every((box,i)=>!i || box.top>=parts[i-1].bottom-1);
    }), 'long filename, message and actions stack without clipping at '+width);
  }
  const pending=page.getByRole('checkbox',{name:'正在保存'});
  await pending.check();
  await page.keyboard.press('Escape');
  await page.mouse.click(2,2);
  assert.ok(await inner.isVisible() && await button('移除').isDisabled());
  await pending.uncheck();
  await page.keyboard.press('Escape');
  await inner.waitFor({state:'detached'});
  await focus(button('移除附件'));
  assert.equal(await input.inputValue(),'保留这段文字');
  const box=await input.boundingBox();
  await page.mouse.move(box.x+4,box.y+5);
  await page.mouse.down();
  await page.mouse.move(1,1,{steps:5});
  await page.mouse.up();
  assert.ok(await outer.isVisible(),'dragging outside is not a backdrop click');
  await page.mouse.click(2,2);
  await outer.waitFor({state:'hidden'});
  await focus(button('编辑记录'));
  await button('编辑记录').click();
  assert.equal(await input.inputValue(),'保留这段文字');
  await button('关闭记录').click();
  await focus(button('编辑记录'));
  await button('展开文档').click();
  await dialog('阅读').waitFor();
  await page.keyboard.press('Escape');
  await focus(button('展开文档'));
  assert.equal(await page.getByRole('alert').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS 嵌套 Esc、输入法、保存锁、拖出、遮罩、草稿、焦点恢复及窄窗口。');
} finally { await browser.close(); }
