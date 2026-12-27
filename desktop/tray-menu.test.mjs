import assert from 'node:assert/strict';
import test from 'node:test';
import { createTrayPresenter, macTrayMenu, windowsTrayMenu } from './app/tray-menu.mjs';

function fixture(menu = macTrayMenu) {
  const calls = [];
  const callbacks = {
    open: () => calls.push('open'),
    quickNote: () => calls.push('quick-note'),
    collectClipboard: () => calls.push('clipboard'),
    openTasks: () => calls.push('all-tasks'),
    openTask: target => calls.push(target),
    quit: () => calls.push('quit'),
  };
  return { calls, build: active => menu(active, callbacks) };
}
const project = { id: 'project', name: '项目' };
const task = (taskId, state, props = {}) => ({ project, taskId, state, title: taskId, ...props });

test('idle macOS menu includes clipboard collection and no counter', () => {
  const { build, calls } = fixture();
  const menu = build([task('失败记录', 'failed'), task(undefined, 'running')]);
  assert.equal(menu.title, '');
  assert.deepEqual(menu.items.map(item => item.label ?? item.type), [
    '打开 QuanDeck', '快速记一笔', '收藏剪贴板', 'separator', '退出 QuanDeck',
  ]);
  menu.items.forEach(item => item.click?.());
  assert.deepEqual(calls, ['open', 'quick-note', 'clipboard', 'quit']);
});

test('collecting the Windows clipboard is an explicit action even with no running tasks', () => {
  const { build, calls } = fixture(windowsTrayMenu);
  const menu = build([]);
  assert.deepEqual(calls, []);
  menu.items.find(item => item.label === '收藏剪贴板').click();
  assert.deepEqual(calls, ['clipboard']);
});

test('macOS menu prioritizes waiting tasks, includes reasons and opens the exact task item', () => {
  const { build, calls } = fixture();
  const menu = build([
    task('运行', 'running'), task('排队', 'queued'),
    task('授权', 'waiting_permission', { itemId: '子任务', detail: '需要确认执行权限' }),
    task('回复', 'waiting_reply', { detail: '需要补充\n出发日期' }),
    task('授权', 'waiting_reply', { itemId: '另一个子任务' }),
  ]);
  assert.equal(menu.title, ' 2');
  assert.deepEqual(menu.items.slice(4, 8).map(item => item.label), [
    '待授权 · 项目 / 授权 · 需要确认执行权限', '待回复 · 项目 / 回复 · 需要补充 出发日期',
    '运行中 · 项目 / 运行', '查看全部任务',
  ]);
  menu.items[4].click();
  menu.items[7].click();
  assert.deepEqual(calls, [{ projectId: 'project', taskId: '授权', itemId: '子任务', view: 'tasks' }, 'all-tasks']);
});

test('running and queued tasks leave the Q unbadged and exactly three tasks need no overflow item', () => {
  const { build } = fixture();
  const menu = build([task('一', 'running'), task('二', 'running'), task('三', 'queued')]);
  assert.equal(menu.title, '');
  assert.equal(menu.items.some(item => item.label === '查看全部任务'), false);
});

for (const isMac of [true, false]) test(`${isMac?'macOS':'Windows'} only rebuilds the native tray when labels or destinations change`, () => {
  const menus = [], titles = [], { calls, build } = fixture(isMac ? macTrayMenu : windowsTrayMenu);
  let builds = 0;
  const present = createTrayPresenter({
    setContextMenu: menu => menus.push(menu),
    [isMac?'setTitle':'setToolTip']: text => titles.push(text),
  }, items => { builds++; return items; }, isMac);
  for (let i=0; i<20; i++) present(build([]));
  assert.equal(builds, 1);
  if (!isMac) assert.deepEqual(menus[0][3], { label:'当前没有运行中的任务', enabled:false });
  const entry = task('a', 'running', {title:'相同标题', itemId:'1'});
  for (let i=0; i<20; i++) present(build([{...entry, detail:String(i)}]));
  assert.equal(builds, 2);
  present(build([{...entry, taskId:'b'}]));
  assert.equal(builds, 3);
  present(build([{...entry, taskId:'b', itemId:'2'}]));
  assert.equal(builds, isMac?4:3);
  menus.at(-1).find(item => item.label?.includes('相同标题')).click();
  assert.deepEqual(calls, [{projectId:'project',taskId:'b', ...(isMac && {itemId:'2',view:'tasks'})}]);
  present(build([{...entry, state:'waiting_reply', detail:'需要回复'}]));
  assert.equal(titles.at(-1), isMac?' 1':'QuanDeck · 0 运行 · 1 等我');
  const menu = build([{...entry, state:'waiting_reply',detail:'需要回复'}]);
  menu.items.splice(2,0,{label:'启用端外收藏工具栏',click() {}});
  present(menu);
  assert.equal(menus.length, isMac?6:5);
  assert.equal(builds, menus.length);
  assert.equal(titles.length, isMac?2:3);
});

test('Windows keeps the full count when only non-displayed tasks change', () => {
  const {build} = fixture(windowsTrayMenu);
  const active = Array.from({length:20}, (_, i) => task(String(i), 'running'));
  const tips = [], menus = [];
  const present = createTrayPresenter({setToolTip: s => tips.push(s), setContextMenu: menu => menus.push(menu)}, x => x, false);
  present(build(active));
  present(build([...active,task('more','waiting_reply')]));
  assert.deepEqual(tips,['QuanDeck · 20 运行 · 0 等我','QuanDeck · 20 运行 · 1 等我']);
  assert.equal(menus.length,1);
});

test('a rejected native menu can be retried', () => {
  let attempts = 0;
  const {build} = fixture();
  const present = createTrayPresenter({setTitle() {}, setContextMenu() {
    if (++attempts===1) throw Error('not ready');
  }}, items => items, true);
  assert.throws(() => present(build([])),/not ready/);
  present(build([]));
  assert.equal(attempts,2);
});
