import assert from 'node:assert/strict';
import test from 'node:test';
import { macTrayMenu } from './app/macos-tray.mjs';

function fixture() {
  const calls = [];
  const callbacks = {
    open: () => calls.push('open'),
    quickNote: () => calls.push('quick-note'),
    openTasks: () => calls.push('all-tasks'),
    openTask: target => calls.push(target),
    quit: () => calls.push('quit'),
  };
  return { calls, build: active => macTrayMenu(active, callbacks) };
}
const project = { id: 'project', name: '项目' };
const task = (taskId, state, props = {}) => ({ project, taskId, state, title: taskId, ...props });

test('idle macOS menu has only its three actions and no counter', () => {
  const { build, calls } = fixture();
  const menu = build([task('失败记录', 'failed'), task(undefined, 'running')]);
  assert.equal(menu.title, '');
  assert.deepEqual(menu.items.map(item => item.label ?? item.type), [
    '打开 QuanDeck', '快速记一笔', 'separator', '退出 QuanDeck',
  ]);
  menu.items.forEach(item => item.click?.());
  assert.deepEqual(calls, ['open', 'quick-note', 'quit']);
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
  assert.deepEqual(menu.items.slice(3, 7).map(item => item.label), [
    '待授权 · 项目 / 授权 · 需要确认执行权限', '待回复 · 项目 / 回复 · 需要补充 出发日期',
    '运行中 · 项目 / 运行', '查看全部任务',
  ]);
  menu.items[3].click();
  menu.items[6].click();
  assert.deepEqual(calls, [{ projectId: 'project', taskId: '授权', itemId: '子任务', view: 'tasks' }, 'all-tasks']);
});

test('running and queued tasks leave the Q unbadged and exactly three tasks need no overflow item', () => {
  const { build } = fixture();
  const menu = build([task('一', 'running'), task('二', 'running'), task('三', 'queued')]);
  assert.equal(menu.title, '');
  assert.equal(menu.items.some(item => item.label === '查看全部任务'), false);
});
