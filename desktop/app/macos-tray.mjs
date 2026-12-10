const statuses = {
  waiting_permission: { order: 0, label: '待授权' },
  waiting_reply: { order: 1, label: '待回复' },
  running: { order: 2, label: '运行中' },
  queued: { order: 3, label: '排队中' },
};
const taskLimit = 3;

export function macTrayMenu(active, { open, quickNote, openTasks, openTask, quit }) {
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
  const items = [
    { label: '打开 QuanDeck', click: open },
    { label: '快速记一笔', click: quickNote },
  ];
  if (tasks.length) {
    items.push({ type: 'separator' });
    for (const entry of tasks.slice(0, taskLimit)) {
      const reason = entry.detail?.replace(/\s+/g, ' ').trim();
      const description = reason && statuses[entry.state].order < statuses.running.order
        ? ` · ${reason.length > 36 ? reason.slice(0, 35) + '…' : reason}` : '';
      items.push({
        label: `${statuses[entry.state].label} · ${entry.project.name} / ${entry.title}${description}`,
        click: () => openTask({ projectId: entry.project.id, taskId: entry.taskId, itemId: entry.itemId, view: 'tasks' }),
      });
    }
    if (tasks.length > taskLimit) items.push({ label: '查看全部任务', click: openTasks });
  }
  items.push({ type: 'separator' }, { label: '退出 QuanDeck', click: quit });
  return { title: waiting ? ` ${waiting}` : '', items };
}
