import type { AssistantQuestionBridge } from './assistantQuestions';
import type { AgentToolkitBridge } from './agentToolkit';
export type WorkBuddyConnectionStage = 'installing' | 'checking' | 'authorizing' | 'waiting';
import type { BriefInput } from '../data/reportBrief';
import type { ActivityModule, ActivityReview } from '../data/activityReview';
import type { Snapshot, OutputAttachment } from '../data/types';
import type { GatewaySettings, AgentIncident } from './contracts';

export interface OutputAttachmentVersion { versionId: string; artifactId: string; slotId: string }

export interface DesktopWindowState { maximized: boolean; fullscreen: boolean }
export interface ErasePreview {token:string;projectId:string;projectName:string;affectedProjectIds:string[];affectedProjects:{id:string;name:string}[];counts:{projects:number;tasks:number;artifacts:number;sessions:number;attachments:number};backupCount:number;expiresAt:string|number;fingerprint:string}

export interface ResultFilePreview { fingerprint: string; files: { name: string; size: number; sha256: string }[] }
export interface RuntimeAttachment { name: string; path: string; size?: number }
export type AttachmentBlock = { kind: 'heading' | 'paragraph' | 'list'; text: string; level?: number } | { kind: 'table'; rows: string[][] };
export interface PreviewSheet { name: string; rows: { number: number; cells: { text: string; formula?: string }[] }[] }
export type PreviewPicture={mime:'image/png'|'image/jpeg';bytes:Uint8Array;name?:string};
export type SlideFrame={ratio:number;background:string;layers:({x:number;y:number;w:number;h:number}&(
  {kind:'picture';image:number} | {kind:'box';text:string;fill?:string;stroke?:string;size:number;color:string;
    bold:boolean;radius:number;align:'left'|'right'|'center';anchor:'flex-start'|'flex-end'|'center'}
))[]};
export type RuntimeAttachmentPreview = RuntimeAttachment & { truncated?: boolean; note?: string; cover?: { mime: string; bytes: Uint8Array } } & (
  { kind: 'image' | 'video' | 'pdf'; mime: string; bytes: Uint8Array } |
  { kind: 'slides'; slides: string[][]; fileVersion?:string; frames?:(SlideFrame|null)[]; pictures?:PreviewPicture[] } |
  { kind: 'document'; blocks: AttachmentBlock[] } |
  { kind: 'spreadsheet'; sheets: PreviewSheet[] } |
  { kind: 'text'; text: string } |
  { kind: 'html'; html: string }
);
export type AgentApprovalMode = 'manual' | 'ai' | 'full';
export type AgentInteraction = {id:string;closed?:false;tool:string} & (
  {questions:NonNullable<RuntimeRequest['questions']>;studioRequestId?:string;followUpId?:string;optional?:boolean} |
  {permission:{summary:string;choices:(Pick<RuntimePermissionOption,'scope'|'label'|'rule'|'detailLabel'> & {description?:string})[]}}
);
export interface AgentApprovalSettingsSnapshot {
  mode?: AgentApprovalMode;
  agents: {tool: string; inheritsSource?: boolean; mode: AgentApprovalMode; supportedModes: AgentApprovalMode[]}[];
}
export interface TaskAgentComparisonInput {
  projectId: string; taskId: string; itemId?: string; specId: string; expectedSpecRevision: number; agentIds: string[];
}
export type TaskAgentAlternative = { agentId: string; error: string } |
  { agentId: string; title: string; summary: string; body: string; sourceSessionId: string };
export type FlightQuery = { sourceOnly?:'trip-mcp'|'browser'; nonstop?:boolean; from: string; to: string; date: string; returnDate?: string; adults?: number; cabin?: number };
export type FlightSegment = { airlineLogo?: string; from: string; to: string; airline: string; number: string; departure: string; arrival: string };
export type FlightOffer = { id: string; airlineLogo?: string; airline: string; number: string; departure: string; arrival: string; minutes: number; stops: number; price: number;
  currency: string; segments: FlightSegment[]; };
export type FlightFare = { id: string; provider: string; name: string; price: number; currency: string;
  billingCurrencies: string[]; baggage: string[]; canBook: boolean; phone?: string };
import type {MapBridge} from './mapBridge';
export type {GoogleNotePoint, GoogleMapsLeg, GoogleNoteFrameRequest, GoogleNoteLeg, GoogleNoteMode, GoogleNoteRoute, NoteDeviceLocation, PlaceGuide} from '../data/noteMap';

export type ExternalCollectContent = {text:string} | {image:ArrayBuffer};

