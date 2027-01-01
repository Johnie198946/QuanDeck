import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import {openProjectReading} from './fixtures/open-project-reading.mjs';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output = process.env.QUANDECK_UI_OUTPUT;
const title = '互联网产品调研报告';
const body = [
  '我们观察了读者如何从搜索结果出发，一步步找到值得保留的材料。',
  '## 市场分析', '内容发现工具可以分为搜索、订阅和主题推荐。迭代的重点是让读者看见材料与问题的关联。',
  '### 主要发现', '参与者常在早晨集中查找资料，然后在通勤途中读完。',
  '## 竞品分析', '我们比较了站内搜索与主题推荐。站内搜索便于明确目标，主题推荐帮助读者发现相关案例。',
  '### 主要发现', '收藏动作需要两次点击。',
  '## 产品机会', '走访记录', '三位参与者希望在搜索结果中直接收藏资料，回看时再按主题整理。',
  '```txt\n## 搜索意图分类\n```',
].join('\n\n');
const longHeadings = [
  '市场全景与内容发现工具的分类和发展路径',
  '访谈记录中通勤人群反复提到的收藏习惯',
  '材料很多时读者如何搜索证据和确定来源',
  '竞品分析与跨设备收藏体验的完整比较',
  '机会评估与推荐路径需要优先验证的环节',
  '原型验证计划和后续复访时需要回答的问题',
];
const longTitle = '长标题研究记录';
const libraryKey = 'quandeck.personal-knowledge.v1';
await withBrowser(async newPage=>{
  const desktopViewport = { width: 1512, height: 874 };
  const page = await newPage({ viewport: desktopViewport, deviceScaleFactor: output ? 2 : 1 });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(({ key, title, body, longTitle, longHeadings }) => {
    if (localStorage.getItem(key)) return;
    const at = '2026-12-14T03:00:00Z';
    const longBody = longHeadings.map((heading, i) => (i % 3 === 0 ? '## ' : '### ') + heading + '\n\n记录补充在这里。').join('\n\n');
    const notes = [[title, body], ['出发前的旅行手记', body], ['随手记录', '在空白处写下一句话。'], [longTitle, longBody]].map(([name, text], i) => ({
      id: 'story-sample-' + i, title: name, body: text, createdAt: at, updatedAt: at,
      revision: 1, history: [], attachments: [], expansions: [],
    }));
    localStorage.setItem(key, JSON.stringify({ schema: 1, decisions: [], notes }));
  }, { key: libraryKey, title, body, longTitle, longHeadings });

  const button = name => page.getByRole('button', { name, exact: true });
  const tab = name => page.getByRole('tab', { name, exact: true });
  const map = page.getByRole('tabpanel', { name: '叙事地图', exact: true });
  const editor = page.getByRole('textbox', { name: '笔记正文' });
  const atlas = map.locator('svg[data-world]');
  const tip = map.getByRole('tooltip');
  const stop = (name, occurrence = 0) => atlas.getByRole('button', { name, exact: true }).nth(occurrence);
  const active = async (name, occurrence = 0) => {
    const el = stop(name, occurrence);
    await el.waitFor();
    await page.waitForFunction(node => node.getAttribute('aria-current') === 'step', await el.elementHandle());
  };
  async function travelerAtActiveStop(timeout = 6500) {
    await page.waitForFunction(world => {
      const actor = world.querySelector('[data-traveler]').getCTM();
      const stop = world.querySelector('[aria-current="step"]').getCTM();
      return Math.hypot(actor.e - stop.e, actor.f - stop.f) < .01;
    }, await atlas.elementHandle(), {timeout});
    return traveler.evaluate(el => Math.sign(el.getCTM().a));
  }
  async function inspectMarkerPart(name, part) {
    await leaveMap();
    await tip.waitFor({state:'hidden'});
    const target = stop(name).locator(part);
    await target.scrollIntoViewIfNeeded();
    const point = await target.evaluate(el => {
      let b = el.getBoundingClientRect();
      if (el.classList.contains('qs-story-label-text')) {
        // Use the actual first printed glyph even when the label wraps or is elided.
        const range = document.createRange();
        range.setStart(el.firstChild, 0); range.setEnd(el.firstChild, 1);
        b = range.getBoundingClientRect();
      }
      return {x:b.x+b.width/2, y:b.y+b.height/2};
    });
    await page.mouse.move(point.x, point.y);
    await tip.getByRole('heading', {name, exact:true}).waitFor();
    assert.ok(await tab('叙事地图').evaluate(el => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.left + box.width/2, box.top + box.height/2));
    }), 'the card leaves the context tabs available');
    assert.ok(await stop(name).evaluate((el, p) => el.contains(document.elementFromPoint(p.x,p.y)), point),
      'pointer over the visible title or disc stays on its chapter');
    await page.mouse.click(point.x, point.y);
    await active(name);
    await page.keyboard.press('Escape');
  }
  const openList = () => button('返回笔记库').click();
  const shot = async (name, area = page) => {
    if (!output) return;
    await mkdir(output, { recursive: true });
    await map.evaluate(async panel => {
      await document.fonts.ready;
      const sources = new Set([...panel.querySelectorAll('image,img')].map(el =>
        el instanceof SVGImageElement ? el.href.baseVal : el.currentSrc).filter(Boolean));
      await Promise.all(Array.from(sources, async src => {
        const img = new Image();
        img.src = src;
        await img.decode();
      }));
    });
    await area.screenshot({ path: join(output, name + '.png'), animations: 'allow' });
  };
  const arrange = () => atlas.getByRole('button').evaluateAll(stops =>
    stops.map(el => [el.getAttribute('aria-label'), el.getAttribute('transform')]));
  const leaveMap = () => page.getByRole('textbox', { name: '笔记标题' }).hover();
  const openNote = async name => { await openProjectReading(page,name); await tab('叙事地图').click(); await atlas.waitFor(); };

  await page.goto(origin);
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  await page.evaluate(async key=>{
    const {localDataSource}=await import('/src/data/repository.ts');
    const {projectId}=await localDataSource.createProject({name:'叙事地图测试'});
    const library=JSON.parse(localStorage.getItem(key));
    for(const note of library.notes)note.specProjectId=projectId;
    localStorage.setItem(key,JSON.stringify(library));
  },libraryKey);
  await page.reload();
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '帮你记' }).click({timeout:30000});
  await openNote(title);
  assert.deepEqual(await page.getByRole('tablist', { name: '笔记辅助内容' }).getByRole('tab').allTextContents(), ['工作', '叙事地图', '地图']);
  assert.equal(await tab('叙事地图').getAttribute('aria-selected'), 'true');
  await tab('叙事地图').press('End'); await page.getByRole('tabpanel', { name: '地图', exact: true }).waitFor();
  await tab('地图').press('Home'); await page.getByRole('tabpanel',{name:'工作',exact:true}).waitFor();
  await tab('工作').press('ArrowLeft'); await page.getByRole('tabpanel',{name:'地图',exact:true}).waitFor();
  await tab('地图').press('ArrowLeft'); await atlas.waitFor();
  assert.equal(await page.getByRole('button', { name: /^(上一节|下一节|开始演示|生成摘要)$/ }).count(), 0);
  await active('市场分析');
  assert.equal(await atlas.getByRole('button', { name: '主要发现', exact: true }).count(), 2);
  assert.equal(await atlas.getByRole('button', { name: '搜索意图分类' }).count(), 0);
  const markerPaint = () => atlas.getByRole('button').evaluateAll(rows => rows.map(row => {
    const icon=row.querySelector('[data-poi-icon]'), style=getComputedStyle(icon);
    return {bg:style.backgroundColor, ink:style.color, stroke:style.strokeWidth, current:row.getAttribute('aria-current')==='step'};
  }));
  const paint = await markerPaint();
  assert.equal(new Set(paint.map(m=>m.stroke)).size, 1, 'all semantic symbols use the same stroke weight');
  assert.ok(paint.filter(m=>!m.current).every(m=>m.bg==='rgb(255, 255, 255)' && m.ink!==m.bg));
  assert.notEqual(paint.find(m=>m.current).bg, paint.find(m=>!m.current).bg, 'the active marker is visibly distinct');
  const initial = await arrange();
  assert.ok(await map.evaluate(p => {
    const a = p.getBoundingClientRect(), b = p.closest('aside').getBoundingClientRect();
    return Math.abs(a.left-b.left)<2 && Math.abs(a.top-b.top)<2 && Math.abs(a.right-b.right)<2 && Math.abs(a.bottom-b.bottom)<2;
  }), 'map fills the context column beneath floating controls');

  const traveler = atlas.locator('[data-traveler]');
  const researcher = traveler.locator('image.qs-researcher-sheet');
  assert.ok(await researcher.evaluate(async image => {
    const loaded = new Image();
    loaded.src = image.href.baseVal;
    await loaded.decode();
    return loaded.naturalWidth > loaded.naturalHeight && loaded.naturalHeight > 64;
  }), 'the explorer sprite sheet decodes on the actual map');
  const idleAnimations = () => traveler.evaluate(el => el.getAnimations({subtree: true}).filter(a =>
    a.playState === 'running' && a.effect.getTiming().iterations === Infinity).length);
  assert.equal(await idleAnimations(), 0, 'stationary traveler does not require an infinite repaint loop');
  await page.waitForFunction(el => el.dataset.motion === 'idle', await traveler.elementHandle());
  const scan = await traveler.locator('.qs-story-binocular-pose').evaluate(async pose => {
    const sprite = pose.querySelector('image');
    const image = new Image();
    image.src = sprite.href.baseVal;
    await image.decode();
    const visibility = pose.getAnimations().find(a => a.animationName === 'qs-story-binocular-scan');
    const frames = sprite.getAnimations().find(a => a.animationName === 'qs-story-binocular-frames');
    const startTimes = [visibility.currentTime, frames.currentTime];
    visibility.pause();
    frames.pause();
    const samples = [19000, 20100, 20300, 20700, 21250, 21600, 22250, 22500, 23000, 24000, 40700].map(time => {
      visibility.currentTime = time;
      frames.currentTime = time;
      const matrix = new DOMMatrix(getComputedStyle(sprite).transform);
      return [Number(getComputedStyle(pose).opacity), Math.abs(matrix.e / 164)];
    });
    [visibility, frames].forEach((animation, index) => {
      animation.currentTime = startTimes[index];
      animation.play();
    });
    return {width:image.naturalWidth, height:image.naturalHeight, samples,
      fullSpriteOnly:pose.querySelectorAll('image').length === 1 && !pose.querySelector('path')};
  });
  assert.deepEqual(scan, {
    width:984, height:228, fullSpriteOnly:true,
    samples:[[0,0],[1,0],[1,1],[1,2],[1,3],[1,4],[1,3],[1,2],[1,5],[0,0],[0,0]],
  }, 'one complete sprite per frame depicts drawing, raising, looking both ways and lowering the binoculars');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await idleAnimations(), 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await leaveMap();

  await inspectMarkerPart('产品机会', '[data-poi-icon]');
  await inspectMarkerPart('竞品分析', '.qs-story-label-text');
  await leaveMap();
  await stop('竞品分析').locator('[data-poi-icon]').hover();
  await tip.getByRole('heading', { name: '竞品分析' }).waitFor();
  assert.equal(await traveler.getAttribute('data-reading'), 'true');
  assert.equal(await traveler.locator('.qs-story-binocular-pose').evaluate(el=>getComputedStyle(el).display), 'none');
  const cardText = await tip.innerText();
  await tip.getByRole('status').getByText('请在桌面版连接 Agent 以生成章节摘要。').waitFor();
  assert.ok(!cardText.includes('站内搜索'), 'the card leaves the excerpt in the article');
  assert.ok(await tip.locator('svg').count() > 0, 'card contains chapter artwork');
  await shot('story-map-card');
  await leaveMap(); await tip.waitFor({ state: 'hidden' });
  await editor.getByRole('heading', { name: '竞品分析' }).hover();
  await tip.getByRole('heading', { name: '竞品分析' }).waitFor();
  assert.equal(await tip.innerText(), cardText, 'article heading and map landmark show the same card');

  await editor.getByText('收藏动作需要两次点击。', { exact: true }).click();
  await active('主要发现', 1);
  await stop('主要发现').click();
  await active('主要发现', 0);
  assert.equal(await editor.evaluate(el => {
    const range = CSS.highlights.get('qd-story-section')?.values().next().value;
    if (!range) return -1;
    const node = range.startContainer;
    const heading = (node.nodeType === Node.TEXT_NODE ? node.parentElement : node).closest('h3');
    const viewport = el.closest('.qr-reading-main').getBoundingClientRect(), rect = range.getBoundingClientRect();
    return rect.top >= viewport.top && rect.bottom <= viewport.bottom ? [...el.querySelectorAll('h3')].indexOf(heading) : -1;
  }), 0);
  await editor.focus();
  assert.ok(await editor.evaluate(el => {
    const sel = getSelection(), first = el.querySelector('h3');
    return sel.isCollapsed && first.contains(sel.anchorNode) && sel.anchorOffset === first.textContent.length;
  }));
  await stop('市场分析').click();
  await stop('市场分析').press('Escape'); await tip.waitFor({ state: 'hidden' });
  await travelerAtActiveStop();
  await page.keyboard.press('ArrowRight'); await active('主要发现', 0);
  await page.waitForFunction(el => el.dataset.motion === 'walking', await traveler.elementHandle());
  const forward = await travelerAtActiveStop();
  await page.waitForFunction(el => el.dataset.motion === 'idle', await traveler.elementHandle());
  await page.keyboard.press('ArrowLeft'); await active('市场分析');
  assert.equal(await travelerAtActiveStop(), -forward, 'the traveler turns around on the return trip');
  await stop('产品机会').click();
  await active('产品机会');
  const duringRun = await atlas.evaluate(async world => {
    const actor = world.querySelector('[data-traveler]');
    const target = world.querySelector('[aria-current="step"]');
    const first = actor.getCTM();
    const start = performance.now();
    const feet = [...actor.querySelectorAll('[data-explorer-foot]')];
    const planted = new Set();
    let previous;
    await new Promise(resolve => {
      const sample = time => {
        const body = actor.getCTM();
        const poses = feet.map(boot => ({grounded: boot.dataset.contact === 'planted', matrix: boot.getCTM()}));
        if (previous && time - start > 150 && Math.hypot(body.e - previous.body.e, body.f - previous.body.f) > .15) {
          poses.forEach(({grounded, matrix}, index) => {
            const old = previous.poses[index];
            if (grounded && old.grounded && Math.hypot(matrix.e - old.matrix.e, matrix.f - old.matrix.f) < .12) planted.add(index);
          });
        }
        previous = {body, poses};
        if (time - start >= 1000) resolve();
        else requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    const now = actor.getCTM(), destination = target.getCTM();
    const bounds = world.closest('.qs-story-viewport').getBoundingClientRect();
    const screenY = actor.getScreenCTM().f;
    return {
      moving: actor.dataset.motion === 'walking',
      advanced: Math.hypot(now.e - first.e, now.f - first.f) > 20,
      stillOnRoad: Math.hypot(now.e - destination.e, now.f - destination.f) > 30,
      inView: screenY > bounds.top && screenY < bounds.bottom,
      plantedFeet: planted.size,
    };
  });
  assert.deepEqual(duringRun, {moving: true, advanced: true, stillOnRoad: true, inView: true, plantedFeet: 2},
    'the traveler alternates planted feet while moving along the visible route');
  await travelerAtActiveStop(18000);
  await page.emulateMedia({reducedMotion:'reduce'});
  await stop('市场分析').click();
  await active('市场分析');
  await travelerAtActiveStop();
  assert.equal(await traveler.getAttribute('data-motion'), 'idle');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await leaveMap();

  const extra = editor.getByText('走访记录', { exact: true });
  const style = page.getByRole('toolbar',{name:'笔记格式'}).getByRole('button',{name:'段落样式'});
  async function changeBlock(value) {
    await extra.scrollIntoViewIfNeeded();
    await editor.focus();
    await extra.evaluate(block => {
      const sel = getSelection(), range = document.createRange();
      range.selectNodeContents(block); sel.removeAllRanges(); sel.addRange(range);
    });
    await page.getByRole('toolbar', { name: '笔记格式' }).waitFor();
    await style.click();
    await page.locator('.qdh-menu:popover-open [data-style="'+value+'"]').click();
  }
  await changeBlock('h3'); await stop('走访记录').waitFor();
  await changeBlock('p'); await stop('走访记录').waitFor({ state: 'detached' });
  assert.deepEqual(await arrange(), initial);
  const revisedTitle = '搜索产品调研手记';
  await editor.getByRole('heading', { name: '产品机会', exact: true }).click();
  await page.keyboard.press('End'); await page.keyboard.insertText('与建议');
  await stop('产品机会与建议').waitFor();
  await page.getByRole('textbox', { name: '笔记标题' }).fill(revisedTitle);
  const edited = await arrange();
  await openList(); await openNote(revisedTitle);
  assert.deepEqual(await arrange(), edited, 'saved chapter geometry survives reopening');
  await openList(); await openNote('出发前的旅行手记');
  assert.notDeepEqual(await arrange(), initial, 'different notes with the same headings have different map layouts');
  await openList(); await openNote('随手记录');
  await traveler.waitFor();
  assert.equal(await atlas.getByRole('button').count(), 0);
  await leaveMap();
  await shot('story-map-empty');
  await openList(); await openNote(revisedTitle);
  await page.setViewportSize({ width: 390, height: 844 });
  await stop('市场分析').click(); await active('市场分析');
  await tip.getByRole('heading', { name: '市场分析' }).waitFor();
  assert.ok(await tip.evaluate(el => {
    const r=el.getBoundingClientRect();
    return r.x>=0 && r.right<=innerWidth+1 && r.y>=0 && r.bottom<=innerHeight+1;
  }), 'card fits the phone viewport');
  await shot('story-map-narrow');

  // Install the same DesktopHost boundary used by the production note Agent,
  // only in this disposable browser context. All returned prose is synthetic.
  await page.setViewportSize(desktopViewport);
  await openList();
  await page.evaluate(key => {
    localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify([{id:'fixture',tool:'codex',projectPath:'',connectionId:'fixture'}]));
    window.storyRequests = [];
    window.quandeckDesktop = window.storyHost = {
      platform: 'darwin',
      readKnowledge: async () => localStorage.getItem(key),
      compareKnowledge: async (old, next) => {
        if (localStorage.getItem(key) !== old) return false;
        localStorage.setItem(key, next); return true;
      },
      expandKnowledge: async request => {
        if (request.notePurpose === 'story-map-source') {
          window.storyRequests.push({purpose:request.notePurpose,quote:request.selection.quote});
          if (window.storyRequests.filter(item=>item.purpose==='story-map-source').length===1)
            await new Promise(resolve => { window.finishStorySource = resolve; });
          return {answer:'作者记下了随手记录的起点。',sourceIds:[request.noteId],
            discussionProjectId:request.discussionProjectId,agentConnectionId:'test-story-map'};
        }
        const input = JSON.parse(request.selection.quote);
        window.storyRequests.push({purpose: request.notePurpose, chapters: input.chapters});
        if (window.storyRequests.length === 1) await new Promise(resolve => { window.finishStoryRequest = resolve; });
        if (window.failStoryRequest) {
          window.failStoryRequest = false;
          throw Error('测试 Agent 暂时断开');
        }
        if (input.mode === 'infer') {
          return {answer:JSON.stringify({theme:'atlas',worldSeed:'note-start',sections:[
            {id:'opening',title:'随手记录的起点',sourceLine:0,summary:'作者先写下第一句话。',highlights:['第一句话'],landmarkTheme:'growth'},
          ]}),sourceIds:[request.noteId],
            discussionProjectId:request.discussionProjectId,agentConnectionId:'test-story-map'};
        }
        const sections = input.chapters.map(chapter => {
          const isComparison = chapter.title === '竞品分析';
          const highlights = isComparison ? ['站内搜索', '主题推荐', '相关案例'] : [];
          const summary = isComparison
            ? '站内搜索服务于明确目标，主题推荐让读者发现相关案例。'
            : chapter.source.slice(0,100) || chapter.title;
          const landmarkTheme = isComparison ? 'science' : chapter.title.startsWith('产品机会') ? 'frontier' : 'city';
          const landmark = isComparison ? 'castle' : chapter.title === '主要发现' ? 'observatory' : undefined;
          return {id:chapter.id, landmarkTheme, landmark, summary, highlights};
        });
        return {
          answer: JSON.stringify({theme:'city', worldSeed:'synthetic-research-harbor', sections}),
          sourceIds:[request.noteId], discussionProjectId:request.discussionProjectId, agentConnectionId:'test-story-map',
        };
      },
    };
  }, libraryKey);
  await openNote(revisedTitle);
  assert.equal(await button('生成地图').count(), 0);
  const loading = page.getByRole('status',{name:'正在生成叙事地图'});
  await loading.waitFor();
  const dots = loading.locator('.qd-loading-dots > i');
  assert.deepEqual(await dots.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).animationDelay)),
    ['0s','0.28s','0.56s']);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.deepEqual(await dots.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).animationName)),
    ['none','none','none']);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(() => typeof window.finishStoryRequest === 'function');
  await page.evaluate(() => window.finishStoryRequest());
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).notes.find(note=>note.id==='story-sample-0').storyMapPlan?.plan?.sections?.length === 5, libraryKey);
  const requests = await page.evaluate(() => window.storyRequests);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].purpose, 'story-map');
  assert.equal(requests[0].chapters.length, 5);
  assert.equal(requests[0].chapters[2].title, '竞品分析');
  assert.match(requests[0].chapters[2].source, /主题推荐/);
  await stop('竞品分析').hover();
  await tip.getByText('Agent 摘要', {exact:true}).waitFor();
  await tip.getByText('站内搜索', {exact:true}).waitFor();
  const marks = tip.locator('mark');
  assert.deepEqual(await marks.allTextContents(), ['站内搜索','主题推荐','相关案例']);
  assert.equal(await marks.evaluateAll(els => new Set(els.map(el=>getComputedStyle(el).backgroundColor)).size), 3);
  assert.equal(await stop('主要发现').locator('[data-landmark]').getAttribute('data-landmark'), 'observatory');
  assert.equal(await stop('竞品分析').locator('[data-landmark]').getAttribute('data-landmark'), 'castle');
  assert.equal(await tip.locator('[data-landmark]').getAttribute('data-landmark'), 'castle', 'card portrait uses the Agent-selected building');
  assert.equal(await tip.locator('[data-poi-icon]').getAttribute('data-poi-icon'), 'castle', 'card heading shares the map symbol');
  await shot('story-map-agent-card');
  await shot('story-map-card-detail', tip);
  const generatedLayout = await arrange();
  assert.notDeepEqual(generatedLayout, edited, 'Agent worldSeed changes the map');
  assert.equal(await button('生成摘要').count(), 0);
  assert.equal(await button('更新摘要').count(), 0);
  await openList();
  await openNote('随手记录');
  assert.equal(await button('生成地图').count(),0);
  await loading.waitFor();
  await page.waitForFunction(()=>typeof window.finishStorySource==='function');
  await tab('工作').click();
  await page.evaluate(()=>window.finishStorySource());
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes
    .find(note=>note.id==='story-sample-2').storyMapPlan?.plan.sections[0].title==='随手记录的起点',libraryKey);
  await tab('叙事地图').click();
  await active('随手记录的起点');
  await stop('随手记录的起点').hover();
  await tip.getByText('第一句话', {exact:true}).waitFor();
  await stop('随手记录的起点').click();
  assert.equal(await page.evaluate(()=>String([...CSS.highlights.get('qd-story-section')][0])), '在空白处写下一句话。');
  assert.deepEqual(await page.evaluate(()=>window.storyRequests.slice(1).map(request=>request.purpose)),
    ['story-map-source','story-map']);
  await openList();
  await page.evaluate(() => { delete window.quandeckDesktop; });
  await openNote('随手记录');
  await active('随手记录的起点');
  await openList();
  await page.evaluate(()=>{ window.quandeckDesktop=window.storyHost; });
  await openNote('随手记录');
  await page.clock.install();

  // Extend the existing line. A click in the empty editor area creates another line.
  await editor.focus();
  await editor.evaluate(el=>{
    const text=document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode();
    if(text?.nodeValue!=='在空白处写下一句话。')throw Error('unexpected initial paragraph');
    getSelection().collapse(text,text.length);
  });
  await page.keyboard.insertText('后来补充了第二句。');
  await stop('随手记录的起点').waitFor({state:'detached'});
  await page.clock.fastForward(119_000);
  assert.equal(await page.evaluate(()=>window.storyRequests.length),3,'typing defers whole-note analysis');
  await page.clock.fastForward(2_000);
  await active('随手记录的起点');
  assert.deepEqual(await page.evaluate(()=>window.storyRequests.slice(3).map(request=>request.purpose)),
    ['story-map-source','story-map']);

  const newHeading = '在空白处写下一句话。后来补充了第二句。';
  const paragraph = editor.getByText(newHeading,{exact:true});
  await editor.focus();
  await paragraph.evaluate(block=>{
    const range=document.createRange();
    range.selectNodeContents(block);
    const sel=getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('formatBlock',false,'h2');
  });
  await stop(newHeading).waitFor();
  await stop('随手记录的起点').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>window.storyRequests.length),5,'authored headings take over before Agent runs');
  await page.clock.fastForward(121_000);
  await page.waitForFunction(()=>window.storyRequests.length===6);
  assert.deepEqual(await page.evaluate(()=>window.storyRequests.at(-1).chapters.map(chapter=>chapter.title)),[newHeading]);
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes
    .find(note=>note.id==='story-sample-2').storyMapPlan?.plan.sections[0].id.startsWith('station-'),libraryKey);

  await openList();
  await page.evaluate(()=>{ delete window.quandeckDesktop; });
  await openNote(revisedTitle);
  await editor.getByRole('heading', {name:'竞品分析'}).hover();
  await tip.getByText('Agent 摘要', {exact:true}).waitFor();
  assert.deepEqual(await arrange(), generatedLayout, 'cached Agent world reopens offline');
  assert.deepEqual(await marks.allTextContents(), ['站内搜索','主题推荐','相关案例']);
  assert.equal(await page.evaluate(() => window.storyRequests.length), 6, 'reopening uses the saved summary');
  await openList(); await openNote(longTitle);
  for (const viewport of [desktopViewport, {width:390, height:844}]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const metrics = await atlas.getByRole('button').evaluateAll(els => els.map(el => {
      const label=el.querySelector('.qs-story-label-text'), icon=el.querySelector('[data-poi-icon]');
      const b=label.getBoundingClientRect(), i=icon.getBoundingClientRect();
      const frame=el.closest('svg[data-world]').getBoundingClientRect();
      const r=document.createRange(); r.setStart(label.firstChild,0);r.setEnd(label.firstChild,1);
      return {
        glyph:r.getBoundingClientRect().width, left:i.left-frame.left, right:Math.max(b.right,i.right)-frame.left,
        width:frame.width, gap:b.left-i.right, top:Math.min(i.top,b.top), bottom:Math.max(i.bottom,b.bottom),
      };
    }));
    assert.equal(metrics.length, longHeadings.length);
    for(const [index, item] of metrics.entries()) {
      assert.ok(item.glyph>=10.5 && item.left>=-1 && item.right<=item.width+1 && item.gap>=-1,
        'visible icon and CJK label at '+viewport.width+'px: '+JSON.stringify(item));
      for(const other of metrics.slice(index+1)) {
        assert.ok(Math.min(item.right,other.right)-Math.max(item.left,other.left)<1 ||
          Math.min(item.bottom,other.bottom)-Math.max(item.top,other.top)<1,
          'adjacent chapter markers have separate hit areas');
      }
    }
    await inspectMarkerPart(longHeadings[0], '[data-poi-icon]');
    await inspectMarkerPart(longHeadings[2], '.qs-story-label-text');
    await leaveMap(); await tip.waitFor({state:'hidden'});
    if (viewport.width===390) await shot('story-map-long-titles', map);
  }
  await page.setViewportSize(desktopViewport);
  // Capture screenshots after the retry check. Reloading removes the in-memory test host.
  await openList();
  await page.evaluate(() => { window.quandeckDesktop = window.storyHost; window.failStoryRequest = true; });
  await openNote('出发前的旅行手记');
  await stop('市场分析').focus();
  await page.getByRole('alert').filter({hasText:'测试 Agent 暂时断开'}).waitFor();
  await tip.getByRole('status').getByText('摘要暂不可用，请重试。').waitFor();
  await page.getByRole('alert').filter({hasText:'测试 Agent 暂时断开'}).getByRole('button',{name:'重试'}).click();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).notes
    .find(note => note.id === 'story-sample-1').storyMapPlan?.plan?.sections?.length === 5, libraryKey);
  if (output) {
    await openList();
    const featureTitle = '内容发现产品研究';
    await page.evaluate(({key, featureTitle}) => {
      const library = JSON.parse(localStorage.getItem(key));
      library.notes.push({
        id:'story-visual-research', specProjectId:library.notes.find(n=>n.id==='story-sample-0').specProjectId, title:featureTitle, revision:1, attachments:[], expansions:[], history:[],
        createdAt:'2026-12-14T03:00:00Z', updatedAt:'2026-12-14T03:00:00Z',
        body: [
          '我们跟随六位参与者，从第一次输入关键词开始，记录他们如何发现、比较和保存一份有用的材料。',
          '## 市场全景', '搜索把人带到已知的目的地，推荐则把意外的发现带到眼前。两者如何衔接，是本次研究的起点。',
          '### 用户访谈', '参与者会保留至少两个候选来源，在上下班途中对照作者、日期与证据，再决定是否收藏。',
          '## 竞品分析', '同一位读者先使用站内搜索，再浏览主题推荐。前者回答具体问题，后者把相关案例带进视野。',
          '### 发现路径', '从结果到详情再回到列表，读者需要知道自己从哪里来，刚刚看过什么。',
          '## 产品机会', '将收藏动作放到搜索结果旁，保留来时的关键词，帮助读者在第二天重新找到思路。',
          '### 验证计划', '下一次访谈将比较两种入口，记录从发现到第一次有效收藏所需的时间。',
        ].join('\n\n'),
      });
      localStorage.setItem(key, JSON.stringify(library));
    }, {key: libraryKey, featureTitle});
    await page.reload();
    await page.getByRole('navigation', {name:'主导航'}).getByRole('button', {name:'帮你记'}).click();
    await openNote(featureTitle);
    assert.deepEqual(await atlas.getByRole('button').locator('[data-landmark]').evaluateAll(nodes =>
      nodes.map(el=>el.getAttribute('data-landmark'))),
      ['market','camp','castle','lighthouse','beacon','observatory'], 'the field report has six distinct chapter landmarks');
    await leaveMap();
    await tip.waitFor({state:'hidden'});
    await shot('story-map-desktop');
    await shot('story-map-scene', map);
  }
  assert.deepEqual(errors, []);
  console.log('Passed story-map interactions, automatic Agent summaries, note cache and retry.');
});
