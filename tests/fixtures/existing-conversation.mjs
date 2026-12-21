import assert from 'node:assert/strict';

// Reach an existing note conversation through 帮你记. The home capture is unrelated.
const title='交流验证';
export async function recordDirectly(library){
  await library.getByLabel('更改本次操作').selectOption('record');
  await library.getByRole('button',{name:'记下',exact:true}).click();
}
export function conversation(page){
  const nav=page.locator('.qd-product-navigation > nav');
  const chat=page.locator('.qds-work .assistant:visible').first();
  const field=chat.getByRole('textbox',{name:'向 Agent 提问',exact:true});
  const tab=page.getByRole('tab',{name:/^对话/}).first();
  async function open(create=false){
    const notes=nav.getByRole('button',{name:'帮你记',exact:true});
    await notes.waitFor({timeout:30000});
    await notes.click();
    const library=page.locator('.qds-start:not(.compact)');
    if(!await library.isVisible()&&await page.locator('.qds-work').isVisible())await notes.click();
    if(create){
      await library.getByLabel('写下想法').fill(title);
      await recordDirectly(library);
    }else{
      const tile=page.getByRole('button',{name:title,exact:true}).first();
      const all=page.locator('.qr-ink-main').getByRole('button',{name:'笔记库',exact:true});
      await tile.or(all).first().waitFor();
      if(!await tile.isVisible())await all.click();
      await tile.click();
    }
    await tab.click();
    await field.waitFor();
    assert.equal(await page.locator('.qds-start .qchat-results').count(),0);
  }
  return {chat,field,open};
}
