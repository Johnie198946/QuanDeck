export type WorkBuddyConnectionStage = 'installing' | 'checking' | 'authorizing' | 'waiting';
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
export type RuntimeAttachmentPreview = RuntimeAttachment & { truncated?: boolean; note?: string; cover?: { mime: string; bytes: Uint8Array } } & (
  { kind: 'image' | 'video' | 'pdf'; mime: string; bytes: Uint8Array } |
  { kind: 'slides'; slides: string[][] } |
  { kind: 'document'; blocks: AttachmentBlock[] } |
  { kind: 'spreadsheet'; sheets: PreviewSheet[] } |
  { kind: 'text'; text: string } |
  { kind: 'html'; html: string }
);
export type CodexApprovalMode = 'manual' | 'ai' | 'full';
export interface AgentApprovalSetting { tool: string; mode: CodexApprovalMode; supportedModes: CodexApprovalMode[] }
export interface TaskAgentComparisonInput {
  projectId: string; taskId: string; itemId?: string; specId: string; expectedSpecRevision: number; agentIds: string[];
}
export type TaskAgentAlternative = { agentId: string; error: string } |
  { agentId: string; title: string; summary: string; body: string; sourceSessionId: string };
export type FlightServiceStatus = { configured: boolean; stored: boolean };
export type FlightQuery = { from: string; to: string; date: string; returnDate?: string; adults?: number; cabin?: number };
export type FlightSegment = { from: string; to: string; airline: string; number: string; departure: string; arrival: string };
export type FlightOffer = { id: string; airline: string; number: string; departure: string; arrival: string; minutes: number; stops: number; price: number;
  currency: string; segments: FlightSegment[]; departureToken?: string; bookingToken?: string };
export type FlightFare = { id: string; provider: string; name: string; price: number; currency: string;
  billingCurrencies: string[]; baggage: string[]; canBook: boolean; phone?: string };
