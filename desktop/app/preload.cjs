const { contextBridge, ipcRenderer, webUtils } = require('electron');
const on = (name, callback) => { const listener = (_event, value) => callback(value); ipcRenderer.on(name, listener); return () => ipcRenderer.removeListener(name, listener); };
// A notification can reopen a closed window before React has mounted its navigation handlers.
function bufferedChannel(name) {
  const listeners = new Set();
  let pending;
  function deliver() {
    if (!pending || !listeners.size) return;
    const event = pending;
    pending = undefined;
    for (const listener of listeners) listener(event.value);
  }
  on(name, value => { pending = { value }; deliver(); });
  return listener => {
    listeners.add(listener);
    if (pending) queueMicrotask(deliver);
    return () => listeners.delete(listener);
  };
}
const onNavigate = bufferedChannel('navigate');
const onAgendaReminderClick = bufferedChannel('agenda-reminder-clicked');
contextBridge.exposeInMainWorld('quandeckDesktop', {
  resolveNoteTodoDue: text => ipcRenderer.invoke('knowledge-todo-due', text),
  readCoverAlbum: () => ipcRenderer.invoke('workbench-cover-album'),
  readKnowledge: () => ipcRenderer.invoke('knowledge-read'),
  compareKnowledge: (expected, value, reason) => ipcRenderer.invoke('knowledge-compare', expected, value, reason),
  onAgendaReminderClick,
  readActivityReview: () => ipcRenderer.invoke('activity-review'),
  onActivityReviewChange: callback => on('activity-review-changed', callback),
  recordActivityUsage: (module, seconds, control) => ipcRenderer.invoke('activity-usage', module, seconds, control),
  onKnowledgeChange: callback => on('knowledge-changed', callback),
  previewKnowledgeAttachment: (noteId, fileId) => ipcRenderer.invoke('knowledge-attachment-preview', noteId, fileId),
  importNoteDispatchFile: (project, file) => ipcRenderer.invoke('note-send-import-file', project, webUtils.getPathForFile(file), file.size, file.type),
  notePlaceStatus: () => ipcRenderer.invoke('note-place-status'),
  configureNotePlace: (provider, key) => ipcRenderer.invoke('note-place-configure',provider,key),
  searchNotePlace: (provider, query) => ipcRenderer.invoke('note-place-search',provider,query),
  copyCanvasFile: (ownerId, fileId, project) => ipcRenderer.invoke('knowledge-copy-canvas-file', ownerId, fileId, project),
  readKnowledgePicturePreview: (noteId, fileId, enlarged) => ipcRenderer.invoke('knowledge-picture-preview', noteId, fileId, enlarged),
  readKnowledgeImage: (noteId, fileId) => ipcRenderer.invoke('knowledge-image', noteId, fileId),
  shareKnowledgeNote: input => ipcRenderer.invoke('knowledge-share', input),
  getKnowledgeGraphProgress: () => ipcRenderer.invoke('knowledge-graph-progress'),
  onKnowledgeGraphProgress: callback => on('knowledge-graph-progress-changed', callback),
  copyKnowledgeImage: png => ipcRenderer.invoke('knowledge-image-copy', png),
  readKnowledgeFileQuote: anchor => ipcRenderer.invoke('knowledge-attachment-quote', anchor),
  registerRecognitionFile: file => ipcRenderer.invoke('method-original-register', webUtils.getPathForFile(file), file.size),
  revealRecognitionFile: id => ipcRenderer.invoke('method-original-reveal', id),
  analyzeMethod: input => ipcRenderer.invoke('method-analyze', input),
  runCanvasWorkflow: request => ipcRenderer.invoke('canvas-workflow-run', request),
  runCanvasMethod: request => ipcRenderer.invoke('canvas-method-run', request),
  summarizeMethod: input => ipcRenderer.invoke('method-summarize', input),
  extractInspirations: noteIds => ipcRenderer.invoke('knowledge-extract-inspirations', noteIds),
  generateKnowledgeGraph: () => ipcRenderer.invoke('knowledge-generate-graph'),
  onNoteAnswerProgress: callback => on('knowledge-answer-progress', callback),
  stopAssistant: requestId => ipcRenderer.invoke('assistant-stop', requestId),
  retryNoteTaskAnalysis: (projectId,taskId) => ipcRenderer.invoke('note-task:analyze',projectId,taskId),
  answerProjectChat: input => ipcRenderer.invoke('project-chat:ask', input),
  onTaskIntakeProgress: callback => on('note-task:progress',callback),
  onProjectChatProgress: callback => on('project-chat:progress', callback),
  searchFlights: query => ipcRenderer.invoke('search-flights', query),
  expandKnowledge: input => ipcRenderer.invoke('knowledge-expand', input),
  getCodexApprovalMode: () => ipcRenderer.invoke('codex-approval-read'),
  setCodexApprovalMode: mode => ipcRenderer.invoke('codex-approval-save', mode),
  comparePreference: (key, expected, value) => ipcRenderer.invoke('preference-compare', key, expected, value),
  platform: process.platform,
  getWindowState: () => ipcRenderer.invoke('window-state'),
  toggleFullscreen: () => ipcRenderer.invoke('window-fullscreen'),
  onWindowState: callback => on('window-state', callback),
  getConnection: () => ipcRenderer.invoke('connection'),
  bootstrap: values => ipcRenderer.invoke('bootstrap', values),
  distillTaskBrief: (cardKey, projectId, revision) => ipcRenderer.invoke('task-brief:read', cardKey, projectId, revision),
  distillProjectBrief: (projectId, evidenceKey) => ipcRenderer.invoke('project-brief:distill', projectId, evidenceKey),
  analyzeNotePictures: (noteId,fileIds) => ipcRenderer.invoke('note-pictures:analyze',noteId,fileIds),
  distillProjectMaterial: (projectId, itemId, fingerprint) => ipcRenderer.invoke('project-material:distill', projectId, itemId, fingerprint),
  analyzeProject: input => ipcRenderer.invoke('project-analysis', input),
  compareTaskAgents: input => ipcRenderer.invoke('task-compare:run', input),
  command: (name, args) => ipcRenderer.invoke('command', name, args),
  onProjectChanges: callback => on('snapshot-invalidated', callback),
  onStorageError: callback => on('storage-error', callback), onSnapshot: callback => on('snapshot', callback), onNavigate,
  agentSetupDirectory: () => ipcRenderer.invoke('agent-setup-directory'),
  discussionDirectory: (projectId, action) => ipcRenderer.invoke('discussion-source-directory', projectId, action),
  chooseDirectory: () => ipcRenderer.invoke('directory'), chooseExecutable: () => ipcRenderer.invoke('executable'),
  savePreference: (key, value) => ipcRenderer.invoke('preference', key, value),
  chooseRunAttachments: id => ipcRenderer.invoke('run-attachment-choose', id),
  previewDiscussionAttachment: (project, plan, conclusion, block, option) => ipcRenderer.invoke('discussion-attachment-preview', project, plan, conclusion, block, option),
  previewResultFiles: (project, artifact, hash) => ipcRenderer.invoke('result-files-preview', project, artifact, hash),
  freezeResultFiles: (project, artifact, hash, fingerprint) => ipcRenderer.invoke('result-files-freeze', project, artifact, hash, fingerprint),
  importSpecAttachment: (project, artifact, candidate) => ipcRenderer.invoke('spec-attachment-import', project, artifact, candidate),
  previewOutputAttachment: (projectId, outputId, attachmentId, reference) => ipcRenderer.invoke('output-attachment-preview', projectId, outputId, attachmentId, reference),
  previewWorkbenchMaterial: (project, owner, file, thumbnail) => ipcRenderer.invoke('workbench-material-preview', project, owner, file, thumbnail),
  previewTaskAttachment: (project, task, file, item) => ipcRenderer.invoke('task-attachment-preview', project, task, file, item),
  previewRunAttachment: (id, path) => ipcRenderer.invoke('run-attachment-preview', id, path),
  revealRunAttachment: (id, path) => ipcRenderer.invoke('run-attachment-reveal', id, path),
  pasteKnowledgePictures: () => ipcRenderer.invoke('knowledge-paste-pictures'),
  importNoteFile: async file => {
    const source = webUtils.getPathForFile(file);
    // Clipboard screenshots and generated files have no filesystem path.
    return source ? ipcRenderer.invoke('knowledge-import-file', source, file.size, file.type) : null;
  },
  saveAttachment: (project, input) => ipcRenderer.invoke('attachment-save', project, input),
  downloadAttachment: (project, file) => ipcRenderer.invoke('attachment-download', project, file),
  removeAttachment: (project, id) => ipcRenderer.invoke('attachment-remove', project, id),
  openRun: (id, target) => ipcRenderer.invoke('run-open', id, target), getRun: id => ipcRenderer.invoke('run-read', id),
  controlRun: (id, action, payload) => ipcRenderer.invoke('run-control', id, action, payload),
  onRunEvent: callback => on('run-event', callback), cleanInstallers: () => ipcRenderer.invoke('installers-clean'),
  exportProject: project => ipcRenderer.invoke('project-export', project),
  previewProjectDeletion: projectId => ipcRenderer.invoke('project-delete-preview', projectId),
  deleteProjectPermanently: (projectId, confirmationToken) => ipcRenderer.invoke('project-delete-permanently', projectId, confirmationToken),
  previewEraseProject: project => ipcRenderer.invoke('project-erase-preview', project),
  eraseProject: request => ipcRenderer.invoke('project-erase', request),
  restoreWorkspace: () => ipcRenderer.invoke('workspace-restore'),
  backupWorkspace: () => ipcRenderer.invoke('workspace-backup'),
});
