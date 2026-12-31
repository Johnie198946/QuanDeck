const { contextBridge, ipcRenderer, webUtils } = require('electron');
const on = (name, callback) => { const listener = (_event, value) => callback(value); ipcRenderer.on(name, listener); return () => ipcRenderer.removeListener(name, listener); };
// A notification can reopen a closed window before React has mounted its navigation handlers.
function bufferedChannel(name, capacity = 1) {
  const listeners = new Set();
  const pending = [];
  function deliver() {
    while (pending.length && listeners.size) {
      const value = pending.shift();
      for (const listener of listeners) listener(value);
    }
  }
  on(name, value => {
    // Navigation only needs the last destination. Distinct collections each
    // need a decision, including those received while the window starts.
    if (capacity === 1) pending.length = 0;
    if (pending.length < capacity) pending.push(value);
    else if (pending.length === capacity) pending.push({error:'待收藏内容较多，请处理后重新收藏后续选段。'});
    deliver();
  });
  return listener => {
    listeners.add(listener);
    if (pending.length) queueMicrotask(deliver);
    return () => listeners.delete(listener);
  };
}
// A one-shot responder is bound to its own transferred port. No generic
// renderer IPC, source tokens or native handles are exposed to React.
let showQuestion;
ipcRenderer.on('agent-question',(event,question)=>{
  const port=event.ports[0];
  if(!port)return;
  const listener=showQuestion;
  if(!listener){port.close();return}
  let active=true;
  const close=()=>{
    if(!active)return;
    active=false;
    if(listener===showQuestion)listener({id:question.id,closed:true});
    port.close();
  };
  const reply=result=>{
    if(!active||listener!==showQuestion)return;
    try{port.postMessage(result)}finally{close()}
  };
  port.onmessage=close;
  port.onmessageerror=close;
  port.addEventListener('close',close);
  port.start();
  try{listener(question,reply)}catch{close()}
});

// Only the request that asked for a studio plan receives a photo check.
// Never hand a page the transferred port or general access to ipcRenderer.
const studioChecks=new Map();
ipcRenderer.on('knowledge-studio-images',async(event,{requestId,links})=>{
  const port=event.ports[0];
  if(!port)return;
  try{
    const check=studioChecks.get(requestId);
    if(check&&Array.isArray(links)&&links.length<=360){
      const flags=await check(links);
      if(studioChecks.get(requestId)===check)port.postMessage(flags);
    }
  }catch{/* If unavailable, leave the final verification to the normal save path. */}
  finally{port.close()}
});
async function withPhotoCheck(input,check,invoke){
  const key=input?.requestId;
  if(!key||typeof check!=='function'||studioChecks.has(key))return invoke();
  studioChecks.set(key,check);
  try{return await invoke()}
  finally{studioChecks.delete(key)}
}

