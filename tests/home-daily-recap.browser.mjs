import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { briefLimit } from '../desktop/app/daily-brief.mjs';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output = process.env.QUANDECK_UI_OUTPUT;
await withBrowser(async newPage=>{
  const page = await newPage({viewport:{width:1320,height:900},timezoneId:'Asia/Shanghai',locale:'zh-CN',reducedMotion:'reduce'});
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
  const brief = {work:'复核了京都的换乘路线、住宿和行李寄存安排。', result:'三处换乘站和末班车时间已标进行程，住宿对照表也补齐了夜间接驳信息。', pending:'还需确认酒店能否在抵达前代收行李。'};
  const text = Object.values(brief).join('');
  brief.highlights={work:'京都的换乘路线',result:'末班车时间已标进行程',pending:'代收行李'};
  await seedNoteAgentSession(page,{ activityReview:{start:'2026-12-26',usage:{},reports:{},days:{
    '2026-12-31':{date:'2026-12-31',brief,rows:[
      row('2026-12-31','核对跨城路线','复核了三处换乘站点，并在手册中标出了末班车时间。',[noteRef]),
      row('2026-12-31','补充参观说明','补充了景区预约入口。',[noteRef,ideaRef]),
      row('2026-12-31','整理住宿对照表','列出了步行距离和夜间接驳时间。',[projectRef]),
      row('2026-12-31','核实酒店代收行李','已发起询问，等酒店确认。',[projectRef,
        ...Array.from({length:17},(_,i)=>({ref:'note:arrival-'+i, title:'抵达安排 '+(i+1), module:'notes'}))]),
      row('2026-12-31','记录行李递送点','整理了车站服务窗口的营业时间。',[{ref:'note:bag',title:'行李清单',module:'notes'}])]},
    '2026-12-30':{date:'2026-12-30',rows:[row('2026-12-30','梳理旧版行程','保留两个备选方案。',[noteRef])]},
    '2026-12-25':{date:'2026-12-25',brief:{work:'核对了 12 份资料。',result:'',pending:'',highlights:{work:'12 份资料'}},rows:
      Array.from({length:12},(_,i)=>row('2026-12-25','资料 '+i,'已核查。',[i<9?noteRef:projectRef]))},
    '2026-12-26':{date:'2026-12-26',briefPending:true,rows:[row('2026-12-26','查找寄存位置','保留记录。',[noteRef])]},
    '2026-12-29':{date:'2026-12-29',rows:[]},
  },retryDay:'2026-12-28',retryReason:'等待连接 Agent 后自动归纳'}});
  // Keep Home in the same two-column layout as a day with scheduled work.
  await page.addInitScript(() => {
    const key = 'quandeck.personal-knowledge.v1';
    const lib = JSON.parse(localStorage.getItem(key));
    const at = '2027-01-01T02:00:00Z';
    lib.notes[0].todos = [{id:'map',lineIndex:0,text:lib.notes[0].body,dueAt:at,createdAt:at}];
    localStorage.setItem(key,JSON.stringify(lib));
    window.reconnected = 0;
    window.quandeckDesktop.recordActivityUsage = async () => {};
    window.quandeckDesktop.resumeActivityReview = async () => { window.reconnected++; };
  });
  await page.goto(origin);
  const resume=page.getByRole('button',{name:/昨日总结/});
  assert.equal(await resume.getAttribute('aria-expanded'),'false');
  await resume.click();
  assert.equal(await resume.getAttribute('aria-expanded'),'true');
  const recap = page.getByRole('region',{name:'每日总结',exact:true});
  const agenda = page.getByRole('region',{name:'日程',exact:true});
  const prose = recap.locator('.qh-recap-prose');
  const countButton = recap.locator('.qh-recap-count');
  await prose.waitFor();
  assert.equal(await prose.textContent(),text);
  const marks = await prose.locator('strong').evaluateAll(nodes=>nodes.map(el=>({
    value:el.textContent,tone:el.dataset.answerHighlight,background:getComputedStyle(el).backgroundColor,
    radius:getComputedStyle(el).borderTopLeftRadius,
  })));
  assert.deepEqual(marks.map(mark=>mark.value),Object.values(brief.highlights));
  assert.deepEqual(marks.map(mark=>mark.tone),['blue','jade','amber']);
  assert.equal(new Set(marks.map(mark=>mark.background)).size,3);
  assert(marks.every(mark=>parseFloat(mark.radius)>0 && mark.background!=='rgba(0, 0, 0, 0)'));
  assert.equal(await recap.getByRole('article').count(),0,'No list before a drill-down');
  assert.equal(await page.evaluate(()=>{window.dispatchEvent(new Event('online'));return window.reconnected;}),1);
  const date = recap.getByLabel('总结日期');
  const legend=recap.getByRole('group',{name:'按来源筛选工作'});
  const noteFilter=legend.getByRole('button',{name:/帮你记/});
  assert.match(await recap.locator('.qh-recap-count').innerText(),/5\s*项工作/);
  assert.match(await recap.locator('.qh-recap-chart-label').innerText(),/21\s*条/);
  assert.match(await noteFilter.innerText(),/帮你记\s*2/,'counts work items assigned exclusively to notes');
  assert.equal(await legend.getByRole('button').count(),3);
  const segments=await recap.locator('.qh-recap-strip button').evaluateAll(nodes=>nodes.reduce((counts,node)=>{
    const category=node.dataset.module;
    counts[category]=(counts[category]??0)+1;
    return counts;
  },{}));
  assert.deepEqual(segments,{notes:2,mixed:2,projects:1});
  await countButton.click();
  await recap.getByText('核对跨城路线',{exact:true}).waitFor();
  await recap.getByRole('button',{name:'返回概述'}).click();
  assert(await countButton.evaluate(button=>button===document.activeElement));
  await recap.locator('.qh-recap-chart-label').click();
  assert.equal(await recap.getByRole('article').count(),3);
  await recap.locator('.qh-recap-chart-label').click();
  await prose.waitFor();
  const individual = recap.locator('.qh-recap-strip button');
  assert.equal(await individual.count(),5);
  for(let i=0;i<5;i++) {
    const target=individual.nth(i);
    await target.click();
    const item=recap.getByRole('article');
    assert.equal(await item.count(),1);
    assert.equal(await item.locator('.qh-recap-title').innerText(),await target.getAttribute('title'));
    assert(await item.locator('.qh-recap-story').isVisible());
    await target.click();
    await prose.waitFor();
  }
  const square=recap.locator('.qh-recap-strip button[data-module=projects]');
  await square.click();
  assert.equal(await recap.getByRole('article').count(),1);
  await recap.getByText('整理住宿对照表',{exact:true}).waitFor();
  await square.press('Escape');
  assert(await square.evaluate(button=>button===document.activeElement));
  await prose.waitFor();
  await square.press('Enter');
  await recap.getByText('整理住宿对照表',{exact:true}).waitFor();
  await noteFilter.click();
  assert.equal(await noteFilter.getAttribute('aria-pressed'),'true');
  assert.equal(await recap.getByText('整理住宿对照表',{exact:true}).count(),0);
  await recap.getByText('记录行李递送点',{exact:true}).waitFor();
  await noteFilter.press('Enter');
  assert.equal(await noteFilter.getAttribute('aria-pressed'),'false');
  const ideaFilter=legend.getByRole('button',{name:/跨模块/});
  await ideaFilter.click();
  await recap.getByText('补充参观说明',{exact:true}).waitFor();
  assert.equal(await recap.getByRole('article').count(),2,'mixed-source work is counted once in its own category');
  await recap.getByRole('button',{name:'显示全部'}).click();
  assert.equal(await date.inputValue(),'2026-12-31');
  assert.equal(await date.getAttribute('max'),'2026-12-31');
  assert(await recap.getByRole('button',{name:'后一天的总结'}).isDisabled());
  assert(await recap.getByText('补充参观说明',{exact:true}).isVisible());
  assert(await recap.getByText('整理住宿对照表',{exact:true}).isVisible());
  assert.equal(await recap.getByText('记录行李递送点',{exact:true}).isVisible(),false);
  await recap.getByText('其余 2 项工作').click();
  await recap.getByText('记录行李递送点',{exact:true}).waitFor();
  await recap.getByText('其余 2 项工作').click();
  await recap.getByRole('button',{name:'前一天的总结'}).click();
  await recap.getByText('这天仅保存了工作明细。').waitFor();
  await recap.getByRole('button',{name:'查看明细'}).click();
  await recap.getByText('梳理旧版行程',{exact:true}).waitFor();
  assert.equal(await date.inputValue(),'2026-12-30');
  await date.fill('2026-12-29');
  await recap.getByText('这一天没有可核对的工作记录。').waitFor();
  await date.fill('2026-12-25');
  assert.equal(await individual.count(),2);
  await prose.waitFor();
  assert.equal(await prose.locator('strong').count(),1);
  assert.equal(await prose.textContent(),'核对了 12 份资料。');
  await recap.locator('.qh-recap-strip button[data-module=projects]').click();
  assert.equal(await recap.getByRole('article').count(),3);
  await date.fill('2026-12-26');
  await recap.getByText('正在整理这一天的进展和结论…').waitFor();
  await countButton.press('Space');
  await recap.getByText('查找寄存位置',{exact:true}).waitFor();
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
  const widths = [1512,1440,1320,1280,1120,1024,760,390,320];
  for (const width of widths) {
    await page.setViewportSize({width,height:width === 1512 ? 841 : 800});
    await prose.waitFor();
    await page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      await Promise.allSettled(document.getAnimations().filter(a=>a.effect?.getComputedTiming().endTime<1500).map(a=>a.finished));
    });
    assert.equal(await prose.textContent(), text);
    const measurements = await measureCapacity(recap, briefLimit);
    console.log(width, JSON.stringify(measurements));
    if(width===1512) {
      assert(measurements.aligned,'the expanded summary shares the left margin with the agenda');
      assert(measurements.sameHeight>=briefLimit && measurements.pillLimit>=briefLimit,'max length fits without increasing the tile');
    }
    assert(measurements.fits,'summary clipped or overflowing at '+width);
    const oneRow = await agenda.locator('.qh-home-heading-row').evaluate(row => {
      const controls = [row.querySelector('h1,h2'), ...row.querySelectorAll('.qd-header-center button, .qh-home-controls > button')];
      const boxes = controls.filter(control => control?.offsetWidth).map(control => control.getBoundingClientRect());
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
    if(output) await recap.screenshot({animations:'disabled',path:path.join(output,'brief-'+width+'.png')});
    await countButton.click();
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
    await recap.getByRole('button',{name:'返回概述'}).click();
    await prose.waitFor();
  }
  await page.setViewportSize({width:1320,height:900});
  await page.clock.setFixedTime(new Date('2027-01-02T00:00:01+08:00'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(() => document.querySelector('input[aria-label="总结日期"]').value === '2027-01-01');
  await recap.getByRole('button',{name:'前一天的总结'}).click();
  await prose.waitFor();
  await countButton.click();
  const first = recap.getByRole('article').first();
  await first.locator('summary').press('Enter');
  await first.getByText('复核了三处换乘站点，并在手册中标出了末班车时间。',{exact:true}).waitFor();
  await first.getByText('已核对京都站至换乘站的车次。',{exact:true}).waitFor();
  if (output) await recap.screenshot({path:path.join(output,'summary-source.png')});
  await first.getByRole('button',{name:'旅行准备'}).click();
  await page.getByRole('textbox',{name:'笔记正文'}).waitFor();
  // A web-only workspace has no native archive. Count local facts with their own unit.
  const local=await newPage({viewport:{width:1440,height:900},timezoneId:'Asia/Shanghai'});
  local.on('pageerror',error=>errors.push(error.message));
  await local.clock.setFixedTime(new Date('2027-01-01T08:00:00+08:00'));
  await local.addInitScript(()=>{
    const at='2026-12-31T09:00:00Z';
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[
      {id:'local-map',title:'记录车站寄存位置',body:'京都站八条口可寄存行李。',createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]},
    ]}));
  });
  await local.goto(origin);
  await local.getByRole('button',{name:/昨日总结/}).click();
  const fallback=local.getByRole('region',{name:'每日总结'});
  await fallback.locator('.qh-recap-count').click();
  await fallback.getByText('记录车站寄存位置',{exact:true}).first().waitFor();
  assert.match(await fallback.innerText(),/1\s*条(?:工作)?记录/);
  await local.close();
  assert.deepEqual(errors,[]);
  console.log('PASS work total, exclusive work categories and raw-record totals, keyboard filters, mixed-source records, offline and pending archives, empty day, cross-year history, raw note navigation and web fallback and complete paragraph, focus return, color drill-down, reconnect at 9 responsive widths');
});


