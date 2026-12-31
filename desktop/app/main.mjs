import {createTripGuideReader} from './trip-guide.mjs';
import {matchPlacePhotos} from './place-photo-match.mjs';
import {createSharedPreview,shareThumbnail} from './shared-preview.mjs';
import {configureBrowserRule} from './ego-browser-rules.mjs';
import {createAgentToolkit} from './agent-toolkit.mjs';
import { installedVersionNotice, windowUpdates } from './window-updates.mjs';
import {createRedNoteReader} from './share-browser.mjs';
import {createMarkdownVault} from './markdown-vault.mjs';
import {createPlacePhotos,createPhotoDelivery} from './travel-place-photos.mjs';
import {streetPreview} from './travel-street-photos.mjs';
import {createOpenPlaces} from './travel-open-mcp.mjs';
import {placeSources} from './travel-sources.mjs';
import {localNamedCatalog} from './travel-place-groups.mjs';
import { registerMapService } from './map-service.mjs';
import {createTripMapSync} from './trip-map-sync.mjs';
import {createCoverSearch,createVenueSearch} from './travel-cover-browser.mjs';
import {createTurnCovers,discoveryAlbums,loadIdeaAlbum} from './travel-idea-photos.mjs';
import { cancelMacCover, chooseMacCover, pickNotePhotos } from './mac-cover-panel.mjs';
import { boundSelectionToolbar, macSelectionHelper, observeExternalSelection, selectionPanel, selectionToolbarState, toolbarSize } from './selection-toolbar.mjs';
import { imageType } from './note-question-images.mjs';
import { captureExternalSelection, collectAccelerator, readCopiedContent, readCopiedImage } from './external-collect.mjs';
import { createTrayPresenter, macTrayMenu, windowsTrayMenu } from './tray-menu.mjs';
import { measureStorage, cleanOlderInstallers } from './storage-footprint.mjs';
import { lookupFlightReferences } from './flight-booking.mjs';
import {findGuidePhotos} from './guide-photos.mjs';
import { activityReviewKey, createActivityReview, removedNoteActivity, removedProjectActivity, stripActivitySources } from './activity-review.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createClientInstallEvidence } from './client-install-evidence.mjs';
import { createCriterionVisualReviewer } from './criterion-visual-review.mjs';
import { deleteProjectPermanently } from './project-deletion.mjs';
import { createProjectWorkspacePreparer } from './project-workspace.mjs';
import { createProjectFolders } from './project-folders.mjs';
import { createResultContinuationFiles } from './result-continuation-files.mjs';
import { createSpecAttachmentImporter } from './spec-attachment-import.mjs';
import { createDeliveryFileVerifier, createManualDeliveryFileVerifier } from './delivery-file-verifier.mjs';
import { createAgendaNotifier, createRunNotices, reminderMessage } from './agenda-notifier.mjs';
import { createRunWorkflow } from './run-workflow.mjs';
import { createProjectFileAccess } from './note-project-source.mjs';
import { planNoteSubprojects, createNoteTaskAnalyzer, intakeAttachments, previewIntakeImage, selectTaskIntakeSource } from './note-task-intake.mjs';
import { projectResearchPrompt, relayProjectChat } from './note-project-research.mjs';
import {travelMemoryPacket,studioWritingMemory} from './note-project-research.mjs';
import {temporaryConversations} from './temporary-conversation.mjs';
import { changedTodoProgress, changedRecordProjects, changedAnalysisNotes, projectMemoryLocations, readSelectedGitOrigin, syncNotebookMemory } from './project-memory-sync.mjs';
import { relayNoteQuestion } from './knowledge-source.mjs';
import { createTaskWebPreview } from './task-web-preview.mjs';
import { createTransitPlanner } from './google-transit-planner.mjs';
import { createKnowledgeFileReader, travelUploadText } from './knowledge-attachment-text.mjs';
import { readHotelPlatformPage } from './canvas-hotel-check.mjs';
import { createCanvasWorkflowRunner } from './canvas-workflow.mjs';
import { createCanvasMethodRunner, readGoogleMethod } from './canvas-method.mjs';
import { createMethodImporter } from './method-import.mjs';
import { createInspirationExtractor } from './inspiration-extractor.mjs';
import {createNoteFollower,preserveFollows} from './note-follow.mjs';
import { configuredAnalysisConnection, configuredRelayConnection, selectedChatConnection, isAnalysisReceipt, createAssistantRequests, askOnPort, askWorkspaceChat, workspaceSourceGuard } from './assistant-protocol.mjs';
import { createKnowledgeGraphGenerator, scheduleKnowledgeReviews } from './knowledge-graph-agent.mjs';
import { shareKnowledgeNote } from './knowledge-sharing.mjs';
import { createProjectOutcomeOrganizer } from './project-outcome.mjs';
import { createProjectUnderstanding } from './project-understanding.mjs';
import { createTaskBriefReader } from './task-brief-agent.mjs';
import { createProjectBriefDistiller } from './project-brief-agent.mjs';
import { createResultCoverService } from './note-result-cover.mjs';
import { createNotePictureAnalyzer } from './note-picture-analysis.mjs';
import { createProjectMaterialDistiller } from './project-material-insight.mjs';
import { createTaskCompare } from './task-compare.mjs';
import electron, { app, BrowserWindow, clipboard, dialog, ipcMain, net, protocol, shell, Tray, Menu, nativeImage, Notification } from 'electron';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { readFile, writeFile, readdir, realpath, stat, lstat, unlink, mkdtemp, rm } from 'node:fs/promises';
import { gatewayCall, createBridgeServer, createBridgeService, findBinary, connectWorkBuddy } from './agent-bridge.mjs';
import { protectDraft } from './secure-envelope.mjs';
import { createOnlineClient } from './online-client.mjs';
import { createRecommendationCatalog } from './travel-recommendations.mjs';
import { travelRequest } from './travel-topics.mjs';
import { placeReader,queryPlaces } from './travel-search.mjs';
import { createDeviceKeys } from './device-keys.mjs';
import { openProtectedStore } from './workspace-protection.mjs';
import { decodeApplePhoto, previewOwnedAttachment, knowledgeAttachment, watchNotePictures, previewKnowledgeAttachment, createAttachmentPreview, previewTaskAttachment, previewOutputAttachment, previewDiscussionAttachment, PREVIEW_EXTENSIONS } from './attachment-preview.mjs';
import { prepareTaskFiles, prepareContextFiles } from './task-attachments.mjs';
import { createProjectionPreparer } from './projection-worker.mjs';
import { preparedProjectionAdapter, storageDigest, createCoalescedDrain, writeWorkspaceExport } from './storage-maintenance.mjs';
import { createAgentApprovalSettings } from './runtime/agent-approval-settings.mjs';
import { publicApprovalChoices } from './runtime/approval-options.mjs';
import { createContextAccess } from './runtime/context-access.mjs';
import { openCodexDesktop, codexThreadUrl } from './runtime/codex-source.mjs';
import { projectConnectionForRun } from './project-connection.mjs';

