import {pickWorkLink} from './fixtures/pick-work-link.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import assert from 'node:assert/strict';

const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const options = {locale:'zh-CN', timezoneId:'Asia/Shanghai', viewport:{width:1440, height:840}};
await withIsolatedPage(options, async page => {
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-21T23:55:00+08:00'));
  await page.route('**/*', route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
  await page.goto(origin,{timeout:60000});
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

  const adjust=dialog.locator('summary[aria-label=调整时段]');
  assert.equal(await dialog.getByLabel('日历预留时长').isVisible(),false);
  await adjust.press('Enter');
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
});

await withIsolatedPage({...options,reducedMotion:'reduce'}, async page => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.route('**/*', route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date('2026-12-28T10:07:00+08:00'));
  await page.goto(origin,{timeout:60000});
  const button = (name, root=page) => root.getByRole('button',{name,exact:true});
  const create = page.getByRole('dialog',{name:'新建待办',exact:true});
  const title = create.getByLabel('待办内容');
  const add = button('添加日程');
  const check = async (date,time,root=create) => {
    await button('选择待办日期，'+date,root).waitFor();
    await button('选择待办时间，'+time,root).waitFor();
  };
  const meeting = '今天下午4点钟展览项目启动会';
  await add.click();
  await check('2026-12-28','10:07');
  await title.dispatchEvent('compositionstart');
  await title.fill('明天下午三点半');
  await check('2026-12-28','10:07');
  await title.dispatchEvent('compositionend');
  await check('2026-12-29','15:30');
  await title.fill('下周一上午九点一刻碰头');
  await check('2027-01-04','09:15');
  await title.fill('下周一碰头');
  await check('2027-01-04','10:07');
  await title.fill('18:05 碰头');
  await check('2026-12-28','18:05');
  await title.fill('梳理三点建议');
  await check('2026-12-28','10:07');
  await title.fill('');
  for (const part of ['今天','下午','4','点','钟','展览项目启动会']) await page.keyboard.insertText(part);
  await check('2026-12-28','16:00');
  assert.equal(await title.inputValue(),meeting);
  assert(await title.evaluate(input=>input===document.activeElement));
  await create.locator('summary[aria-label=调整时段]').getByText('仅提醒',{exact:true}).waitFor();
  assert.equal((await create.innerText()).split('16:00').length,2);
  if (process.env.QUANDECK_UI_OUTPUT) await create.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/todo-time.png',animations:'disabled'});
  await title.press('Enter');
  await create.waitFor({state:'detached'});
  const saved = button('查看日程 '+meeting);
  await saved.waitFor();
  await page.reload();
  await saved.click();
  await button('编辑日程「'+meeting+'」').click();
  const edit = page.getByRole('dialog',{name:'编辑日程',exact:true});
  await check('2026-12-28','16:00',edit);
  await edit.getByLabel('日程标题').fill('明天上午8点另开一次');
  await check('2026-12-28','16:00',edit);
  await button('取消',edit).click();
  await page.reload();

  await add.click();
  await title.fill('明天15:30 交稿');
  await button('选择待办日期，2026-12-29',create).click();
  const calendar = page.getByRole('dialog',{name:/选择日期/});
  await button('2026-12-31',calendar).click();
  await button('确定',calendar).click();
  await title.fill('后天17:20 交稿');
  await check('2026-12-31','17:20');
  await create.locator('summary[aria-label=调整时段]').click();
  await button('推后 15 分钟',create).click();
  await title.fill('明天 13:30 提交终稿');
  await check('2026-12-31','17:35');
  await button('取消',create).click();

  await add.click();
  await title.fill('今天上午九点核对');
  await button('选择待办时间，09:00',create).click();
  const picker=page.getByRole('dialog',{name:'选择时间',exact:true});
  await picker.getByRole('spinbutton',{name:'小时'}).fill('14');
  await picker.getByRole('spinbutton',{name:'分钟'}).fill('45');
  await button('确定',picker).click();
  await title.fill('明天上午九点核对资料');
  await check('2026-12-29','14:45');
  await button('设为全天',create).click();
  await title.fill('后天上午九点核对资料');
  await check('2026-12-30','全天');
  await button('创建待办',create).click();
  await create.waitFor({state:'detached'});
  await button('查看日程 后天上午九点核对资料').waitFor();
  await add.click();
  await title.fill('上午8点准备展板');
  await check('2026-12-30','08:00');
  await button('取消',create).click();
  const todos = await page.evaluate(async () => {
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    return (await readKnowledge()).notes.flatMap(n=>n.todos??[]).map(t=>[t.text,t.dueAt,t.dayEnd]);
  });
  assert.deepEqual(todos.sort((a,b)=>a[1].localeCompare(b[1])),[
    [meeting,'2026-12-28T08:00:00.000Z',false],
    ['后天上午九点核对资料','2026-12-30T16:00:00.000Z',true],
  ]);
  assert.deepEqual(errors,[]);
  console.log('Date/time autofill, IME, deletion, manual overrides, all-day, selected dates and persisted reminders passed.');
});
