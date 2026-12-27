const statuses = {
  waiting_permission: { order: 0, label: '待授权' },
  waiting_reply: { order: 1, label: '待回复' },
  running: { order: 2, label: '运行中' },
  queued: { order: 3, label: '排队中' },
};
const taskLimit = 3;

export function macTrayMenu(active, { open, quickNote, collectClipboard, openTasks, openTask, quit }) {
  const byTask = new Map();
  for (const entry of active) {
    const status = statuses[entry.state];
    if (!entry.taskId || !status) continue;
    const key = JSON.stringify([entry.project.id, entry.taskId]);
    const existing = byTask.get(key);
    if (!existing || status.order < statuses[existing.state].order) byTask.set(key, entry);
  }
  const tasks = [...byTask.values()].sort((a, b) => statuses[a.state].order - statuses[b.state].order);
  const waiting = tasks.filter(entry => statuses[entry.state].order < statuses.running.order).length;
  const targets = [];
  const items = [
    { label: '打开 QuanDeck', click: open },
    { label: '快速记一笔', click: quickNote },
    { label: '收藏剪贴板', click: collectClipboard },
  ];
  if (tasks.length) {
    items.push({ type: 'separator' });
    for (const entry of tasks.slice(0, taskLimit)) {
      const reason = entry.detail?.replace(/\s+/g, ' ').trim();
      const description = reason && statuses[entry.state].order < statuses.running.order
        ? ` · ${reason.length > 36 ? reason.slice(0, 35) + '…' : reason}` : '';
      const target = { projectId: entry.project.id, taskId: entry.taskId, itemId: entry.itemId, view: 'tasks' };
      targets.push(target);
      items.push({
        label: `${statuses[entry.state].label} · ${entry.project.name} / ${entry.title}${description}`,
        click: () => openTask(target),
      });
    }
    if (tasks.length > taskLimit) items.push({ label: '查看全部任务', click: openTasks });
  }
  items.push({ type: 'separator' }, { label: '退出 QuanDeck', click: quit });
  return { title: waiting ? ` ${waiting}` : '', items, targets };
}

export function windowsTrayMenu(active, { open, collectClipboard, openTask, quit }) {
  const running = active.filter(s => s.state === 'running').length;
  const waiting = active.filter(s => s.state.startsWith('waiting')).length;
  const targets = [];
  const items = [{ label: '打开 QuanDeck', click: open }, { label: '收藏剪贴板', click: collectClipboard }, { type: 'separator' }];
  for (const entry of active.slice(0, 20)) {
    const status = entry.state.startsWith('waiting') ? '● 等我' : entry.state === 'queued' ? '排队' : '运行';
    const target = { projectId: entry.project.id, taskId: entry.taskId };
    targets.push(target);
    items.push({ label: `${status} · ${entry.project.name} / ${entry.title}`, click: () => openTask(target) });
  }
  if (!active.length) items.push({ label: '当前没有运行中的任务', enabled: false });
  items.push({ type: 'separator' }, { label: '退出 QuanDeck', click: quit });
  return { title: `QuanDeck · ${running} 运行 · ${waiting} 等我`, items, targets };
}

// Comparing labels alone can leave a click pointing to a replaced task with
// the same name. Keep just the bounded visible menu and its click destinations.
export function createTrayPresenter(tray, build, isMac) {
  let signature, previousTitle;
  return ({title, items, targets}) => {
    if (title !== previousTitle) {
      if (isMac) tray.setTitle(title);
      else tray.setToolTip(title);
      previousTitle = title;
    }
    const next = JSON.stringify([items, targets]);
    if (next === signature) return;
    tray.setContextMenu(build(items));
    signature = next;
  };
}