protocol.registerSchemesAsPrivileged([{ scheme: 'quandeck', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
// An opt-in Mapillary client token is native-only. Never inherit it in an
// Agent, MCP process, renderer or another tool launched by the desktop app.
const streetToken=process.env.QUANDECK_MAPILLARY_CLIENT_TOKEN;
delete process.env.QUANDECK_MAPILLARY_CLIENT_TOKEN;
const directory = path.dirname(fileURLToPath(import.meta.url));
let askAgentPermission;
let window, bridge, service, protection, store, projectFolders, core, corePromise, commandNames, tray, deriveActivity, scanTimer, contextAccess, prepareProjection, specAttachmentImport, resultFiles;
const deletingProjects=new Set();
let knowledgeReviews, mapService, outcomeOrganizer, markdownVault;
const knowledgeKey = 'quandeck.personal-knowledge.v1';
const readKnowledge = () => store.read(knowledgeKey, { schema: 1, notes: [], decisions: [] });
const graphShutdown = new AbortController();
let maintenanceActive = false, quitting = false, projectionDrain, projectionTimer;
let sourceScan, lastSourceScan = 0;
function scanActiveSources() {
  if (!core || quitting || maintenanceActive || sourceScan || Date.now() - lastSourceScan < 60_000 ||
      !BrowserWindow.getFocusedWindow()?.isVisible() || electron.powerMonitor.getSystemIdleState(120) !== 'active') return;
  lastSourceScan = Date.now();
  sourceScan = core.syncTrackedSources().catch(error => broadcast('storage-error', String(error.message || error)))
    .finally(() => { sourceScan = undefined; });
}
let createProjectSnapshotSync, traySync, presentTray, agendaNotifier, activityReview, runNotices;
const trayActivity = new WeakMap();
function scheduleProjections() {
  if (quitting) return;
  clearTimeout(projectionTimer);
  projectionTimer = setTimeout(() => { void flushProjections().catch(error => broadcast('storage-error', error.message)); }, 250);
  projectionTimer.unref();
}
async function flushProjections() {
  clearTimeout(projectionTimer);
  if (!prepareProjection || maintenanceActive || quitting) return;
  projectionDrain = drainProjectionBatches();
  return projectionDrain;
}
const drainProjectionBatches = createCoalescedDrain(async () => {
    if (quitting || maintenanceActive) return;
    for (const item of store.outbox.pending('project.projection')) {
      if (quitting || maintenanceActive) break;
      if (!store.outbox.read(item.id)) continue; // a newer queued projection superseded this view
      if (item.state === 'delivering' && item.lease_until > Date.now()) continue;
      const prepared = await prepareProjection(item.project, item.payload.hash);
      if (quitting || maintenanceActive || !store.outbox.read(item.id)) continue;
      const adapter = preparedProjectionAdapter(store, item, prepared);
      const result = await store.outbox.deliver(item.id, adapter);
      if (result.state === 'unknown') broadcast('storage-error', '后台台帐导出等待重试：' + result.error);
      // Each export uses current canonical data. Yield between historical items
      // so a backlog cannot monopolize Electron's main event loop.
      await new Promise(resolve => setImmediate(resolve));
    }
});
const sources = new Map(), windows = new Map(), notified = new Set();
const preferenceKeys = ['quandeck.configured-agents.v1', 'quandeck.preferences.v1'];
const migrationKeys = ['quandeck.projects.v1', ...preferenceKeys];
app.setName('QuanDeck');
app.commandLine.appendSwitch('disk-cache-size', String(64 * 1024 * 1024));
const smokeTest = process.argv.includes('--smoke-test');
if (smokeTest || process.env.QUANDECK_TEST_DATA) {
  const smokeData = process.env.QUANDECK_TEST_DATA || process.env.QUANDECK_SMOKE_DATA || mkdtempSync(path.join(os.tmpdir(), 'quandeck-smoke-data-'));
  mkdirSync(smokeData, { recursive: true }); app.setPath('userData', smokeData);
}
const ownsInstance = app.requestSingleInstanceLock();
if (!ownsInstance) app.quit();
function isClient(contents) {
  const client = windows.get(contents);
  return !!client && !client.window.isDestroyed() && client.window.webContents === contents;
}
function requireTrusted(event) {
  if (quitting) throw new Error('应用正在退出，请稍后重新打开');
  if (!isClient(event.sender) || event.senderFrame !== event.sender.mainFrame || !event.senderFrame.url.startsWith('quandeck://app/')) throw new Error('页面来源无效');
}
function openExternal(value) {
  try { const url = new URL(value); if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) void shell.openExternal(url.href); } catch {}
}
function broadcast(name, value) {
  if(name==='knowledge-changed')noteFollower?.changed();
  for (const {send} of windows.values()) send(name, value);
}
function prepareWindow(options) {
  if (quitting) throw new Error('应用正在退出');
  const w = new BrowserWindow({ backgroundColor: '#040b1b', show: false, ...options,
    webPreferences: { ...(smokeTest && { disableHtmlFullscreenWindowResize: true }), preload: path.join(directory, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const contents = w.webContents;
  windows.set(contents, {window: w, send: windowUpdates(w)});
  w.on('closed', () => windows.delete(contents));
  if (!smokeTest) w.on('focus', scanActiveSources);
  let lastRecovery = 0, hangStarted = 0;
  const recordIncident = (kind, details = {}) => {
    try { store?.write('runtime.last-renderer-' + kind, {at:new Date().toISOString(), version:app.getVersion(), ...details}); }
    catch (error) { console.warn('窗口诊断未能保存', error.message); }
  };
  w.on('unresponsive', () => {
    if (quitting || hangStarted) return;
    hangStarted = Date.now();
    recordIncident('hang', {startedAt:hangStarted});
  });
  w.on('responsive', () => {
    if (!hangStarted) return;
    recordIncident('hang', {startedAt:hangStarted, durationMs:Date.now()-hangStarted});
    hangStarted = 0;
  });
  w.webContents.on('render-process-gone', (_event, {reason, exitCode}) => {
    if (quitting || w.isDestroyed() || reason === 'clean-exit') return;
    recordIncident('exit', {reason, exitCode});
    // The renderer is already gone. Give the existing window one recovery
    // attempt while the main process continues to own its tasks and storage.
    if (!['crashed','oom','abnormal-exit','killed'].includes(reason) || Date.now()-lastRecovery < 60_000) return;
    lastRecovery = Date.now();
    hangStarted = 0;
    w.webContents.reload();
  });
  const publishWindowState = () => { if (!w.isDestroyed()) w.webContents.send('window-state', { maximized: w.isMaximized(), fullscreen: w.isFullScreen() }); };
  for (const name of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) w.on(name, publishWindowState);
  w.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (event, url) => { if (!url.startsWith('quandeck://app/')) { event.preventDefault(); openExternal(url); } });
  w.once('ready-to-show', () => { if (!smokeTest && !quitting && !w.isDestroyed()) w.show(); }); return w;
}
const checkInstalledVersion = app.isPackaged && !smokeTest && installedVersionNotice(app.getVersion(),
  () => readFile(path.join(app.getAppPath(), 'package.json'), 'utf8'),
  async ({running, version}) => {
    if (quitting || !window || window.isDestroyed() || !window.isFocused()) return false;
    await dialog.showMessageBox(window, {
      type: 'info', buttons: ['知道了'], message: '重新打开 QuanDeck 后，新版本才会生效',
      detail: '当前窗口仍在运行 ' + running + '，本机已安装 ' + version +
        '。请等任务结束并保存内容后，' + (process.platform === 'darwin' ? '按 ⌘Q 完全退出' : '从系统托盘退出') +
        '，再打开 QuanDeck。只关闭窗口会保留原来的进程。'
    });
    return true;
  });
let mainReady;
function createWindow() {
  if (quitting) return;
  window = prepareWindow({ width: 1440, height: 960, minWidth: 680, minHeight: 560, title: 'QuanDeck' });
  if (checkInstalledVersion) window.on('focus', checkInstalledVersion);
  mainReady = window.loadURL('quandeck://app/');
  return mainReady;
}
async function showMain(target, channel = 'navigate') {
  if (quitting) return;
  if (!window || window.isDestroyed()) createWindow();
  // A second collection can arrive during loadURL, before preload can
  // buffer it. All callers must wait on the same renderer load.
  const opened = window;
  await mainReady;
  if (quitting || !opened || opened !== window || opened.isDestroyed()) return;
  if (!smokeTest) {
    if (process.platform==='darwin' && app.dock && !app.dock.isVisible()) await app.dock.show();
    if (quitting || opened !== window || opened.isDestroyed()) return;
    if (window.isMinimized()) window.restore(); window.show(); window.focus();
  }
  if (target) window.webContents.send(channel, target);
}
async function openRun(runId, targetSessionId) {
  if (quitting) return;
  service.runtime.read(runId);
  const sourceKey = `${runId}:${targetSessionId || ''}`;
  let w = sources.get(sourceKey);
  if (w && !w.isDestroyed()) { w.show(); w.focus(); return; }
  w = prepareWindow({ width: 1180, height: 880, minWidth: 560, minHeight: 480, title: 'QuanDeck · Agent 会话' });
  sources.set(sourceKey, w); w.on('closed', () => sources.delete(sourceKey));
  await w.loadURL(`quandeck://app/?run=${encodeURIComponent(runId)}${targetSessionId ? '&child=' + encodeURIComponent(targetSessionId) : ''}`);
}
function projectFilesForResearch(request) {
  const id = request.projectId;
  const directory = request.projectResearch && store.discussionSourceDirectory(id);
  if (!directory || request.tool !== 'codex') return;
  return createProjectFileAccess({
    projectId: id, directory,
    isCurrent: () => !quitting && !maintenanceActive && !deletingProjects.has(id) &&
      !store.isProjectErased(id) && store.discussionSourceDirectory(id) === directory,
  });
}

function syncProjectLocation(snapshot, directory = store.discussionSourceDirectory(snapshot.project.id), gitOrigin) {
  const projectId=snapshot.project.id;
  if (!projectId || snapshot.project.deletedAt || deletingProjects.has(projectId)) return;
  const locations=projectMemoryLocations(snapshot,directory,gitOrigin);
  if (JSON.stringify(locations)===JSON.stringify(snapshot.project.memoryLocations)) return;
  core.mutateRuntimeProject(projectId, draft => {
    if (locations) draft.project.memoryLocations = locations;
    else delete draft.project.memoryLocations;
  });
}

let refreshTodoProgress,noteFollower,writeFollowKnowledge;
const followWrite=Symbol('follow-write');
async function ensureCore() {
  if (quitting) throw new Error('应用正在退出，请稍后重新打开');
  if (!corePromise) corePromise = (async () => {
    globalThis.localStorage = store.storage;
    const module = await import('./workdeck-core.mjs'); prepareProjection = createProjectionPreparer(store.file,new Map([[protection.id,protection.keys.get(protection.id)]]));
    contextAccess = await createContextAccess({ read: async request => {
      if (maintenanceActive || deletingProjects.has(request.projectId)) throw new Error('该项目正在维护，暂不可读取');
      const snapshot = await core.getProjectSnapshot(request.projectId);
      if (!snapshot) throw new Error('项目不存在');
      return core.readEvidenceForAgent(request, { runId: request.runId, claimEpoch: request.claimEpoch });
    } });
    commandNames = new Set(module.BUSINESS_COMMANDS); deriveActivity = module.deriveProjectActivity; createProjectSnapshotSync = module.createProjectSnapshotSync;
    const verifyDeliveryFiles = createDeliveryFileVerifier({ snapshot: async id => await core.getProjectSnapshot(id), readRun: id => service.runtime.read(id), store,
      decodeImageSize: bytes => nativeImage.createFromBuffer(bytes).getSize() });
    const driver = Object.assign(Object.create(service.runtime), { relayTasks: true, verifyDeliveryFiles,
      dispatchProfiles() {
        const {profiles}=module.reusableAgentProfiles(store.read('quandeck.configured-agents.v1',[]));
        return module.dispatchableProfiles(profiles,service.listConnections().connections).map(profile=>{
          const {agentId,tool,connectionId,capabilities}=profile;
          const id=agentId || tool;
          // Bind eligibility to this application profile, never a renderer label or a project cache.
          const revision=createHash('sha256').update(JSON.stringify([id,tool,connectionId,profile.provider,
            profile.model,profile.dshModelSource,profile.binary,profile.nodePath,profile.codexSystemProxy])).digest('hex');
          return {id,tool,connectionId,capabilities,profileRevision:revision};
        });
      },
      verifyReviewScreenshots:async(projectId,files)=>{
        if(files.length>20)throw Error('最多可随验收发送 20 张截图。');
        for(const file of files){
          if(!file || !/^delivery-[a-f0-9]{64}$/.test(file.id) ||
              !['image/png','image/jpeg','image/webp','image/gif'].includes(file.type) ||
              !Number.isSafeInteger(file.size) || file.size<1 || file.size>25*1024*1024 ||
              !/^[a-f0-9]{64}$/.test(file.sha256))throw Error('验收截图信息无效。');
          const bytes=await store.attachment(projectId,file.id);
          if(bytes.length!==file.size || createHash('sha256').update(bytes).digest('hex')!==file.sha256 ||
              nativeImage.createFromBuffer(bytes).isEmpty())throw Error('验收截图内容与保存的文件不一致。');
        }
      },
      readRelayBrief: (snapshot,taskId,itemId) => module.readTaskRelayBrief(snapshot,store.read("quandeck.personal-knowledge.v1",{schema:1,notes:[],decisions:[]}),taskId,itemId),
      readTaskBrief: (snapshot,taskId,itemId,required) => module.readWorkbenchTaskBrief(snapshot,store.read('quandeck.personal-knowledge.v1',{schema:1,notes:[],decisions:[]}),taskId,itemId,required),
      prepareBriefFiles: async (input,files) => {
        const snapshot=await core.getProjectSnapshot(input.projectId);
        const connection=projectConnectionForRun(snapshot,input.connectionId,input.taskId,input.workItemId);
        return prepareTaskFiles(store,snapshot,connection,{...input,ids:files.map(file=>file.id)},files);
      },
      ...createClientInstallEvidence({ installedPath: app.isPackaged ? app.getAppPath() : undefined, readRun: id => service.runtime.read(id), store }),
      reviewCriterionEvidence: createCriterionVisualReviewer({
        readSavedDeliverable: (snapshot, taskId, itemId) => module.readWorkbenchTaskBrief(snapshot,
          store.read('quandeck.personal-knowledge.v1', {schema:1,notes:[],decisions:[]}), taskId, itemId)
          ?.context.sections.find(section => section.section === '输出物' && section.version > 0)?.text,
        readProject: id => store.readProject(id), readRun: id => service.runtime.read(id), readAttachment: (project, id) => store.attachment(project, id),
        assist: input => service.runtime.assist(input),
        compactImage: ({bytes, mime}) => {
          if (bytes.length <= 1024 * 1024) return 'data:' + mime + ';base64,' + bytes.toString('base64');
          const image = nativeImage.createFromBuffer(bytes);
          if (image.isEmpty()) throw Error('图片无法解码');
          const {width, height} = image.getSize(), ratio = Math.min(1, 2000 / Math.max(width, height));
          const scaled = ratio === 1 ? image : image.resize({width:Math.round(width*ratio),height:Math.round(height*ratio),quality:'best'});
          return 'data:image/jpeg;base64,' + scaled.toJPEG(88).toString('base64');
        },
      }),
      onReviewError: detail => broadcast('storage-error', '关联复核暂缓：' + detail), contextAccess: (binding,grants) => contextAccess.instructions(binding,grants), prepareAttachments: async input => {
      const snapshot = await core.getProjectSnapshot(input.projectId);
      const binding = projectConnectionForRun(snapshot, input.connectionId,input.taskId,input.workItemId);
      if (input.reviewInput) {
        if (input.workItemId) throw Error('关联复核附件只供已登记的任务使用');
        const pinned = module.reviewFilesForDispatch(snapshot,input.taskId,input.reviewInput);
        const allowed = [...(snapshot.project.attachments ?? []), ...(snapshot.tasks[input.taskId].attachments ?? []), ...pinned];
        return prepareTaskFiles(store,snapshot,binding,input,allowed);
      }
      return prepareTaskFiles(store, snapshot, binding, input);
    }, prepareReceiptFiles: async input => {
      const snapshot = await core.getProjectSnapshot(input.projectId);
      if (!snapshot) throw Error('材料归属项目已移除');
      const binding = projectConnectionForRun(snapshot,input.connectionId,input.taskId,input.workItemId);
      const owned = module.projectReceiptFiles(snapshot,input.taskId,input.workItemId);
      const reader = {
        isProjectErased:id=>store.isProjectErased(id),
        attachment:(_project,id)=>{
          if (!module.projectReceiptFiles(snapshot,input.taskId,input.workItemId).some(file=>file.id===id))
            throw Error('这份材料的任务引用已移除');
          return store.attachment(knowledgeFiles,id);
        },
      };
      return prepareTaskFiles(reader,snapshot,binding,input,owned);
    }, prepareSourceAttachments: async input => {
      const snapshot = await core.getProjectSnapshot(input.projectId);
      const binding = projectConnectionForRun(snapshot, input.connectionId,input.taskId,input.workItemId);
      const context=module.buildContextPackage(structuredClone(snapshot),module.taskKey(input.taskId,input.workItemId),{reviewSubmissionId:input.reviewSubmissionId});
      return prepareContextFiles(store,snapshot,binding,input,context);
    } });
    const localSource = new module.LocalWorkdeckDataSource({progressNotes:()=>readKnowledge().notes, readEvidenceAttachment:(projectId,id)=>store.attachment(projectId,id), managedWorkspace:projectFolders.directory, isManagedWorkspace:projectFolders.automatic, verifyOutputAttachments:createManualDeliveryFileVerifier(store), storeProjectFile:(projectId,file)=>store.saveAttachment(projectId,file), removeProjectFile:(projectId,fileId)=>store.removeAttachment(projectId,fileId), prepareProjectWorkspace:createProjectWorkspacePreparer({checkWorkspace:projectFolders.checkWorkspace, records:()=>store.read('quandeck.configured-agents.v1', []), profiles:module.reusableAgentProfiles, testConnection:input=>service.test(input), projects:async()=>core.listProjects()})});
    refreshTodoProgress=()=>localSource.refreshTodoProgress();
    core = module.createRuntimeDataSource(localSource, driver);
    refreshTodoProgress();
    resultFiles = createResultContinuationFiles({
      snapshot: id => core.getProjectSnapshot(id),
      findSource: module.findResultContinuation,
      readRun: id => service.runtime.read(id),
      store,
    });
    specAttachmentImport = createSpecAttachmentImporter({
      snapshot: async id => await core.getProjectSnapshot(id),
      readRun: id => service.runtime.read(id), attachment: (projectId, attachmentId) => store.attachment(projectId, attachmentId),
      candidates: module.listSpecAttachmentCandidates, record: module.recordSpecAttachmentImport,
      mutate: (id, operation) => { if (maintenanceActive || deletingProjects.has(id)) throw new Error("该项目正在维护，请稍后重试"); return core.mutateRuntimeProject(id, operation); },
    });
    if (!smokeTest) {
      noteFollower=createNoteFollower({
        domain:module,read:()=>store.storage.getItem(knowledgeKey),compare:(before,value)=>writeFollowKnowledge(before,value,followWrite),
        connection:agentId=>configuredRelayConnection(module.reusableAgentProfiles(store.read('quandeck.configured-agents.v1',[])).profiles,
          service.exportConnections(),agentId),
        project:id=>!deletingProjects.has(id)&&store.hasLiveProject(id)?store.readProject(id):undefined,
        assist:(request,signal)=>service.runtime.assist(request,undefined,{signal:AbortSignal.any([graphShutdown.signal,signal]),askAgentPermission}),
        enabled:()=>!!askAgentPermission&&!quitting&&!maintenanceActive,
        onError:()=>broadcast('storage-error','笔记跟进暂时中断，请重新打开客户端检查。'),
        notify:()=>{
          if(Notification.isSupported()&&store.read('quandeck.preferences.v1',{}).notifications!==false&&!window?.isFocused()){
            const notice=new Notification({title:'笔记跟进',body:'有新的建议待确认，可在任务中心查看。',silent:true});
            notice.on('click',()=>void showMain());notice.show();
          }
        }
      });
      electron.powerMonitor.on('resume',noteFollower.changed);
      const key = 'quandeck.agenda-reminders.v1';
      agendaNotifier = createAgendaNotifier({
        projectEntries: module.scheduleEntries, evaluate: module.agendaReminders,
        readLedger: () => store.read(key, {}), writeLedger: ledger => store.write(key, ledger),
        enabled: () => !quitting && !maintenanceActive && Notification.isSupported() && store.read('quandeck.preferences.v1', {}).notifications !== false,
        notify: (alerts, time, silent) => {
          const notice = new Notification({...reminderMessage(alerts, time), silent});
          notice.on('click', () => { void showMain().then(() => {
            if (window && !window.isDestroyed()) window.webContents.send('agenda-reminder-clicked');
          }); });
          notice.show();
          return notice;
        },
        onError: error => broadcast('storage-error', '日程提醒暂时无法发送：' + error.message),
      });
      agendaNotifier.setNotes(store.read('quandeck.personal-knowledge.v1', { notes: [] }).notes);
      electron.powerMonitor.on('resume', agendaNotifier.check);
      activityReview = createActivityReview({
        store, readLibrary: () => store.read('quandeck.personal-knowledge.v1', { notes: [], decisions: [] }),
        boards: module.methodBoards, projects: () => core.listProjects(), entries: module.scheduleEntries,
        reconcileRows: module.reconcileRecapRows, extraFacts: module.dailyRecapEvidence, noteEdits: module.reportNoteEdits,
        online: () => net.isOnline(),
        dateInZone: module.dateInZone, dayBounds: module.dayBounds, nextDate: module.nextDate, scheduleDate: module.scheduleDate,
        connection: () => configuredAnalysisConnection(store.read('quandeck.configured-agents.v1', []), service.exportConnections(), store.defaultAgentId() || undefined),
        assist: request => service.runtime.assist(request),
        enabled: () => !quitting && !maintenanceActive && !deletingProjects.size,
        changed: () => broadcast('activity-review-changed', null),
      });
      electron.powerMonitor.on('resume', activityReview.reconnect);
      void activityReview.check();
    }
    outcomeOrganizer = createProjectOutcomeOrganizer({
      domain: module, automatic: !smokeTest,
      resume: store.read('runtime.pending-outcomes', []),
      savePending: ids=>store.write('runtime.pending-outcomes',ids),
      available: id => !quitting && !maintenanceActive && !deletingProjects.has(id) && store.hasLiveProject(id),
      readProject: id => store.readProject(id), readKnowledge,
      readAttachment:(projectId,isKnowledge,fileId)=>store.attachment(isKnowledge?'personal-knowledge':projectId,fileId),
      connection: () => configuredAnalysisConnection(store.read('quandeck.configured-agents.v1', []), service.exportConnections()),
      assist: (request, progress, options) => service.runtime.assist(request, progress, options),
      progress: update => broadcast('project-outcome-progress', update),
      writeKnowledge: (library,projectId) => {
        const raw=JSON.stringify(library);
        if(Buffer.byteLength(raw)>25*1024*1024)throw Error('笔记文本空间不足，请导出后重试。');
        store.storage.setItem(knowledgeKey,raw);
        const updated=store.readProject(projectId);
        if(updated && !updated.project.deletedAt)
          syncNotebookMemory(updated,library.notes,module.projectDiscussionRecords,(id,change)=>core.mutateRuntimeProject(id,change));
        broadcast('knowledge-changed',null);
      },
    });
    markdownVault?.schedule();
    localSource.subscribeActiveChanges((activeProjectId, changed) => {
      markdownVault?.schedule();
      if (changed) syncProjectLocation(changed);
      broadcast('snapshot-invalidated', { activeProjectId });
      void updateTray().catch(error => broadcast('storage-error', error.message));
      scheduleProjections();
    });
    await updateTray(); // establish the incremental cursor before runtime recovery
    const notes = readKnowledge().notes;
    for (const snapshot of await core.listProjects()) {
      if (snapshot.project.deletedAt) continue;
      syncNotebookMemory(snapshot, notes, module.projectDiscussionRecords, (id, change) => core.mutateRuntimeProject(id, change));
      syncProjectLocation(await core.getProjectSnapshot(snapshot.project.id));
    }
    await core.syncRuntime(); await updateTray(); scheduleProjections();
    noteFollower?.changed();
    if (!smokeTest) scanActiveSources();
    scanTimer = setInterval(() => {
      void flushProjections().catch(error => broadcast('storage-error', error.message));
      if (!smokeTest) scanActiveSources();
    }, 60_000);
    scanTimer.unref();
    return core;
  })();
  return corePromise;
}
async function finishWorkDeletion(id, release) {
  try {
    runNotices.refresh(id);
    if (release) {
      await updateTray();
      agendaNotifier.setNotes(readKnowledge().notes);
    }
  } catch (error) {
    broadcast('storage-error','关联提醒刷新失败：'+error.message);
  } finally { release?.(); }
}
async function updateTray() {
  if (!tray || !core) return;
  traySync ??= createProjectSnapshotSync(core, renderTray);
  await traySync.refresh();
}
const toolbarHost = {
  address:'quandeck://app/?selection-toolbar=1',
  create() {
    const toolbar = new BrowserWindow({...toolbarSize, show:false, frame:false, transparent:true,
      ...(process.platform === 'darwin' ? {type:'panel',acceptFirstMouse:true} : {}),
      focusable:false, alwaysOnTop:true, skipTaskbar:true, resizable:false, movable:false, hasShadow:false,
      fullscreenable:false, webPreferences:{preload:path.join(directory,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
    toolbar.webContents.setWindowOpenHandler(() => ({action:'deny'}));
    toolbar.webContents.on('will-navigate',event => event.preventDefault());
    if (process.platform === 'darwin') toolbar.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true,skipTransformProcessType:true});
    return toolbar;
  },
  listen(current, collect) {
    ipcMain.handle('selection-toolbar-collect',event => {
      const toolbar = current();
      if (quitting || !toolbar) return;
      if (event.sender !== toolbar.webContents || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== toolbarHost.address)
        throw new Error('页面来源无效');
      return collect(toolbar);
    });
    return () => ipcMain.removeHandler('selection-toolbar-collect');
  },
  send: content => showMain(content,'external-collect'),
  async fromClipboard(source) {
    const copied = await readCopiedContent(source, nativeImage.createFromBuffer);
    await toolbarHost.send(copied ?? {error:'剪贴板没有可收藏的文字或图片。'});
  },
};
const collectClipboard = () => toolbarHost.fromClipboard(clipboard);
function updateMacTray(active) {
  const menu = macTrayMenu(active, {
    open: () => void showMain(),
    quickNote: () => void showMain('quick-note', 'tray-action'),
    collectClipboard,
    openTasks: () => void showMain('all-tasks', 'tray-action'),
    openTask: target => void showMain(target),
    quit: () => app.quit(),
  });
  if (!electron.systemPreferences.isTrustedAccessibilityClient(false)) {
    menu.items.splice(2,0,{label:'启用端外收藏工具栏',click:() => electron.systemPreferences.isTrustedAccessibilityClient(true)});
  }
  presentTray(menu);
}
function renderTray(projects) {
  agendaNotifier?.setProjects(projects);
  outcomeOrganizer?.projectsChanged(projects);
  if (!tray || tray.isDestroyed() || quitting) return;
  const active = projects.flatMap(project => {
    let entries = trayActivity.get(project);
    if (!entries) { entries = deriveActivity(project).entries.filter(entry => entry.state !== 'failed').map(entry => ({ ...entry, project: project.project })); trayActivity.set(project, entries); }
    return entries;
  });
  if (process.platform === 'darwin') { updateMacTray(active); return; }
  presentTray(windowsTrayMenu(active, {
    open: () => void showMain(),
    collectClipboard,
    openTask: target => void showMain(target),
    quit: () => app.quit(),
  }));
}
let runWorkflow;
async function workflowHost() {
  if (runWorkflow) return runWorkflow;
  const source = await ensureCore();
  const { discussionContextIssue, settledDiscussion, isDirectionRetrospective } = await import('./workdeck-core.mjs');
  return runWorkflow ??= createRunWorkflow({ source, readRun: id => service.runtime.read(id), openRun, showMain,
    discussionContextIssue, settledDiscussion, isDirectionRetrospective });
}
async function controlRun(runId, action, payload) {
  return (await workflowHost()).control(runId, action, payload);
}
app.on('second-instance', () => void showMain().then(() => {
  if (checkInstalledVersion) void checkInstalledVersion();
}));
if (ownsInstance) app.whenReady().then(async () => {
  protocol.handle('quandeck', async request => {
    const url = new URL(request.url); if (url.host !== 'app' || request.method !== 'GET') return new Response('Not found', { status: 404 });
    let relative; try { relative = decodeURIComponent(url.pathname); } catch { return new Response('Bad path', { status: 400 }); }
    const root = path.join(directory, 'dist'); const target = path.resolve(root, '.' + (relative === '/' ? '/index.html' : relative));
    if (!target.startsWith(root + path.sep)) return new Response('Forbidden', { status: 403 });
    const response=await net.fetch(pathToFileURL(target).href);
    if (!target.endsWith('.html')) return response;
    const headers=new Headers(response.headers);
    headers.set('X-Content-Type-Options','nosniff');
    headers.set('Referrer-Policy','no-referrer');
    // User-authored HTML runs in sandboxed srcdoc frames. Prevent inline event
    // attributes on the host and keep remote scripts out of the trusted renderer.
    headers.set('Content-Security-Policy',"base-uri 'none'; object-src 'none'; frame-ancestors 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; form-action 'none'");
    return new Response(response.body,{status:response.status,headers});
  });
  const profile=app.getPath('userData'), workspace=path.join(profile,'workspace');
  const devices=createDeviceKeys(profile,electron.safeStorage,dialog);
  // CI only ever uses disposable, fresh smoke profiles. A pre-existing workspace
  // must never be enrolled with a non-persistent key, even under --smoke-test.
  if (smokeTest && (await readdir(workspace).catch(error=>{if(error.code!=='ENOENT') throw error;return []})).length)
    throw Error('安装检查必须使用新的隔离目录。');
  protection=await openProtectedStore(workspace,smokeTest ? {generate:async()=>randomBytes(32)} : devices);
  store=protection.store;
  projectFolders = createProjectFolders({
    devices: smokeTest ? undefined : devices,
    userData:app.getPath('userData'), downloads:app.getPath('downloads'), home:app.getPath('home'),
    readProject:id=>!deletingProjects.has(id) && store.projectFolderOwner(id),
  });
  const liveProjectIds = () => store.projectIds().filter(id=>!deletingProjects.has(id) && store.hasLiveProject(id));
  runNotices = createRunNotices(projectId => store.readProject(projectId));
  for (const key of store.read('runtime.notifiedIncidents', [])) notified.add(key);
  const approvalSettings = createAgentApprovalSettings(store);
  const getCodexApprovalMode = () => approvalSettings.selected('codex');
  const getCodexBrowserMode = () => store.read('runtime.codexBrowserMode', 'auto');
  // Keep this machine's opt-in separate from transferable workspace backups.
  const vaultConfig=path.join(app.getPath('userData'),'local-markdown-v1.json');
  markdownVault=createMarkdownVault({
    read:()=>{try{return JSON.parse(readFileSync(vaultConfig,'utf8'));}catch{return null;}},
    write:data=>{
      const file=vaultConfig+'.'+crypto.randomUUID();
      writeFileSync(file,JSON.stringify(data),{mode:0o600,flag:'wx'});
      renameSync(file,vaultConfig);
    },
    readPhotoLibrary:()=>maintenanceActive?undefined:readKnowledge(),
    readPhotoAttachment:id=>store.attachment(knowledgeFiles,id),
    readResults:async(projectId,taskId,itemId,since,changed)=>{
      if(maintenanceActive)return [];
      const {markdownResults}=await import('./workdeck-core.mjs');
      const results=[];
      for(const id of projectId?[projectId]:store.projectIds()){
        if(deletingProjects.has(id)||store.isProjectErased(id)||!changed(id,store.projectRevision(id)))continue;
        const snapshot=store.readProject(id);
        if(snapshot?.project && !snapshot.project.deletedAt)results.push(...markdownResults(snapshot,taskId,itemId,since));
        await new Promise(resolve=>setImmediate(resolve));
      }
      return results;
    },notify:message=>broadcast('storage-error',message)
  });
  service = createBridgeService({ getConversationDirectory: async request => {
    if (maintenanceActive) throw Error('正在维护数据，请稍后重试。');
    const id = request.projectId;
    if (id !== 'personal-knowledge') return {directory:await projectFolders.directory(id),projectId:id};
    // References, the most recently open project and renderer-supplied paths
    // cannot change the destination of an independent note.
    const owner = request.workspaceChat ? () => id : store.watchDocument(knowledgeKey, library => {
      const note = library?.notes.find(item=>item.id===request.noteThread?.noteId && !item.archivedAt);
      return note && (note.studio?.work?.owner?.project || note.specProjectId || id);
    });
    const before = owner();
    const directory = await projectFolders.directory(before ?? id);
    if (owner() !== before) throw Error('笔记所属项目已改变，请重新发送。');
    return {directory, projectId:before??id, personalNote:before===id && !request.workspaceChat};
  }, markdownContext:query=>markdownVault.context(query), getCodexBrowserMode, onModelFallback:message=>broadcast('codex-model-notice',message), onReplyPreview:event=>broadcast('task-reply-preview',event), getCodexApprovalMode, getAgentApprovalMode: approvalSettings.selected, openManagedRun: openRun, dshModelDirectory: path.join(app.getPath('userData'), 'dsh-models'), connections: store.read('runtime.connections', []), saveConnections: records => store.write('runtime.connections', records), initialRuns: store.read('runtime.runs', []), initialNoteThreads:store.read('runtime.note-thread-bindings', []), saveNoteThreads:rows=>store.write('runtime.note-thread-bindings',rows), initialBlockedProjectIds:store.erasedProjectIds(), saveRuns: records => store.write('runtime.runs', records), onPersistenceError: error => broadcast('storage-error', String(error.message || error)) });
  const handle = (name, fn) => ipcMain.handle(name, (event, ...args) => { requireTrusted(event); return fn(...args); });
  ipcMain.handle('window-state', event => { requireTrusted(event); const target = BrowserWindow.fromWebContents(event.sender); return { maximized: target.isMaximized(), fullscreen: target.isFullScreen() }; });
  ipcMain.handle('window-fullscreen', event => { requireTrusted(event); const target = BrowserWindow.fromWebContents(event.sender); target.setFullScreen(!target.isFullScreen()); });
  const {reusableAgentProfiles: toolkitProfiles} = await import('./workdeck-core.mjs');
  const toolkit=createAgentToolkit({
    runtime:service.runtime, store, profiles:()=>toolkitProfiles(store.read('quandeck.configured-agents.v1',[])).profiles,
    connections:()=>service.exportConnections(), canStart:()=>!quitting && !maintenanceActive,
    async configureBrowser(connection,current){
      const file=await configureBrowserRule(connection,true,{current});
      if(connection.tool==='codex')store.write('runtime.codexBrowserMode','ego-lite');
      return file;
    },
    notify:event=>broadcast('agent-toolkit-event',event)
  });
  app.once('will-quit',()=>toolkit.dispose());
  handle('agent-toolkit-read',toolkit.read);
  handle('agent-toolkit-start',toolkit.start);
  handle('agent-toolkit-stop',toolkit.stop);
  handle('agent-toolkit-offer',toolkit.offer);
  handle('agent-toolkit-dismiss',toolkit.dismiss);
  handle('agent-toolkit-suggestions',toolkit.setSuggestions);
  handle('codex-browser-read', getCodexBrowserMode);
  handle('codex-browser-save', async mode => {
    if (!['auto', 'ego-lite'].includes(mode)) throw new Error('无效的浏览器设置');
    if (mode === 'ego-lite' && !await findBinary('ego-browser')) throw new Error('未找到 ego-browser，请先安装 ego-lite。');
    try{await configureBrowserRule({tool:'codex'},mode==='ego-lite')}
    catch{throw new Error('未能更新 Codex 的 AGENTS.md，请检查文件和写入权限。')}
    store.write('runtime.codexBrowserMode', mode);
  });
  handle('agent-approval-read', approvalSettings.read);
  handle('permission-runs-pending', () => service.runtime.listPendingPermissionRuns());
  handle('agent-approval-save-all', approvalSettings.setAll);
  handle('permission-settings-open', runId => {
    const run = service.runtime.read(runId);
    return showMain({ view: 'permissions', runId: run.runId, projectId: run.projectId });
  });
  ipcMain.on('protect-draft', (event,operation,name,value) => {
    try { requireTrusted(event); event.returnValue=protectDraft(protection,operation,name,value); }
    catch { event.returnValue=null; }
  });
  handle('seal-draft', (name,value) => protectDraft(protection,'seal',name,value));
  const online=createOnlineClient({devices,dialogs:dialog,openExternal:url=>shell.openExternal(url),
    project:async id=>{
      if(maintenanceActive || typeof id!=='string' || !id || deletingProjects.has(id) || !store.hasLiveProject(id))throw Error('请先选择有效的本机项目。');
      const owner=store.projectFolderOwner(id);
      if(!owner?.name)throw Error('找不到项目');
      return {root:await projectFolders.directory(id),name:owner.name};
    }});
  const mapSync=createTripMapSync({
    online,readKnowledge,readAttachment:id=>store.attachment(knowledgeFiles,id),
    available:()=>!smokeTest&&!maintenanceActive&&!graphShutdown.signal.aborted,
    readQueue:()=>store.read('quandeck.map-sync.v1',{}),
    writeQueue:rows=>store.write('quandeck.map-sync.v1',rows),
    commitSave:(value,rows)=>store.saveMapKnowledge(value,rows),
    notify:()=>broadcast('trip-map-sync-changed',null),
  });
  ipcMain.handle('trip-map-sync',(event,id,action)=>{
    requireTrusted(event);
    if(!window||window.isDestroyed()||window.webContents!==event.sender)return;
    if(!maintenanceActive&&!smokeTest)return mapSync.status(id,action);
  });
  graphShutdown.signal.addEventListener('abort',()=>mapSync.close(),{once:true});
  mapSync.resume();
  ipcMain.handle('online-command', (event,action)=>{
    requireTrusted(event);
    if (!window || window.isDestroyed() || window.webContents!==event.sender || smokeTest || maintenanceActive)
      throw Error('请在主窗口中使用在线服务。');
    return online.command(action).finally(()=>{
      if(['login','accept','logout','upload','list','syncKey'].includes(action?.op)){
        mapSync.resume(true);broadcast('trip-map-sync-changed',null);
      }
    });
  });
  // Share the application's cancellation signal so quit has just one owner.
  graphShutdown.signal.addEventListener('abort', online.logout, {once:true});
  handle('connection', () => ({native:true, baseUrl:'', token:''}));
  handle('agent-gateway', (route, input) => gatewayCall(service, route, input));
  let locating;
  handle('note-device-location', () => {
    if (smokeTest || process.env.QUANDECK_TEST_DATA || process.platform !== 'darwin' || !app.isPackaged) return {status: 'unavailable'};
    const helper = path.join(path.dirname(process.execPath), 'QuanDeckLocation');
    locating ??= promisify(execFile)(helper, [], {encoding:'utf8', timeout:22000, maxBuffer:4096})
      .then(({stdout}) => JSON.parse(stdout))
      .catch(() => ({status: 'unavailable'}))
      .finally(() => { locating = undefined; });
    return locating;
  });
  // Return to the same visible editor only after the browser has handed
  // the task back. Never reopen a dismissed or minimized window.
  ipcMain.handle('trip-map-focus', event => {
    requireTrusted(event);
    const owner=BrowserWindow.fromWebContents(event.sender);
    if(!quitting&&!smokeTest&&owner&&!owner.isDestroyed()&&owner.isVisible()&&!owner.isMinimized()&&!owner.isFocused()){
      owner.focus();
    }
  });
  mapService = registerMapService(handle, {
    routeMapHelper:app.isPackaged&&process.platform==='darwin'&&!smokeTest&&!process.env.QUANDECK_TEST_DATA
      ? path.join(path.dirname(process.execPath),'QuanDeckRouteMap') : undefined,
    rememberVenue:mapSync.rememberVenue,catalog:online.travelCatalog,preferences:store,
    profileDir: app.getPath('userData'), safeStorage: electron.safeStorage,
    nativeKeyPath: app.isPackaged && process.platform === 'darwin'
      ? path.join(process.resourcesPath, 'QuanDeckMapKey.node') : undefined,
    openExternal: url => shell.openExternal(url),
    fetchGuide: (url, options) => electron.net.fetch(String(url), options),
    compressMapPhoto: bytes => shareThumbnail(nativeImage,bytes,BrowserWindow,1440),
    findBrowser: () => findBinary('ego-browser'),
  });
  const cacheFolder=path.join(app.getPath('userData'),'Cache','QuanDeckShared');
  const publicMedia={
    readRedNote:createRedNoteReader({BrowserWindow,session:electron.session}),
    compress:bytes=>shareThumbnail(nativeImage,bytes,BrowserWindow),
  };
  const sharedPreview=createSharedPreview({
    ...publicMedia,
    read:key=>{try{return JSON.parse(readFileSync(path.join(cacheFolder,key+'.json'),'utf8'));}catch{return undefined;}},
    write:(key,value)=>{
      mkdirSync(cacheFolder,{recursive:true});
      writeFileSync(path.join(cacheFolder,key+'.json'),JSON.stringify(value),{mode:0o600});
      void readdir(cacheFolder).then(async names=>{
        const items=names.filter(s=>/^[0-9a-f]{64}\.json$/u.test(s));
        if(items.length<=128)return;
        const times=await Promise.all(items.map(async file=>({file,at:(await stat(path.join(cacheFolder,file))).mtimeMs})));
        for(const {file} of times.sort((a,b)=>a.at-b.at).slice(0,-120))await unlink(path.join(cacheFolder,file));
      }).catch(()=>{});
    },
  });
  handle('note-shared-preview',sharedPreview);
  const tripGuide=createTripGuideReader(publicMedia),guideReaders=new WeakSet();
  ipcMain.handle('trip-read-guide',(event,raw,mode)=>{
    requireTrusted(event);
    const sender=event.sender,id=sender.id;
    if(!guideReaders.has(sender)){
      guideReaders.add(sender);
      sender.once('destroyed',()=>tripGuide.release(id));
    }
    return tripGuide(raw,mode,id);
  });
  const openTaskWebPreview = createTaskWebPreview(BrowserWindow);
  ipcMain.handle('task-web-preview', (event, url, modal) => {
    requireTrusted(event);
    return openTaskWebPreview(BrowserWindow.fromWebContents(event.sender), url, modal===true);
  });
  const openTransitPlanner = createTransitPlanner(BrowserWindow);
  ipcMain.handle('google-transit-planner', (event, input) => {
    requireTrusted(event);
    return openTransitPlanner(BrowserWindow.fromWebContents(event.sender), input);
  });
  let recoveredIntake=false;
  const startIntake = (project,task) => { void intakeAnalyzer(project,task).catch(e=>broadcast('storage-error',e.message)); };
  handle('workspace-recovery-key',()=>protection.backupKey());
  handle('bootstrap', async values => { store.migrate(values); await ensureCore();
    if(!recoveredIntake) {
      recoveredIntake=true;
      const library=readKnowledge(), {noteTaskIntake}=await import('./workdeck-core.mjs');
      for(const id of store.projectIds()) {
        const snapshot=store.readProject(id);
        if(snapshot?.project.deletedAt)continue;
        for(const task of Object.values(snapshot?.tasks??{})) {
          if(task.noteIntakeRequested && !['ready','failed'].includes(noteTaskIntake(library,id,task.id)?.status))startIntake(id,task.id);
        }
      }
    }
    return { 'quandeck.projects.v1': null, ...Object.fromEntries(preferenceKeys.map(key => [key, store.storage.getItem(key)])) }; });
  handle('command', async (name, args) => {
    if (maintenanceActive) throw new Error('正在维护数据，请稍后重试');
    const source = await ensureCore();
    if (!commandNames.has(name) || !Array.isArray(args) || typeof source[name] !== 'function') throw new Error('不支持的操作');
    if (name === 'createTaskWithAttachments' || name === 'setTaskAttachments') {
      const project = name === 'createTaskWithAttachments' ? args[2] : args[0];
      const files = name === 'createTaskWithAttachments' ? args[1] : args[2];
      if (!Array.isArray(files) || files.length > 20) throw new Error('附件请求无效');
      if (!await source.getProjectSnapshot(project)) throw new Error('附件项目不存在');
      for (const file of files) {
        if (store.attachmentSize(project,file.id) !== file.size) throw new Error('附件内容与记录不一致');
      }
    }
    const before = (name === 'deleteTask' || name === 'removePlan') && args[1] && store.readProject(args[1]);
    const release = before && agendaNotifier?.hold();
    let result;
    try {
      result=await source[name](...args);
      if (result?.ok && (name==='createProject' || name==='restoreProject' || name==='updateProject' && args[1]?.name)) {
        // Project changes have committed. An offline volume must not lose a draft or
        // cause a retry to create a second project. The next operation can retry.
        const id = name==='createProject' ? result.projectId : args[0];
        try { await projectFolders.directory(id); }
        catch (error) { broadcast('storage-error',error.message); }
      }
      if (before && (name === 'removePlan' || result.ok)) {
        try {
          const { pruneTaskWorkbenchLinks, projectDiscussionRecords } = await import('./workdeck-core.mjs');
          // Read both stores after the final await. Do not overwrite an edit from another window.
          const snapshot = store.readProject(args[1]);
          if (!snapshot) return result;
          let removed = [], updatedNotes;
          if (name === 'deleteTask') {
            const projects = Object.values(store.storage.readProjectLibrary().library.projects);
            const library = readKnowledge();
            const previous = library.notes.map(({id,todos}) => ({id,todos}));
            if (pruneTaskWorkbenchLinks(library, snapshot, args[0], args[2], projects)) {
              store.storage.setItem(knowledgeKey, JSON.stringify(library));
              broadcast('knowledge-changed', null);
              updatedNotes = library.notes;
              removed = removedNoteActivity(previous, library.notes);
              if (removed.length) refreshTodoProgress();
            }
          }
          const raw = store.storage.getItem(activityReviewKey);
          const activity = stripActivitySources(raw, removedProjectActivity(before, snapshot), removed);
          if (raw !== activity) {
            store.storage.setItem(activityReviewKey, activity);
            activityReview?.invalidate();
            broadcast('activity-review-changed', null);
          }
          if (updatedNotes) {
            const latest = store.readProject(args[1]);
            if (latest && !latest.project.deletedAt)
              syncNotebookMemory(latest, updatedNotes, projectDiscussionRecords, (id, change) => source.mutateRuntimeProject(id, change));
          }
        } catch (error) {
          console.warn('Work removed; could not clean up all linked records',error);
          broadcast('storage-error','已删除，部分关联记录暂未清理');
        }
      }
    } finally {
      if (before) await finishWorkDeletion(args[1], release);
    }
    if(name==='createTaskWithAttachments' && result.ok && result.taskId && args[3]?.analyzeOnArrival && result.dispatchMode!=='joined')
      startIntake(args[2],result.taskId);
    return result;
  });
  handle('activity-report-brief', async input => {
    await ensureCore();
    if (!activityReview) throw Error('工作汇报暂不可用');
    const {reportBriefRequest} = await import('./workdeck-core.mjs');
    return activityReview.reportBrief(reportBriefRequest(input));
  });
  handle('activity-review-online', () => { void activityReview?.reconnect(); });
  handle('activity-review', async () => { await ensureCore(); return activityReview?.published(); });
  ipcMain.handle('activity-usage', (event, module, seconds, control) => {
    requireTrusted(event);
    if (!maintenanceActive && !quitting && BrowserWindow.fromWebContents(event.sender)?.isFocused())
      activityReview?.record(module, seconds, control);
  });
  handle('preference', (key, value) => {
    if (!preferenceKeys.includes(key) || typeof value !== 'string' || value.length > 1024 * 1024) throw new Error('配置项无效');
    JSON.parse(value); store.storage.setItem(key, value);
    if (key === 'quandeck.preferences.v1') agendaNotifier?.check();
    else { outcomeOrganizer?.reconnect(); void activityReview?.reconnect(); }
  });
  handle('preference-compare', (key, expected, value) => {
    if (key === 'quandeck.preferences.v1') {
      if (typeof expected !== 'string' || typeof value !== 'string' || value.length > 1024 * 1024) throw Error('配置项无效');
      const object=JSON.parse(value);
      if (!object || typeof object !== 'object' || Array.isArray(object)) throw Error('配置项无效');
      if ((store.storage.getItem(key) ?? '{}') !== expected) return false;
      store.storage.setItem(key,value);
      agendaNotifier?.check();
      return true;
    }
    if (key !== 'quandeck.configured-agents.v1' || typeof expected !== 'string' || typeof value !== 'string' || value.length > 1024 * 1024) throw new Error('配置项无效');
    if ((store.storage.getItem(key) ?? '[]') !== expected) return false;
    if (!Array.isArray(JSON.parse(value))) throw new Error('配置项无效');
    store.storage.setItem(key, value); outcomeOrganizer?.reconnect(); void activityReview?.reconnect(); return true;
  });
  let workBuddySetup;
  ipcMain.handle('workbuddy-connect', async event => {
    requireTrusted(event);
    if (workBuddySetup) throw new Error('WorkBuddy 正在连接');
    const controller = new AbortController();
    const sender = event.sender;
    const abort = () => controller.abort();
    workBuddySetup = { sender, abort };
    sender.once('destroyed', abort);
    try {
      const directory = path.join(app.getPath('userData'), 'agent-setup');
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      return await connectWorkBuddy(service, directory, {
        signal: AbortSignal.any([controller.signal, graphShutdown.signal]),
        openURL: url => shell.openExternal(url),
        onStage: stage => { if (!sender.isDestroyed()) sender.send('workbuddy-connect-stage', stage); },
      });
    } finally {
      sender.removeListener('destroyed', abort);
      workBuddySetup = undefined;
    }
  });
  ipcMain.handle('workbuddy-connect-cancel', event => {
    requireTrusted(event);
    if (workBuddySetup?.sender === event.sender) workBuddySetup.abort();
  });
  handle('project-folder', async (action, projectId) => {
    if (maintenanceActive) throw Error('正在维护数据，请稍后重试。');
    if (action === 'choose') {
      const result = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || window, {
        properties:['openDirectory','createDirectory'],title:'选择项目文件的保存位置',buttonLabel:'选择此位置',
      });
      if (result.canceled || !result.filePaths[0]) return null;
      if (maintenanceActive) throw Error('正在维护数据，请稍后重试。');
      return projectFolders.choose(result.filePaths[0],liveProjectIds());
    }
    if (!['status','open'].includes(action)) throw Error('无法识别项目文件夹操作。');
    const status = await projectFolders.status();
    if (projectId !== undefined) {
      const directory = await projectFolders.directory(projectId);
      const snapshot = store.readProject(projectId);
      const workspace = snapshot?.project.workspacePath ?? Object.values(snapshot?.runtimeConnections ?? {})[0]?.projectPath;
      status.directory = directory;
      status.automatic = await projectFolders.automatic(projectId,workspace);
    }
    if (action === 'open' && await shell.openPath(status.directory ?? await projectFolders.root()))
      throw Error('无法打开文件夹，请检查保存位置和访问权限。');
    return status;
  });
  handle('project-document-save', input => {
    if (maintenanceActive) throw Error('正在维护数据，请稍后重试。');
    return projectFolders.save(input);
  });
  handle('agent-setup-directory', () => { const directory=path.join(app.getPath('userData'),'agent-setup'); mkdirSync(directory,{recursive:true}); return directory; });
  handle('discussion-source-directory', async (projectId, action) => {
    const available = () => {
      if (typeof projectId !== 'string' || maintenanceActive || deletingProjects.has(projectId)) throw Error('项目暂不可用');
      const project = store.readProject(projectId)?.project;
      if (!project || project.deletedAt) throw Error('项目暂不可用');
    };
    available();
    if (action === 'read') return store.discussionSourceDirectory(projectId) ?? null;
    if (action === 'clear') {
      await ensureCore();
      available();
      store.setDiscussionSourceDirectory(projectId, null);
      syncProjectLocation(await core.getProjectSnapshot(projectId));
      return null;
    }
    if (action !== 'choose') throw Error('无效的目录操作');
    const result = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || window, {
      properties: ['openDirectory'], title: '选择供 Agent 查阅的项目目录',
      defaultPath: store.discussionSourceDirectory(projectId),
    });
    if (!result.canceled && result.filePaths.length === 1) {
      const directory = await realpath(result.filePaths[0]);
      if (!(await stat(directory)).isDirectory() || directory === path.parse(directory).root || directory === os.homedir())
        throw Error('请选择项目自己的目录');
      await ensureCore();
      available();
      store.setDiscussionSourceDirectory(projectId, directory);
      const snapshot=await core.getProjectSnapshot(projectId);
      const known=projectMemoryLocations(snapshot,directory);
      const origin=known?.repositoryUrl ? undefined : await readSelectedGitOrigin(directory);
      available();
      if (store.discussionSourceDirectory(projectId)===directory) {
        syncProjectLocation(await core.getProjectSnapshot(projectId), directory, origin);
      }
    }
    return store.discussionSourceDirectory(projectId) ?? null;
  });
  async function openObsidianFolder(){
    try{
      const file=path.join(app.getPath('appData'),'obsidian','obsidian.json');
      const vaults=Object.values(JSON.parse(await readFile(file,'utf8')).vaults);
      const folder=vaults.find(row=>row?.open&&typeof row.path==='string')?.path;
      if(!folder || !path.isAbsolute(folder))return;
      const root=await realpath(folder);
      if((await stat(path.join(root,'.obsidian'))).isDirectory())return root;
    }catch{/* Obsidian may not be installed. */}
  }
  handle('markdown-vault',async(action,value)=>{
    if(action==='status'){
      const state=markdownVault.status();
      return state.connected?state:{...state,suggested:await openObsidianFolder()};
    }
    if(action==='preview')return {...markdownVault.status(),matches:await markdownVault.preview(value)};
    if(action==='path'){
      let folder=value?.path;
      if(typeof folder!=='string'||folder.length>4096||/[\r\n\x00]/u.test(folder))throw Error('路径无效');
      folder=folder.trim().replace(/^~[\\/]/u,()=>os.homedir()+path.sep);
      if(!path.isAbsolute(folder))throw Error('请填写文件夹的完整路径');
      const target=await realpath(folder);
      if(target===path.parse(target).root||target===os.homedir()||target===app.getPath('userData')||!(await stat(target)).isDirectory())
        throw Error('请选择只存放知识资料的文件夹。');
      // Previously registered open Obsidian vaults have explicit paths. Other
      // paths typed into the renderer require native confirmation, like the picker.
      if(target!==await openObsidianFolder()){
        const confirm=await dialog.showMessageBox(BrowserWindow.getFocusedWindow()||window,{
          type:'question',buttons:['连接知识库','取消'],cancelId:1,defaultId:0,message:'将这个文件夹用于所有项目？',
          detail:target+'\n\nAgent 可参考相关 Markdown 摘录。'+(value.automatic?'新任务成果、照片笔记和原图会自动写入此文件夹。':'')
        });
        if(confirm.response!==0)return markdownVault.status();
      }
      return markdownVault.connect(target,value.automatic);
    }
    if(action==='disconnect')return markdownVault.disconnect();
    if(action==='automatic')return markdownVault.setAutomatic(value);
    if(action==='refresh')return markdownVault.refresh();
    if(action!=='choose')throw Error('未知的知识库操作。');
    const selected=await dialog.showOpenDialog(BrowserWindow.getFocusedWindow()||window,{
      properties:['openDirectory','createDirectory'],title:'选择所有项目共用的 Obsidian 或 Markdown 知识库',buttonLabel:'连接知识库'
    });
    if(selected.canceled||!selected.filePaths[0])return markdownVault.status();
    const target=await realpath(selected.filePaths[0]);
    if(target===os.homedir()||target===app.getPath('userData'))throw Error('请选择只包含知识库的文件夹。');
    return markdownVault.connect(target,value);
  });
  handle('markdown-save-task',(id,task,item)=>markdownVault.saveTask(id,task,item));
  handle('directory', async () => {
    const result = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || window, { properties: ['openDirectory', 'createDirectory'], title: '选择任务项目文件夹' });
    const selected = result.canceled ? null : result.filePaths[0];
    return selected;
  });
  const coverTypes = new Map(Object.entries({
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
  }));
  ipcMain.handle('note-photos:pick', (event, id, action) => {
    requireTrusted(event);
    const owner = BrowserWindow.fromWebContents(event.sender);
    return owner && process.platform === 'darwin' ? pickNotePhotos(owner, id, action) : null;
  });
  ipcMain.handle('note-cover:cancel', event => {
    requireTrusted(event);
    cancelMacCover(BrowserWindow.fromWebContents(event.sender));
  });
  ipcMain.handle('note-cover:choose', async event => {
    requireTrusted(event);
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) return null;
    const extensions = [...coverTypes.keys()];
    let file;
    if (process.platform === 'darwin') {
      file = await chooseMacCover(owner, extensions);
    } else {
      const result = await dialog.showOpenDialog(owner, {
        properties: ['openFile'],
        title: '选择封面图片',
        filters: [{ name: '封面图片', extensions }],
      });
      if (!result.canceled) file = result.filePaths[0];
    }
    if (!file || owner.isDestroyed()) return null;
    const type = coverTypes.get(path.extname(file).slice(1).toLowerCase());
    const info = await stat(file);
    if (!type || !info.isFile() || info.size < 1 || info.size > 25 * 1024 * 1024) {
      throw Error('请选择 25 MB 以内的 JPG、PNG、WebP、GIF 或 AVIF 图片。');
    }
    return { name: path.basename(file), type, bytes: new Uint8Array(await readFile(file)) };
  });
  handle('executable', async () => { const result = await dialog.showOpenDialog(window, { properties: ['openFile'], title: '选择 Agent CLI 或 JavaScript 入口' }); return result.canceled ? null : result.filePaths[0]; });
  const knowledgeFiles = 'personal-knowledge';
  function liveIntake(project,taskId) {
    if(maintenanceActive || deletingProjects.has(project) || quitting)return;
    const snapshot=store.readProject(project),task=snapshot?.tasks?.[taskId];
    if(!task?.noteIntakeRequested || snapshot.project.deletedAt || task.manualClosure || snapshot.collaboration?.tasks?.[taskId]?.archived)return;
    return {snapshot,task};
  }
  const intakeAnalyzer=createNoteTaskAnalyzer({
    load:async(project,id)=>{
      const live=liveIntake(project,id);
      if(!live)return;
      const {snapshot,task}=live,{noteTaskIntake}=await import('./workdeck-core.mjs');
      return selectTaskIntakeSource(snapshot,task,noteTaskIntake(readKnowledge(),project,id));
    },
    context:async snapshot=>(await import('./workdeck-core.mjs')).savedProjectDiscussion(snapshot,readKnowledge().notes),
    materials:(project,files,tool)=>store.withAttachmentFiles(project,filePath=>intakeAttachments(files,{
      readBytes:id=>store.attachment(project,id),filePath,
      visualPreview:tool==='codex'?async file=>previewIntakeImage(file,await filePath(file.id),
        (filename,size)=>nativeImage.createThumbnailFromPath(filename,size)):undefined,
    })),
    connection:({snapshot,task})=>{
      const configured=store.read('quandeck.configured-agents.v1',[]), connections=service.exportConnections();
      const agentId=task.noteWork?.agentId;
      if(!agentId)return configuredAnalysisConnection(configured,connections);
      const binding=snapshot.runtimeConnections?.[agentId]??snapshot.agents?.find(a=>a.id===agentId)?.runtimeConnection??configured.find(p=>(p.agentId??p.tool)===agentId);
      return binding && configuredAnalysisConnection([binding],connections);
    },
    assist:(request,onProgress)=>service.runtime.assist(request,onProgress,{signal:graphShutdown.signal}),
    progress:event=>broadcast('note-task:progress',event),
    write:async(project,id,record,connectionId)=>{
      const {recordNoteTaskIntake,projectDiscussionRecords}=await import('./workdeck-core.mjs');
      const live=liveIntake(project,id);
      if(!live)return false;
      const library=readKnowledge();
      if(!recordNoteTaskIntake(library,project,live.snapshot.project.name,id,live.task.title,record,connectionId))return false;
      const value=JSON.stringify(library);
      if(Buffer.byteLength(value)>25*1024*1024)throw Error('笔记文本空间不足，请导出后重试。');
      store.storage.setItem(knowledgeKey,value);
      syncNotebookMemory(live.snapshot,library.notes,projectDiscussionRecords,(key,change)=>core.mutateRuntimeProject(key,change));
      broadcast('knowledge-changed',null);
      return true;
    },
  });
  handle('note-task:plan',async input=>{
    const id=input?.projectId;
    if(maintenanceActive || quitting || typeof id!=='string' || deletingProjects.has(id) || typeof input?.agentId!=='string')
      throw Error('项目暂时不可用。');
    const snapshot=await (await ensureCore()).getProjectSnapshot(id);
    if(!snapshot || snapshot.project.deletedAt)throw Error('项目已移除。');
    const {readOutlineResponse,readOutlineContent,planningContext,validateTaskAttachments}=await import('./workdeck-core.mjs');
    const agentId=input.agentId;
    const binding=snapshot.runtimeConnections?.[agentId]??snapshot.agents?.find(a=>a.id===agentId)?.runtimeConnection??
      store.read('quandeck.configured-agents.v1',[]).find(p=>(p.agentId??p.tool)===agentId);
    const agent=binding && configuredAnalysisConnection([binding],service.exportConnections());
    const selected=validateTaskAttachments(input.attachments);
    for(const file of selected)if(store.attachmentSize(id,file.id)!==file.size)throw Error('附件已变化，请重新选择。');
    const files=await store.withAttachmentFiles(id,filePath=>intakeAttachments(selected,{readBytes:key=>store.attachment(id,key),filePath,
      visualPreview:agent?.tool==='codex'?async file=>previewIntakeImage(file,await filePath(file.id),
        (filename,size)=>nativeImage.createThumbnailFromPath(filename,size)):undefined}));
    const memory=planningContext(snapshot,readKnowledge());
    const response=await planNoteSubprojects({snapshot,agent,source:input.source,instruction:input.instruction,files,
      memory,readPlan:readOutlineResponse,
      previous:input.previous?readOutlineContent(input.previous):undefined,answer:input.answer,
      assist:request=>service.runtime.assist(request,undefined,{signal:graphShutdown.signal,askAgentPermission})});
    const latest=await (await ensureCore()).getProjectSnapshot(id);
    if(!latest || latest.project.deletedAt || deletingProjects.has(id) ||
        JSON.stringify(memory)!==JSON.stringify(planningContext(latest,readKnowledge())))
      throw Error('拆分期间项目资料有变化，请按最新资料重试。');
    return {...response,planRevision:memory.revision};
  });
  handle('note-task:analyze',(project,id)=>intakeAnalyzer(project,id,true));
  const deletedNoteQuestions = new Set(readKnowledge().deletedNoteIds ?? []);
  handle('workbench-cover-album', async () => {
    const dir = path.join(app.getPath('userData'), 'workbench-covers');
    const names = await readdir(dir, {withFileTypes:true}).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const result = [];
    for (const entry of names.filter(e => e.isFile() && /^cover-\d{2}\.webp$/.test(e.name)).sort((a,b) => a.name.localeCompare(b.name)).slice(0, 20)) {
      const file = path.join(dir, entry.name);
      if ((await stat(file)).size > 384 * 1024) continue;
      const bytes = await readFile(file);
      if (bytes.length > 384 * 1024 || bytes.toString('ascii',0,4) !== 'RIFF' || bytes.toString('ascii',8,12) !== 'WEBP') continue;
      result.push({id:'local-'+createHash('sha256').update(bytes).digest('hex'),url:'data:image/webp;base64,'+bytes.toString('base64')});
    }
    return result;
  });
  handle('experience-versions', () => store.experienceVersions());
  handle('experience-read', part => store.readExperiencePart(part));
  handle('experience-compare', (part, expected, raw, sourceVersion) => {
    if (maintenanceActive) throw Error('正在维护数据，请稍后重试');
    const written = store.compareExperiencePart(part, expected, raw, sourceVersion);
    if (written) broadcast('experiences-changed', null);
    return written;
  });
  handle('knowledge-read', () => store.storage.getItem(knowledgeKey));
  handle('knowledge-todo-due', async text => {
    if (typeof text !== 'string') throw new Error('请先选择一行笔记');
    const { resolveNoteTodoDue } = await import('./workdeck-core.mjs');
    return resolveNoteTodoDue(text);
  });
  const compareKnowledge = async (expected, value, reason, signal) => {
    const source = await ensureCore();
    const { checkNoteDeletions,projectDiscussionRecords,syncFollowScope } = await import('./workdeck-core.mjs');
    signal?.throwIfAborted();
    if (maintenanceActive) throw new Error('正在维护数据，请稍后重试');
    if (store.storage.getItem(knowledgeKey) !== expected) return false;
    if (typeof value !== 'string' || Buffer.byteLength(value) > 25 * 1024 * 1024) throw new Error('笔记文本超过存储上限，请先导出');
    const library = JSON.parse(value);
    if (library?.schema !== 1 || !Array.isArray(library.notes) || !Array.isArray(library.decisions) ||
        library.notes.some(note => !note || typeof note.id !== 'string' || typeof note.title !== 'string' ||
          typeof note.body !== 'string' || !Number.isSafeInteger(note.revision) || !Array.isArray(note.attachments) ||
          !Array.isArray(note.history) || !Array.isArray(note.expansions))) throw new Error('笔记数据无效');
    const previousLibrary = expected ? JSON.parse(expected) : { notes: [], decisions: [] };
    checkNoteDeletions(library, previousLibrary.deletedNoteIds);
    const previous = previousLibrary.notes;
    if(reason!==followWrite&&preserveFollows(previous,library.notes,syncFollowScope,Date.now())){
      value=JSON.stringify(library);
      if(Buffer.byteLength(value)>25*1024*1024)throw Error('笔记文本超过存储上限，请先导出');
    }
    const noteSources = (library.deletedNoteIds ?? []).filter(id => !(previousLibrary.deletedNoteIds ?? []).includes(id))
      .flatMap(id => ['note:' + id, 'note-answer:' + id, 'note-todo:' + id, 'note-progress:' + id, 'note-record:' + id, 'note-outcome:' + id, 'followup:' + id, 'project-chat:' + id, 'canvas:' + id]);
    const removedRows = removedNoteActivity(previous, library.notes);
    const oldActivity = noteSources.length || removedRows.length ? store.storage.getItem(activityReviewKey) : null;
    const nextActivity = stripActivitySources(oldActivity, noteSources, removedRows);
    const linkedProjects = changedRecordProjects(previous,library.notes);
    const changedChats = changedAnalysisNotes(previous, library.notes);
    if (changedChats.size) for (const id of store.projectIds()) {
      if (changedChats.has('project-analysis-' + createHash('sha256').update(id).digest('hex'))) linkedProjects.add(id);
    }
    const mapSave=typeof reason?.mapSave==='string'&&reason.mapSave.length<=256&&!smokeTest;
    if(!mapSave||!mapSync.save(reason.mapSave,previousLibrary,library,value,reason.passive!==true))
      store.storage.setItem(knowledgeKey,value);
    if(markdownVault?.status().automatic){
      const before=new Map(previous.map(n=>[n.id,n.updatedAt]));
      if(library.notes.some(n=>n.updatedAt!==before.get(n.id)&&n.studio?.turns?.some(t=>t?.media?.photoBrief&&t.result)))
        markdownVault.schedulePhotos();
    }
    if(changedTodoProgress(previous,library.notes))refreshTodoProgress();
    if (oldActivity !== nextActivity) {
      store.storage.setItem(activityReviewKey, nextActivity);
      activityReview?.invalidate();
      broadcast('activity-review-changed', null);
    }
    try { outcomeOrganizer?.knowledgeChanged(previousLibrary, library); }
    catch (error) { console.warn('自动整理成果笔记暂缓', error.message); }
    try { activityReview?.knowledgeChanged(previousLibrary, library); }
    catch (error) { console.warn('记录画布活动失败', error.message); }
    for (const id of linkedProjects) {
      const snapshot = store.readProject(id);
      if (snapshot && !snapshot.project.deletedAt && !deletingProjects.has(id))
        syncNotebookMemory(snapshot, library.notes, projectDiscussionRecords, (key, change) => source.mutateRuntimeProject(key, change));
    }
    for (const id of library.deletedNoteIds ?? []) if (!deletedNoteQuestions.has(id)) {
      deletedNoteQuestions.add(id); service.runtime.forgetNote(id); generateGraph.forgetNote(id);
      extractInspirations.forgetNote(id);
    }
    for (const id of library.orphanedNoteFiles ?? []) graphFiles.forget(id);
    agendaNotifier?.setNotes(library.notes);
    if (reason !== 'manual-graph-links' && (reason!==followWrite||library.notes.some(n=>n.agentFollows?.length&&previous.find(p=>p.id===n.id)?.revision!==n.revision))) knowledgeReviews?.changed();
    broadcast('knowledge-changed', null);
    return true;
  };
  writeFollowKnowledge=compareKnowledge;
  handle('knowledge-follow',async input=>{
    await ensureCore();
    if(!noteFollower)throw Error('请在桌面应用中管理跟进。');
    return noteFollower.command(input);
  });
  handle('knowledge-compare', (expected,value,reason)=>compareKnowledge(expected,value,reason));
  handle('knowledge-attachment-preview', (noteId, fileId) => previewKnowledgeAttachment({
    readLibrary: readKnowledge, readBytes: id => store.attachment(knowledgeFiles, id),
    thumbnail: process.platform === 'darwin' ? async file => (await nativeImage.createThumbnailFromPath(file, { width: 900, height: 1000 })).toPNG() : undefined,
  }, noteId, fileId));
  handle('knowledge-clipboard-image', async url => {
    if(typeof url!=='string' || url.length>2048) throw Error('图片地址无效');
    const {readPublicStoryImage}=await import('./knowledge-source.mjs');
    return readPublicStoryImage(url,15*1024*1024);
  });
  handle('knowledge-rich-copy', async ({plain,html,png} = {}) => {
    if(typeof plain!=='string' || typeof html!=='string' || plain.length>2_000_000 || html.length>96*1024*1024 ||
        png!==undefined && (!(png instanceof ArrayBuffer) || png.byteLength>100*1024*1024))
      throw Error('复制内容过大，请分段复制。');
    const types={ 'text/plain':new Blob([plain],{type:'text/plain'}),
      'text/html':new Blob([html],{type:'text/html'}) };
    if (png) types['image/png']=new Blob([png],{type:'image/png'});
    await electron.clipboard.write([new electron.ClipboardItem(types)]);
  });
  handle('knowledge-image-copy', async png => {
    if (!(png instanceof ArrayBuffer) || png.byteLength > 100 * 1024 * 1024) throw Error('无法复制这个大小的图片');
    const bytes = Buffer.from(png);
    if (bytes.length < 24 || bytes.readUInt32BE(0) !== 0x89504e47 || bytes.readUInt32BE(4) !== 0x0d0a1a0a ||
        bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 100_000_000) throw Error('无效的 PNG 图片');
    const picture = nativeImage.createFromBuffer(bytes);
    if (picture.isEmpty()) throw Error('图片内容无法解码');
    const item = new electron.ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) });
    await electron.clipboard.write([item]);
  });
  const notePicture = watchNotePictures(store, knowledgeKey);
  handle('knowledge-picture-preview', async (noteId, fileId, enlarged) => {
    const file = notePicture(noteId, fileId);
    const extension = /\.hei[cf]$/i.exec(file?.name ?? '')?.[0].toLowerCase();
    const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
      'image/heic': '.heic', 'image/heif': '.heif' }[file?.type] ?? extension;
    const applePhoto = ext === '.heic' || ext === '.heif';
    if (typeof ext !== 'string' || (process.platform !== 'darwin' && (process.platform !== 'win32' || applePhoto)))
      throw Error('此图片格式需要下载原件查看。');
    if (store.attachmentSize(knowledgeFiles,fileId) !== file.size) throw Error('图片内容与记录不一致。');
    const work = await mkdtemp(path.join(store.directory, '.picture-preview-'));
    try {
      const typed = path.join(work, 'picture' + ext);
      await store.exportAttachment(knowledgeFiles,fileId,typed);
      const size = enlarged === true ? 2048 : 560;
      const fullPhotoPreview = enlarged === true && ext === '.jpg';
      if (applePhoto || (fullPhotoPreview && process.platform === 'darwin')) {
        const decoded = path.join(work, 'picture.jpg');
        const jpeg=await decodeApplePhoto(typed, decoded, size);
        if (nativeImage.createFromBuffer(jpeg).isEmpty()) throw Error('系统无法读取照片预览，可以下载原件。');
        return Uint8Array.from(jpeg);
      }
      const picture = fullPhotoPreview ? nativeImage.createFromPath(typed)
        : await nativeImage.createThumbnailFromPath(typed, {width:size,height:size});
      if (picture.isEmpty()) throw Error('系统无法读取图片，可以下载原件。');
      // Quick Look can return a HiDPI representation larger than the request.
      const jpeg = fullPhotoPreview ? undefined : picture.toJPEG(88);
      const pixels = jpeg ? nativeImage.createFromBuffer(jpeg) : picture;
      const {width,height} = pixels.getSize();
      const ratio = size / Math.max(width,height);
      if (ratio >= 1) return Uint8Array.from(jpeg ?? pixels.toJPEG(88));
      return Uint8Array.from(pixels.resize({
        width:Math.max(1,Math.round(width*ratio)),height:Math.max(1,Math.round(height*ratio)),quality:'best',
      }).toJPEG(88));
    } finally { await rm(work, {recursive:true,force:true}); }
  });
  handle('knowledge-image', async (noteId, fileId) => {
    const file = readKnowledge().notes.find(note => note.id === noteId)?.attachments.find(file => file.id === fileId);
    if (!file || !/^image\/(png|jpeg|gif|webp)$/.test(file.type)) throw new Error('未找到笔记图片');
    if (file.size > 25 * 1024 * 1024) throw Error('大型图片可下载原件查看。');
    const bytes = await store.attachment(knowledgeFiles, fileId);
    if (bytes.length !== file.size) throw new Error('图片内容与记录不一致');
    return Uint8Array.from(bytes);
  });
  ipcMain.handle('knowledge-share', (event, input) => {
    requireTrusted(event);
    const target = BrowserWindow.fromWebContents(event.sender);
    const supported = target && process.platform === 'darwin' && typeof electron.ShareMenu === 'function' && !smokeTest;
    return shareKnowledgeNote(input, {
      readLibrary: readKnowledge, readAttachment: id => store.attachment(knowledgeFiles, id),
      staging: path.join(app.getPath('temp'), 'quandeck-note-shares'),
      showMenu: supported ? item => {
        if (target.isDestroyed()) throw new Error('分享窗口已关闭');
        new electron.ShareMenu(item).popup({ browserWindow: target });
      } : undefined,
    });
  });
  const extractInspirations = createInspirationExtractor({
    readLibrary: () => {
      if (maintenanceActive) throw new Error('正在维护数据，请稍后重试');
      return readKnowledge();
    },
    readConfigured: () => store.read('quandeck.configured-agents.v1', []),
    connections: () => service.exportConnections(),
    assist: request => service.runtime.assist(request),
  });
  handle('knowledge-extract-inspirations', extractInspirations);
  const methodImport = createMethodImporter({
    readLibrary: readKnowledge, readAttachment: id => store.attachment(knowledgeFiles,id),
    readConfigured: () => store.read('quandeck.configured-agents.v1', []),
    connections: () => service.exportConnections(), assist: request => service.runtime.assist(request),
  });
  // Large source workbooks stay on disk. Only an opaque reference reaches the canvas.
  const originalKey='quandeck.recognition-originals.v1';
  handle('method-original-register', async (file,size) => {
    if(typeof file!=='string'||!path.isAbsolute(file)||path.extname(file).toLowerCase()!=='.xlsx')throw Error('请选择本机 Excel 原件。');
    const info=await stat(file);
    if(!info.isFile()||info.size!==size)throw Error('原件已变化，请重新选择文件。');
    const id=createHash('sha256').update(file).digest('hex');
    const originals=store.read(originalKey,{});
    originals[id]=file;store.write(originalKey,originals);
    return {id,name:path.basename(file)};
  });
  handle('method-original-reveal', async id => {
    const file=typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)&&store.read(originalKey,{})[id];
    if(!file||!(await stat(file).catch(()=>null))?.isFile())throw Error('原件已移动；识别时保存的数据仍在卡片中。');
    if(!smokeTest)shell.showItemInFolder(file);
  });
  handle('method-analyze', methodImport.analyze);
  handle('method-summarize', methodImport.summarize);
  handle('canvas-workflow-run', createCanvasWorkflowRunner({
    plan: async (boardId,scope) => {
      const { canvasWorkflowPlan } = await import('./workdeck-core.mjs');
      return canvasWorkflowPlan(readKnowledge(),boardId,scope);
    },
    save: async (boardId,expected,results,scope) => {
      const { saveCanvasWorkflowResults } = await import('./workdeck-core.mjs');
      if (maintenanceActive) throw Error('正在维护资料，请稍后重新运行。');
      // Read, compare and write synchronously; unrelated edits made while the Agent ran survive.
      const latest=readKnowledge();
      const receipt=saveCanvasWorkflowResults(latest,boardId,expected,results,scope);
      const value=JSON.stringify(latest);
      if (Buffer.byteLength(value)>25*1024*1024) throw Error('笔记空间不足以保存结果，请整理资料后重试。');
      store.storage.setItem(knowledgeKey,value);
      broadcast('knowledge-changed',null);
      return receipt;
    },
    google: (url,tool) => readGoogleMethod(url,tool,electron),
    readHotelPage:(url,platform)=>readHotelPlatformPage(url,platform,electron),
    readAttachment: id => store.attachment(knowledgeFiles,id),
    readConfigured: () => store.read('quandeck.configured-agents.v1', []),
    connections: () => service.exportConnections(), assist: request => service.runtime.assist(request),
  }));
  handle('canvas-method-run', createCanvasMethodRunner({
    plan: async ({boardId,nodeId}) => {
      const library = readKnowledge();
      const { canvasMethodPlan, methodBoards } = await import('./workdeck-core.mjs');
      const board = methodBoards(library).find(item => item.id === boardId);
      if (!board) throw Error('画布已移除。');
      return canvasMethodPlan(board.board,nodeId,library.notes);
    },
    google: (url,tool) => readGoogleMethod(url,tool,electron),
    readHotelPage:(url,platform)=>readHotelPlatformPage(url,platform,electron),
    readAttachment: id => store.attachment(knowledgeFiles,id),
    readConfigured: () => store.read('quandeck.configured-agents.v1', []),
    connections: () => service.exportConnections(), assist: request => service.runtime.assist(request),
  }));
  let graphProgress = null;
  handle('knowledge-graph-progress', () => graphProgress);
  const graphFiles = createKnowledgeFileReader({readBytes: id => store.attachment(knowledgeFiles,id)});
  handle('workspace-file',async input=>{
    if(maintenanceActive)throw Error('正在维护数据，请稍后重试。');
    const {fileId,noteId,projectId,term}=input||{};
    if(typeof fileId!=='string'||!fileId||typeof term!=='string'||term.length>160||
      (!!noteId===!!projectId)||typeof (noteId||projectId)!=='string')throw Error('未找到附件来源。');
    const {buildKnowledgeIndex}=await import('./workdeck-core.mjs');
    const current=()=>{
      const library=readKnowledge();
      if(noteId)return library.notes.find(n=>n.id===noteId&&!n.archivedAt&&!library.deletedNoteIds?.includes(n.id))?.attachments.find(f=>f.id===fileId);
      const s=store.readProject(projectId);
      if(s?.project.id===projectId&&!s.project.deletedAt)
        return buildKnowledgeIndex({...library,notes:[]},[s]).find(r=>r.file?.id===fileId&&(!r.taskId||s.tasks[r.taskId]&&!s.deletedTasks?.[r.taskId]&&!s.collaboration?.tasks[r.taskId]?.archived))?.file;
    };
    const file=current();
    if(!file)throw Error('附件来源已变化。');
    const reader=noteId?graphFiles:createKnowledgeFileReader({readBytes:id=>store.attachment(projectId,id)});
    const {text='',method,status}=await reader.read(file);
    const after=current();
    if(!after||after.name!==file.name||after.size!==file.size||after.sha256!==file.sha256||maintenanceActive)
      throw Error('附件来源已变化。');
    const position=term?text.toLowerCase().indexOf(term.toLowerCase()):0;
    if(input.matchOnly&&position<0)return {status,method,partial:status==='partial'};
    const start=Math.max(0,position-700);
    return {status,method,text:text.slice(start,start+16000),partial:status==='partial'||text.length>16000};
  });
  handle('knowledge-attachment-quote', anchor => graphFiles.quote(readKnowledge(),anchor));
  function currentProjectMaterial(model,projectId,itemId) {
    if (maintenanceActive || deletingProjects.has(projectId) || quitting) throw Error('项目正在维护，请稍后再试。');
    const snapshot=store.readProject(projectId);
    if (snapshot?.project?.id!==projectId || snapshot.project.deletedAt) throw Error('项目已移除。');
    const library=readKnowledge();
    const item=model.getProjectSpaceCollection(library,projectId,snapshot).find(row=>row.id===itemId);
    if (!item) throw Error('这份资料已移出项目。');
    return {model,library,item,fingerprint:model.materialFingerprint(projectId,item),cached:model.cachedMaterialInsight(library,projectId,item)};
  }
  handle('note-result:cover', createResultCoverService({
    lookup:async(noteId,scope)=>{
      if (quitting || maintenanceActive) return;
      const library=readKnowledge(), note=library.notes.find(row=>row.id===noteId && !row.archivedAt);
      if (!note || library.deletedNoteIds?.includes(noteId)) return;
      if (scope.kind==='answer' && !scope.projectId) {
        const answer=note.expansions.find(row=>row.id===scope.id);
        return answer && {title:answer.question,body:answer.answer,covers:note.resultCovers};
      }
      const project=scope.projectId && store.readProject(scope.projectId);
      if (!project || deletingProjects.has(scope.projectId)) return;
      const {projectNoteReceipts}=await import('./workdeck-core.mjs');
      const anchors=projectNoteReceipts([project],library.notes).get(noteId)??[];
      const receipt=anchors.flatMap(anchor=>anchor.receipts).find(row=>row.id===scope.id && row.kind==='成果');
      return receipt && {title:receipt.title,body:receipt.text,covers:note.resultCovers};
    },
    save:(noteId,key,drawing)=>{
      const library=readKnowledge(),note=library.notes.find(row=>row.id===noteId && !row.archivedAt);
      if (!note || quitting || maintenanceActive) throw Error('笔记已关闭或移除。');
      note.resultCovers??={};
      note.resultCovers[key]=drawing;
      const raw=JSON.stringify(library);
      if(Buffer.byteLength(raw)>25*1024*1024)throw Error('笔记空间不足以保存封面。');
      store.storage.setItem(knowledgeKey,raw);
      broadcast('knowledge-changed',null);
    },
    selected:()=>configuredAnalysisConnection(store.read('quandeck.configured-agents.v1',[]),service.exportConnections()),
    assist:request=>service.runtime.assist(request,undefined,{signal:graphShutdown.signal}),
  }));
  handle('note-pictures:analyze', createNotePictureAnalyzer({
    readLibrary:()=>{
      if (maintenanceActive || quitting) throw Error('正在维护笔记库，请稍后重试。');
      return readKnowledge();
    },
    readBytes:id=>store.attachment(knowledgeFiles,id),
    selected:()=>configuredAnalysisConnection(store.read('quandeck.configured-agents.v1',[]),service.exportConnections()),
    assist:request=>service.runtime.assist(request,undefined,{signal:graphShutdown.signal}),
    writeLibrary:library=>{
      const value=JSON.stringify(library);
      if (Buffer.byteLength(value)>25*1024*1024) throw Error('笔记空间不足以保存图片识别结果。');
      store.storage.setItem(knowledgeKey,value);
      broadcast('knowledge-changed',null);
    },
  }));
  handle('project-material:distill', createProjectMaterialDistiller({
    load:async (projectId,itemId)=>currentProjectMaterial(await import('./workdeck-core.mjs'),projectId,itemId),
    selected:()=>configuredAnalysisConnection(store.read('quandeck.configured-agents.v1',[]),service.exportConnections()),
    readFiles:async (projectId,item,files)=>{
      const reader=item.noteId ? graphFiles : createKnowledgeFileReader({readBytes:id=>store.attachment(projectId,id)});
      const results=[];
      for (const file of files) results.push(await reader.read(file));
      return results;
    },
    assist:request=>service.runtime.assist(request,undefined,{signal:graphShutdown.signal}),
    save:async (projectId,itemId,fingerprint,result,agentCurrent)=>{
      const current=currentProjectMaterial(await import('./workdeck-core.mjs'),projectId,itemId),{model,library,item}=current;
      const owner=model.materialOwner(library,projectId,item);
      if (!owner || current.fingerprint!==fingerprint || !agentCurrent()) throw Error('资料或 Agent 已变化，请重新整理。');
      const cache=owner.materialInsights??={},key=model.materialCacheKey(projectId,itemId);
      cache[key]=result;
      const value=JSON.stringify(library);
      if (Buffer.byteLength(value)>25*1024*1024) throw Error('笔记空间不足以保存整理结果。');
      store.storage.setItem(knowledgeKey,value);
      broadcast('knowledge-changed',null);
    },
  }));
  const generateGraph = createKnowledgeGraphGenerator({
    prepareAttachments: graphFiles.prepare,
    signal: graphShutdown.signal,
    readLibrary: () => {
      if (maintenanceActive) throw new Error('正在维护数据，请稍后重试');
      return readKnowledge();
    },
    readConfigured: () => store.read('quandeck.configured-agents.v1', []),
    connections: () => service.exportConnections(),
    assist: request => service.runtime.assist(request),
    onProgress: progress => {
      graphProgress = progress;
      broadcast('knowledge-graph-progress-changed', progress);
    },
    saveGraph: (library, agentGraph) => {
      const value = JSON.stringify({ ...library, agentGraph });
      if (Buffer.byteLength(value) > 25 * 1024 * 1024) throw new Error('笔记空间不足，图谱未保存');
      store.storage.setItem(knowledgeKey, value);
      broadcast('knowledge-changed', null);
    },
  });
  handle('knowledge-generate-graph', generateGraph);
  if (!smokeTest) {
    knowledgeReviews = scheduleKnowledgeReviews({
      generate: generateGraph, readLibrary: readKnowledge,
      canRun: () => !quitting && !maintenanceActive && !!store.read('quandeck.configured-agents.v1', [])[0]?.connectionId,
      onError: error => console.warn('知识回顾暂缓', error.message),
    });
    knowledgeReviews.changed();
  }
  async function readQuestionProject(projectId,focus) {
    if (maintenanceActive || deletingProjects.has(projectId)) throw Error('项目正在维护，请稍后再试。');
    const snapshot = await (await ensureCore()).getProjectSnapshot(projectId);
    if (snapshot?.project.id !== projectId || snapshot.project.deletedAt) return;
    const {savedProjectDiscussion} = await import('./workdeck-core.mjs');
    if (maintenanceActive || deletingProjects.has(projectId) || !store.hasLiveProject(projectId)) {
      throw Error('项目已移除或正在维护。');
    }
    return savedProjectDiscussion(snapshot, readKnowledge().notes,undefined,typeof focus==='object'?focus:undefined);
  }
  const assistantRequests = createAssistantRequests();
  const temporary=temporaryConversations({readKnowledge,discussion:readQuestionProject,connection:studioConnection,
    available:()=>!maintenanceActive&&!quitting,
    projects:()=>liveProjectIds().map(id=>store.readProject(id)).filter(Boolean),
    project:id=>!deletingProjects.has(id)&&store.hasLiveProject(id)?store.readProject(id):undefined,
    assist:(...args)=>service.runtime.assist(...args)});
  ipcMain.handle('temporary-end',(event,id)=>{
    requireTrusted(event);
    return temporary.end(event.sender,id);
  });
  const previewAlbums=discoveryAlbums();
  const interactionFor = event => (data,signal) => showAgentRequest(data,signal,event);
  askAgentPermission = interactionFor();
  async function showAgentRequest({tool, summary, choices, questions, unsupported, sourceSessionId, studioRequestId, optional, followUpId}, signal,event) {
    signal?.throwIfAborted();
    if(event)requireTrusted(event);
    const owner=event?BrowserWindow.fromWebContents(event.sender):window;
    if(!owner||owner.isDestroyed())return;
    if(unsupported){
      if(tool!=='codex')return;
      let canOpen=false;
      if(process.platform==='darwin'){
        try{canOpen=!!codexThreadUrl(sourceSessionId)}catch{/* Never open an unrecognized thread. */}
      }
      const selection=await dialog.showMessageBox(owner,{type:'info',title:'Codex 需要你处理',
        message:'这个交互需要在 Codex 中处理。',detail:'QuanDeck 暂时无法展示这个请求。请在原会话中核对，当前没有提交回答或授权。',
        buttons:canOpen?['关闭','打开 Codex 原会话']:['关闭'],defaultId:0,cancelId:0,noLink:true,signal});
      if(canOpen&&selection.response===1&&!signal?.aborted&&!owner.isDestroyed()){
        const opened=await openCodexDesktop(sourceSessionId).catch(()=>false);
        if(!opened&&!owner.isDestroyed()&&!signal?.aborted)
          await dialog.showMessageBox(owner,{type:'info',message:'无法自动打开 Codex，请在源程序中查看原会话。',buttons:['知道了'],signal});
      }
      return;
    }
    // Native message boxes grow with long commands and can push all buttons
    // off screen. The originating window already owns a cancellable prompt queue.
    const request=questions ? {tool,questions,...studioRequestId&&{studioRequestId},...optional&&{optional:true},...followUpId&&{followUpId}} : {tool,permission:{summary,choices:publicApprovalChoices(choices)}};
    const result=await askOnPort(new electron.MessageChannelMain(),(question,port)=>{
      if(!owner.webContents.getURL().startsWith('quandeck://app/'))throw Error('页面来源无效');
      owner.webContents.postMessage('agent-question',question,[port]);
    },request,signal);
    signal?.throwIfAborted();
    if(questions)return result;
    if(Number.isInteger(result) && result>=0 && result<choices.length)return result;
    // Escape and window close can never select a grant.
    return choices.findIndex(choice=>choice.scope==='cancel' || choice.scope==='deny');
  }
  ipcMain.handle('assistant-stop', (event, id) => {
    requireTrusted(event);
    temporary.stop(event.sender,id);
    previewAlbums.close(event.sender,id);
    return assistantRequests.stop(event.sender.id, id);
  });
  ipcMain.handle('guide:photos',(event,projectId,ids,requestId)=>{
    requireTrusted(event);
    return assistantRequests.run(event.sender.id,requestId,async signal=>{
      await ensureCore();
      return findGuidePhotos({projectId,ids,requestId,signal,domain:await import('./workdeck-core.mjs'),
        connection:()=>configuredAnalysisConnection(store.read('quandeck.configured-agents.v1',[]),service.exportConnections()),
        read:id=>{
          if(maintenanceActive||deletingProjects.has(id)||quitting)throw Error('项目正在维护。');
          return {snapshot:store.readProject(id),library:readKnowledge()};
        },assist:(...args)=>service.runtime.assist(...args),
      });
    });
  });
  ipcMain.handle('project-outcome-preview', (event, projectId, requestId) => {
    requireTrusted(event);
    if (typeof projectId!=='string' || !projectId || projectId.length>200) throw Error('项目无效');
    return assistantRequests.run(event.sender.id,requestId,async signal=>{
      await ensureCore();
      return outcomeOrganizer.preview(projectId,signal);
    });
  });
  ipcMain.handle('project-outcome-guide', (event, projectId, requestId, proof) => {
    requireTrusted(event);
    if (typeof projectId!=='string' || !projectId || projectId.length>200) throw Error('项目无效');
    return assistantRequests.run(event.sender.id,requestId,async signal=>{
      await ensureCore();
      return outcomeOrganizer.generate(projectId,requestId,signal,proof);
    });
  });
  ipcMain.handle('project-chat:ask', async (event, input) => {
    requireTrusted(event);
    const askAgentPermission=interactionFor(event);
    if (maintenanceActive) throw Error('正在维护数据，请稍后重试。');
    const {projectId, requestId} = input;
    const {noteBrowserPrompt,methodGuidance,reusableAgentProfiles,projectChatHandoff}=await import('./workdeck-core.mjs');
    const connection=input.agentConnectionId===undefined
      ? configuredRelayConnection(store.read('quandeck.configured-agents.v1', []),service.exportConnections())
      : studioConnection(reusableAgentProfiles,input.agentConnectionId);
    const progress = update => {
      if (!event.sender.isDestroyed()) event.sender.send('project-chat:progress', {...update, projectId, requestId, provider:connection?.tool});
    };
    return assistantRequests.run(event.sender.id, requestId, async signal => relayProjectChat(input, {
      projectChatHandoff,
      agentRelay:true,noteBrowserPrompt,methodGuidance,connection,
      readNote:(id, noteId) => {
        if (maintenanceActive || deletingProjects.has(id) || !store.hasLiveProject(id)) throw Error('项目已移除或正在维护。');
        return readKnowledge().notes.find(note => note.id === noteId);
      },
      readInitialMemory:readQuestionProject, readCurrentMemory:readQuestionProject,
      readTravelContext: async (note,turn) => {
        const {projectTripInstruction,savedTripOutline,projectPlaceAnswer}=await import('./workdeck-core.mjs');
        const places=!turn.itineraryRequest&&!turn.itineraryView&&!turn.quote&&!turn.scope&&!turn.materials?.length&&!turn.workspace&&
          await projectPlaceAnswer(turn.question,note.projectAnalysisChat.slice(0,note.projectAnalysisChat.indexOf(turn)),
            request=>queryPlaces(online.travelCatalog(),request,signal));
        signal.throwIfAborted();
        if(places)progress({stage:'places',text:places});
        return {instruction:projectTripInstruction(turn),outline:savedTripOutline(note.projectTripPlan),places:places||undefined};
      },
      readProjectBriefSource: async id=>(await readQuestionProject(id))?.ledger.project.goal,
      readTaskIntakes:async note => (await import('./workdeck-core.mjs')).projectIntakeMemory(note),
      assist:(request, loadProjectMemory, loadProjectUpdates) => service.runtime.assist(request, progress, {
        projectFiles:projectFilesForResearch(request), signal, loadProjectMemory, loadProjectUpdates, askAgentPermission}),
      progress, signal,
    }));
  });
  ipcMain.handle('flight-reference-search', async (event,query,requestId) => {
    requireTrusted(event);
    if (maintenanceActive) throw Error('正在维护数据，请稍后重试。');
    const { flightCardSchema, readAgentFlightReply, reusableAgentProfiles } = await import('./workdeck-core.mjs');
    const connection=studioConnection(reusableAgentProfiles);
    const askAgentPermission=interactionFor(event);
    return lookupFlightReferences(query, {
      connection, tripStatus:toolkit.tripStatus(connection), flightCardSchema, readAgentFlightReply,
      findBrowser:()=>findBinary('ego-browser'),signal:graphShutdown.signal,
      progress:card=>{
        if(typeof requestId==='string'&&requestId.length===36&&!event.sender.isDestroyed())
          event.sender.send('flight-reference-progress',{requestId,card});
      },
      assist: request => service.runtime.assist(request, undefined, {signal:graphShutdown.signal,askAgentPermission}),
    });
  });
  let readingTravelUpload=false;
  handle('knowledge-travel-upload-text',async bytes=>{
    if(process.platform!=='darwin'||maintenanceActive||readingTravelUpload)throw Error('本机识别暂时不可用。');
    readingTravelUpload=true;
    try{return await travelUploadText(bytes)}
    catch{throw Error('本机未识别到文字，请粘贴摘录或先保存原件。')}
    finally{readingTravelUpload=false}
  });
  const readPlaces=placeReader(()=>online.travelCatalog());
  ipcMain.handle('knowledge-travel-places', async (event,input)=>{
    requireTrusted(event);
    if(maintenanceActive||!input)return {rows:[]};
    if(input.kind==='photos'){
      if(typeof input.noteId!=='string'||typeof input.requestId!=='string'||!Number.isSafeInteger(input.revision))return {rows:[]};
      return {rows:[],additions:await placePhotos.take(event.sender,input)};
    }
    if(input.kind==='receipt'){
      const {noteId,requestId}=input;
      if(typeof noteId!=='string'||typeof requestId!=='string')return {rows:[]};
      const [{missingTripCards},{restoreTripCards}]=await Promise.all([
        import('./workdeck-core.mjs'),import('./travel-agent-first.mjs')]);
      const current=store.watchDocument(knowledgeKey,library=>library?.notes.find(n=>n.id===noteId&&!n.archivedAt));
      return restoreTripCards({noteId,requestId},()=>{
        const note=!maintenanceActive&&current();
        return note?.studio&&missingTripCards(note.studio,noteId,requestId);
      },online.travelCatalog());
    }
    if(input.kind==='visit'){
      const {kind,question,area,food,anchor}=input;
      return readPlaces({kind,question,area,food:food===true,anchor});
    }
    if(input.kind==='catalog'){
      const {kind,question,area,page}=input;
      if(typeof question==='string'&&question.length<=110&&!placeSources(question).cloud)
        return localNamedCatalog(openPlaces,{question,area:area??'',page});
      return readPlaces({kind,question,area,page});
    }
    if(!['suggest','material','near','guide'].includes(input.kind))return {rows:[]};
    const {kind,question,center,area,nearPage}=input;
    if(nearPage!==undefined&&(kind!=='near'||!Number.isInteger(nearPage)||nearPage<0||nearPage>3))return {rows:[]};
    return readPlaces({kind,question,center,area,nearPage});
  });
  // An in-memory Chromium network partition honours the system route without
  // inheriting a browser profile, session cookies or a persistent image cache.
  const fetchPlaceMedia=(url,options)=>electron.session.fromPartition('quandeck-public-media',{cache:false})
    .fetch(url,{...options,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  handle('knowledge-travel-picture', async (url,full=false) => {
    if(full==='local'){
      const {openPlacePreview}=await import('./travel-open-config.mjs');
      return await openPlacePreview(url)||'';
    }
    if(typeof url==='string'&&/^https:\/\/www\.mapillary\.com\/app\/\?pKey=\d+$/.test(url)){
      const data=await streetPreview(url,fetchPlaceMedia);
      if(!data)return '';
      const {width,height}=nativeImage.createFromDataURL(data).getSize();
      return width>=320&&height>=180&&width*height<=12000000?data:'';
    }
    const serverImage=typeof url==='string'&&/^https:\/\/www\.t-react\.com\/quandeck\/v1\/travel\/media\/[a-f0-9]{64}\.(?:jpg|webp|png)$/.test(url);
    if(!full&&!serverImage){
      const {readCardThumbnail}=await import('./card-pictures.mjs');
      const cached=await readCardThumbnail(app.getPath('userData'),url);
      if(cached)return cached;
    }
    const {loadReferencePicture}=await import('./card-pictures.mjs');
    const source=await loadReferencePicture(url,undefined,fetchPlaceMedia);
    const picture=nativeImage.createFromDataURL(source);
    const {width,height}=picture.getSize();
    if(!width||!height||width*height>48000000)throw Error('不能预览这张照片。');
    const bound=full?2000:700;
    const resized=Math.max(width,height)>bound?picture.resize(width>height?{width:bound}:{height:bound}):picture;
    return 'data:image/jpeg;base64,'+resized.toJPEG(full?90:82).toString('base64');
  });
  function photoProbe(event,requestId,signal){
    return async (links,stop=signal)=>{
      const {probePictures,displayCheck}=await import('./travel-gallery.mjs');
      return probePictures(event.sender,links,()=>displayCheck(new electron.MessageChannelMain(),port=>{
        requireTrusted(event);
        event.sender.postMessage('knowledge-studio-images',{requestId,links},[port]);
      },stop));
    };
  }
  ipcMain.handle('knowledge-sentence-card', (event,input) => {
    requireTrusted(event);
    const askAgentPermission=interactionFor(event);
    if(maintenanceActive)throw Error('正在维护数据，请稍后重试。');
    return assistantRequests.run(event.sender.id,input?.requestId,async signal=>{
      const [{composeSentence},{reusableAgentProfiles,readCardDesign,readCardMedia}]=await Promise.all([
        import('./sentence-agent.mjs'),import('./workdeck-core.mjs')]);
      const configured=store.read('quandeck.configured-agents.v1',[]);
      const connection=configuredAnalysisConnection(reusableAgentProfiles(configured).profiles,
        service.exportConnections(),store.defaultAgentId()||undefined);
      return composeSentence(input,{connection,signal,askAgentPermission,readCardDesign,readCardMedia,
        probe:photoProbe(event,input.requestId,signal),
        nativeImage,cacheDir:app.getPath('userData'),
        assist:(request,progress,options)=>service.runtime.assist(request,progress,options),
        progress:card=>{
          if(!event.sender.isDestroyed())event.sender.send('knowledge-answer-progress',{
            noteId:'card-'+input.requestId,requestId:input.requestId,stage:'responding',card
          });
        },
      });
    });
  });
  handle('workspace-destination',target=>{
    if(!target||typeof target!=='object'||Array.isArray(target)||JSON.stringify(target).length>1000000||
      !['notes','projects','search','monitor','ideas','home'].includes(target.page)&&typeof target.tool!=='string')
      throw Error('无法识别来源。');
    return showMain(target,'workspace-destination');
  });
  ipcMain.handle('workspace-chat', (event,input) => {
    requireTrusted(event);
    const askAgentPermission=interactionFor(event);
    if(maintenanceActive)throw Error('正在维护数据，请稍后重试。');
    return assistantRequests.run(event.sender.id,input?.requestId,async signal=>{
      const {reusableAgentProfiles,projectFollowUp,isLocalOnly,methodGuidance}=await import('./workdeck-core.mjs');
      if(isLocalOnly(input?.question||''))throw Error('这条消息要求仅在本机处理，已停止发送。');
      const configured=store.read('quandeck.configured-agents.v1',[]);
      const profiles=reusableAgentProfiles(configured).profiles;
      const connection=input?.agentConnectionId===undefined?
        configuredRelayConnection(profiles,service.exportConnections(),store.defaultAgentId()||undefined):
        configuredRelayConnection(profiles.filter(p=>p.connectionId===input.agentConnectionId),service.exportConnections());
      return askWorkspaceChat(input,{connection,signal,askAgentPermission,readKnowledge,projectFollowUp,methodGuidance,
        project:id=>store.readProject(id),
        assist:(request,progress,options)=>service.runtime.assist(request,progress,options),
        progress:stage=>{
          if(!event.sender.isDestroyed())event.sender.send('knowledge-answer-progress',{
            requestId:input.requestId,noteId:'workspace-'+input.requestId,stage
          });
        },
      });
    });
  });
  const searchCovers=createCoverSearch({BrowserWindow,session:electron.session});
  const openPlaces=createOpenPlaces();
  const placePhotos=createPhotoDelivery(createPlacePhotos({token:streetToken,fetcher:fetchPlaceMedia}));
  app.once('will-quit',()=>openPlaces.close());
  const recommendationCatalog=createRecommendationCatalog(()=>online.travelCatalog());
  const searchVenues=createVenueSearch({BrowserWindow,session:electron.session});
  const turnCovers=createTurnCovers();
  ipcMain.handle('knowledge-idea-album', (event,input) => {
    requireTrusted(event);
    if(maintenanceActive)throw Error('正在维护数据，请稍后重试。');
    return assistantRequests.run(event.sender.id,input?.requestId,async signal=>{
      return loadIdeaAlbum(input,{signal,nativeImage,searchCovers,probe:photoProbe(event,input.requestId,signal),
        onCover:turnCovers.capture(event.sender.id,input),
        readNote:id=>!deletedNoteQuestions.has(id)&&previewAlbums.read(event.sender,id,readKnowledge())});
    });
  });
  function studioConnection(reusableAgentProfiles,connectionId){
    const configured=store.read('quandeck.configured-agents.v1',[]);
    const profiles=reusableAgentProfiles(configured).profiles;
    return connectionId===undefined ? configuredRelayConnection(profiles,service.exportConnections(),store.defaultAgentId()||undefined)
      : selectedChatConnection(profiles,service.exportConnections(),connectionId);
  }
  ipcMain.handle('assistant-prepare',async (event,id='personal-knowledge',kind='studio',connectionId)=>{
    requireTrusted(event);
    if(maintenanceActive||typeof id!=='string'||!id||id.length>200||deletingProjects.has(id)||
      !['studio','project','selection','intent','dialogue'].includes(kind))return;
    let connection;
    if(kind==='project'||kind==='selection'){
      const configured=store.read('quandeck.configured-agents.v1',[]);
      const profiles=connectionId!==undefined?configured.filter(p=>p.connectionId===connectionId):configured;
      connection=configuredRelayConnection(profiles,service.exportConnections());
    }else connection=studioConnection((await import('./workdeck-core.mjs')).reusableAgentProfiles,connectionId);
    if(!connection)return;
    if(kind==='intent'||kind==='dialogue'){
      if(id==='personal-knowledge'&&!maintenanceActive&&!event.sender.isDestroyed())
        await service.runtime.prepareTravelIdeas(connection.connectionId,kind);
      return;
    }
    if(connection.tool!=='codex')return;
    const cwd=await projectFolders.existing(id);
    if(!cwd||maintenanceActive||deletingProjects.has(id)||event.sender.isDestroyed())return;
    await service.runtime.prepareConversation(connection.connectionId,id,cwd,kind==='project');
  });
  ipcMain.handle('trip-match-place-photos',(event,input)=>{
    requireTrusted(event);
    const owner=event.sender.id,askAgentPermission=interactionFor(event);
    return assistantRequests.run(owner,input?.requestId,async signal=>{
      const {currentPhotoMatch,matchCandidates,reusableAgentProfiles}=await import('./workdeck-core.mjs');
      return matchPlacePhotos(input,{
        signal,currentPhotoMatch,matchCandidates,source:key=>tripGuide.source(owner,key),
        selected:id=>studioConnection(reusableAgentProfiles,id),
        readNote:id=>{
          if(quitting||maintenanceActive||event.sender.isDestroyed()||deletedNoteQuestions.has(id))throw Error('原笔记已不可用。');
          return readKnowledge().notes.find(n=>n.id===id);
        },
        active:note=>{
          const p=note.studio.work?.owner;
          return !p||store.hasLiveProject(p.project)&&!deletingProjects.has(p.project)&&
            (!p.sub||store.readProject(p.project)?.projectPlanning?.subprojects?.some(s=>s.id===p.sub));
        },
        assist:req=>service.runtime.assist(req,undefined,{signal:AbortSignal.any([signal,graphShutdown.signal]),askAgentPermission})
      });
    });
  });
  ipcMain.handle('knowledge-prepare-travel-ideas',async event=>{
    requireTrusted(event);
    if(maintenanceActive)return;
    const {reusableAgentProfiles}=await import('./workdeck-core.mjs');
    const connection=studioConnection(reusableAgentProfiles);
    if(connection?.tool==='codex')await service.runtime.prepareTravelIdeas(connection.connectionId);
  });
  ipcMain.handle('knowledge-studio', (event,input) => {
    requireTrusted(event);
    const askAgentPermission=interactionFor(event);
    if(maintenanceActive)throw Error('正在维护数据，请稍后重试。');
    return assistantRequests.run(event.sender.id,input?.requestId,async signal=>{
      if(input?.temporary!==undefined)return temporary.ask(event.sender,input,signal,askAgentPermission);
      const [{composeStudio},{resolveTripMaterial,reusableAgentProfiles,studioChatHandoff,checkResearchRequest,parseWorkAnswer,readCardMedia,readAgentFlightReply,tripFlightInstructions,itineraryBrief,operationContext,tripOperationContext,readAlternatives,attachDirectNoteReply,studioClock,projectFollowUp,isLocalOnly,previousClarification,checkNoteContinuation,notePageContext,outlineScope,tripPlaceScope,tripStopScope,methodGuidance,admitDiscovery,discoverySource,checkScheduleBinding,scheduleConversation}]=await Promise.all([
        import('./travel-studio.mjs'),import('./workdeck-core.mjs')]);
      if(isLocalOnly(input?.question||''))throw Error('这条消息要求仅在本机处理，已停止发送。');
      const directClock=input.direct===true?studioClock():undefined;
      const connection=studioConnection(reusableAgentProfiles,input.agentConnectionId);
      const check=input?.workspace&&workspaceSourceGuard(input.workspace,{signal,readKnowledge,project:id=>store.readProject(id)});
      check?.();
      const preview=input.discovery===undefined?undefined:admitDiscovery(input);
      if(preview)input={...input,context:preview.context};
      const readTrip=store.watchDocument(knowledgeKey,library=>preview?discoverySource(library,preview.note):
        library?.notes.find(n=>n.id===input.noteId&&!n.archivedAt));
      const note=readTrip(),studio=note?.studio;
      if(studio?.turns.find(turn=>turn.id===input.requestId)?.media?.imageIds?.length&&!input.imageIds?.length)
        throw Error('请重新附上本轮图片。');
      const trip=input.direct!==true&&studio?.kind==='travel'&&!input.work&&!input.channel&&['ideas','consult','plan','explore','note'].includes(input.mode);
      const savedTurn=studio?.turns.find(turn=>turn.id===input.requestId);
      if(savedTurn?.agentConnectionId!==input.agentConnectionId||input.agentConnectionId!==undefined&&
        (!savedTurn||savedTurn.question!==input.question||savedTurn.stopped||savedTurn.dismissed||savedTurn.result))
        throw Error('原提问或接手 Agent 已变化，请从最新对话重新发送。');
      // A calendar reference is read-only. Rebuild it from committed IDs, not
      // a renderer-supplied project. watchDocument invalidates on any DB write.
      const calendar=studio?.kind==='note'&&savedTurn?.scheduleStamp&&!input.direct;
      let checkedNote,binding;
      const checkCalendar=latest=>{
        if(!calendar||latest&&latest===checkedNote)return;
        const turn=latest?.studio?.turns.find(t=>t.id===input.requestId);
        if(!turn||turn.stopped||turn.dismissed||turn.result||turn.question!==input.question||
          turn.scheduleStamp!==savedTurn.scheduleStamp||turn.memoryScope!==savedTurn.memoryScope)
          throw Error('日程提问已变化，请从原笔记重新发送。');
        binding=checkScheduleBinding(latest,store.projectIds().map(id=>store.readProject(id)).filter(Boolean),turn);
        checkedNote=latest;
      };
      checkCalendar(note);
      const conversation=scheduleConversation(studio,binding);
      if(savedTurn?.continuation)checkNoteContinuation(conversation,savedTurn,input);
      if(savedTurn?.page)input={...input,context:notePageContext(note,savedTurn,input)};
      const checkStudy=checkResearchRequest(note,savedTurn,input);
      if(savedTurn?.media?.photoBrief!==input.photoBrief)
        throw Error('照片整理方式已变化，请重新发送。');
      if(input.interpret?.clarification){
        const prior=previousClarification(conversation,input.requestId);
        if(!prior||!savedTurn||savedTurn.question!==input.question||savedTurn.stopped||savedTurn.result||
          prior.question!==input.interpret.clarification.question||prior.ask!==input.interpret.clarification.ask)
          throw Error('待补充的问题已有变化，请在原笔记中继续。');
      }
      if(input.dialogue&&(!trip||!savedTurn?.dialogue||savedTurn.question!==input.question||
        savedTurn.mode!==input.mode||savedTurn.result||savedTurn.stopped||savedTurn.dismissed))
        throw Error('旅行对话已变化，请回到这篇笔记继续。');
      const review=studio?.turns.find(turn=>turn.id===input.requestId&&turn.impact);
      if(review&&(studio.kind!=='note'||review.mode!=='note'||review.result||review.stopped||
        review.question!==input.question||review.impact.revision!==input.revision))
        throw Error('笔记已经变化，请按最新内容重新检查。');
      let focused=false;
      if(input.recognizeOriginal){
        const turn=studio?.turns.find(t=>t.id===input.requestId);
        const record=turn?.originalId&&studio.collected?.find(c=>c.id===turn.originalId&&!c.archived);
        if(!trip||input.mode!=='ideas'||!record||turn.mode!=='ideas'||turn.stopped||turn.result||
          turn.question!==input.question||turn.imageCount!==input.pictures?.length||
          (record.kind!=='pdf'&&(record.kind==='image')!==!!input.pictures?.length))
          throw Error('素材已变化，请重新打开并确认。');
        if(record.projectRef){
          const id=studio.work?.owner?.project;
          if(!id||id!==record.projectRef.projectId||deletingProjects.has(id))throw Error('引用的项目资料已不可用。');
          resolveTripMaterial(readKnowledge(),note,store.readProject(id),record.projectRef);
        }
        focused=true;
      }
      if(input.operation!==undefined||input.interpret?.itinerary){
        const turn=studio?.turns.find(t=>t.id===input.requestId);
        if(!trip||!turn||turn.mode!==input.mode||turn.stopped||turn.result||turn.question!==input.question||
          input.workspace||input.pictures||input.flight||input.planBrief||input.expandIdeas||
          JSON.stringify(input.operation)!==JSON.stringify(turn.operation)||
          JSON.stringify(input.interpret)!==JSON.stringify(turn.interpret)||
          turn.basedOnPlan!==(note.projectTripPlan?.revision??0))
          throw Error('旅行操作与当前行程不匹配，请重新选择。');
        const context=input.operation?tripOperationContext(note,turn):operationContext(note,turn);
        if(context!==undefined){input={...input,context};focused=true}
      }
      if(input.planBrief?.resumeDays!==undefined){
        // Rebuild the continuation from the committed note at admission.
        // Never ask the next agent to use a stale renderer's day list.
        if(!trip||input.mode!=='plan'||input.workspace||studio.turns.at(-1)?.question!==input.question)
          throw Error('请从原来的旅行对话继续排。');
        input={...input,planBrief:itineraryBrief(note,undefined,input.requestId)};
      }else if(trip&&input.mode==='plan'&&input.planBrief&&!input.work){
        // Scope and earlier proposals belong to the saved request, not an
        // arbitrary renderer payload or a different parallel plan.
        if(!savedTurn||savedTurn.question!==input.question||savedTurn.mode!=='plan'||savedTurn.stopped||
          savedTurn.dismissed||savedTurn.basedOnPlan!==(note.projectTripPlan?.revision??0)||
          JSON.stringify(savedTurn.selectedKeys)!==JSON.stringify(studio.favorites))
          throw Error('旅行条件或日程已修改，请按最新行程再排。');
        input={...input,planBrief:itineraryBrief(note,savedTurn.reference?input.context:undefined,undefined,input.requestId)};
      }
      // A note/work intent can return the final answer without a second call.
      const selectedIntent=!!savedTurn?.agentConnectionId&&!!input.interpret&&
        JSON.stringify(savedTurn.interpret)===JSON.stringify(input.interpret);
      const writing=studio?.kind==='note'&&!input.direct&&(['note','write'].includes(input.mode)||
        selectedIntent&&['work','note'].includes(input.interpret.scope));
      const owner=trip||writing?studio.work?.owner??binding?.scope:undefined;
      if(writing&&owner){
        const turn=studio.turns.find(t=>t.id===input.requestId);
        if(!turn||turn.question!==input.question||turn.stopped||turn.result||turn.direct||
          turn.memoryScope!==JSON.stringify([owner.project,owner.sub||'']))
          throw Error('会话或所属项目已有变化，请从最新笔记重新发送。');
      }
      const scopeRevision=studio?.membershipRevision??0;
      if(owner&&input.workspace&&projectFollowUp(input.question))
        throw Error('项目追问不能附加工作台记录，请从当前项目重新提问。');
      const briefRevision=studio?.briefRevision??0;
      const checkOwner=()=>{
        if(!trip&&!writing&&!calendar)return;
        const latest=readTrip(),current=latest?.studio;
        checkCalendar(latest);
        if(focused&&latest?.projectTripPlan?.revision!==note.projectTripPlan?.revision)
          throw Error('行程已更新，请按最新安排重新核对。');
        if(current?.kind!==studio.kind||current.work?.owner?.project!==studio.work?.owner?.project||
          current.work?.owner?.sub!==studio.work?.owner?.sub||
          (current.membershipRevision??0)!==scopeRevision||(current.briefRevision??0)!==briefRevision||
          owner?.sub&&!store.readProject(owner.project)?.projectPlanning?.subprojects?.some(s=>s.id===owner.sub)||
          owner&&(!store.hasLiveProject(owner.project)||deletingProjects.has(owner.project)))
          throw Error(trip?'旅行的关联项目已变化，请重新发送。':'笔记的关联项目已变化，请重新发送。');
      };
      const projectMemory=owner&&!review&&!focused&&(!input.interpret||selectedIntent)?async()=>{
        const project=await readQuestionProject(owner.project,writing?{noteId:note.id,sub:owner.sub,query:input.question}:undefined);
        checkOwner();
        return (trip?travelMemoryPacket:studioWritingMemory)(project,owner,input.noteId);
      }:undefined;
      checkOwner();
      const discovery=trip&&savedTurn&&!review&&savedTurn.question===input.question&&savedTurn.mode===input.mode&&
        tripPlaceScope(studio,savedTurn);
      const topics=travelRequest(note,input,discovery)||travelRequest(note,input);
      const route=trip&&savedTurn&&!review&&!input.interpret&&!input.workspace&&!input.pictures&&!input.imageIds&&
        !input.operation&&!input.flight&&!input.expandIdeas&&savedTurn.question===input.question&&savedTurn.mode===input.mode&&
        (input.dialogue||input.mode==='plan'&&input.planBrief&&!input.planBrief.resumeDays)&&
        outlineScope(studio,savedTurn,note.projectTripPlan);
      const stops=trip&&savedTurn&&!review&&input.mode==='plan'&&input.planBrief&&!input.interpret&&
        !input.workspace&&!input.operation&&!input.flight&&!input.pictures&&!input.imageIds&&
        savedTurn.question===input.question&&tripStopScope(studio,savedTurn);
      const catalog=(topics||route||discovery||stops)&&online.travelCatalog();
      const covers=topics&&catalog&&!input.dialogue?turnCovers.begin(event.sender.id,input):undefined;
      const photos=discovery&&placePhotos.begin(event.sender,input,signal,()=>{
        try{
          checkOwner();
          const active=readTrip()?.studio?.turns?.at(-1);
          return !maintenanceActive&&!event.sender.isDestroyed()&&!deletedNoteQuestions.has(input.noteId)&&
            active?.id===input.requestId&&!active.stopped&&!active.dismissed&&active.question===input.question;
        }catch{return false}
      });
      const result=await composeStudio(input,{connection,signal,askAgentPermission,searchVenues,nativeImage,parseWorkAnswer,checkStudy,readCardMedia,railCache:app.getPath('userData'),
        // Structured studies already get the same selected lens from editionContext.
        methodGuide:!input.direct&&!input.interpret&&input.work?.action!=='study'&&savedTurn&&
          savedTurn.question===input.question&&savedTurn.channel===input.channel&&
          methodGuidance(savedTurn.methodPlan,savedTurn.question,
            savedTurn.page&&note.pageBook?.items.some(p=>!p.hidden&&(p.outlineNumber||p.slide))?savedTurn.page.number:undefined),
        recommendationCatalog,placeProviders:{open:openPlaces,photos,google:mapService.googlePlaces,googleEnabled:mapService.googleEnabled},
        dialogueScope:input.dialogue?JSON.stringify([owner?.project,owner?.sub,scopeRevision,briefRevision]):undefined,
        discovery:discovery&&{...discovery,catalog},
        route:route&&{...route,catalog},
        planCatalog:stops&&catalog,
        publicTrip:topics&&{topics,catalog,cover:covers?.read,places:mapService.publicPlaces,canPublish:()=>{
          checkOwner();
          const current=readTrip();
          const latest=travelRequest(current,input,discovery)||travelRequest(current,input);
          return latest?.length===topics.length&&latest.every((t,i)=>t.key===topics[i].key);
        }},
        readLibrary:readKnowledge,readAttachment:id=>store.attachment(knowledgeFiles,id),
        photoContext:query=>markdownVault.context(query),
        handoff:savedTurn&&!input.direct&&(!input.interpret||selectedIntent)&&!focused&&!review&&(trip||writing)
          ? studioChatHandoff(conversation,savedTurn):undefined,
        trip,projectMemory,impactCheck:!!review,readAlternatives,scopedWriting:writing&&!!(owner||scopeRevision||studio.work?.intake||studio.work?.production),
        findBrowser:()=>findBinary('ego-browser'),readAgentFlightReply,tripFlightInstructions,
        tripStatus:input.mode==='flights'?toolkit.tripStatus(connection):undefined,
        previousFlights:(noteId,turnId)=>readKnowledge().notes.find(n=>n.id===noteId&&!n.archivedAt)?.studio
          ?.turns.find(t=>t.id===turnId&&t.mode==='flights'&&!t.stopped&&!t.dismissed)?.result?.shape.flightCards,
        probe:photoProbe(event,input.requestId,signal),
        current:(id,revision,starting)=>{
          checkOwner();
          const latest=readTrip();
          if(starting&&savedTurn?.page){
            const admitted=latest?.studio?.turns.find(t=>t.id===savedTurn.id);
            if(!admitted?.page||admitted.page.id!==savedTurn.page.id||notePageContext(latest,admitted,input)!==input.context)
              throw Error('当前页已修改，请核对后重新发送。');
          }
          return !deletedNoteQuestions.has(id)&&!!latest&&latest.id===id&&(!starting||latest.revision===revision);
        },
        assist:(request,progress,options)=>{
          checkOwner();
          return service.runtime.assist(request,progress,options);
        },
        progress:studio=>{
          directClock?.observe(studio);
          if((trip||writing)&&studio.preview){try{checkOwner()}catch{return}}
          if(!event.sender.isDestroyed()) event.sender.send('knowledge-answer-progress',{
            noteId:input.noteId,requestId:input.requestId,stage:'responding',studio
          });
        },
      }).finally(()=>covers?.close());
      check?.();
      checkOwner();
      if(preview&&!signal.aborted&&result.shape?.places.length&&readTrip()===preview.note)
        previewAlbums.keep(event.sender,result);
      // Persist a completed personal reply before handing it back to the window.
      // A competing edit may change the library but must never replay the request.
      if(input.direct===true&&studio?.kind==='note'&&!studio.work?.owner&&!note.specProjectId&&
        studio.turns.some(t=>t.id===input.requestId&&t.direct&&t.question===input.question)){
        const timing=directClock.finish();
        for(let attempt=0;attempt<4;attempt++){
          signal.throwIfAborted();
          const before=store.storage.getItem(knowledgeKey);
          const library=before&&JSON.parse(before);
          if(!attachDirectNoteReply(library?.notes?.find(n=>n.id===input.noteId),input,result,note,timing))
            throw Error('原提问或笔记已更改，未写入本次回复。');
          if(await compareKnowledge(before,JSON.stringify(library),undefined,signal))return {...result,savedDirect:true};
        }
        throw Error('其他窗口正在更新笔记，本次回复未保存。');
      }
      return result;
    });
  });
  ipcMain.handle('knowledge-expand', async (event, input) => {
    requireTrusted(event);
    const askAgentPermission=interactionFor(event);
    if (maintenanceActive) throw new Error('正在维护数据，请稍后重试');
    const configured = store.read('quandeck.configured-agents.v1', []);
    const connections = service.exportConnections();
    const findConnection = id => configured.some(profile => profile.connectionId === id)
      ? connections.find(row => row.connectionId === id) : undefined;
    if (deletedNoteQuestions.has(input.noteId)) throw Error('原笔记已删除');
    // Admit the request before the first await so stopping immediately after send cannot miss it.
    const answer = async signal => {
      const {presentationInstruction,noteBrowserPrompt,noteTravelCardInstructions,noteStayHistory,readAgentTravelReply,reusableAgentProfiles}=await import('./workdeck-core.mjs');
      signal?.throwIfAborted();
      const storyMap = input.notePurpose === 'story-map' || input.notePurpose === 'story-map-source';
      const connection = storyMap
        ? configuredAnalysisConnection(reusableAgentProfiles(configured).profiles, connections, store.defaultAgentId() ?? '')
        : findConnection(configured[0]?.connectionId);
      if (storyMap && !input.agentConnectionId && !connection)
        throw Error('请在设置中将已连接的 Codex、Claude Code 或 DeepSeek Harness 设为默认 Agent 来总结章节。');
      return relayNoteQuestion(input, {presentationInstruction,
        noteBrowserPrompt,noteTravelCardInstructions,noteStayHistory,readAgentTravelReply,
        selectionOnly:true, agentRelay:!storyMap,
        connection, findConnection,
        projectId: knowledgeFiles,
        priorBinding: (requestId, noteId) => store.read('runtime.note-thread-bindings', [])
          .find(([key, binding]) => key === requestId && binding.noteId === noteId)?.[1],
        readDiscussionProject:readQuestionProject,
        readLibrary:readKnowledge, readAttachment:id=>store.attachment(knowledgeFiles,id),
        assist: request => {
          return service.runtime.assist(request, progress => {
            if (!event.sender.isDestroyed()) event.sender.send('knowledge-answer-progress', {
              ...progress, noteId: input.noteId, requestId: request.requestId,
            });
          }, {signal,askAgentPermission});
        },
      });
    };
    return input.cancellable ? assistantRequests.run(event.sender.id, input.requestId, answer) : answer();
  });
  handle('task-brief:read', createTaskBriefReader({
    input: async (key, projectId) => {
      if (maintenanceActive || deletingProjects.has(projectId)) throw new Error('正在更新工作区，请稍后再试。');
      const { savedTaskBriefInput } = await import('./workdeck-core.mjs');
      const snapshot = projectId ? await (await ensureCore()).getProjectSnapshot(projectId) : undefined;
      if (projectId && (!snapshot || snapshot.project.deletedAt)) return;
      return savedTaskBriefInput(key, snapshot, readKnowledge().notes);
    },
    selected: () => configuredAnalysisConnection(store.read('quandeck.configured-agents.v1', []), service.exportConnections()),
    assist: request => service.runtime.assist(request),
  }));
  let buildBriefInput;
  handle('project-brief:distill', createProjectBriefDistiller({
    readProject: async projectId => {
      if (maintenanceActive || deletingProjects.has(projectId)) throw new Error('项目正在维护，请稍后再试。');
      buildBriefInput ??= (await import('./workdeck-core.mjs')).savedProjectBriefInput;
      return (await ensureCore()).getProjectSnapshot(projectId);
    },
    materials: snapshot => buildBriefInput(snapshot, readKnowledge().notes),
    mutate: (projectId, apply) => {
      if (maintenanceActive || deletingProjects.has(projectId)) throw new Error('项目正在维护，请稍后再试。');
      return core.mutateRuntimeProject(projectId, apply);
    },
    readConfigured: () => store.read('quandeck.configured-agents.v1', []),
    connections: () => service.exportConnections(),
    assist: request => service.runtime.assist(request),
  }));
  handle('task-compare:run', createTaskCompare({
    readRequirements: async (snapshot, taskId, itemId) => {
      const {readTaskRequirements} = await import('./workdeck-core.mjs');
      return readTaskRequirements(snapshot, readKnowledge(), taskId, itemId);
    },
    readProject: async projectId => {
      if (maintenanceActive || deletingProjects.has(projectId)) throw new Error('该项目正在维护，请稍后重试');
      return (await ensureCore()).getProjectSnapshot(projectId);
    },
    readConfigured: () => store.read('quandeck.configured-agents.v1', []),
    connections: () => service.exportConnections(),
    assist: request => service.runtime.assist(request),
  }));
  const understandDraft = createProjectUnderstanding({
    readConfigured: () => store.read('quandeck.configured-agents.v1', []),
    connections: () => service.exportConnections(),
    assist: (request, signal) => service.runtime.assist(request, undefined, {signal}),
    analysisCore: () => import('./workdeck-core.mjs'),
    knowledgeCandidates: async query => {
      const {projectKnowledgeCandidates} = await import('./workdeck-core.mjs');
      return projectKnowledgeCandidates(readKnowledge(), await (await ensureCore()).listProjects(), query);
    },
  });
  ipcMain.handle('workbench-brief-draft', async (event, input) => {
    requireTrusted(event);
    if (maintenanceActive) throw new Error('正在维护数据，请稍后重试');
    const {requestId, projectId, taskId, itemId, basis} = input ?? {};
    if (![projectId, taskId, basis].every(value => typeof value === 'string' && value.length>0 && value.length<=200) ||
      (itemId !== undefined && (typeof itemId !== 'string' || !itemId || itemId.length>200))) throw Error('任务标识无效。');
    return assistantRequests.run(event.sender.id, requestId, async signal => {
      const snapshot = await (await ensureCore()).getProjectSnapshot(projectId);
      if (!snapshot || snapshot.project.deletedAt) throw Error('项目已不存在。');
      const {readWorkbenchTaskBrief} = await import('./workdeck-core.mjs');
      const brief = readWorkbenchTaskBrief(snapshot, readKnowledge(), taskId, itemId, true);
      const fieldsNeeded=brief.missing.filter(field=>field!=='plan');
      if (brief.basis !== basis || !fieldsNeeded.length) throw Error('任务字段已变化，请关闭后重试。');
      const connection = configuredAnalysisConnection(store.read('quandeck.configured-agents.v1', []), service.exportConnections());
      if (!connection) throw Error('请连接支持拟稿的 Codex、Claude 或 DSH。也可以跳过草案。');
      const limits = {background:1600, plan:2000, deliverable:8000};
      const request = {
        requestId, projectId, connectionId:connection.connectionId, tool:connection.tool, kind:'task-start-brief', timeoutMs:60000,
        outputSchema:{type:'object', additionalProperties:false, required:fieldsNeeded,
          properties:Object.fromEntries(fieldsNeeded.map(field=>[field,{type:'string'}]))},
        prompt:'为任务的缺项拟稿，background 是背景，deliverable 是输出物。只写缺项，不执行任务。资料如下。\n'+JSON.stringify({
          project:snapshot.project.name,title:brief.context.title,missing:fieldsNeeded,
          existing:brief.context.sections.map(section=>({name:section.section,text:section.text.slice(0,3000)})),
        }),
      };
      const receipt=await service.runtime.assist(request, undefined, {signal});
      if (!isAnalysisReceipt(receipt, request)) throw Error('AI 草案来源与本次请求不一致，请重试。');
      const fields={};
      for (const field of fieldsNeeded) {
        const text=receipt.output?.[field];
        if (typeof text !== 'string' || !text.trim() || text.length>limits[field]) throw Error('AI 返回的草案不完整或过长，请重试。');
        fields[field]=text.trim();
      }
      return {basis,fields};
    });
  });
  ipcMain.handle('project-analysis', async (event, input) => {
    requireTrusted(event);
    if (maintenanceActive) throw new Error('正在维护数据，请稍后重试');
    if (!input?.taskId) return input?.requestId
      ? assistantRequests.run(event.sender.id, input.requestId, signal => understandDraft(input, signal))
      : understandDraft(input);
    const {goal, information, projectId, taskId, itemId} = input;
    if (typeof goal !== 'string' || !goal.trim() || goal.length > 2500 ||
        typeof information !== 'string' || information.length > 16000) throw new Error('请检查目标与研究资料');
    const snapshot = await (await ensureCore()).getProjectSnapshot(projectId);
    if (!snapshot?.tasks[taskId] || itemId && !snapshot.orchestrations?.[taskId]?.items[itemId]) throw new Error('任务已不存在');
    const { savedProjectDiscussion } = await import('./workdeck-core.mjs');
    const recalled = projectResearchPrompt(savedProjectDiscussion(snapshot, readKnowledge().notes));
    const configured = store.read('quandeck.configured-agents.v1', [])[0];
    const connection = service.exportConnections().find(row => row.connectionId === configured?.connectionId);
    if (!connection || !['codex', 'claude', 'dsh'].includes(connection.tool)) throw new Error('请先在设置中连接支持分析的 Agent');
    const {projectAnalysisSchema, readProjectAnalysis} = await import('./workdeck-core.mjs');
    const requestId = randomUUID();
    const prompt = '简要回答当前研究问题。只在确实需要用户决定时填写 questions，tasks 返回空数组。\n' +
      JSON.stringify({goal,information,taskId,itemId}) + '\n' + recalled;
    const request = {requestId, projectId, projectResearch:true, connectionId:connection.connectionId,
      tool:connection.tool, kind:'integration', timeoutMs:120000, outputSchema:projectAnalysisSchema, prompt};
    const response = await service.runtime.assist(request, undefined, {projectFiles:projectFilesForResearch(request)});
    if (response.requestId !== requestId || response.projectId !== projectId || response.connectionId !== connection.connectionId ||
      response.contextPolicy !== 'new-isolated-session' || !['sdk-tools-disabled','read-only-isolated','isolated-no-tool-plugins'].includes(response.toolPolicy))
      throw new Error('AI 回复的来源与本次研究不一致');
    return readProjectAnalysis(response.output, response.sourceSessionId, true);
  });
  ipcMain.handle('knowledge-paste-pictures', async (event,mode) => {
    requireTrusted(event);
    const focused=()=>!maintenanceActive&&!event.sender.isDestroyed()&&BrowserWindow.fromWebContents(event.sender)?.isFocused();
    if (!focused())return [];
    const script = `ObjC.import('AppKit');
      const items = $.NSPasteboard.generalPasteboard.pasteboardItems;
      const files = [];
      for (let i = 0; i < Number(items.count); i++) {
        const value = ObjC.unwrap(items.objectAtIndex(i).stringForType('public.file-url'));
        if (typeof value === 'string') files.push(value);
      }
      JSON.stringify(files);`;
    const sources=process.platform==='darwin'?await promisify(execFile)('/usr/bin/osascript',
      ['-l','JavaScript','-e',script],{timeout:5000,maxBuffer:262144}).then(({stdout})=>JSON.parse(stdout),()=>[]):[];
    if(!focused())return [];
    const draft=mode==='draft';
    // Some apps expose a bitmap only to the native clipboard. Chromium's
    // normal file paste takes priority and never reaches this fallback.
    if(!sources.length){
      const picture=await readCopiedImage(clipboard,nativeImage.createFromBuffer);
      if(!focused())return [];
      if(picture?.error)throw Error(picture.error);
      if(!picture?.image)return [];
      const file={name:'剪贴板图片.png',type:'image/png',bytes:picture.image};
      return [draft?file:await store.saveAttachment(knowledgeFiles,file)];
    }
    const saved = [];
    let total=0;
    try {
      for (const url of new Set(sources)) {
        if (typeof url !== 'string' || !url.startsWith('file:')) continue;
        const source = fileURLToPath(url);
        const extension = path.extname(source).toLowerCase().slice(1);
        const type = ({heic:'image/heic',heif:'image/heif',jpg:'image/jpeg',jpeg:'image/jpeg',
          png:'image/png',webp:'image/webp',gif:'image/gif'})[extension];
        if (typeof type !== 'string') continue;
        const file = await lstat(source);
        if (!file.isFile())continue;
        if(!draft){saved.push(await store.importNoteFile(source,file.size,type));continue}
        // Drafts can be dismissed without ever writing a file to the library.
        if(file.size>25*1024*1024||(total+=file.size)>50*1024*1024)throw Error('图片过大，请缩小或分批粘贴。');
        const bytes=await readFile(source);
        const apple=/^image\/hei[cf]$/.test(type);
        if(bytes.length!==file.size||(apple?!/^ftyp(?:hei[cf]|mif1|heix|msf1)/.test(bytes.toString('ascii',4,12)):imageType(bytes)!==type))
          throw Error('图片已变化或格式不匹配，请重新复制。');
        if(!focused())return [];
        saved.push({name:path.basename(source),type,bytes});
      }
      return saved;
    } catch (error) {
      if(!draft)await Promise.allSettled(saved.map(file=>store.removeAttachment(knowledgeFiles,file.id)));
      throw error;
    }
  });
  handle('knowledge-import-file', (source, size, type) => {
    if (maintenanceActive) throw new Error('正在维护数据，请稍后重试');
    return store.importNoteFile(source, size, type);
  });
  handle('attachment-save', async (project, input) => {
    if (maintenanceActive) throw new Error('正在维护数据，请稍后重试');
    if (project === knowledgeFiles) {
      if (!input || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 260 ||
          typeof input.type !== 'string' || input.type.length > 160 || !(input.bytes instanceof ArrayBuffer)) throw new Error('无效的笔记附件');
    } else if (!await (await ensureCore()).getProjectSnapshot(project)) throw new Error('附件项目不存在');
    return store.saveAttachment(project, input);
  });
  handle('knowledge-copy-canvas-file', async (ownerId, fileId, project) => {
    if (maintenanceActive) throw Error('正在维护数据，请稍后重试');
    if (typeof ownerId !== 'string' || !ownerId || typeof fileId !== 'string' ||
        typeof project !== 'string' || !project || project === knowledgeFiles ||
        !await (await ensureCore()).getProjectSnapshot(project)) throw Error('找不到来源或目标项目');
    const file = knowledgeAttachment(readKnowledge(), ownerId, fileId);
    if (!file) throw Error('引用的原文件已移除，请重新选择');
    return store.withAttachmentFiles(knowledgeFiles,async resolve=>store.importDispatchFile(project,await resolve(fileId),file));
  });
  handle('note-send-import-file', async (project, source, size, type) => {
    if (maintenanceActive || typeof project !== 'string' || project === knowledgeFiles ||
        typeof source !== 'string' || !path.isAbsolute(source) ||
        !await (await ensureCore()).getProjectSnapshot(project)) throw Error('找不到来源或目标项目');
    return store.importDispatchFile(project, source, {name:path.basename(source), size, type:type || 'application/octet-stream'});
  });
  handle('attachment-reveal', (project, id) => {
    if (maintenanceActive || typeof project !== 'string' || project === knowledgeFiles) throw Error('项目暂不可用');
    const target = store.registeredAttachmentPath(project, id);
    if (!smokeTest) shell.showItemInFolder(target);
  });
  handle('attachment-verify', (project, id) => {
    if (maintenanceActive || typeof project !== 'string' || project === knowledgeFiles) throw Error('项目暂不可用');
    return store.verifyProjectAttachment(project, id);
  });
  handle('attachment-remove', (project, id) => {
    if (project === knowledgeFiles && knowledgeAttachment(readKnowledge(), undefined, id)) throw new Error('附件仍在笔记中');
    if (project === knowledgeFiles) graphFiles.forget(id);
    return store.removeAttachment(project, id);
  });
  handle('attachment-download', async (project, file) => {
    let destination = project;
    if (project === knowledgeFiles) {
      const library = readKnowledge();
      if (!file || knowledgeAttachment(library, undefined, file.id)?.name !== file.name) throw new Error('未找到笔记附件');
      for (const note of library.notes) {
        const work = note.studio?.work;
        const binding = [work,...(work?.priorBindings ?? [])].find(value =>
          value?.production?.editions?.some(edition=>edition.file?.id===file.id));
        let owner = binding?.owner?.project;
        if (binding?.scope) {
          // Past versions keep their original [project, subproject] scope after a note moves.
          try { const scope = JSON.parse(binding.scope); if (Array.isArray(scope)) owner=scope[0]; }
          catch { continue; }
        }
        if (typeof owner==='string' && owner && store.hasLiveProject(owner)) {
          destination = owner;
          break;
        }
      }
    }
    const result = await dialog.showSaveDialog(window, { defaultPath: path.join(await projectFolders.directory(destination), path.basename(file.name)), title: '保存附件' });
    if (result.canceled || !result.filePath) return false;
    await store.exportAttachment(project, file.id, result.filePath); return true;
  });
  handle('project-delivery-original',async(project,itemId,fileId)=>{
    if(maintenanceActive||typeof project!=='string'||!project||project===knowledgeFiles||
        typeof itemId!=='string'||typeof fileId!=='string')throw Error('所选项目资料不可用。');
    const source=await ensureCore();
    const {deliveryOriginals}=await import('./workdeck-core.mjs');
    const resolve=async()=>{
      const snapshot=await source.getProjectSnapshot(project);
      const library=readKnowledge();
      const row=snapshot?.project.id===project&&deliveryOriginals(snapshot,library)
        .find(item=>item.itemId===itemId&&item.file.id===fileId);
      if(!row||maintenanceActive||(row.noteId&&!knowledgeAttachment(library,row.noteId,fileId)))
        throw Error('项目原件已移除，请重新选择。');
      if(row.file.size>25*1024*1024)throw Error('交付文件不能超过 25 MB。');
      return row;
    };
    const selected=await resolve();
    const bytes=await store.attachment(selected.storage,selected.file.id);
    const latest=await resolve();
    if(JSON.stringify(selected)!==JSON.stringify(latest)||bytes.length!==latest.file.size||
      (latest.file.sha256&&createHash('sha256').update(bytes).digest('hex')!==latest.file.sha256.toLowerCase()))
      throw Error('原件已变化，请重新选择。');
    return bytes;
  });
  handle('workbench-material-preview', async (project,owner,fileId,thumbnail) => {
    if(maintenanceActive)throw Error('正在维护数据，请稍后重试');
    const snapshot=await (await ensureCore()).getProjectSnapshot(project);
    const {findWorkbenchFile}=await import('./workdeck-core.mjs');
    const file=snapshot && findWorkbenchFile(snapshot,readKnowledge(),owner,fileId);
    if(!file)throw Error('该记录已移除或没有这个附件。');
    const bytes=Buffer.from(await store.attachment(project,fileId));
    const small = thumbnail === true;
    return previewOwnedAttachment(file,bytes,process.platform === 'darwin' ? async source => {
      if (/\.(heic|heif)$/i.test(source)) return decodeApplePhoto(source, source + '.png', small ? 420 : 2048, 'png');
      const image = await nativeImage.createThumbnailFromPath(source, {width:small ? 420 : 900,height:small ? 420 : 1000});
      return image.isEmpty() ? Buffer.alloc(0) : image.toPNG();
    } : undefined,{imageThumbnail:small});
  });
  handle('task-attachment-preview', (project, task, file, item) => previewTaskAttachment({ snapshot: id => store.readProject(id), attachment: (id, fileId) => store.attachment(id, fileId) }, project, task, file, item));
  handle('discussion-attachment-preview', (project, plan, conclusion, block, option) => previewDiscussionAttachment({ snapshot: id => store.readProject(id), attachment: (id, fileId) => store.attachment(id, fileId) }, project, plan, conclusion, block, option));
  handle('result-files-preview', async (project, artifact, hash) => {
    await ensureCore();
    return resultFiles.preview(project, artifact, hash);
  });
  handle('result-files-freeze', async (project, artifact, hash, fingerprint) => {
    if (maintenanceActive || deletingProjects.has(project)) throw new Error('该项目正在维护，请稍后重试');
    await ensureCore();
    return resultFiles.freeze(project, artifact, hash, fingerprint);
  });
  handle('spec-attachment-import', async (project, artifact, candidate) => {
    if (maintenanceActive) throw new Error('正在维护数据，请稍后重试');
    await ensureCore(); return specAttachmentImport(project, artifact, candidate);
  });
  handle('output-attachment-preview', (project, output, file, reference) => previewOutputAttachment({ snapshot: id => store.readProject(id), attachment: (id, fileId) => store.attachment(id, fileId) }, project, output, file, reference));
  const attachments = createAttachmentPreview({ readRun: id => service.runtime.read(id), readPreparedInputs: run => {
    const project = store.readProject(run.projectId);
    const session = Object.values(project?.sessions ?? {}).find(session => session.runtime?.runId === run.runId &&
      session.runtime.dispatchId === run.dispatchId && session.runtime.taskId === run.taskId && session.runtime.workItemId === run.workItemId);
    return session?.runtime.preparedInputs ?? [];
  } });
  handle('run-attachment-preview', attachments.preview);
  handle('run-attachment-reveal', async (id, file) => { const value = await attachments.resolve(id, file); if (!smokeTest) shell.showItemInFolder(value.path); });
  handle('run-attachment-choose', async id => {
    service.runtime.read(id);
    const result = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || window, { properties: ['openFile', 'multiSelections'], title: '添加讨论资料', filters: [{ name: '图片、视频与文档', extensions: PREVIEW_EXTENSIONS }] });
    return result.canceled ? [] : attachments.importFiles(id, result.filePaths);
  });
  handle('run-open', openRun);
  handle('run-read', async id => {
    const run=service.runtime.read(id);
    if (!run.toolkitId) return (await workflowHost()).read(id);
    return {...run, controls: {...run.controls,canReply:false,canResume:false}};
  });
  handle('run-control', (id,action,payload)=>service.runtime.read(id).toolkitId ?
    toolkit.control(id,action,payload) : controlRun(id,action,payload));
  handle('installers-clean', () => cleanOlderInstallers(app.getPath('downloads'), app.getVersion()));
  handle('workspace-export-json', async () => {
    const result = await dialog.showSaveDialog(BrowserWindow.getFocusedWindow() || window, {
      title: '导出项目和个人笔记（未加密的 JSON 文件）',
      defaultPath: path.join(app.getPath('documents'), 'QuanDeck-' + new Date().toISOString().slice(0, 10) + '.json'),
      filters: [{name: 'JSON', extensions: ['json']}],
    });
    if (result.canceled || !result.filePath) return null;
    if (maintenanceActive) throw Error('正在维护数据，请稍后重试。');
    const projects = await (await ensureCore()).listProjects();
    return writeWorkspaceExport(result.filePath, projects, readKnowledge());
  });
  let storageScan;
  handle('storage-footprint', () => {
    const executableDirectory = path.dirname(process.execPath);
    const application = app.isPackaged
      ? process.platform === 'darwin' ? path.resolve(executableDirectory, '../..') : executableDirectory
      : undefined;
    storageScan ??= measureStorage({ userData: app.getPath('userData'), application, metrics: app.getAppMetrics() })
      .finally(() => { storageScan = undefined; });
    return storageScan;
  });
  handle('storage-clear-http-cache', () => electron.session.defaultSession.clearCache());
  handle('workspace-backup', async () => {
    await service.runtime.flush?.(); await core?.flushRuntime?.();
    const result = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'], title: '选择工作台备份位置' });
    if (result.canceled || !result.filePaths[0]) return null;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    return store.backup(path.join(result.filePaths[0], `QuanDeck-backup-${stamp}`));
  });
  handle('project-export', async projectId => {
    await ensureCore();
    await flushProjections();
    const prepared = await prepareProjection(projectId);
    if (!prepared || store.projectRevision(projectId) !== prepared.revision) throw new Error('项目不存在或已更新，请重新导出');
    const {hash} = prepared;
    let item = store.outbox.enqueue({ id: 'projection-' + storageDigest({ projectId, hash }), projectId, kind: 'project.projection', payload: { hash } });
    const adapter = preparedProjectionAdapter(store, item, prepared);
    if (item.state === 'done' && (await adapter.query(item, { fence() {} })).state !== 'done') item = store.outbox.enqueue({ id: 'projection-repair-' + randomUUID(), projectId, kind: 'project.projection', payload: { hash } });
    const result = await store.outbox.deliver(item.id, adapter);
    if (result.state !== 'done' || result.receipt?.superseded) throw new Error('导出尚未完成，请重试');
    // User-requested handoff copies are readable files. Internal background projections stay encrypted.
    let generation=result.receipt.generation;
    if (store.projectionKey) {
      if (!smokeTest && (await dialog.showMessageBox(window,{type:'question',buttons:['取消','导出副本'],cancelId:0,defaultId:0,
        message:'导出可直接阅读的项目记忆？',detail:'副本保存在项目文件夹，包含项目背景、任务台账和协作黑板，未加密。'})).response!==1)
        throw Error('已取消导出');
      const target=await projectFolders.directory(projectId);
      if(store.projectRevision(projectId)!==prepared.revision) throw Error('项目已更新，请重新导出');
      generation=await mkdtemp(path.join(target,'QuanDeck-交接-'));
      for(const [name,body] of Object.entries(prepared.prepared.files))
        await writeFile(path.join(generation,name),body,{mode:0o600,flag:'wx'});
    }
    if (!smokeTest) await shell.openPath(generation);
    return {...result.receipt,generation};
  });
  const deleteConfirmations = new WeakMap();
  ipcMain.handle('project-delete-preview', async (event,projectId) => {
    requireTrusted(event);
    if(maintenanceActive||deletingProjects.size)throw Error('正在处理项目删除，请稍后重试');
    await ensureCore();
    const plan=store.previewEraseProject(projectId,{scope:'project'});
    deleteConfirmations.set(event.sender,{projectId,token:plan.token});
    return {token:plan.token,projectName:plan.projectName,backupCount:plan.backupCount};
  });
  ipcMain.handle('project-delete-permanently', async (event,projectId,confirmationToken) => {
    requireTrusted(event);
    if(maintenanceActive||deletingProjects.size)throw Error('正在处理项目删除，请稍后重试');
    const source=await ensureCore();
    if(store.isProjectErased(projectId)&&!store.readProject(projectId))return {erasedProjectIds:[projectId],restartRequired:false,externalCopies:'用户原始文件和 Agent 自身副本保留。'};
    const confirmation=deleteConfirmations.get(event.sender);
    if(!confirmation || confirmation.projectId!==projectId || confirmation.token!==confirmationToken)
      throw Error('删除确认已失效，请重新打开弹窗。');
    deleteConfirmations.delete(event.sender);
    store.validateEraseProject({token:confirmationToken,confirmation:projectId});
    if(maintenanceActive||deletingProjects.size)throw Error('正在维护数据，请稍后重试');
    deletingProjects.add(projectId);service.blockProjectConnections(projectId);
    const runIds=new Set(service.runtime.listRuns().filter(run=>run.projectId===projectId).map(run=>run.runId));
    const connectionIds=new Set(service.exportConnections().map(connection=>connection.connectionId));
    const release = agendaNotifier?.hold();
    try {
      const result=await deleteProjectPermanently({projectId,store,core:source,runtime:service.runtime,drainProjections:async()=>{await projectionDrain;},pruneErasedConnections:()=>{
        const retained=new Set(store.read('runtime.connections',[]).map(connection=>connection.connectionId));
        return service.pruneConnections([...connectionIds].filter(id=>!retained.has(id)),projectId);
      }});
      activityReview?.invalidate();
      broadcast('knowledge-changed',null);
      broadcast('activity-review-changed',null);
      for(const [key,target]of sources)if(runIds.has(key.split(':')[0])&&!target.isDestroyed())target.close();
      return result;
    } finally {
      if(!store.isProjectErased(projectId))service.unblockProjectConnections(projectId);
      deletingProjects.delete(projectId);
      await finishWorkDeletion(projectId, release);
      scheduleProjections();
    }
  });
  handle('project-erase-preview', projectId => store.previewEraseProject(projectId));
  handle('project-erase', async request => {
    if (maintenanceActive || deletingProjects.size) throw new Error('正在维护数据');
    const plan = store.validateEraseProject(request);
    const live = store.read('runtime.runs', []).filter(run => ['running', 'queued', 'waiting_permission', 'waiting_input'].includes(run.status));
    if (live.length) throw new Error('请先暂停所有运行中的任务，再永久清除项目');
    const result = await dialog.showMessageBox(window, { type: 'warning', buttons: ['取消', '永久清除'], defaultId: 0, cancelId: 0, title: '永久清除项目', message: '将永久清除以下项目及关联历史', detail: plan.affectedProjects.map(p => p.name).join('、') + `\n包括附件、摘要、运行记录及 ${plan.backupCount} 份登记备份。无法撤销。Agent 自身或自行复制的副本需另行清除。` });
    if (result.response !== 1) return null;
    maintenanceActive = true;
    try {
      clearInterval(scanTimer); clearTimeout(projectionTimer); core?.stopIntelligence?.(); await core?.stopGoalAutomation?.(); await core?.flushIntelligence?.(); await projectionDrain; core?.dispose?.(); await service.runtime.close(); await service.runtime.flush?.(); await contextAccess?.close();
      const erased = store.eraseProject(request); store.close(); app.relaunch(); app.exit(0); return erased;
    } catch (error) { dialog.showErrorBox('清除未完成', String(error.message || error) + '\n请重启后重新核对；清除登记会在启动时继续处理。'); app.relaunch(); app.exit(1); throw error; }
  });
  handle('workspace-restore', async () => {
    if (maintenanceActive || deletingProjects.size) throw new Error('正在维护数据');
    const selected = await dialog.showOpenDialog(window, { properties: ['openDirectory'], title: '选择 QuanDeck 备份文件夹' });
    if (selected.canceled || !selected.filePaths[0]) return null;
    const confirmed = await dialog.showMessageBox(window, { type: 'warning', buttons: ['取消', '恢复并重启'], defaultId: 0, cancelId: 0, title: '恢复工作台', message: '暂停当前任务并恢复备份', detail: '核对文件完整性后恢复；当前数据保留为回滚点。已永久清除的项目不会被恢复，运行任务需要核对后手动继续。' });
    if (confirmed.response !== 1) return null;
    if (maintenanceActive || deletingProjects.size) throw new Error('正在维护数据');
    let staged;
    try {
      staged = await protection.stageRestore(selected.filePaths[0]);
      if (maintenanceActive || deletingProjects.size) {
        staged.discard();
        throw Error('正在维护数据，请稍后重试。');
      }
    } catch (error) {
      if (error.code !== 'ROLLBACK_EXISTS') throw error;
      const choice = await dialog.showMessageBox(window, {
        type:'info', buttons:['取消','显示回滚副本'], defaultId:0, cancelId:0, title:'保留上次恢复前的数据',
        message:'请先把上次的回滚副本移到安全位置，再重新选择备份。', detail:error.previous,
      });
      if (choice.response === 1) shell.showItemInFolder(error.previous);
      return null;
    }
    maintenanceActive = true;
    try {
      clearInterval(scanTimer); clearTimeout(projectionTimer); core?.stopIntelligence?.(); await core?.stopGoalAutomation?.(); await core?.flushIntelligence?.(); await service.runtime.close(); await service.runtime.flush?.(); await core?.flushRuntime?.(); await projectionDrain; core?.dispose?.(); await contextAccess?.close();
      const restored = staged.commit(); store.close(); app.relaunch(); app.exit(0); return restored;
    } catch (error) { staged.discard(); dialog.showErrorBox('恢复未完成', String(error.message || error)); app.relaunch(); app.exit(1); throw error; }
  });
  service.runtime.subscribe(event => {
    broadcast('run-event', { runId: event.runId });
    queueMicrotask(() => { void core?.flushRuntime?.().catch(error => broadcast('storage-error', String(error.message || error))); });
    if (event.incident?.status === 'open') {
      const key = `health:${event.incident.id}`;
      if (!notified.has(key)) {
        notified.add(key);
        try { store.write('runtime.notifiedIncidents', [...notified].filter(item => item.startsWith('health:')).slice(-500)); }
        catch { broadcast('storage-error', '提醒状态未能保存，任务记录请以工作台为准。'); }
        const preferences = store.read('quandeck.preferences.v1', {});
        const enabled = event.incident.code === 'suspected_stall' ? preferences.alertStalled : preferences.alertExceptions;
        if (preferences.notifications !== false && enabled !== false && Notification.isSupported() && !smokeTest) {
          const run = service.runtime.read(event.runId);
          const notice = new Notification({ title: event.incident.title, body: event.incident.message });
          runNotices.show(notice, run, () => void showMain({ projectId: run.projectId, taskId: run.taskId, runId: run.runId, incidentId: event.incident.id }));
        }
      }
    }
    if (event.fallbackAccepted && event.fallback) {
      const key = `health:fallback:${event.runId}`;
      if (!notified.has(key)) {
        notified.add(key);
        try { store.write('runtime.notifiedIncidents', [...notified].filter(item => item.startsWith('health:')).slice(-500)); }
        catch { broadcast('storage-error', '提醒状态未能保存，任务记录请以工作台为准。'); }
        const preferences = store.read('quandeck.preferences.v1', {});
        if (preferences.notifications !== false && preferences.alertExceptions !== false && Notification.isSupported() && !smokeTest) {
          const run = service.runtime.read(event.runId), connections = service.exportConnections();
          const target = connections.find(item => item.connectionId === event.fallback.toConnectionId);
          const notice = new Notification({ title: '已换用备用 Agent', body: `${target?.displayName || target?.tool || '备用 Agent'} 已接收任务，原执行与切换原因可以在任务中查看。` });
          runNotices.show(notice, run, () => void showMain({ projectId: run.projectId, taskId: run.taskId, runId: run.runId, incidentId: `fallback:${run.runId}` }));
        }
      }
    }
    if (event.request && !notified.has(`${event.runId}:${event.request.id}`)) {
      notified.add(`${event.runId}:${event.request.id}`);
      const preferences = store.read('quandeck.preferences.v1', {});
      if (preferences.notifications !== false && preferences.alertImportant !== false && Notification.isSupported() && !smokeTest) {
        const notice = new Notification({ title: event.request.kind === 'permission' ? 'Agent 需要授权' : 'Agent 等待回复', body: String(event.request.prompt).slice(0, 180) });
        runNotices.show(notice, service.runtime.read(event.runId), () => void openRun(event.runId));
      }
    }
  });
  if (!smokeTest) {
    const isMac = process.platform === 'darwin';
    const icon = isMac
      ? nativeImage.createFromPath(path.join(directory, 'dist/QuanDeckTrayTemplate.png'))
      : nativeImage.createFromPath(path.join(directory, 'dist/favicon.png')).resize({ width: 18, height: 18 });
    if (isMac) icon.setTemplateImage(true);
    tray = new Tray(icon);
    presentTray = createTrayPresenter(tray, items => Menu.buildFromTemplate(items), isMac);
    if (isMac) { tray.setToolTip('QuanDeck'); updateMacTray([]); }
    else tray.on('click', () => void showMain());
  }
  // Legacy attachment blobs have no single owning project.
  electron.session.defaultSession.on('will-download', (_event, item) => {
    item.setSaveDialogOptions({defaultPath:path.join(app.getPath('documents'),path.basename(item.getFilename()))});
  });
  electron.session.defaultSession.setPermissionRequestHandler((contents, permission, reply, details) => {
    const trusted = isClient(contents) && details.requestingUrl.startsWith('quandeck://app/');
    reply(trusted && (permission === 'clipboard-sanitized-write' ||
      (details.isMainFrame && (permission === 'fullscreen' || (permission === 'geolocation' && process.platform !== 'darwin')))));
  });
  await createWindow();
  // Existing projects also receive folders on upgrade, without starting any Agent.
  if (!smokeTest) void projectFolders.prepare(liveProjectIds()).catch(error=>broadcast('storage-error',error.message));
  if (process.platform === 'darwin') {
    handle('selection-toolbar-accessibility', prompt => electron.systemPreferences.isTrustedAccessibilityClient(prompt === true));
  }
  if (!smokeTest && ['darwin','win32'].includes(process.platform)) {
    let capturing = false, missedCapture = false;
    const {screen} = electron;
    const panel = selectionPanel({
      address:toolbarHost.address,
      create:toolbarHost.create,
      reset: () => selection.reset(),
      warn: error => console.warn('Selection toolbar unavailable:', error.message),
      present(toolbar, anchor) {
        if (quitting || capturing) return;
        const pointer = screen.getCursorScreenPoint();
        const raw = Number.isFinite(anchor.x) && Number.isFinite(anchor.y)
          ? {x:Math.round(anchor.x),y:Math.round(anchor.y)} : undefined;
        const windows = process.platform === 'win32';
        const point = raw ? (windows ? screen.screenToDipPoint(raw) : raw) : pointer;
        const bottom = raw && Number.isFinite(anchor.bottom)
          ? (windows ? screen.screenToDipPoint({x:raw.x,y:Math.round(anchor.bottom)}).y : anchor.bottom) : point.y;
        toolbar.setBounds(boundSelectionToolbar({...point,bottom},screen.getDisplayNearestPoint(point).workArea));
        toolbar.showInactive();
      },
    });
    const selection = selectionToolbarState({
      pointingAtToolbar: () => {
        const toolbar = panel.current();
        if (quitting || !toolbar?.isVisible()) return false;
        const {x,y,width,height} = toolbar.getBounds();
        const at = screen.getCursorScreenPoint();
        return at.x >= x && at.x < x+width && at.y >= y && at.y < y+height;
      },
      hide: panel.hide,
      show: anchor => { if (!quitting && !capturing) void panel.show(anchor); },
    });
    const capture = async anchor => {
      if (quitting) return;
      // A second native Copy would race the first pasteboard revision.
      if (capturing) { missedCapture = true; return; }
      capturing = true;
      if (!anchor) selection.reset();
      try {
        const helper = process.platform === 'darwin' ? macSelectionHelper(app.getPath('exe')) : undefined;
        const content = await captureExternalSelection(process.platform, undefined, clipboard, {helper,anchor,decodeImage:nativeImage.createFromBuffer});
        await toolbarHost.send(content);
        if (missedCapture && !quitting && window && !window.isDestroyed())
          window.webContents.send('external-collect',{error:'上一条选段仍在读取，请重新收藏后续选段。'});
      } catch (error) {
        console.error('Could not open external collection:', error);
      } finally { capturing = missedCapture = false; }
    };
    const stopListening = toolbarHost.listen(panel.current, toolbar => {
      const anchor = toolbar.isVisible() && selection.collect();
      if (anchor) void capture(anchor);
    });
    const stopObserving = observeExternalSelection({directory,executable:app.getPath('exe'),onSelection:update => {
      if (!quitting && (!capturing || !update.id || update.down)) selection.update(update);
    }});
    const registered = electron.globalShortcut.register(collectAccelerator,() => void capture());
    if (!registered) console.warn('Unable to register the external collection shortcut');
    app.once('before-quit', () => {
      selection.dispose();
      stopListening();
      stopObserving();
      panel.dispose();
      if (registered) electron.globalShortcut.unregister(collectAccelerator);
    });
  }
  if (smokeTest) {
    const deadline = Date.now() + 20000; let rendered;
    do {
      rendered = await window.webContents.executeJavaScript(`document.title === 'QuanDeck' &&
        !!document.querySelector('#root .qd-product-navigation button.qd-product-brand[aria-label="展开导航"] svg') &&
        !!document.querySelector('#root main .qr-agenda')`);
      if (rendered) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (Date.now() < deadline);
    if (!rendered) throw new Error('Application did not render the home and navigation');
    await ensureCore();
    const initialProjects = (await core.listProjects()).length;
    const initialAgents = store.read('quandeck.configured-agents.v1', []).length;
    if (initialProjects || initialAgents) throw new Error(`Fresh installation must have no sample projects or agents (projects: ${initialProjects}, agents: ${initialAgents})`);
    let emptyOverview = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      emptyOverview = await window.webContents.executeJavaScript(`(() => {
        const agenda = document.querySelector('.qr-agenda');
        const links = document.querySelectorAll('.qd-product-navigation > nav button');
        return agenda?.querySelectorAll('.qh-week-day').length === 7
          && !!agenda.querySelector('.qr-schedule-add')
          && !agenda.querySelector('.qh-agenda-records, .qh-schedule-empty, .qh-upcoming-note, [role=status]')
          && agenda.querySelector('.qh-empty-day')?.textContent === '这一天没有日程'
          && Array.from(links, button => button.getAttribute('aria-label')).join('/') === '首页/帮你记/帮你管';
      })()`);
      if (emptyOverview) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!emptyOverview) throw new Error('Fresh home must show the week and add action with an empty agenda and the original main navigation');
    await window.webContents.executeJavaScript(`(async () => {
      const wait = async (find, label) => {
        for (let n = 0; n < 100; n++) {
          const result = find();
          if (result) return result;
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        throw Error(label);
      };
      const panel=await wait(()=>document.querySelector('.qds-start.compact'),'Home capture missing');
      if(panel.querySelector('.qchat-inline,.qchat-results')||document.querySelector('.qd-chat-open'))
        throw Error('Unexpected additional chat surface');
    })()`);
    const { checkIntegration, checkProjectWorkspaceFromInbox, checkTemporaryStartup } = await import('./smoke-integration.mjs');
    const beforeTemporary = store.storage.getItem(knowledgeKey);
    const temporaryStartup = await checkTemporaryStartup(window.webContents);
    if (store.storage.getItem(knowledgeKey) !== beforeTemporary) throw Error('Temporary startup changed the knowledge library');
    const reportNav = await window.webContents.executeJavaScript(`(async () => {
      const trigger = document.querySelector('.qd-product-navigation .qd-product-brand');
      trigger.click();
      const drawer = await (async () => {
        for (let n = 0; n < 40; n++) {
          const panel = document.querySelector('dialog.qr-desk-drawer[open][aria-label="工作台导航"]');
          if (panel) return panel;
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      })();
      const entries = [...(drawer?.querySelectorAll('button') || [])].map(b=>b.textContent.trim());
      if (entries.includes('Chat') || !['首页','帮你记','帮你管','帮你想','工作汇报','笔记库','日程待办'].every(s=>entries.includes(s)))
        throw Error('Incomplete workspace navigation');
      drawer.querySelector('button[aria-label="关闭导航"]').click();
      for (let n = 0; n < 40 && drawer.open; n++) await new Promise(resolve => setTimeout(resolve, 50));
      if (drawer.open) throw Error('Workspace navigation did not close');
      const button = document.querySelector('[data-work-report-nav]');
      const settings = document.querySelector('.qd-product-settings');
      if (!button || !settings || !button.closest('.qd-product-navigation')?.contains(settings) || button.getBoundingClientRect().top >= settings.getBoundingClientRect().top || button.textContent.trim() !== '工作汇报'
        || button.getAttribute('aria-label') !== '工作汇报' || !button.getClientRects().length
        || button.querySelector('span')?.getClientRects().length
        || getComputedStyle(button).borderRadius !== '50%'
        || button.closest('.qr-library-rail')?.offsetWidth !== 56) return false;
      button.click();
      for (let attempt = 0; attempt < 40; attempt++) {
        const report = document.querySelector('.qr-report');
        if (report?.textContent.includes('日报') && button.getAttribute('aria-current') === 'page') {
          report.querySelector('.qr-report-back').click();
          return true;
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      return false;
    })()`);
    if (!reportNav) throw new Error('Work report did not open from the sidebar above Settings');
    // Exercise the standalone browser companion only inside an isolated installation check.
    const token = randomBytes(32).toString('hex');
    bridge = createBridgeServer({ token, origins: ['quandeck://app'], service });
    await new Promise((resolve, reject) => { bridge.once('error', reject); bridge.listen(0, '127.0.0.1', resolve); });
    const connection = { baseUrl: `http://127.0.0.1:${bridge.address().port}`, token };
    const unauthorized = await fetch(connection.baseUrl + '/v1/tools');
    const tools = await fetch(connection.baseUrl + '/v1/tools', { headers: { Authorization: `Bearer ${token}` } });
    if (unauthorized.status !== 401 || tools.status !== 200) throw new Error('Local authentication check failed');
    const { checkCollaboration } = await import('./smoke-collaboration.mjs');
    const collaboration = await checkCollaboration(core, store);
    await checkProjectWorkspaceFromInbox(window.webContents, (await core.load()).project.id, {task:'核对人工成果',criterion:'保留用户条件',delivery:'保留预算 5000 元'});
    const projectWorkspace = await window.webContents.executeJavaScript(`(async () => {
      for (let attempt = 0; attempt < 100; attempt++) {
        const chat = document.querySelector('.qsg-reader');
        const delivery = [...(chat?.querySelectorAll('.qsg-pages, .qpm-paper, .qpm-side') ?? [])].find(result => result.textContent.includes('保留预算 5000 元'));
        if (delivery) throw Error('A delivery awaiting revalidation appeared in the guide');
        const recheck=chat?.querySelector('.qpm-recheck');
        if (recheck?.textContent.includes('交付需重新核对') && recheck.querySelector('button')?.textContent.includes('核对人工成果') &&
            chat.querySelector('.qpm-stats')?.textContent.includes('已验收 0'))
          return {agentInbox:true, retiredToolsRemoved:true, reviewedTaskDelivery:true, revalidationNotice:true};
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw Error('Project guide did not reflect the outstanding revalidation');
    })()`);
    if (process.env.QUANDECK_SMOKE_PROJECT_SCREENSHOT) {
      const image = await window.webContents.capturePage();
      await writeFile(process.env.QUANDECK_SMOKE_PROJECT_SCREENSHOT, image.toPNG());
    }
    await window.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('quandeck:show-journal'))`);
    const legacyDeadline = Date.now() + 10000;
    while (!(await window.webContents.executeJavaScript(`!!document.querySelector('.qd-journal')`))) {
      if (Date.now() > legacyDeadline) throw new Error('Existing task record route is unavailable');
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const { checkIntelligence } = await import('./smoke-intelligence.mjs');
    const intelligence = await checkIntelligence(core, window.webContents);
    const { checkTaskAttachments } = await import('./smoke-task-attachments.mjs');
    const taskAttachments = await checkTaskAttachments(core, store, window.webContents, protection.keys);
    await window.webContents.executeJavaScript(`document.querySelector('button[aria-label="关闭任务附件"]')?.click()`);
    const integration = await checkIntegration(core, store, window.webContents);
    const { checkKnowledge } = await import('./smoke-knowledge.mjs');
    const nativeShareAvailable = process.platform === 'darwin' &&
      typeof new electron.ShareMenu({ texts: ['QuanDeck smoke test'] }).popup === 'function';
    const knowledge = { ...await checkKnowledge(store, window.webContents, toolbarHost), nativeShareAvailable };
    const { checkGoalDelivery } = await import('./smoke-goal-delivery.mjs');
    const goalDelivery = await checkGoalDelivery(core, store, window.webContents);
    const { checkMaintenance } = await import('./smoke-maintenance.mjs');
    const maintenance = await checkMaintenance(core, store, window.webContents);
    if (process.env.QUANDECK_SMOKE_SCREENSHOT) await writeFile(process.env.QUANDECK_SMOKE_SCREENSHOT, (await window.webContents.capturePage()).toPNG());
    collaboration.rendered = true;
    const result = { ok: true, version: app.getVersion(), platform: process.platform, arch: process.arch, renderer: window.webContents.getURL(), rendered: true, cleanStartup: true, localStorage: true, temporaryStartup, projectWorkspace, collaboration, intelligence, taskAttachments, integration, knowledge, goalDelivery, maintenance, bridge: { authorized: tools.status, unauthorized: unauthorized.status } };
    if (process.env.QUANDECK_SMOKE_OUTPUT) await writeFile(process.env.QUANDECK_SMOKE_OUTPUT, JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result)); app.quit(); return;
  }
  app.on('activate', () => void showMain());
}).catch(async error => {
  const message = error instanceof Error ? error.message : String(error);
  if (smokeTest) { console.error(message); if (process.env.QUANDECK_SMOKE_OUTPUT) await writeFile(process.env.QUANDECK_SMOKE_OUTPUT, JSON.stringify({ ok: false, error: message }) + '\n'); app.exit(1); }
  else { dialog.showErrorBox('QuanDeck 启动失败', message); app.quit(); }
});
// A closed window leaves actual tasks running; Quit is explicit in the system tray.
app.on('window-all-closed', () => {});
app.on('before-quit', event => {
  if (!service) return;
  event.preventDefault();
  if (quitting) return;
  quitting = true; noteFollower?.stop(); graphShutdown.abort(); outcomeOrganizer?.stop(); knowledgeReviews?.stop(); agendaNotifier?.stop(); activityReview?.stop(); clearInterval(scanTimer); clearTimeout(projectionTimer);
  void (async () => {
    core?.stopIntelligence?.();
    await core?.stopGoalAutomation?.();
    await service.runtime.close();
    await core?.flushIntelligence?.();
    await service.runtime.flush?.();
    await core?.flushRuntime?.();
    await markdownVault?.flush();
    await projectionDrain;
  })().catch(error => dialog.showErrorBox('退出前保存失败', String(error.message || error))).finally(async () => {
    try {
      core?.dispose?.();
      await mapService?.close();
      await contextAccess?.close();
      bridge?.close(); tray?.destroy(); store?.close();
    } catch (error) {
      console.error('QuanDeck shutdown cleanup failed:', error);
    } finally {
      // Persistence has drained. Do not re-enter cancellable quit/activate with a closed database.
      app.exit(0);
    }
  });
});
