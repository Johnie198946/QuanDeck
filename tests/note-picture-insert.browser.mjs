import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
await withIsolatedPage({viewport:{width:1280,height:850}},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const notes=()=>page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  const images=editor.locator('img[data-note-image]');
  const title='海岸的记录';
  async function insert(count){
    await editor.focus();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowDown':'Control+End');
    await page.getByRole('toolbar',{name:'笔记格式'}).getByRole('button',{name:'插入',exact:true}).click();
    const chooser=page.waitForEvent('filechooser');
    await page.getByRole('dialog',{name:'插入内容'}).getByRole('button',{name:'图片',exact:true}).click();
    await (await chooser).setFiles('public/favicon.png');
    await images.nth(count-1).waitFor();
    await page.waitForFunction(({count,title})=>{
      const library=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')||'{}');
      return library.notes?.find(n=>n.title===title)?.attachments.length===count;
    },{count,title});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  }
  async function reopen(){
    await page.reload();
    await notes();
    await click(title);
    await editor.locator('img[data-note-image][src]').first().waitFor();
  }
  await page.goto(origin);
  await notes();
  await click('新建空白笔记');
  await editor.fill('第一站 海岸');
  await page.getByRole('textbox',{name:'笔记标题'}).fill(title);
  await insert(1);
  await reopen();
  const first=images.first();
  await first.evaluate(async image=>{
    await image.decode();
    window.originalImage=image;
    window.originalChanges=0;
    new MutationObserver(events=>window.originalChanges+=events.length).observe(image,{attributeFilter:['src']});
  });
  await insert(2);
  assert.ok(await first.evaluate(image=>image===window.originalImage&&image.naturalWidth>0&&!window.originalChanges),
    'saving another attachment must not unload or replace the decoded first image');
  await page.setViewportSize({width:360,height:812});
  await insert(3);
  await page.setViewportSize({width:1280,height:850});
  await reopen();
  assert.equal(await images.count(),3);
  for(const image of await images.all()){
    await image.scrollIntoViewIfNeeded();
    await image.and(editor.locator('img[src]')).waitFor();
    assert.ok(await image.evaluate(async img=>{await img.decode();return img.naturalWidth>0}));
  }
  assert.deepEqual(errors,[]);
  console.log('PASS inline images retain their sources on save and decode after reopen');
});
