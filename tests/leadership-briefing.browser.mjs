import assert from 'node:assert/strict';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const screenshots = process.env.QUANDECK_SCREENSHOTS;
const project = {id:'leadership-pilot', name:'TokenOps 试点复盘'};
const modules = ['核心结论', '目标与背景', '进展与成果', '分析与洞察', '后续行动', '决策与支持'];
const finding = '千次成本下降 30%';
const revision = '客服团队每周抽检 200 条复杂工单。';

// The project and all figures are synthetic. Only the isolated test host supplies this response.
const body = `## 01 核心结论

**${finding}**，质量达标，建议再试点两周。 [S1]

四条客服业务线的千次处理成本从 40 元降至 28 元，抽检通过率为 **97.3%**。复杂工单样本仍少，建议暂缓全面推广。 [S1]

请批准 **两名审核员** 参与复核，每人每周投入半天。本次复盘使用合成示例数据。

## 02 目标与背景

客服量增长后，所有问题都调用同一模型，常见问题的处理成本偏高。试点目标是将千次成本控制在 **30 元以内**，抽检通过率维持在 **97% 以上**。 [S1]

## 03 进展与成果

### 四条业务线完成试点

11 月 4 日接入首条业务线，11 月 18 日覆盖四条业务线。常见问题优先走轻量模型，复杂问题保留人工复核。 [S1]

### 成本和质量同时达标

| 指标 | 试点前 | 试点后 | 目标 |
| --- | ---: | ---: | ---: |
| 千次成本 | 40 元 | 28 元 | ≤ 30 元 |
| 抽检通过率 | 97.2% | 97.3% | ≥ 97% |

两期均按同一业务构成抽检 1,000 条。 [S1]

### 再投入的收益上限

按月均 120 万次请求测算，预计每月节约模型费用 **1.44 万元**。人工复核成本尚未扣除。 [S1]

## 04 分析与洞察

### 高频问题的分流有效

原先担心轻量模型会拉低整体质量。试点中 72% 的工单属于高频问题，分流后的整体通过率仍高于门槛。 [S1]

### 复杂工单还缺证据

试点后仅抽到 60 条多轮投诉，其中 6 条需要返工。现有数据不足以说明复杂问题也适合扩大分流。 [S1]

### 下一轮要算净收益

建议继续验证两周。若抽检通过率达标，且扣除复核成本后每月可节省至少 1 万元，再扩大试点。

## 05 后续行动

1. **优先补样**。客服负责人在 12 月 18 日前交付复杂工单样本与复核标准。
2. **测算净收益**。运营负责人在 12 月 29 日前提交人工成本清单、抽检结果和扩围建议。

## 06 决策与支持

团队可自行完成分流调整和账单核算。建议领导在 12 月 16 日前协调两名审核员，确保两周内完成验证。

可选方案是维持当前人力，预计会推迟一轮复盘。直接推广会放大复杂工单的返工风险。

## 附录

### 样本与口径

[S1] 客服试点台账（合成示例）。千次成本按模型账单金额除以已处理工单数，再乘以 1,000 计算。抽检通过率按合格条数除以抽检总数计算。`;

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>试点成本对比</title>
<style>
  body { margin:0; padding:7%; font-family:system-ui,sans-serif; color:#213730; background:#f7faf7 }
  small { color:#476256; font-weight:600; letter-spacing:.09em }
  h1 { font-size:clamp(22px,5vw,46px); margin:.6em 0 1em }
  p { display:flex; justify-content:space-between; margin:1.5em 0 .4em }
  div { background:#cad6d0; height:1.15em; border-radius:3px }
  .pilot { background:#277851; width:70% }
  footer { margin-top:2em; color:#476256 }
</style></head><body>
<small>TOKENOPS　／　合成示例</small>
<h1 id="intro">每千次处理节约 12 元</h1>
<p>试点前 <b>40 元</b></p><div></div>
<p>试点后 <b>28 元</b></p><div class="pilot"></div>
<footer>抽检通过率为 97.3%，高于 97% 的质量门槛。 <a href="#intro">回到结论</a></footer>
<script>document.body.dataset.executed = "yes"</script>
</body></html>`;

const browser = await chromium.launch({headless:true, channel:'chrome'});
try {
  const page = await browser.newPage({viewport:{width:1440, height:920}, reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const capture = async name => {
    if (!screenshots && !/^[0-9]*$/.test(name)) return;
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    if (!screenshots) return;
    await page.screenshot({path:screenshots + '-' + name + '.png', animations:'disabled'});
  };

  await page.goto(origin);
  await page.evaluate(async project => {
    const {LOCAL_PROJECTS_KEY, createEmptySnapshot, freshLibrary} = await import('/src/data/projectStorage.ts');
    if (window.quandeckDesktop || localStorage.getItem(LOCAL_PROJECTS_KEY)) throw Error('Requires an isolated browser profile');
    const snapshot = createEmptySnapshot(project);
    localStorage.setItem(LOCAL_PROJECTS_KEY, JSON.stringify({
      ...freshLibrary(), activeProjectId:project.id, projects:{[project.id]:snapshot},
    }));
  }, project);

  async function reopen() {
    await page.reload();
    await page.getByRole('navigation', {name:'主导航'}).getByRole('button', {name:'项目管理', exact:true}).click();
    await page.getByRole('button', {name:'打开项目：' + project.name}).click();
    await page.getByRole('button', {name:'成果笔记', exact:true}).click();
  }
  const template = page.getByRole('combobox', {name:'成果模板'});
  const audience = page.getByRole('combobox', {name:'汇报对象'});
  const innovation = page.getByRole('checkbox', {name:'创新业务'});
  const left = page.locator('.qbr-text');
  const right = page.locator('.qbr-stage');
  const edit = page.getByRole('button', {name:'编辑章节「核心结论」'});
  const present = page.getByRole('button', {name:'全屏演示', exact:true});
  await reopen();
  await template.selectOption('briefing');
  await edit.waitFor();
  for (const section of modules) await left.getByRole('button', {name:'编辑章节「' + section + '」'}).waitFor();
  assert.ok(await innovation.isChecked(), 'TokenOps should default to an innovation review');
  await audience.selectOption('executive');
  await capture('template');

  await page.evaluate(({project,body}) => {
    const key = 'quandeck.personal-knowledge.v1';
    window.quandeckDesktop = {
      readKnowledge:async () => localStorage.getItem(key),
      compareKnowledge:async (before, after) => {
        if (localStorage.getItem(key) !== before) return false;
        localStorage.setItem(key, after);
        return true;
      },
      generateOutcomeGuide:async (projectId, requestId) => {
        if (projectId !== project.id) throw Error('Unexpected project');
        const [{LOCAL_PROJECTS_KEY},{readKnowledge},{outcomeGuideSources}]=await Promise.all([
          import('/src/data/projectStorage.ts'),import('/src/data/knowledgeStore.ts'),import('/src/data/outcomeGuide.ts')]);
        const snapshot=JSON.parse(localStorage.getItem(LOCAL_PROJECTS_KEY)).projects[projectId];
        const {sourceKey}=outcomeGuideSources(snapshot,await readKnowledge());
        return {
          id:requestId, sourceKey, at:'2026-12-15T02:00:00Z', template:'briefing',
          title:'客服分流试点 · 阶段性业务汇报', body,
          sources:[{id:'S1', at:'2026-12-14T08:00:00Z', title:'客服试点台账（示例）', status:'收藏资料', materialId:'example'}],
        };
      },
    };
  }, {project,body});

  await page.getByRole('button', {name:'整理成果笔记', exact:true}).click();
  await left.locator('strong[data-answer-highlight]').filter({hasText:finding}).first().waitFor();
  await right.getByText(finding).first().waitFor();
  const [textRect, stageRect] = await Promise.all([left.first().boundingBox(), right.boundingBox()]);
  assert.ok(textRect.x + textRect.width <= stageRect.x + 1, 'The presentation belongs to the right of the prose');
  await capture('generated');

  await present.click();
  await page.getByRole('button', {name:/退出全屏/}).first().waitFor();
  await capture('fullscreen');
  await page.keyboard.press('ArrowRight');
  await right.getByText('客服量增长后',{exact:false}).first().waitFor();
  await page.keyboard.press('ArrowLeft');
  await right.getByText(finding).first().waitFor();
  await page.keyboard.press('Escape');
  await present.waitFor();
  await edit.click();
  const form = page.getByRole('form', {name:'编辑章节'});
  const field = form.getByRole('textbox', {name:'正文'});
  const original = await field.inputValue();
  assert.ok(original.includes(finding));
  await field.fill(original + '\n\n' + revision);
  await form.getByRole('button', {name:'保存章节'}).click();
  await left.getByText(revision).waitFor();

  async function verifyImport() {
    const iframe = right.locator('iframe.qd-html-document');
    await iframe.contentFrame().getByRole('heading', {name:'每千次处理节约 12 元'}).waitFor();
    const sandbox = await iframe.getAttribute('sandbox');
    assert.ok(sandbox !== null && !sandbox.split(/\s+/).includes('allow-scripts'));
    assert.equal(await iframe.contentFrame().locator('body').getAttribute('data-executed'), null);
  }
  await page.locator('input[type="file"][aria-label="导入 HTML"]').setInputFiles({
    name:'成本对比.html', mimeType:'text/html', buffer:Buffer.from(html),
  });
  await verifyImport();
  await iframePaint();
  await capture('imported');
  await Promise.all([
    page.waitForEvent('framenavigated',{predicate:frame=>frame.url()==='about:srcdoc#intro'}),
    right.frameLocator('iframe').getByText('回到结论').click(),
  ]);
  await verifyImport();
  async function iframePaint() {
    const frame=right.locator('iframe.qd-html-document');
    await frame.scrollIntoViewIfNeeded();
    await frame.contentFrame().locator('body').waitFor();
    if (screenshots) await page.waitForTimeout(350);
  }
  await reopen();
  await left.getByText(revision).waitFor();
  assert.equal(await template.inputValue(), 'briefing');
  assert.equal(await audience.inputValue(), 'executive');
  assert.ok(await innovation.isChecked());
  await verifyImport();
  await left.getByTitle('演示进展与成果').click();
  await right.getByText('四条业务线完成试点').first().waitFor();
  await right.getByRole('button',{name:'下一页'}).click();
  await right.getByRole('cell',{name:'28 元',exact:true}).waitFor();
  await capture('table');
  await left.getByText('附录与来源').click();
  await left.getByText('样本与口径').waitFor();
  await left.getByText('附录与来源').click();
  await audience.selectOption('direct');
  await innovation.click();
  await page.getByRole('navigation',{name:'汇报节奏'}).getByRole('button',{name:/分析与洞察.*25%/}).waitFor();
  await left.getByRole('button',{name:'编辑章节「目标与背景」'}).click();
  const picture=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=540;c.height=140;
    const ctx=c.getContext('2d');ctx.fillStyle='#f3f6f5';ctx.fillRect(0,0,540,140);
    ctx.fillStyle='#568373';ctx.fillRect(95,35,380,21);ctx.fillStyle='#185236';ctx.fillRect(95,85,266,21);
    ctx.font='15px system-ui';ctx.fillText('试点前',20,51);ctx.fillText('试点后',20,101);
    ctx.fillText('40 元',485,51);ctx.fillText('28 元',370,101);
    return c.toDataURL().split(',')[1];
  });
  await form.locator('input[type=file]').setInputFiles({name:'chart.png',mimeType:'image/png',buffer:Buffer.from(picture,'base64')});
  await form.getByRole('textbox',{name:'图片说明'}).fill('每千次请求的成本对比（合成示例）');
  await form.getByRole('button',{name:'保存章节'}).click();
  await left.getByRole('img',{name:/每千次请求/}).waitFor();
  await right.getByRole('img',{name:/每千次请求/}).waitFor();
  await reopen();
  await verifyImport();
  await left.getByRole('img',{name:/每千次请求/}).waitFor();
  await iframePaint();
  await capture('illustrated');
  await right.getByRole('button',{name:'移除导入的 HTML'}).click();
  await right.getByText(finding).first().waitFor();
  await reopen();
  assert.equal(await right.locator('iframe').count(),0);
  for (const width of [1024,768,320]) {
    await page.setViewportSize({width,height:850});
    await capture(String(width));
    assert.ok(await page.locator('.qbr-columns').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'horizontal overflow '+width);
  }
  assert.deepEqual(errors, []);
  console.log('Leadership report verified: six sections, presentation, edits, restricted HTML and persistent preferences.');
} finally {
  await browser.close();
}