// Measure the actual renderer, including wrapping and the last glyph. Use a disposable
// clone so measuring cannot alter React's text nodes or the active archive.
async function measureCapacity(card, limit) {
  return card.evaluate((el, limit) => {
    const figure = el.querySelector('.qh-recap-figure').getBoundingClientRect();
    const original = el.querySelector('.qh-recap-prose');
    const paragraph = original.cloneNode(true);
    original.replaceWith(paragraph);
    try {
      const style = getComputedStyle(paragraph);
      const height = parseFloat(style.lineHeight);
      const stacked = paragraph.getBoundingClientRect().top >= figure.bottom - 1;
      const lines = () => Math.round(paragraph.getBoundingClientRect().height / height);
      const originalLines = lines();
      const inside = () => {
        const range = document.createRange();
        range.selectNodeContents(paragraph);
        const box = el.getBoundingClientRect();
        const p = paragraph.getBoundingClientRect();
        return [...range.getClientRects()].every(r =>
          r.left >= p.left - 1 && r.right <= p.right + 1 && r.top >= box.top && r.bottom <= box.bottom)
          && paragraph.scrollHeight <= paragraph.clientHeight + 1 && paragraph.scrollWidth <= paragraph.clientWidth + 1
          && el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
      };
      let fits = inside() && style.overflow !== 'hidden' && style.webkitLineClamp === 'none';
      const probe = (n,pills) => {
        paragraph.textContent = '测'.repeat(n);
        if(pills && n>=60) {
          const words=Array.from(original.querySelectorAll('strong')).map(word=>word.cloneNode());
          for (const word of words) word.textContent='测'.repeat(10);
          paragraph.replaceChildren('测'.repeat(5),words[0],'测'.repeat(15),words[1],'测'.repeat(10),words[2],'测'.repeat(n-60));
        }
        return paragraph.getBoundingClientRect().height <= figure.height + 1;
      };
      const capacity = pills => {
        if(stacked) return null;
        let low=0, high=500;
        while(low<high) {
          const mid=Math.ceil((low+high)/2);
          if(probe(mid,pills)) low=mid;
          else high=mid-1;
        }
        return low;
      };
      const sameHeight=capacity(false),pillLimit=capacity(true);
      const tested = {};
      for (const n of [60,85,96,120,limit,160]) {
        probe(n,true);
        tested[n] = lines();
        fits &&= inside() && paragraph.textContent.length===n;
      }
      probe(limit,true);
      const mixed = ['1.2 万元','15:00 前到站','确认 3 家酒店'];
      paragraph.querySelectorAll('strong').forEach((word,i)=>{word.textContent=mixed[i].padEnd(10,'测');});
      fits &&= inside() && paragraph.textContent.length===limit && [...paragraph.querySelectorAll('strong')].every(n=>n.getClientRects().length===1);
      paragraph.textContent = 'W'.repeat(limit);
      fits &&= inside();
      return {aligned: Math.abs(el.getBoundingClientRect().x - document.querySelector('.qr-agenda').getBoundingClientRect().x) <= 2,
        column: Math.floor(paragraph.getBoundingClientRect().width), left: Math.round(figure.height),
        font:style.fontSize, originalLines,
        sameHeight, pillLimit, tested, fits};
    } finally { paragraph.replaceWith(original); }
  }, limit);
}