const onNavigate = bufferedChannel('navigate');
const onWorkspaceDestination=bufferedChannel('workspace-destination');
const onExternalCollect = bufferedChannel('external-collect', 8);
const onTrayAction = bufferedChannel('tray-action');
const onAgendaReminderClick = bufferedChannel('agenda-reminder-clicked');
// Google website-restricted credentials are used only inside the app's actual
// loopback origin. Route cards and map layers share one in-flight request.
const routeRequests = new Map();
function noteRouteChoices(input) {
  const point = p => ({label:p.label, address:p.address, placeId:p.placeId, lat:p.lat, lon:p.lon});
  const from = point(input.from), to = point(input.to);
  const key = JSON.stringify([from,to,input.mode,input.departure,input.googleOnly,input.transitMode]);
  const now = Date.now();
  for (const [id, item] of routeRequests) if (item.until <= now) routeRequests.delete(id);
  const existing = routeRequests.get(key);
  if (existing) return existing.result;
  const query = {from,to,stops:[from,to],mode:input.mode,purpose:'directions',googleOnly:input.googleOnly===true,
    legs:[{from:0,to:1,mode:input.mode,departure:input.departure,transitMode:input.transitMode}]};
  const result = ipcRenderer.invoke('google-note-map-frame',query).then(url=>new Promise((resolve,reject)=>{
    const frame = document.createElement('iframe');
    const origin = new URL(url).origin;
    frame.hidden = true;
    frame.title = '查询本段交通方案';
    frame.setAttribute('sandbox','allow-scripts allow-same-origin');
    const close = () => {
      clearTimeout(timer);
      window.removeEventListener('message',receive);
      frame.remove();
    };
    function receive(event) {
      if (event.source !== frame.contentWindow || event.origin !== origin || !Array.isArray(event.data?.journey?.routes)) return;
      close();
      resolve(event.data.journey);
    }
    const timer = setTimeout(()=>{close();reject(Error('本段路线查询超时，请稍后再试。'));},41000);
    frame.onerror = ()=>{close();reject(Error('无法连接地图服务。'));};
    window.addEventListener('message',receive);
    frame.src = url;
    document.body.append(frame);
  }));
  routeRequests.set(key,{result,until:now+120000});
  const discard=()=>{if(routeRequests.get(key)?.result===result)routeRequests.delete(key);};
  void result.then(journey=>{if(!journey.routes.length)discard();},discard);
  return result;
}
contextBridge.exposeInMainWorld('quandeckDesktop', {
  ...(process.platform === 'darwin' && {noteDeviceLocation: () => ipcRenderer.invoke('note-device-location')}),
  resolveNoteTodoDue: text => ipcRenderer.invoke('knowledge-todo-due', text),
  findGuidePhotos: (projectId,ids,requestId) => ipcRenderer.invoke('guide:photos',projectId,ids,requestId),
  readDeliveryOriginal: (project,itemId,fileId) => ipcRenderer.invoke('project-delivery-original',project,itemId,fileId),
  previewOutcomeMaterials: (projectId,requestId) => ipcRenderer.invoke('project-outcome-preview',projectId,requestId),
  generateOutcomeGuide: (projectId,requestId,proof) => ipcRenderer.invoke('project-outcome-guide',projectId,requestId,proof),
  readCoverAlbum: () => ipcRenderer.invoke('workbench-cover-album'),
  readKnowledge: () => ipcRenderer.invoke('knowledge-read'),
  changeNoteFollow: input => ipcRenderer.invoke('knowledge-follow', input),
  compareKnowledge: (expected, value, reason) => ipcRenderer.invoke('knowledge-compare', expected, value, reason),
  onAgendaReminderClick,
  resumeActivityReview: () => ipcRenderer.invoke('activity-review-online'),
  generateReportBrief: input => ipcRenderer.invoke('activity-report-brief', input),
  readActivityReview: () => ipcRenderer.invoke('activity-review'),
  onActivityReviewChange: callback => on('activity-review-changed', callback),
  recordActivityUsage: (module, seconds, control) => ipcRenderer.invoke('activity-usage', module, seconds, control),
  onKnowledgeChange: callback => on('knowledge-changed', callback),
  previewKnowledgeAttachment: (noteId, fileId) => ipcRenderer.invoke('knowledge-attachment-preview', noteId, fileId),
  importNoteDispatchFile: (project, file) => ipcRenderer.invoke('note-send-import-file', project, webUtils.getPathForFile(file), file.size, file.type),
  onOutcomeGuideProgress: callback => on('project-outcome-progress', callback),
  openTaskWebPreview: (url,modal) => ipcRenderer.invoke('task-web-preview', url,modal),
  readTripGuide: (url,mode) => ipcRenderer.invoke('trip-read-guide',url,mode),
  matchPlacePhotos: input => ipcRenderer.invoke('trip-match-place-photos',input),
  sharedPreview: (url,hint) => ipcRenderer.invoke('note-shared-preview',url,hint),
  openGoogleTransitPlanner: input => ipcRenderer.invoke('google-transit-planner', input),
  noteRouteChoices,
  readGoogleAtlasSummary: input => ipcRenderer.invoke('note-atlas-web-directions',input),
  googleNoteMapFrame: input => ipcRenderer.invoke('google-note-map-frame', input),
  searchEgoNotePlaces: query => ipcRenderer.invoke('note-place-ego-search',query),
  readTripMap: url => ipcRenderer.invoke('trip-map-link',url),
  ...(process.platform==='darwin'&&{routeMapFrame: view => ipcRenderer.invoke('trip-map-frame',view)}),
  focusTripMap: () => ipcRenderer.invoke('trip-map-focus'),
  readTripMapPhotos: key => ipcRenderer.invoke('trip-map-photos',key),
  atlasArtGuides: query => ipcRenderer.invoke('route-art-guides',query),
  atlasArtTile: bounds => ipcRenderer.invoke('route-art-tile',bounds),
  atlasArtPlace: term => ipcRenderer.invoke('route-art-place',term),
  laterTrains: request => ipcRenderer.invoke('route-later-trains',request),
  itineraryRail: pairs => ipcRenderer.invoke('route-itinerary-rail',pairs),
  railStationPoint: label => ipcRenderer.invoke('route-rail-station',label),
  atlasArtTrack: leg => ipcRenderer.invoke('route-art-track',leg),
  atlasArtImage: input => ipcRenderer.invoke('route-art-image',input),
  atlasArtStatus: () => ipcRenderer.invoke('route-art-status'),
  configureAtlasArt: key => ipcRenderer.invoke('route-art-configure',key),
  googlePlaceFusion: value => ipcRenderer.invoke('google-place-fusion',value),
  googleMapsStatus: () => ipcRenderer.invoke('google-maps-status'),
  authorizeGoogleMaps: () => ipcRenderer.invoke('google-maps-authorize'),
  saveGoogleMapsKey: key => ipcRenderer.invoke('google-maps-save', key),
  clearGoogleMapsKey: () => ipcRenderer.invoke('google-maps-clear'),
  openGoogleMapsPilot: legs => ipcRenderer.invoke('google-maps-pilot', legs),
  notePlaceStatus: () => ipcRenderer.invoke('note-place-status'),
  configureNotePlace: (provider, key) => ipcRenderer.invoke('note-place-configure',provider,key),
  notePlaceGuide: place => ipcRenderer.invoke('note-place-guide',place),
  searchNotePlace: (provider, query) => ipcRenderer.invoke('note-place-search',provider,query),
  copyCanvasFile: (ownerId, fileId, project) => ipcRenderer.invoke('knowledge-copy-canvas-file', ownerId, fileId, project),
  readKnowledgePicturePreview: (noteId, fileId, enlarged) => ipcRenderer.invoke('knowledge-picture-preview', noteId, fileId, enlarged),
  readKnowledgeImage: (noteId, fileId) => ipcRenderer.invoke('knowledge-image', noteId, fileId),
  shareKnowledgeNote: input => ipcRenderer.invoke('knowledge-share', input),
  getKnowledgeGraphProgress: () => ipcRenderer.invoke('knowledge-graph-progress'),
  onKnowledgeGraphProgress: callback => on('knowledge-graph-progress-changed', callback),
  copyKnowledgeRich: fields => ipcRenderer.invoke('knowledge-rich-copy', fields),
  readClipboardPicture: url => ipcRenderer.invoke('knowledge-clipboard-image', url),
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
  onCodexModelNotice: callback => on('codex-model-notice', callback),
  onTaskReplyPreview: callback => on('task-reply-preview', callback),
  onNoteAnswerProgress: callback => on('knowledge-answer-progress', callback),
  readWorkspaceFile: input => ipcRenderer.invoke('workspace-file',input),
  onWorkspaceDestination,
  openWorkspaceDestination: target => ipcRenderer.invoke('workspace-destination',target),
  askWorkspaceChat: input => ipcRenderer.invoke('workspace-chat',input),
  stopAssistant: requestId => ipcRenderer.invoke('assistant-stop', requestId),
  endTemporary: id => ipcRenderer.invoke('temporary-end', id),
  planNoteSubprojects: input => ipcRenderer.invoke('note-task:plan',input),
  retryNoteTaskAnalysis: (projectId,taskId) => ipcRenderer.invoke('note-task:analyze',projectId,taskId),
  answerProjectChat: input => ipcRenderer.invoke('project-chat:ask', input),
  onTaskIntakeProgress: callback => on('note-task:progress',callback),
  onProjectChatProgress: callback => on('project-chat:progress', callback),
  lookupFlightReferences: async (query,progress) => {
    if(typeof progress!=='function')return ipcRenderer.invoke('flight-reference-search',query);
    const requestId=crypto.randomUUID();
    const remove=on('flight-reference-progress',event=>{
      if(event?.requestId===requestId)progress(event.card);
    });
    try{return await ipcRenderer.invoke('flight-reference-search',query,requestId)}
    finally{remove()}
  },
  prepareTravelIdeas: () => ipcRenderer.invoke('knowledge-prepare-travel-ideas'),
  prepareConversation: (projectId,kind,connectionId) => ipcRenderer.invoke('assistant-prepare',projectId,kind,connectionId),
  composeStudio: (input,check) => withPhotoCheck(input,check,()=>ipcRenderer.invoke('knowledge-studio',input)),
  loadIdeaAlbum: (input,check) => withPhotoCheck(input,check,()=>ipcRenderer.invoke('knowledge-idea-album',input)),
  composeSentence: (input,check) => withPhotoCheck(input,check,()=>ipcRenderer.invoke('knowledge-sentence-card',input)),
  travelPlaces: input => ipcRenderer.invoke('knowledge-travel-places', input),
  travelPicture: (url,full) => ipcRenderer.invoke('knowledge-travel-picture', url,full),
  ...(process.platform==='darwin'&&{travelUploadText: bytes => ipcRenderer.invoke('knowledge-travel-upload-text',bytes)}),
  expandKnowledge: input => ipcRenderer.invoke('knowledge-expand', input),
  readAgentToolkit: () => ipcRenderer.invoke('agent-toolkit-read'),
  startAgentTool: input => ipcRenderer.invoke('agent-toolkit-start', input),
  stopAgentTool: id => ipcRenderer.invoke('agent-toolkit-stop', id),
  getAgentToolOffer: () => ipcRenderer.invoke('agent-toolkit-offer'),
  dismissAgentTool: id => ipcRenderer.invoke('agent-toolkit-dismiss',id),
  setAgentToolSuggestions: value => ipcRenderer.invoke('agent-toolkit-suggestions',value),
  onAgentToolkit: listener => on('agent-toolkit-event',listener),
  getCodexBrowserMode: () => ipcRenderer.invoke('codex-browser-read'),
  setCodexBrowserMode: mode => ipcRenderer.invoke('codex-browser-save', mode),
  listPendingPermissionRuns: () => ipcRenderer.invoke('permission-runs-pending'),
  getAgentApprovalSettings: () => ipcRenderer.invoke('agent-approval-read'),
  setAllAgentApprovalMode: mode => ipcRenderer.invoke('agent-approval-save-all', mode),
  openPermissionSettings: runId => ipcRenderer.invoke('permission-settings-open', runId),
  experienceVersions: () => ipcRenderer.invoke('experience-versions'),
  readExperiencePart: part => ipcRenderer.invoke('experience-read',part),
  compareExperiencePart: (part,expected,raw,sourceVersion) => ipcRenderer.invoke('experience-compare',part,expected,raw,sourceVersion),
  onExperiencesChanged: listener => on('experiences-changed',listener),
  comparePreference: (key, expected, value) => ipcRenderer.invoke('preference-compare', key, expected, value),
  platform: process.platform,
  getWindowState: () => ipcRenderer.invoke('window-state'),
  toggleFullscreen: () => ipcRenderer.invoke('window-fullscreen'),
  onWindowState: callback => on('window-state', callback),
  tripMapSync: (id,action) => ipcRenderer.invoke('trip-map-sync',id,action),
  onTripMapSync: callback => on('trip-map-sync-changed',callback),
  onlineCommand: action => ipcRenderer.invoke('online-command', action),
  protectDraft: (operation,name,value) => ipcRenderer.sendSync('protect-draft', operation,name,value),
  sealDraft: (name,value) => ipcRenderer.invoke('seal-draft', name,value),
  agentGateway: (route, input) => ipcRenderer.invoke('agent-gateway', route, input),
  getConnection: () => ipcRenderer.invoke('connection'),
  bootstrap: values => ipcRenderer.invoke('bootstrap', values),
  distillTaskBrief: (cardKey, projectId, revision) => ipcRenderer.invoke('task-brief:read', cardKey, projectId, revision),
  distillProjectBrief: (projectId, evidenceKey) => ipcRenderer.invoke('project-brief:distill', projectId, evidenceKey),
  noteResultCover: (noteId, scope) => ipcRenderer.invoke('note-result:cover', noteId, scope),
  analyzeNotePictures: (noteId,fileIds) => ipcRenderer.invoke('note-pictures:analyze',noteId,fileIds),
  distillProjectMaterial: (projectId, itemId, fingerprint) => ipcRenderer.invoke('project-material:distill', projectId, itemId, fingerprint),
  draftWorkbenchBrief: input => ipcRenderer.invoke('workbench-brief-draft', input),
  analyzeProject: input => ipcRenderer.invoke('project-analysis', input),
  compareTaskAgents: input => ipcRenderer.invoke('task-compare:run', input),
  command: (name, args) => ipcRenderer.invoke('command', name, args),
  onProjectChanges: callback => on('snapshot-invalidated', callback),
  onAgentQuestion: listener=>{
    showQuestion=listener;
    return ()=>{if(showQuestion===listener)showQuestion=undefined};
  },
  onStorageError: callback => on('storage-error', callback), onSnapshot: callback => on('snapshot', callback), onNavigate, onTrayAction, onExternalCollect,
  ...(process.platform === 'darwin' && {
    externalSelectionAccessibility: prompt => ipcRenderer.invoke('selection-toolbar-accessibility',prompt),
  }),
  collectExternalToolbar: () => ipcRenderer.invoke('selection-toolbar-collect'),
  connectWorkBuddy: () => ipcRenderer.invoke('workbuddy-connect'),
  cancelWorkBuddyConnection: () => ipcRenderer.invoke('workbuddy-connect-cancel'),
  onWorkBuddyConnectionStage: callback => on('workbuddy-connect-stage', callback),
  agentSetupDirectory: () => ipcRenderer.invoke('agent-setup-directory'),
  discussionDirectory: (projectId, action) => ipcRenderer.invoke('discussion-source-directory', projectId, action),
  ...(process.platform === 'darwin' && {
    pickNotePhotos: (id, action) => ipcRenderer.invoke('note-photos:pick', id, action),
  }),
  ...(process.platform === 'darwin' && { cancelNoteCover: () => ipcRenderer.invoke('note-cover:cancel') }),
  chooseNoteCover: () => ipcRenderer.invoke('note-cover:choose'),
  markdownVault: (action,value)=>ipcRenderer.invoke('markdown-vault',action,value),
  saveMarkdownTask: (project,task,item)=>ipcRenderer.invoke('markdown-save-task',project,task,item),
  projectFolder: (action, projectId) => ipcRenderer.invoke('project-folder', action, projectId),
  saveProjectDocument: input => ipcRenderer.invoke('project-document-save', input),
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
  readPastedPictures: () => ipcRenderer.invoke('knowledge-paste-pictures','draft'),
  pasteKnowledgePictures: () => ipcRenderer.invoke('knowledge-paste-pictures'),
  importNoteFile: async file => {
    const source = webUtils.getPathForFile(file);
    // Clipboard screenshots and generated files have no filesystem path.
    return source ? ipcRenderer.invoke('knowledge-import-file', source, file.size, file.type) : null;
  },
  saveAttachment: (project, input) => ipcRenderer.invoke('attachment-save', project, input),
  downloadAttachment: (project, file) => ipcRenderer.invoke('attachment-download', project, file),
  revealProjectAttachment: (project, id) => ipcRenderer.invoke('attachment-reveal', project, id),
  verifyProjectAttachment: (project, id) => ipcRenderer.invoke('attachment-verify', project, id),
  removeAttachment: (project, id) => ipcRenderer.invoke('attachment-remove', project, id),
  openRun: (id, target) => ipcRenderer.invoke('run-open', id, target), getRun: id => ipcRenderer.invoke('run-read', id),
  controlRun: (id, action, payload) => ipcRenderer.invoke('run-control', id, action, payload),
  onRunEvent: callback => on('run-event', callback), cleanInstallers: () => ipcRenderer.invoke('installers-clean'),
  storageFootprint: () => ipcRenderer.invoke('storage-footprint'),
  clearHttpCache: () => ipcRenderer.invoke('storage-clear-http-cache'),
  exportProject: project => ipcRenderer.invoke('project-export', project),
  previewProjectDeletion: projectId => ipcRenderer.invoke('project-delete-preview', projectId),
  deleteProjectPermanently: (projectId, confirmationToken) => ipcRenderer.invoke('project-delete-permanently', projectId, confirmationToken),
  previewEraseProject: project => ipcRenderer.invoke('project-erase-preview', project),
  eraseProject: request => ipcRenderer.invoke('project-erase', request),
  restoreWorkspace: () => ipcRenderer.invoke('workspace-restore'),
  backupRecoveryKey: () => ipcRenderer.invoke('workspace-recovery-key'),
  exportWorkspaceJson: () => ipcRenderer.invoke('workspace-export-json'),
  backupWorkspace: () => ipcRenderer.invoke('workspace-backup'),
});
