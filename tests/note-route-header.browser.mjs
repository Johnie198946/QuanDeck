import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1480,height:920}});
  await page.goto(origin);
  await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
  await page.evaluate(()=>{
    const at=new Date().toISOString(),fence=String.fromCharCode(96).repeat(3);
    const route={version:1,title:'山线半日',stops:[{id:'a',label:'起点',kind:'station'},{id:'b',label:'终点',kind:'station'}],
      legs:[{from:'a',to:'b',mode:'transit',source:'https://www.google.com/maps/search/?api=1&query=车站'}]};
    const bodies=['出发前核对时间。\n\n'+fence+'quandeck-route\n'+JSON.stringify(route)+'\n'+fence+'\n\n抵达后步行。',
      '[河边公园](https://www.google.com/maps/search/?api=1&query=公园)','正文未添加地点'];
    const notes=bodies.map((body,i)=>({id:'header-'+i,title:['路线手记','地点手记','空白手记'][i],body,
      revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[]}));
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes}));
  });
  await page.reload();
  await page.getByRole('button',{name:'帮你记',exact:true}).click();
  const open=async title=>page.getByRole('button',{name:title,exact:true}).click();
  const tool=async title=>{
    await page.locator('.qds-header').getByRole('button',{name:'更多',exact:true}).click();
    await page.locator('.qr-note-options').getByRole('button',{name:title,exact:true}).click();
  };
  const panel=page.getByRole('dialog',{name:'地点详情',exact:true});
  const back=()=>page.locator('.qds-header').getByRole('button',{name:'帮你记',exact:true}).click();
  const picker=page.locator('dialog.qr-place-picker[open]');
  await open('路线手记');
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  await editor.getByText('山线半日',{exact:true}).first().waitFor();
  assert.match((await editor.innerText()).replace(/\s+/g,' '),/出发前核对时间。.*山线半日.*抵达后步行。/);
  await tool('查看地点或路线 · 山线半日');
  await panel.getByRole('region',{name:'行程地图'}).waitFor();
  await open('关闭地点详情');
  await tool('添加笔记地点');await picker.waitFor();await page.keyboard.press('Escape');
  await back();await open('地点手记');
  await tool('查看地点或路线 · 河边公园');
  await panel.getByRole('heading',{name:'河边公园',exact:true}).waitFor();
  await open('关闭地点详情');
  await tool('编辑笔记地点');await picker.waitFor();await page.keyboard.press('Escape');
  await back();await open('空白手记');
  await tool('配置地点 · 未记录地点');await picker.waitFor();
  console.log('PASS More opens map and guide, editor renders route title, empty/add/edit controls open picker');
} finally {await browser.close();}
