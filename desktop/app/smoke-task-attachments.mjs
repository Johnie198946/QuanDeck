import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { prepareTaskFiles } from './task-attachments.mjs';
import { createLocalStore } from './local-store.mjs';

/** Real preload IPC upload and SQLite metadata, isolated installer user data only. */
export async function checkTaskAttachments(core, store, webContents, keys) {
  const require = (value, message) => { if (!value) throw new Error('Task attachment smoke: ' + message); };
  const wait = async (predicate, step) => {
    for (let attempt = 0; attempt < 100; attempt++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 100)); }
    throw new Error('Task attachment smoke: timeout waiting for ' + step);
  };
  const project = await core.createProject({ name: '安装验证 · 任务附件' });
  require(project.ok, 'project creation');
  const id = project.projectId;
  const uploaded = await webContents.executeJavaScript(`window.quandeckDesktop.saveAttachment(${JSON.stringify(id)}, { name: '任务资料.txt', type: 'text/plain', bytes: new TextEncoder().encode('installer attachment bytes').buffer })`);
  require(uploaded.id && uploaded.size === 26, 'real preload upload');
  const created = await webContents.executeJavaScript(`window.quandeckDesktop.command('createTaskWithAttachments', ['核对任务资料', [${JSON.stringify(uploaded)}], ${JSON.stringify(id)}])`);
  require(created.ok && created.taskId, 'create task with attachment through IPC');
  const snapshot = (await core.listProjects()).find(value => value.project.id === id);
  require(snapshot.tasks[created.taskId].attachments[0].id === uploaded.id, 'task metadata');
  const reveal = (projectId, fileId) => webContents.executeJavaScript(
    `window.quandeckDesktop.revealProjectAttachment(${JSON.stringify(projectId)},${JSON.stringify(fileId)}).then(()=>true,()=>false)`);
  require(await reveal(id, uploaded.id), 'registered file can be located');
  require(!await reveal('other-project', uploaded.id), 'unrelated attachment lookup denied');
  require(!await reveal(id, '../outside'), 'external path denied');
  // The journal mounts attachment controls on first expansion. Open only the
  // task created above, even if a different row has the same attachment count.
  const row = `Array.from(document.querySelectorAll('.qd-task[data-task]')).find(el => el.dataset.task === ${JSON.stringify(created.taskId)})`;
  await wait(() => webContents.executeJavaScript(`(() => {
    const title = ${row}?.querySelector('button[aria-label="查看任务详情：核对任务资料"]');
    if (!title?.getClientRects().length) return false;
    if (title.getAttribute('aria-expanded') === 'false') title.click();
    return true;
  })()`), 'task in journal');
  await wait(() => webContents.executeJavaScript(`(() => {
    const buttons = ${row}?.querySelectorAll('details[open] button:enabled') ?? [];
    const attachment = Array.from(buttons).find(button => button.textContent.trim() === '附件 1');
    if (!attachment?.getClientRects().length) return false;
    attachment.click();
    return true;
  })()`), 'attachment button in expanded task');
  await wait(() => webContents.executeJavaScript(`document.querySelector('dialog[open] .qd-task-attachment-download')?.textContent.includes('任务资料.txt')`), 'attachment in open panel');
  const atRest = await readFile(store.attachmentFilePath(id, uploaded.id));
  require(!atRest.includes('installer attachment bytes'), 'attachment encrypted on disk');
  const reopened = createLocalStore(store.directory, keys);
  try {
    require(reopened.read('quandeck.projects.v1').projects[id].tasks[created.taskId].attachments[0].id === uploaded.id, 'SQLite reopened metadata');
    require((await reopened.attachment(id, uploaded.id)).toString() === 'installer attachment bytes', 'reopened attachment bytes');
  } finally { reopened.close(); }
  let denied = false; try { await store.attachment('other-project', uploaded.id); } catch { denied = true; }
  require(denied, 'cross-project read rejected');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'quandeck-attachment-smoke-'));
  try {
    const binding = { connectionId: 'attachment-smoke', projectPath: directory };
    const scoped = { ...snapshot, runtimeConnections: { smoke: binding } };
    const paths = await prepareTaskFiles(store, scoped, binding, { projectId: id, taskId: created.taskId, connectionId: binding.connectionId, ids: [uploaded.id] });
    require(paths.length === 1 && (await readFile(paths[0].path, 'utf8')) === 'installer attachment bytes', 'Agent-readable copy');
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  const panel = 'dialog[open][aria-label="任务附件"]';
  const remove = panel + ' button[aria-label="移除任务附件 任务资料.txt"]';
  const confirm = panel + ' dialog[open]';
  const select = selector => `document.querySelector(${JSON.stringify(selector)})`;
  const openRemoval = async () => {
    await webContents.executeJavaScript(`${select(remove)}.click()`);
    await wait(() => webContents.executeJavaScript(`(() => {
      const dialog = ${select(confirm)};
      return dialog?.innerText.includes('任务资料.txt') && dialog.querySelector('h2')?.textContent === '移除附件？' &&
        dialog.contains(document.activeElement) && document.activeElement.textContent === '取消';
    })()`), 'removal confirmation with safe default');
  };
  await openRemoval();
  await webContents.executeJavaScript('document.activeElement.click()');
  await wait(() => webContents.executeJavaScript(`!${select(confirm)} && !!${select(remove)}`), 'attachment after cancellation');
  require((await core.load()).tasks[created.taskId].attachments[0]?.id === uploaded.id, 'cancellation preserves attachment');
  await openRemoval();
  await webContents.executeJavaScript(`Array.from(${select(confirm)}.querySelectorAll('button')).find(b => b.textContent === '移除').click()`);
  await wait(async () => !(await core.load()).tasks[created.taskId].attachments.length, 'persisted removal');
  await wait(() => webContents.executeJavaScript(`(() => {
    const dialog = ${select(panel)};
    return dialog && !${select(confirm)} && !dialog.querySelector('li, [role=alert], [aria-busy=true]') &&
      !!dialog.querySelector('button[aria-label="关闭任务附件"]:enabled') &&
      Array.from(dialog.querySelectorAll('button:enabled')).some(b => b.textContent === '上传附件');
  })()`), 'empty attachment panel ready for upload');
  require((await store.attachment(id, uploaded.id)).length === 26, 'retain dispatched attachment history');
  return { ok: true, ipcUpload: true, persisted: true, reopenedBytes: true, projectIsolation: true, agentReadable: true, cancellationPreservesAttachment: true, detachPreservesBytes: true, rendered: true };
}
