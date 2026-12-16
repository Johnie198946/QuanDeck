import { mkdtempSync, readFileSync, writeFileSync, existsSync, cpSync, rmSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLocalStore } from './local-store.mjs';
import { recoverWorkspaceMaintenance } from './storage-maintenance.mjs';

/** Runs only after --smoke-test selects fresh temporary application data. */
export async function checkMaintenance(core, store, webContents) {
  const require = (condition, message) => { if (!condition) throw new Error('Maintenance smoke: ' + message); };
  const current = (await core.load()).project.id;
  const invoke = (method, ...values) => webContents.executeJavaScript(`window.quandeckDesktop[${JSON.stringify(method)}](...${JSON.stringify(values)})`);
  require(await invoke('getCodexApprovalMode') === 'manual', 'manual approval default');
  for (const mode of ['ai', 'full', 'manual']) {
    await invoke('setCodexApprovalMode', mode);
    require(await invoke('getCodexApprovalMode') === mode && store.read('runtime.codexApprovalMode') === mode, 'approval setting round trip');
  }
  // Existing installations may have granted full access specifically to Codex.
  await invoke('setCodexApprovalMode', 'full');
  const agentModes = () => invoke('getAgentApprovalSettings');
  const modeOf = (rows, tool) => rows.find(row => row.tool === tool)?.mode;
  const separate = await agentModes();
  require(modeOf(separate, 'codex') === 'full' && modeOf(separate, 'workbuddy') === 'manual', 'existing grant stays with Codex');
  const workbuddy = separate.find(row => row.tool === 'workbuddy');
  for (const value of workbuddy.supportedModes) {
    await invoke('setAgentApprovalMode', 'workbuddy', value);
    require(modeOf(await agentModes(), 'workbuddy') === value && await invoke('getCodexApprovalMode') === 'full', 'WorkBuddy mode round trip is independent');
  }
  await invoke('setAgentApprovalMode', 'workbuddy', 'manual');
  await invoke('setAgentApprovalMode', 'codex', 'manual');
  require(await invoke('getCodexApprovalMode') === 'manual', 'both settings paths use the same stored Codex mode');
  const exported = await invoke('exportProject', current);
  require(exported.projectId === current && JSON.stringify([...exported.files].sort()) === JSON.stringify(['blackboard.md', 'ledger.md', 'project-memory.json', 'project-memory.md']), 'renderer IPC business-memory export result');
  const memory = readFileSync(path.join(exported.generation, 'project-memory.md'), 'utf8');
  const brief = JSON.parse(readFileSync(path.join(exported.generation, 'project-memory.json'), 'utf8'));
  const board = readFileSync(path.join(exported.generation, 'blackboard.md'), 'utf8');
  require(brief.project.id === current && memory.includes(brief.project.name + ' · 项目记忆') &&
    memory.includes('## 项目目标\n' + (brief.project.goal || '待补充')) &&
    memory.includes('## 去哪里查') && memory.includes('任务台账') && memory.includes('协作黑板'),
    'native project brief matches the structured goal and names both sources');
  require(board.includes(brief.project.name + ' · 协作黑板'), 'native blackboard has the same project');
  require(brief.entries.every(row => memory.includes('来源：任务 ' + row.key)),
    'native project brief retains the task keys used for handoff');
  require(!existsSync(path.join(exported.generation, 'export.json')), 'default projection excludes private audit export');
  const original = readFileSync(path.join(exported.generation, 'ledger.md'), 'utf8');
  require(original.includes(brief.project.name + ' · 项目台帐'), 'native ledger has the same project');
  writeFileSync(path.join(exported.generation, 'ledger.md'), 'changed export');
  const repaired = await invoke('exportProject', current);
  require(readFileSync(path.join(repaired.generation, 'ledger.md'), 'utf8').includes('台帐'), 'explicit IPC export repairs generated text');
  const preview = await invoke('previewEraseProject', current);
  require(preview.projectId === current && preview.token && preview.counts.projects >= 1, 'renderer IPC erasure preview');
  let rejected = false;
  try { await invoke('eraseProject', { token: 'not-a-valid-token', confirmation: current }); } catch { rejected = true; }
  require(rejected && (await core.listProjects()).some(p => p.project.id === current), 'bad erasure token rejected before dialog or mutation');

  const direct = await invoke('previewProjectDeletion', current);
  require(direct.token && direct.projectName && Number.isInteger(direct.backupCount), 'project confirmation has the native deletion scope');
  let directRejected = false;
  try { await invoke('deleteProjectPermanently', current, 'invalid-confirmation'); } catch { directRejected = true; }
  require(directRejected && (await core.listProjects()).some(p=>p.project.id===current), 'invalid project confirmation cannot delete');
  // No destructive IPC is bypassed. Test destructive mechanics in a second,
  // disposable store, while the live test project remains available to the UI.
  const sandbox = mkdtempSync(path.join(os.tmpdir(), 'quandeck-maintenance-smoke-'));
  let isolated;
  try {
    const workspace = path.join(sandbox, 'workspace'); isolated = createLocalStore(workspace);
    const snapshot = structuredClone((await core.listProjects()).find(p => p.project.id === current));
    isolated.write('quandeck.projects.v1', { schema: 1, activeProjectId: current, projects: { [current]: snapshot }, agents: [] });
    const attachment = await isolated.saveAttachment(current, { name: 'smoke-only.txt', bytes: Buffer.from('temporary smoke evidence') });
    const backup = path.join(sandbox, 'backup'); isolated.backup(backup);
    const oldCopy = path.join(sandbox, 'old-copy'); cpSync(backup, oldCopy, { recursive: true });
    const plan = isolated.previewEraseProject(current); isolated.eraseProject({ token: plan.token, confirmation: current });
    require(!isolated.read('quandeck.projects.v1').projects[current] && !existsSync(backup), 'isolated erasure removes project and managed backup');
    require(!existsSync(path.join(workspace, 'attachments', current, attachment.id)), 'isolated attachment erased');
    const recovery = isolated.prepareRestore(oldCopy); isolated.close(); isolated = null; recoverWorkspaceMaintenance(workspace); isolated = createLocalStore(workspace);
    require(!isolated.read('quandeck.projects.v1').projects[current] && recovery.replayedErasureCount === 1, 'erasure survives old-copy restoration');
    require(existsSync(recovery.rollbackPoint), 'verified restore retained rollback point');
  } finally { isolated?.close(); rmSync(sandbox, { recursive: true, force: true }); }
  const projectViews = path.join(store.directory, 'projections', current);
  require(readdirSync(projectViews).filter(name => /^[a-f0-9]{64}$/.test(name)).length <= 20, 'bounded generated views');
  return { ok: true, ipcCodexApprovalModes: true, ipcAgentApprovalModes: true, ipcExport: true, ipcRepair: true, ipcErasePreview: true, ipcInvalidEraseRejected: true, ipcProjectDeletePreview: true, ipcInvalidProjectDeleteRejected: true, isolatedErasure: true, restoredErasureReplay: true, nativeConfirmationBypassed: false, usesUserData: false };
}
