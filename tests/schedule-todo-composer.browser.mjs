import {pickWorkLink} from './fixtures/pick-work-link.mjs';
import assert from 'node:assert/strict';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({channel:'chrome', headless:true});
try {
  const page = await browser.newPage({locale:'zh-CN', timezoneId:'Asia/Shanghai', viewport:{width:1440, height:840}});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-21T23:55:00+08:00'));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const button = (name, root=page) => root.getByRole('button',{name, exact:true});
  const add = button('添加日程');
  const dialog = page.getByRole('dialog',{name:'新建待办', exact:true});
  const title = dialog.getByLabel('待办内容');
  const submit = button('创建待办', dialog);
  const date = button('选择待办日期，2026-12-21', dialog);
  const time = button('选择待办时间，23:55', dialog);
  const focused = target => target.evaluate(node => document.activeElement === node);
  async function checkLayout(width,height) {
    await page.setViewportSize({width,height});
    const layout = await dialog.evaluate(async node => {
      await document.fonts.ready;
      await Promise.all(node.getAnimations({subtree:true})
        .filter(animation=>animation.effect?.getTiming().iterations!==Infinity)
        .map(animation=>animation.finished.catch(()=>{})));
      const rect = el => el.getBoundingClientRect();
      const input = rect(node.querySelector('input'));
      const pickers = [...node.querySelectorAll('button[aria-haspopup=dialog]')];
      const actions = [...node.querySelectorAll('footer button')];
      const fieldSize = pickers.map(el => [rect(el).width,rect(el).height,rect(el.parentElement).width]);
      const fits = [...pickers,...actions,...node.querySelectorAll('select,button[aria-haspopup=listbox]')].every(el =>
        el.scrollWidth <= el.clientWidth+1 && el.scrollHeight <= el.clientHeight+1);
      const [cancel,submit] = actions.map(rect);
      return {fieldSize, fits, pickerCount:pickers.length, fieldHeight:input.height,
        bounds:rect(node).left >= 0 && rect(node).right <= innerWidth && node.scrollWidth <= node.clientWidth+1,
        footer:cancel.right < submit.left && cancel.top === submit.top && submit.bottom <= innerHeight &&
          submit.width > cancel.width && cancel.height >= 36 && submit.height >= 36,
        actionsSingleLine:actions.every(el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight)+1;
        })};
    });
    assert.equal(layout.pickerCount,2);
    assert(layout.fieldSize.every(([w,h,parent]) => w >= 132 && h === layout.fieldHeight && Math.abs(parent-w)<1),
      JSON.stringify({width,height,layout}));
    assert(layout.fits && layout.bounds && layout.footer && layout.actionsSingleLine, JSON.stringify({width,height,layout}));
  }

  await add.waitFor();
  await page.evaluate(async () => {
    const {localDataSource} = await import('/src/data/repository.ts');
    await localDataSource.createProject({name:'冬季展览策划与场地布置方案讨论（艺术中心会议室与主展区）',timeZone:'Asia/Shanghai'});
  });
  await page.reload();
  await add.click();
  assert(await focused(title));
  assert(await submit.isDisabled());
  await checkLayout(1440,840);
  await page.keyboard.type('  ');
  assert(await submit.isDisabled());
  await title.fill('核对布展清单');
  assert(await submit.isEnabled());
  await page.keyboard.press('Tab');
  assert(await focused(date));
  await page.keyboard.press('Enter');
  const calendar = page.getByRole('dialog',{name:/选择日期/});
  await calendar.waitFor();
  await page.keyboard.press('Escape');
  await calendar.waitFor({state:'detached'});
  assert(await focused(date));
  await time.click({position:{x:6,y:20}});
  await button('取消',page.getByRole('dialog',{name:'选择时间'})).click();
  assert(await focused(time));

  await dialog.getByLabel('日历预留时长').selectOption('480');
  await button('提前 15 分钟').click();
  await dialog.getByText('23:40 – 次日 07:40',{exact:true}).waitFor();
  await page.keyboard.press('ArrowRight');
  await dialog.getByText('23:55 – 次日 07:55',{exact:true}).waitFor();
  assert(await button('推后 15 分钟').isDisabled());
  await pickWorkLink(dialog,'待办所属项目','冬季展览策划');
  await dialog.getByText(/将在项目中新建一项由我负责的任务/).waitFor();
  await pickWorkLink(dialog,'待办所属项目','个人待办');
  assert.equal(await dialog.getByText(/将在项目中新建/).count(),0);
  await pickWorkLink(dialog,'待办所属项目','冬季展览策划');
  for (const width of [1440,1024,768,430,390,375,320]) await checkLayout(width,640);
  await checkLayout(768,360);
  await button('取消',dialog).click();
  await dialog.waitFor({state:'detached'});
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '添加日程');
  await page.setViewportSize({width:1440,height:840});
  await button('展开日程').click();
  await add.click();
  assert.equal(await title.inputValue(),'');
  await checkLayout(1440,840);
  await title.fill('整理展览物料');
  await button('设为全天').click();
  assert(await focused(button('选择待办时间，全天')));
  assert.equal(await dialog.getByLabel('日历预留时长').count(),0);
  await title.press('Enter');
  await dialog.waitFor({state:'detached'});
  await button('查看日程 整理展览物料').waitFor();
  await page.reload();
  await button('查看日程 整理展览物料').waitFor();
  const todos = await page.evaluate(async () => {
    const {readKnowledge} = await import('/src/data/knowledgeStore.ts');
    return (await readKnowledge()).notes.flatMap(note => note.todos ?? []);
  });
  assert.deepEqual(todos.map(t=>[t.text,t.dayEnd,t.reservedMinutes??0]),[['整理展览物料',true,0]]);
  if (await button('收起日程').isVisible()) await button('收起日程').click();
  const prompt = page.getByRole('textbox',{name:'写下想法',exact:true});
  const quick = button('快捷操作');
  await prompt.fill('确认展览场地');
  await quick.click();
  await button('待办',page.getByRole('group',{name:'快捷操作选项'})).click();
  assert.equal(await title.inputValue(),'确认展览场地');
  await checkLayout(1024,768);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  assert(await focused(quick));
  assert.equal(await prompt.inputValue(),'确认展览场地');
  assert.deepEqual(errors,[]);
  console.log('Todo composer verified across split/expanded views, narrow and short windows, keyboard, pickers, overnight adjustments, cancellation and all-day persistence.');
} finally {
  await browser.close();
}
