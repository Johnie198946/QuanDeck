import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/canvas-link-conditions';
await mkdir(output, {recursive:true});
const browser = await chromium.launch({channel:'chrome'});
const page = await browser.newPage({viewport:{width:1440, height:900}});
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const btn = name => page.getByRole('button', {name, exact:true});
const field = name => page.getByLabel(name, {exact:true});
const knowledgeKey = 'quandeck.personal-knowledge.v1';
const navigate = () => page.getByRole('navigation', {name:'主导航'}).getByRole('button', {name:'帮你想'}).click();
const link = () => page.locator('[data-edge-label]').first();
async function readPlan() {
  return page.evaluate(async key => {
    const {canvasWorkflowPlan} = await import('/src/data/canvasWorkflow.ts');
    const {activeMethodBoard} = await import('/src/data/methodBoards.ts');
    const library = JSON.parse(localStorage.getItem(key));
    return canvasWorkflowPlan(library, activeMethodBoard(library).id).links[0].conditions;
  }, knowledgeKey);
}
try {
  await page.goto(origin);
  await navigate();
  await btn('新建数据集').click();
  await btn('关闭说明').click();
  await btn('新建方法').click();
  await field('需要取得').fill('酒店清单，至少 5 个');
  await field('关联输入节点').selectOption({label:'数据集'});
  await link().click();
  await btn('套用酒店条件').click();
  await btn('编辑条件 每晚 ≤ ¥2,000').waitFor();
  assert.deepEqual(await readPlan(), [
    {field:'每晚价格（人民币）', operator:'lte', value:2000},
    {field:'温泉', operator:'isTrue'},
    {field:'含早餐', operator:'isTrue'},
  ]);
  await page.getByRole('region', {name:'连线筛选条件'}).screenshot({path:path.join(output, 'hotel-conditions.png')});
  await page.reload();
  await navigate();
  await link().click();
  await btn('编辑条件 每晚 ≤ ¥2,000').click();
  await field('条件值').fill('1680');
  await btn('保存条件').click();
  await btn('编辑条件 每晚 ≤ ¥1,680').waitFor();
  await btn('删除条件 温泉').click();
  await btn('编辑条件 温泉').waitFor({state:'detached'});
  await btn('添加条件').click();
  await field('字段').fill('地区');
  await field('比较方式').selectOption('contains');
  await field('条件值').fill('关西');
  await btn('保存条件').click();
  await btn('编辑条件 地区 包含 关西').waitFor();
  await btn('关闭说明').click();
  const rules = await readPlan();
  assert.equal(rules[0].value,1680);
  assert.deepEqual(rules[2],{field:'地区',operator:'contains',value:'关西'});
  await page.setViewportSize({width:390,height:844});
  await link().click();
  const editor = page.getByRole('region',{name:'连线筛选条件'});
  await editor.scrollIntoViewIfNeeded();
  assert(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.deepEqual(errors,[]);
  console.log('PASS edited actual edge, saved and reloaded all three hotel conditions, changed budget, removed condition, transmitted custom rule, checked narrow layout');
} finally {
  await browser.close();
}
