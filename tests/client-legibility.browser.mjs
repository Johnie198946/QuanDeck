import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {assertLegible} from './fixtures/legibility.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
for (const width of [1440,390]) {
  await withIsolatedPage({viewport:{width,height:880},reducedMotion:'reduce'},async page=>{
    page.setDefaultTimeout(12000);
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await page.goto(origin,{waitUntil:'domcontentloaded',timeout:60000});
    const nav=page.getByRole('navigation',{name:'主导航'});
    await nav.waitFor({timeout:45000});
    const drawer=page.getByRole('dialog',{name:'工作台导航'});
    const menu=async name=>{
      await page.getByRole('button',{name:'展开导航',exact:true}).click();
      await drawer.getByRole('button',{name,exact:true}).click();
      await drawer.waitFor({state:'hidden'});
    };
    await assertLegible(page.locator('.qds-prompt textarea:visible').first(),true);
    await assertLegible(page.locator('.qh-quick-state button[aria-pressed=false] small:visible').first());
    await menu('帮你记');
    await assertLegible(page.locator('.qds-inspire-prompt:visible').first());
    await menu('笔记库');
    await assertLegible(page.locator('.qr-filter-note input:visible').first(),true);
    await menu('全部任务');
    await assertLegible(page.locator('.qhb-search input:visible').first(),true);
  });
}
