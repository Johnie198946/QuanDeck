import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output = process.env.QUANDECK_UI_OUTPUT;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({viewport:{width:1320,height:900},timezoneId:'Asia/Shanghai',locale:'zh-CN',reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2027-01-01T08:00:00+08:00'));
  const noteRef = {ref:'note:route',title:'旅行准备',module:'notes',detail:'已核对京都站至换乘站的车次。'};
  const ideaRef = {ref:'canvas:trip',title:'京都备选方案',module:'ideas'};
  const projectRef = {ref:'project:stay',title:'住宿与接驳',module:'projects'};
  const row = (date, title, text, sources) => ({
    id:date+':'+title,title,at:date+'T09:00:00Z',details:[text],
    sources:sources.map(source=>({...source,at:date+'T09:00:00Z'})),
  });
  await seedNoteAgentSession(page,{ activityReview:{start:'2026-12-26',usage:{},reports:{},days:{
    '2026-12-31':{date:'2026-12-31',rows:[
      row('2026-12-31','核对跨城路线','复核了三处换乘站点，并在手册中标出了末班车时间。',[noteRef]),
      row('2026-12-31','补充参观说明','补充了景区预约入口。',[noteRef,ideaRef]),
      row('2026-12-31','整理住宿对照表','列出了步行距离和夜间接驳时间。',[projectRef]),
      row('2026-12-31','记录行李递送点','整理了车站服务窗口的营业时间。',[{ref:'note:bag',title:'行李清单',module:'notes'}])]},
    '2026-12-30':{date:'2026-12-30',rows:[row('2026-12-30','梳理旧版行程','保留两个备选方案。',[noteRef])]},
    '2026-12-29':{date:'2026-12-29',rows:[]},
  },retryDay:'2026-12-28',retryReason:'等待连接 Agent 后自动归纳'}});
  await page.goto(origin);
  const recap = page.getByRole('region',{name:'每日总结',exact:true});
  const agenda = page.getByRole('region',{name:'日程',exact:true});
  await recap.getByText('核对跨城路线',{exact:true}).waitFor();
  const date = recap.getByLabel('总结日期');
  const legend=recap.getByRole('group',{name:'按来源筛选工作'});
  const noteFilter=legend.getByRole('button',{name:/帮你记/});
  assert.match(await recap.locator('.qh-recap-count').innerText(),/4\s*项工作/);
  assert.match(await recap.locator('.qh-recap-chart-label').innerText(),/4\s*条/);
  assert.match(await noteFilter.innerText(),/帮你记\s*2/,'counts work items assigned exclusively to notes');
  assert.equal(await legend.getByRole('button').count(),3);
  const segments=await recap.locator('.qh-recap-strip i').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[node.dataset.module, Number(getComputedStyle(node).flexGrow)])));
  assert.deepEqual(segments,{notes:2,mixed:1,projects:1});
  await noteFilter.click();
  assert.equal(await noteFilter.getAttribute('aria-pressed'),'true');
  assert.equal(await recap.getByText('整理住宿对照表',{exact:true}).count(),0);
  await recap.getByText('记录行李递送点',{exact:true}).waitFor();
  await noteFilter.press('Enter');
  assert.equal(await noteFilter.getAttribute('aria-pressed'),'false');
  const ideaFilter=legend.getByRole('button',{name:/跨模块/});
  await ideaFilter.click();
  await recap.getByText('补充参观说明',{exact:true}).waitFor();
  assert.equal(await recap.getByRole('article').count(),1,'mixed-source work is counted once in its own category');
  await recap.getByRole('button',{name:'显示全部'}).click();
  assert.equal(await date.inputValue(),'2026-12-31');
  assert.equal(await date.getAttribute('max'),'2026-12-31');
  assert(await recap.getByRole('button',{name:'后一天的总结'}).isDisabled());
  assert(await recap.getByText('补充参观说明',{exact:true}).isVisible());
  assert(await recap.getByText('整理住宿对照表',{exact:true}).isVisible());
  assert.equal(await recap.getByText('记录行李递送点',{exact:true}).isVisible(),false);
  await recap.getByText('其余 1 项工作').click();
  await recap.getByText('记录行李递送点',{exact:true}).waitFor();
  await recap.getByText('其余 1 项工作').click();
  await recap.getByRole('button',{name:'前一天的总结'}).click();
  await recap.getByText('梳理旧版行程',{exact:true}).waitFor();
  assert.equal(await date.inputValue(),'2026-12-30');
  await date.fill('2026-12-29');
  await recap.getByText('这一天没有可核对的工作记录。').waitFor();
  await date.fill('2026-12-27');
  await recap.getByText('正在等待当日归纳。',{exact:true}).waitFor();
  await date.fill('2026-12-28');
  await recap.getByText('等待连接 Agent 后自动归纳').waitFor();
  await page.evaluate(() => {
    const host=window.quandeckDesktop;
    const previous=host.readActivityReview;
    host.readActivityReview=async () => {throw Error('模拟临时失去归档连接');};
    window.restoreRecapArchive=()=>{host.readActivityReview=previous;};
    window.dispatchEvent(new Event('fixture-activity-change'));
  });
  await recap.getByText('暂时无法读取归档总结。',{exact:true}).waitFor();
  await page.evaluate(()=>{
    window.restoreRecapArchive();
    window.dispatchEvent(new Event('fixture-activity-change'));
  });
  await recap.getByText('等待连接 Agent 后自动归纳').waitFor();
  await recap.getByRole('button',{name:'回到昨天'}).click();
  await agenda.getByRole('button',{name:/2026-12-31/}).click();
  assert.equal(await agenda.getByText('核对跨城路线',{exact:true}).count(),0);
  assert.equal(await date.inputValue(),'2026-12-31');
  await agenda.getByRole('button',{name:'回到今天'}).click();
  if (output) await mkdir(output,{recursive:true});
  for (const width of [1440,1320,760,390,320]) {
    await page.setViewportSize({width,height:900});
    const oneRow = await agenda.locator('.qh-home-heading-row').evaluate(row => {
      const controls = [row.querySelector('h1'), ...row.querySelectorAll('.qd-header-center button, .qh-home-controls > button')];
      const boxes = controls.map(control => control.getBoundingClientRect());
      const centers = boxes.map(box => box.y + box.height / 2);
      return Math.max(...centers) - Math.min(...centers) <= 2 && boxes.every((box, i) => !i || boxes[i - 1].right <= box.x + 1);
    });
    assert(oneRow, 'schedule title, tabs and actions on one row at ' + width);
    assert(await recap.evaluate(el => el.scrollWidth <= el.clientWidth + 1),'card overflows at '+width);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),'page overflows at '+width);
    const [summary, schedule, tasks] = await Promise.all([
      recap.boundingBox(), agenda.boundingBox(), page.getByRole('region',{name:'任务管理',exact:true}).boundingBox()
    ]);
    assert(summary.y > Math.max(schedule.y, tasks.y), 'the primary cards lead the home page');
    const third = recap.getByText('整理住宿对照表',{exact:true});
    await third.scrollIntoViewIfNeeded();
    const reachable = await third.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    assert(reachable, 'the third summary is readable by scrolling at '+width);
    if (output) {
      await page.screenshot({animations:'disabled',timeout:30000,path:path.join(output,'home-summary-'+width+'.png')});
      await recap.screenshot({animations:'disabled',timeout:30000,path:path.join(output,'recap-'+width+'.png')});
    }
  }
  await page.setViewportSize({width:1320,height:900});
  await page.clock.setFixedTime(new Date('2027-01-02T00:00:01+08:00'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(() => document.querySelector('input[aria-label="总结日期"]').value === '2027-01-01');
  await recap.getByRole('button',{name:'前一天的总结'}).click();
  const first = recap.getByRole('article').first();
  await first.locator('summary').press('Enter');
  await first.getByText('复核了三处换乘站点，并在手册中标出了末班车时间。',{exact:true}).waitFor();
  await first.getByText('已核对京都站至换乘站的车次。',{exact:true}).waitFor();
  if (output) await recap.screenshot({path:path.join(output,'summary-source.png')});
  await first.getByRole('button',{name:'旅行准备'}).click();
  await page.getByRole('textbox',{name:'笔记正文'}).waitFor();
  // A web-only workspace has no native archive. Count local facts with their own unit.
  const local=await browser.newPage({viewport:{width:1440,height:900},timezoneId:'Asia/Shanghai'});
  local.on('pageerror',error=>errors.push(error.message));
  await local.clock.setFixedTime(new Date('2027-01-01T08:00:00+08:00'));
  await local.addInitScript(()=>{
    const at='2026-12-31T09:00:00Z';
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[
      {id:'local-map',title:'记录车站寄存位置',body:'京都站八条口可寄存行李。',createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]},
    ]}));
  });
  await local.goto(origin);
  const fallback=local.getByRole('region',{name:'每日总结'});
  await fallback.getByText('记录车站寄存位置',{exact:true}).first().waitFor();
  assert.match(await fallback.innerText(),/1\s*条(?:工作)?记录/);
  await local.close();
  assert.deepEqual(errors,[]);
  console.log('PASS work total, exclusive work categories and raw-record totals, keyboard filters, mixed-source records, offline and pending archives, empty day, cross-year history, raw note navigation and web fallback at 5 responsive widths');
} finally { await browser.close(); }