type GoogleMapsStop = { label: string; lat: number; lon: number };
export type GoogleMapsLeg = { from: GoogleMapsStop; to: GoogleMapsStop; departure?: string };
export type GoogleNotePoint = {label:string;address?:string;lat?:number;lon?:number;placeId?:string;photoUrl?:string;kind?:string;photo?:{url:string;source:string;credit:string}};
export type GoogleNoteMode = 'walking'|'driving'|'transit'|'bicycling';
export type GoogleNoteLeg = {from:number;to:number;mode:GoogleNoteMode;departure?:string;label?:string};
export type GoogleNoteRoute = {from:GoogleNotePoint;to?:GoogleNotePoint;stops?:GoogleNotePoint[];legs?:GoogleNoteLeg[];lookup?:boolean;visual?:boolean;nativeJourneys?:boolean;mode:GoogleNoteMode};
export interface PlaceGuide {
  title:string; lat?:number; lon?:number; category?:string; address?:string; summary?:string; summarySource?:string; summaryProvider:string;
  photos:{url:string;credit:string;source?:string}[]; items:{heading?:string;text:string;source:string;provider:string}[];
  hours?:string[]; official?:string; map?:string; access?:string; accessSource?:string; rating?:number; reviews?:number;
}
export interface DesktopHost {
  notePlaceGuide?(place:GoogleNotePoint):Promise<PlaceGuide>;
  openGoogleTransitPlanner?(input:{from:GoogleNotePoint;to:GoogleNotePoint;mode?:GoogleNoteMode}):Promise<void>;
  noteRouteChoices?(input:import('../data/noteTimetable').JourneyQuery):Promise<import('../data/noteTimetable').JourneyReply>;
  googleNoteMapFrame?(input:GoogleNoteRoute):Promise<string>;
  searchEgoNotePlaces?(query:string):Promise<(GoogleNotePoint & {url:string})[]>;
  flightServiceStatus?(): Promise<FlightServiceStatus>;
  saveFlightServiceKey?(key: string): Promise<FlightServiceStatus>;
  clearFlightServiceKey?(): Promise<FlightServiceStatus>;
  searchFlights?(query: FlightQuery & {departureToken?: string}): Promise<FlightOffer[]>;
  flightBookingFares?(query: FlightQuery & {bookingToken: string}): Promise<FlightFare[]>;
  proceedFlightBooking?(id: string): Promise<void>;
  readActivityReview?(): Promise<ActivityReview | undefined>;
  onActivityReviewChange?(listener: () => void): () => void;
  recordActivityUsage?(module: ActivityModule, seconds: number, control?: string): Promise<void>;
  noteResultCover?(noteId:string, scope:{kind:'answer'|'receipt';id:string;projectId?:string}):Promise<string>;
  analyzeNotePictures?(noteId:string,fileIds:string[]):Promise<import('../data/pictureAI').NotePictureAnalysis[]>;
  readCoverAlbum?: () => Promise<{id:string;url:string}[]>;
  distillTaskBrief?(cardKey: string, projectId: string | undefined, revision: string): Promise<import('../data/taskBrief').TaskBriefResult>;
  distillProjectBrief?(projectId: string, evidenceKey: string): Promise<import('../data/projectBriefInsight').ProjectBriefInsight>;
  resolveNoteTodoDue?(text: string): Promise<string>;
  readKnowledge?(): Promise<string | null>;
  compareKnowledge?(expected: string | null, value: string, reason?: 'manual-graph-links'): Promise<boolean>;
  onAgendaReminderClick?(listener: () => void): () => void;
  onKnowledgeChange?(listener: () => void): () => void;
  previewKnowledgeAttachment?(noteId: string, fileId: string): Promise<RuntimeAttachmentPreview>;
  importNoteDispatchFile?(project: string, file: File): Promise<import('../data/types').OutputAttachment>;
  googleMapsStatus?(): Promise<{configured: boolean}>;
  saveGoogleMapsKey?(key: string): Promise<{configured: boolean}>;
  clearGoogleMapsKey?(): Promise<{configured: boolean}>;
  openGoogleMapsPilot?(legs?: GoogleMapsLeg[]): Promise<void>;
  notePlaceStatus?():Promise<Record<'google'|'amap', boolean>>;
  configureNotePlace?(provider:'google'|'amap',key:string):Promise<void>;
  searchNotePlace?(provider:'google'|'amap',query:string):Promise<(GoogleNotePoint & {url:string})[]>;
  copyCanvasFile?(ownerId: string, fileId: string, projectId: string): Promise<import('../data/types').OutputAttachment>;
  readKnowledgePicturePreview?(noteId:string,fileId:string,enlarged:boolean):Promise<Uint8Array>;
  readKnowledgeImage?(noteId: string, fileId: string): Promise<Uint8Array>;
  shareKnowledgeNote?(input: { title: string; text: string; noteId?: string }): Promise<boolean>;
  getKnowledgeGraphProgress?(): Promise<{ completed: number; total: number } | null>;
  onKnowledgeGraphProgress?(fn: (progress: { completed: number; total: number } | null) => void): () => void;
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
  onTaskReplyPreview?(callback:(event:{runId:string;projectId:string;taskId:string;itemId?:string;messageId?:string;delta:string})=>void):()=>void;
  onNoteAnswerProgress?(callback: (event: { requestId: string; noteId: string; stage: 'accepted' | 'responding' | 'reconnecting'; text?: string }) => void): () => void;
  stopAssistant?(requestId: string): Promise<{requestId:string; stopped:boolean}>;
  retryNoteTaskAnalysis?(projectId:string,taskId:string):Promise<void>;
  answerProjectChat?(input: { requestId:string; projectId:string; edit:boolean }): Promise<{ requestId:string; projectId:string; sourceSessionId:string; sourceConnectionId:string; restoredSession?:boolean; answer:string }>;
  onTaskIntakeProgress?(listener:(event:{projectId:string;taskId:string;attempt:string;text:string})=>void):()=>void;
  onProjectChatProgress?(listener: (event: { requestId:string; projectId:string; stage:'reading'|'loaded'|'accepted'|'responding'|'reconnecting'|'restoring'; ledgerCount?:number; blackboardCount?:number; text?:string }) => void): () => void;
  expandKnowledge?(input: { cancellable?: boolean; workspaceEvidence?: import('../data/workspaceQuestion').WorkspaceEvidence } & import('../data/knowledgeNotes').QuestionMaterials & { ideaContext?: {idea:string;noteTitle?:string;noteBody:string}; parentAnswerId?:string; requestId: string; noteId: string; revision?: number; selection: { quote: string; offset: number }; question: string; usePublicSources?: boolean; publicLinks?: string[] }): Promise<{ evidenceReceipt?: import('../data/knowledgeNotes').NoteEvidenceReceipt; discussionProjectId?: string; discussionProjectName?: string; agentConnectionId?:string; conversationMode?:'new'|'resumed'|'replayed'; answer: string; sourceIds: string[]; sources?: import('../data/knowledgeNotes').PublicKnowledgeSource[]; unreadSources?: import('../data/knowledgeNotes').UnreadKnowledgeSource[]; note?: string }>;
  getCodexBrowserMode?(): Promise<'auto' | 'ego-lite'>;
  setCodexBrowserMode?(mode: 'auto' | 'ego-lite'): Promise<void>;
  listPendingPermissionRuns?(): Promise<RuntimeRunView[]>;
  getAgentApprovalSettings?(): Promise<AgentApprovalSetting[]>;
  setAgentApprovalMode?(tool: string, mode: CodexApprovalMode): Promise<void>;
  openPermissionSettings?(runId: string): Promise<void>;
  getCodexApprovalMode?(): Promise<CodexApprovalMode>;
  setCodexApprovalMode?(mode: CodexApprovalMode): Promise<void>;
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
  getConnection(): Promise<GatewaySettings>;
  agentSetupDirectory?(): Promise<string>;
  connectWorkBuddy?(): Promise<import("./contracts").ConnectionTest>;
  cancelWorkBuddyConnection?(): Promise<void>;
  onWorkBuddyConnectionStage?(callback: (stage: WorkBuddyConnectionStage) => void): () => void;
  discussionDirectory?(projectId: string, action: 'read'|'choose'|'clear'): Promise<string | null>;
  chooseDirectory(): Promise<string | null>;
  chooseNoteCover?(): Promise<{name:string; type:string; bytes:Uint8Array<ArrayBuffer>} | null>;
  chooseExecutable(): Promise<string | null>;
  bootstrap(values: Record<string, string | null>): Promise<Record<string, string | null>>;
  answerTaskPriority?(input:{projectId:string;taskId:string;itemId?:string;question:string;answer:string;start?:boolean;retryInputId?:string}):Promise<{ok:boolean;message?:string}|void>;
  draftWorkbenchBrief?(input:{requestId:string;projectId:string;taskId:string;itemId?:string;basis:string}):
    Promise<import('../data/workbenchTaskBrief').WorkbenchBriefProposal>;
  analyzeProject?(input: import('../data/projectAnalysis').ProjectAnalysisInput): Promise<import('../data/projectAnalysis').ProjectAnalysis>;
  compareTaskAgents?(input: TaskAgentComparisonInput): Promise<{ alternatives: TaskAgentAlternative[] }>;
  command(name: string, args: unknown[]): Promise<unknown>;
  onStorageError(listener: (message: string) => void): () => void;
  onSnapshot(listener: (snapshot: Snapshot) => void): () => void;
  onProjectChanges?(listener: (change: { activeProjectId: string }) => void): () => void;
  onTrayAction?(listener: (action: 'quick-note' | 'all-tasks') => void): () => void;
  onNavigate(listener: (target: ({projectId: string; view?: "plan" | "tasks" | "results"} | {projectId?: string; view: "permissions"}) & { planId?: string; taskId?: string; itemId?: string; runId?: string; incidentId?: string }) => void): () => void;
  savePreference(key: string, value: string): Promise<void>;
  pasteKnowledgePictures?(): Promise<OutputAttachment[]>;
  importNoteFile?(file: File): Promise<OutputAttachment | null>;
  saveAttachment(projectId: string, file: { name: string; type: string; bytes: ArrayBuffer; contentAddressed?: boolean }): Promise<OutputAttachment>;
  downloadAttachment(projectId: string, attachment: OutputAttachment): Promise<boolean>;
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
  cleanInstallers(): Promise<{ removed: string[]; freedBytes: number }>;
  backupWorkspace(): Promise<{ directory: string; files: number } | null>;
}
export interface RuntimeRunView {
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
  events: { id: string; at: string; targetSessionId?: string; status?: string; message?: { id: string; text: string; role?: string }; reply?: { id: string; text: string }; error?: string; notice?: string; incident?: AgentIncident; requestResolved?: string; childMessage?: { sessionId: string; text: string }; child?: { id: string; sessionId?: string; title: string; status: string; reply?: string }; step?: { label?: string }; tokens?: number; request?: RuntimeRequest }[];
  request?: RuntimeRequest;
}
export interface RuntimePermissionOption { id: string; label: string; scope: 'once'|'turn'|'session'|'rule'|'deny'|'cancel'; description: string; rule?: string; detailLabel?: string }
export interface RuntimeRequest { canDelegateToAI?: boolean; token?: string; permissionOptions?: RuntimePermissionOption[]; permissionSource?: string; details?: string; targetSessionId?: string; id: string; kind: string; prompt: string; options?: unknown[]; questions?: { id: string; header?: string; question?: string; title?: string; options?: { label: string; description?: string }[] }[] }
export const desktopHost = () => (window as Window & { quandeckDesktop?: DesktopHost }).quandeckDesktop;