export type VaultStatus={connected:boolean;suggested?:string;matches?:{file:string;text:string}[];folder?:string;count?:number;automatic?:boolean;scanning?:boolean;partial?:boolean;unavailable?:number;updatedAt?:number;issue?:string};
export interface DesktopHost extends AssistantQuestionBridge, MapBridge, AgentToolkitBridge {
  openTaskWebPreview?(url:string,modal?:boolean):Promise<void>;
  readTripGuide?(url:string,mode?:'place'|'place-images'):Promise<import('../data/tripMaterials').GuidePreview>;
  matchPlacePhotos?(input:import('../data/placePhotoMatch').PhotoMatchInput):Promise<import('../data/placePhotoMatch').PhotoMatchReceipt>;
  sharedPreview?(url:string,hint?:{title?:string;source?:string;cover?:string}):Promise<{platform:string;source?:string;title?:string;description?:string;image?:string}>;
  lookupFlightReferences?(query: FlightQuery,progress?:(card:import('../data/agentTravelCards').AgentFlightCard)=>void):
    Promise<{card?:import('../data/agentTravelCards').AgentFlightCard; message?:string}>;
  resumeActivityReview?(): Promise<void>;
  generateReportBrief?(input: BriefInput): Promise<unknown>;
  readActivityReview?(): Promise<ActivityReview | undefined>;
  onActivityReviewChange?(listener: () => void): () => void;
  recordActivityUsage?(module: ActivityModule, seconds: number, control?: string): Promise<void>;
  noteResultCover?(noteId:string, scope:{kind:'answer'|'receipt';id:string;projectId?:string}):Promise<string>;
  analyzeNotePictures?(noteId:string,fileIds:string[]):Promise<import('../data/pictureAI').NotePictureAnalysis[]>;
  readCoverAlbum?: () => Promise<{id:string;url:string}[]>;
  distillTaskBrief?(cardKey: string, projectId: string | undefined, revision: string): Promise<import('../data/taskBrief').TaskBriefResult>;
  onOutcomeGuideProgress?(listener:(progress:{requestId:string;stage:string;projectId?:string;automatic?:boolean})=>void):()=>void;
  findGuidePhotos?(projectId:string,ids:string[],requestId:string):Promise<import('../data/projections/guidePlaces').PlacePhotoResult[]>;
  readDeliveryOriginal?(project:string,itemId:string,fileId:string):Promise<Uint8Array>;
  previewOutcomeMaterials?(projectId:string,requestId:string):Promise<import('../data/outcomeGuide').OutcomeMaterialPreview>;
  generateOutcomeGuide?(projectId:string,requestId:string,proof?:string):Promise<import('../data/outcomeGuide').OutcomeGuide>;
  distillProjectBrief?(projectId: string, evidenceKey: string): Promise<import('../data/projectBriefInsight').ProjectBriefInsight>;
  resolveNoteTodoDue?(text: string): Promise<string>;
  readKnowledge?(): Promise<string | null>;
  changeNoteFollow?(input:import('../data/noteFollow').FollowCommand):Promise<string>;
  compareKnowledge?(expected: string | null, value: string, reason?: 'manual-graph-links'|{mapSave:string;passive?:boolean}): Promise<boolean>;
  onAgendaReminderClick?(listener: () => void): () => void;
  onKnowledgeChange?(listener: () => void): () => void;
  previewKnowledgeAttachment?(noteId: string, fileId: string): Promise<RuntimeAttachmentPreview>;
  importNoteDispatchFile?(project: string, file: File): Promise<import('../data/types').OutputAttachment>;
  copyCanvasFile?(ownerId: string, fileId: string, projectId: string): Promise<import('../data/types').OutputAttachment>;
  readKnowledgePicturePreview?(noteId:string,fileId:string,enlarged:boolean):Promise<Uint8Array>;
  readKnowledgeImage?(noteId: string, fileId: string): Promise<Uint8Array>;
  shareKnowledgeNote?(input: { title: string; text: string; noteId?: string }): Promise<boolean>;
  getKnowledgeGraphProgress?(): Promise<{ completed: number; total: number } | null>;
  onKnowledgeGraphProgress?(fn: (progress: { completed: number; total: number } | null) => void): () => void;
  copyKnowledgeRich?(fields:{plain:string;html:string;png?:ArrayBuffer}):Promise<void>;
  readClipboardPicture?(url:string):Promise<string>;
  copyKnowledgeImage?(png: ArrayBuffer): Promise<void>;
  readKnowledgeFileQuote?(anchor: import('../data/knowledgeNotes').AtomAnchor): Promise<string>;
  registerRecognitionFile?(file:File):Promise<{id:string;name:string}>;
  revealRecognitionFile?(id:string):Promise<void>;
  analyzeMethod?(input:import('../data/methodImport').MethodInput): Promise<import('../data/methodImport').MethodPreview>;
  distillProjectMaterial?(projectId:string,itemId:string,fingerprint:string):Promise<import('../data/materialInsight').ProjectMaterialInsight>;
  runCanvasWorkflow?(input:{boardId:string;scope?:import('../data/canvasRegion').CanvasRunScope}):Promise<{resultIds:string[]}>;
  runCanvasMethod?(input:{boardId:string;nodeId:string}):Promise<import('../data/canvasMethod').CanvasMethodResult>;
  summarizeMethod?(input:import('../data/methodImport').MethodSummaryInput): Promise<string>;
  extractInspirations?(noteIds: string[]): Promise<import('../data/inspirationCanvas').IdeaCard[]>;
  generateKnowledgeGraph?(): Promise<{ count: number; noteCount: number; reused?: boolean }>;
  onCodexModelNotice?(callback:(message:string)=>void):()=>void;
  onTaskReplyPreview?(callback:(event:{runId:string;projectId:string;taskId:string;itemId?:string;messageId?:string;delta:string})=>void):()=>void;
  planNoteSubprojects?(input:{projectId:string;agentId:string;instruction:string;source:string;attachments:OutputAttachment[];previous?:import('../data/projectOutlines').OutlineContent;answer?:string}):Promise<import('../data/projectOutlines').OutlineResponse>;
  retryNoteTaskAnalysis?(projectId:string,taskId:string):Promise<void>;
  onTaskIntakeProgress?(listener:(event:{projectId:string;taskId:string;attempt:string;text:string})=>void):()=>void;
  getCodexBrowserMode?(): Promise<'auto' | 'ego-lite'>;
  setCodexBrowserMode?(mode: 'auto' | 'ego-lite'): Promise<void>;
  listPendingPermissionRuns?(): Promise<RuntimeRunView[]>;
  getAgentApprovalSettings?(): Promise<AgentApprovalSettingsSnapshot>;
  setAllAgentApprovalMode?(mode: AgentApprovalMode): Promise<AgentApprovalSettingsSnapshot>;
  openPermissionSettings?(runId: string): Promise<void>;
  previewResultFiles?(projectId: string, artifactId: string, artifactHash: string): Promise<ResultFilePreview>;
  freezeResultFiles?(projectId: string, artifactId: string, artifactHash: string, fingerprint: string): Promise<OutputAttachment[]>;
  importSpecAttachment?(projectId: string, artifactId: string, candidateId: string): Promise<import('../data/specAttachments').SpecAttachmentImport>;
  previewDiscussionAttachment?(projectId:string,planId:string,conclusionId:string,blockId:string,optionId?:string):Promise<RuntimeAttachmentPreview>;
  previewOutputAttachment?(projectId: string, outputId: string, attachmentId: string, reference?: OutputAttachmentVersion | {kind:'review';artifactId:string;hash:string;scope:string}): Promise<RuntimeAttachmentPreview>;
  chooseRunAttachments?(runId: string): Promise<RuntimeAttachment[]>;
  previewWorkbenchMaterial?(projectId:string,owner:import('../data/workbenchTaskBrief').WorkbenchFileOwner,fileId:string,thumbnail?:boolean):Promise<RuntimeAttachmentPreview>;
  previewTaskAttachment?(projectId: string, taskId: string, attachmentId: string, workItemId?: string): Promise<RuntimeAttachmentPreview>;
  previewRunAttachment?(runId: string, path: string): Promise<RuntimeAttachmentPreview>;
  revealRunAttachment?(runId: string, path: string): Promise<void>;
  exportProject?(projectId:string):Promise<{sourceHash:string;projectId:string;generation:string;generatedAt:string;files:unknown}>;
  previewProjectDeletion?(projectId:string):Promise<{token:string;projectName:string;backupCount:number}>;
  deleteProjectPermanently?(projectId:string,confirmationToken:string):Promise<{erasedProjectIds:string[];restartRequired:boolean;externalCopies:string}|null>;
  previewEraseProject?(projectId:string):Promise<ErasePreview>;
  eraseProject?(input:{token:string;confirmation:string}):Promise<{erasedProjectIds:string[];restartRequired:boolean;externalCopies:unknown}|null>;
  restoreWorkspace?():Promise<{restartRequired:boolean;rollbackPoint:string;files:number;replayedErasureCount:number}|null>;
  experienceVersions?(): Promise<Record<string, number>>;
  readExperiencePart?(partition: string): Promise<{version:number; raw:string|null}>;
  compareExperiencePart?(partition: string, expected:number, raw:string, sourceVersion?:number): Promise<boolean>;
  onExperiencesChanged?(listener:()=>void): ()=>void;
  comparePreference?(key: string, expected: string, value: string): Promise<boolean>;
  getWindowState?(): Promise<DesktopWindowState>;
  toggleFullscreen?(): Promise<void>;
  onWindowState?(listener: (state: DesktopWindowState) => void): () => void;
  platform: string;
  tripMapSync?(noteId:string,action?:'status'|'claim'|'retry'):Promise<import('./online').MapSyncStatus|undefined>;
  onTripMapSync?(callback:()=>void):()=>void;
  onlineCommand?(action:import('./online').OnlineAction):Promise<import('./online').OnlineResult>;
  protectDraft?(operation:'seal'|'open', name:string, value:string):string|null;
  sealDraft?(name:string,value:string):Promise<string>;
  agentGateway?(route:string, input?:unknown): Promise<unknown>;
  getConnection(): Promise<GatewaySettings>;
  agentSetupDirectory?(): Promise<string>;
  connectWorkBuddy?(): Promise<import("./contracts").ConnectionTest>;
  cancelWorkBuddyConnection?(): Promise<void>;
  onWorkBuddyConnectionStage?(callback: (stage: WorkBuddyConnectionStage) => void): () => void;
  discussionDirectory?(projectId: string, action: 'read'|'choose'|'clear'): Promise<string | null>;
  markdownVault?(action:'choose'|'status'|'refresh'|'disconnect'|'automatic'|'path'|'preview',value?:boolean|string|{path:string;automatic:boolean}):Promise<VaultStatus>;
  saveMarkdownTask?(projectId:string,taskId:string,itemId?:string):Promise<{saved:number;existing:number}>;
  projectFolder?(action:'status'|'choose'|'open',projectId?:string):Promise<{root:string;custom:boolean;directory?:string;automatic?:boolean}|null>;
  saveProjectDocument?(input:import('./projectDocuments').ProjectDocument):Promise<string>;
  chooseDirectory(): Promise<string | null>;
  pickNotePhotos?(id:string, action:'open'|'next'|'cancel'): Promise<{name:string; type:string; bytes:Uint8Array<ArrayBuffer>; remaining:number} | null>;
  cancelNoteCover?(): Promise<void>;
  chooseNoteCover?(): Promise<{name:string; type:string; bytes:Uint8Array<ArrayBuffer>} | null>;
  chooseExecutable(): Promise<string | null>;
  bootstrap(values: Record<string, string | null>): Promise<Record<string, string | null>>;
  draftWorkbenchBrief?(input:{requestId:string;projectId:string;taskId:string;itemId?:string;basis:string}):
    Promise<import('../data/workbenchTaskBrief').WorkbenchBriefProposal>;
  analyzeProject?(input: import('../data/projectAnalysis').ProjectAnalysisInput): Promise<import('../data/projectAnalysis').ProjectAnalysis>;
  compareTaskAgents?(input: TaskAgentComparisonInput): Promise<{ alternatives: TaskAgentAlternative[] }>;
  command(name: string, args: unknown[]): Promise<unknown>;
  onAgentQuestion?(listener:(question:{id:string;closed:true}|AgentInteraction,reply?:(answer?:unknown)=>void)=>void):()=>void;
  onStorageError(listener: (message: string) => void): () => void;
  onSnapshot(listener: (snapshot: Snapshot) => void): () => void;
  onProjectChanges?(listener: (change: { activeProjectId: string }) => void): () => void;
  collectExternalToolbar?(): Promise<void>;
  externalSelectionAccessibility?(prompt?:boolean): Promise<boolean>;
  onWorkspaceDestination?(listener:(target:WorkspaceDestination)=>void):()=>void;
  openWorkspaceDestination?(target:WorkspaceDestination):Promise<void>;
  onExternalCollect?(listener: (capture: ExternalCollectContent | {error: string}) => void): () => void;
  onTrayAction?(listener: (action: 'quick-note' | 'all-tasks') => void): () => void;
  onNavigate(listener: (target: ({projectId: string; view?: "plan" | "tasks" | "results"} | {projectId?: string; view: "permissions"}) & { planId?: string; taskId?: string; itemId?: string; runId?: string; incidentId?: string }) => void): () => void;
  savePreference(key: string, value: string): Promise<void>;
  readPastedPictures?(): Promise<{name:string;type:string;bytes:Uint8Array|ArrayBuffer}[]>;
  pasteKnowledgePictures?(): Promise<OutputAttachment[]>;
  importNoteFile?(file: File): Promise<OutputAttachment | null>;
  saveAttachment(projectId: string, file: { name: string; type: string; bytes: ArrayBuffer; contentAddressed?: boolean }): Promise<OutputAttachment>;
  downloadAttachment(projectId: string, attachment: OutputAttachment): Promise<boolean>;
  revealProjectAttachment?(projectId:string, id:string):Promise<void>;
  verifyProjectAttachment?(projectId:string, id:string):Promise<{sha256:string;verified:boolean}>;
  removeAttachment(projectId: string, id: string): Promise<void>;
  openRun(runId: string, targetSessionId?: string): Promise<void>;
  getRun(runId: string): Promise<RuntimeRunView>;
  controlRun(runId: string, action: string, payload?: unknown): Promise<{ ok?: boolean; message?: string }>;
  onRunEvent(listener: (event: { runId: string }) => void): () => void;
  storageFootprint(): Promise<{
    applicationBytes: number | null;
    localBytes: number;
    cacheBytes: number;
    toolBytes: number;
    availableBytes: number;
    residentBytes: number | null;
  }>;
  clearHttpCache(): Promise<void>;
  cleanInstallers(): Promise<{ removed: string[]; freedBytes: number; skipped?: number }>;
  exportWorkspaceJson?(): Promise<string | null>;
  backupRecoveryKey?():Promise<boolean>;
  backupWorkspace(): Promise<{ directory: string; files: number } | null>;
}
type WorkspaceDestination=import('../data/workspaceQuestion').WorkspaceTarget|import('../data/chat/catalog').ToolCall;
export interface RuntimeRunView {
  relay?: boolean;
  pendingPermissions?: RuntimeRequest[];
  taskWorkspace?: import("../data/runtimeContracts").TaskWorkspaceReceipt;
  discussionIdle?: boolean;
  delivery?: import("../data/sessionDelivery").SessionDelivery;
  submissionIssue?: { code: string; message: string; messageId?: string };
  collaboration?: import('../data/runtimeSubmission').RuntimeSubmissionBinding;
  workflow?: { conclusions?: {id:string; sourceMessageId?:string; summary:string; visualBlocks?:import("../data/discussionVisual").DiscussionVisualBlock[]; feedback?:import("../data/discussionVisual").DiscussionBlockFeedback[]}[]; planId: string; conclusionId?: string; approved: boolean; scope?: "project" | "task"; automationEnabled?: boolean; outdated?: boolean; sectionOnly?: boolean; taskCount: number; draftVersion: number; adoptedVersion?: number; taskId: string; projectId: string };
  runId: string; sessionId?: string; tool?: string; title?: string; status?: string; projectPath?: string;
  connectionId?: string; agentId?: string; projectId?: string; taskId?: string; workItemId?: string; dispatchId?: string;
  acceptance?: 'acknowledged' | 'unknown' | 'rejected'; acceptedAt?: string;
  stoppedConfirmed?: boolean;
  contextRestart?: { available: boolean; reason: string };
  health?: { lastActivityAt?: string; incident?: AgentIncident };
  fallback?: { fromConnectionId: string; toConnectionId: string; reason: string; acceptanceNotSent: boolean };
  prompt?: string; tokens?: number; purpose?: 'discussion' | 'execution' | 'review';
  protocol?: string;
  controls?: { canResume: boolean; canReply: boolean; reason?: string };
  events: { id: string; at: string; targetSessionId?: string; status?: string; submission?: unknown; message?: { id: string; text: string; role?: string }; reply?: { id: string; text: string }; error?: string; notice?: string; incident?: AgentIncident; requestResolved?: string; childMessage?: { sessionId: string; text: string }; child?: { id: string; sessionId?: string; title: string; status: string; reply?: string }; step?: { label?: string }; tokens?: number; request?: RuntimeRequest }[];
  request?: RuntimeRequest;
}
export interface RuntimePermissionOption { id: string; label: string; scope: 'once'|'turn'|'session'|'rule'|'deny'|'cancel'; description: string; rule?: string; detailLabel?: string }
export interface RuntimeRequest { canDelegateToAI?: boolean; token?: string; permissionOptions?: RuntimePermissionOption[]; permissionSource?: string; details?: string; targetSessionId?: string; id: string; kind: string; prompt: string; options?: unknown[]; questions?: { id: string; header?: string; question?: string; title?: string; multiSelect?:boolean; isSecret?:boolean; options?: { label: string; description?: string; isDestructive?:boolean }[] }[] }
export const desktopHost = () => (window as Window & { quandeckDesktop?: DesktopHost }).quandeckDesktop;
