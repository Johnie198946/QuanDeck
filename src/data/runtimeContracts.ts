import type { RuntimeRequest } from '../integration/desktop';
import type { CommandResult, Snapshot, Step, SessionStatus } from './types';
import type { SourceReference, AgentIncident } from '../integration/contracts';
import type { RuntimeSubmissionBinding } from './runtimeSubmission';
import type { CollaborationContext, CollaborationResult } from './collaboration';

export interface RuntimeConnectionBinding {
  connectionId: string; tool: SourceReference['tool']; projectPath: string;
  /** Transport cache revision; user configuration is application-wide. */
  profileRevision?: string;
  capabilities?: Record<string, boolean>; model?: string; provider?: string; protocol?: string;
}
export interface RuntimeRunInput {
  masterTurn?:string;
  parallelGroupId?:string;
  relay?: boolean;
  dispatchId: string; projectId: string; taskId: string; workItemId?: string;
  agentId: string; connectionId: string; prompt: string; title?: string;
  purpose: 'execution' | 'discussion' | 'review'; sourceSessionId?: string;
  /** Resume only this acknowledged predecessor in the named provider session. */
  resumeFromRunId?: string;
  /** Transport hint for note-origin work; execution permissions and delivery use the project contract. */
  noteSourceTask?: boolean;
  /** IDs only. Image bytes are transient and never recorded in run snapshots. */
  noteImageIds?: string[];
  /** Only connections bound to this business project may be selected by a backup policy. */
  allowedFallbackConnectionIds?: string[];
  collaboration?: RuntimeSubmissionBinding;
  /** Historical dispatch metadata. The Agent owns enforcement. */
  budget?: { maxTokens: number; enforcement: 'soft' };
}
export interface RuntimeFallbackReceipt {
  fromConnectionId: string; toConnectionId: string; reason: string; acceptanceNotSent: true;
}
export type TaskWorkspaceReceipt = { source:string; directory:string } & (
  | {role:'code'|'release'; branch:string; baseSha:string}
  | {role:'folder'; branch?:never; baseSha?:never}
);
export interface RuntimeReceipt {
  taskWorkspace?:TaskWorkspaceReceipt;
  runId: string; sessionId: string; connectionId: string; acceptedAt: string;
  tool?: SourceReference['tool']; fallback?: RuntimeFallbackReceipt;
  stoppedConfirmed?: boolean;
  protocol?: string; controls?: { canResume: boolean; canReply: boolean; reason?: string };
}
export interface RuntimeEvent {
  masterTurn?:string;
  targetSessionId?: string;
  id: string; sequence: number; at: string; runId: string; sessionId: string;
  status?: 'queued' | 'running' | 'waiting_reply' | 'waiting_permission' | 'paused' | 'done' | 'failed' | 'cancelled';
  reply?: { id: string; text: string }; step?: Step | null; tokens?: number | null;
  /** Adapter-only structured channel; the same validator applies to the CLI fallback. */
  submission?: unknown;
  /** Source protocol confirmed a successful model turn; waiting_reply alone is not completion. */
  turnCompleted?: boolean;
  referenceCorrectionAck?:string;
  reviewWaitInterrupted?:boolean;
  executionInterrupted?:boolean;
  /** Provider ended this turn unsuccessfully. The adapter may still be open. */
  turnInterrupted?:boolean;
  /** Driver acknowledgement only; terminal display status is not stop evidence. */
  stoppedConfirmed?: boolean;
  reason?: string; error?: string; requestResolved?: string;
  incident?: AgentIncident; fallback?: RuntimeFallbackReceipt;
  message?: { id: string; text: string; role?: string };
  request?: RuntimeRequest & { kind: 'reply' | 'question' | 'permission'; options?: string[] };
  child?: { id: string; parentId?: string; title: string; status: 'queued' | 'running' | 'paused' | 'cancelled' | 'done' | 'failed'; start?: string; end?: string; tokens?: number | null; sessionId?: string; reply?: string };
}
export interface ObservedRuntimeSession {
  sessionId: string; connectionId: string; title: string; updatedAt: string; startedAt?: string;
  status?: SessionStatus; tokens?: number | null; replies?: { id: string; text: string; at: string }[];
}
export type RuntimeRunRecord = RuntimeReceipt & Partial<RuntimeRunInput> & { activeMasterTurn?:string; masterDelivery?:boolean; nodeReleased?:boolean; acceptance?: 'acknowledged' | 'unknown' | 'rejected'; status?: RuntimeEvent['status']; events?: RuntimeEvent[]; stoppedConfirmed?: boolean };
export interface RuntimeAssistInput {
  requestId: string; projectId: string; connectionId: string; tool: SourceReference['tool'];
  kind: 'classify' | 'summary' | 'title' | 'integration'; prompt: string; outputSchema: Record<string, unknown>; maxTokens?: number; timeoutMs: number;
}
export interface RuntimeAssistReceipt {
  requestId: string; projectId: string; connectionId: string; tool: SourceReference['tool']; sourceSessionId: string;
  output: unknown; actualTokens: number|null; startedAt: string; acceptedAt: string; finishedAt: string;
  budgetEnforcement: 'soft' | 'source'; tokenLimit?: number | null; budgetExceeded: boolean;
  contextPolicy: 'new-isolated-session'; toolPolicy: 'sdk-tools-disabled'|'read-only-isolated'|'isolated-no-tool-plugins';
}
export interface RuntimeDriver {
  relayTasks?: boolean;
  dispatchProfiles?(): import('./taskAgentPool').DispatchProfile[];
  readRelayBrief?(snapshot:Snapshot,taskId:string,itemId?:string): {text:string[];files:import("./types").OutputAttachment[];fields?:import('./taskBriefFields').TaskBriefFields;requirements?:import('./projections/taskRequirements').TaskRequirements|null};
  onReviewError?(message:string):void;
  releaseNode?(input:{projectId:string;taskId:string;groupId:string;memberId:string;runId:string;dispatchId:string}):Promise<void>;
  inspectParallelOutputs?(input:{projectId:string;taskId:string;groupId:string;memberId:string;runId:string;dispatchId:string}):Promise<{names:string[];incomplete:boolean}>;
  verifyTaskWorkspace?(runId:string):Promise<void>;
  captureClientBaseline?(projectId:string,taskKey:string):Promise<unknown>;
  verifyClientInstall?(input:{runId:string;projectId:string;taskId:string;workItemId?:string}):Promise<import('./clientInstallEvidence').ClientInstallReceipt>;
  /** Native adapter reads and freezes actual file bytes. Never exposed as a renderer command. */
  verifyReviewScreenshots?(projectId:string, files:import('./types').OutputAttachment[]):Promise<void>;
  verifyDeliveryFiles?(input: { runId: string; projectId: string; taskId: string; workItemId?: string; items: unknown[]; evidencePaths?: string[]; prototypePaths?: string[] }): Promise<import('./collaboration').VerifiedDeliveryFile[]>;
  reviewCriterionEvidence?(input: {runId:string; projectId:string; taskId:string; workItemId?:string; criteria:string[];
    evidence:import('./evidencePreflight').CriterionEvidenceReceipt[]; files:import('./collaboration').VerifiedDeliveryFile[]}):
    Promise<import('./evidencePreflight').CriterionVisualReview|void>;
  contextAccess?(binding: RuntimeSubmissionBinding, grants?: {sourceProjectId:string;token:string;artifactIds:string[]}[]): string;
  readTaskBrief?(snapshot:Snapshot,taskId:string,itemId?:string,required?:boolean): {requirements?:import('./projections/taskRequirements').TaskRequirements|null;prompt:string;files:import('./types').OutputAttachment[];context?:{sections:{section:string;version:number;text:string}[]}} | undefined;
  prepareBriefFiles?(input:{projectId:string;taskId:string;workItemId?:string;connectionId:string},files:import('./types').OutputAttachment[]):Promise<{id:string;name:string;path:string;sha256:string}[]>;
  prepareAttachments?(input: { projectId: string; taskId: string; workItemId?: string; connectionId: string; ids: string[]; imageIds?: string[]; reviewInput?:import('./blockedTask').ReviewAttachmentScope }): Promise<{ id: string; name: string; path: string; sha256?: string; imageUrl?: string }[]>;
  prepareReceiptFiles?(input: { projectId: string; taskId: string; workItemId?: string; connectionId: string; ids: string[] }): Promise<{ id: string; name: string; path: string; sha256?: string }[]>;
  prepareSourceAttachments?(input: { projectId: string; taskId: string; workItemId?: string; connectionId: string; reviewSubmissionId?: string; reworkReviewId?: string; sources: {id:string;hash:string}[] }): Promise<{ id: string; name: string; path: string; sha256: string }[]>;
  assist?(input: RuntimeAssistInput): Promise<RuntimeAssistReceipt>;
  run(input: RuntimeRunInput, images?: {id:string;url:string}[]): Promise<RuntimeReceipt>;
  adopt?(input: RuntimeRunInput & { sourceSessionId: string }): Promise<RuntimeRunRecord>;
  subscribe(listener: (event: RuntimeEvent) => void): () => void;
  control(runId: string, action: RuntimeAction, payload?: Record<string, unknown>): Promise<unknown>;
  scan(connectionId: string): Promise<ObservedRuntimeSession[] | { sessions: ObservedRuntimeSession[]; coverage?: string }>;
  listRuns?(): Promise<RuntimeRunRecord[]> | RuntimeRunRecord[];
  resolveIncident?(runId: string, resolution: { reason: 'handed_off'; successorRunId: string }): Promise<unknown> | unknown;
  recover?(input: RuntimeRunInput & Partial<RuntimeReceipt> & { sequence?: number; status?: RuntimeEvent['status']; tokens?: number | null }): Promise<unknown>;
}
export type RuntimeAction = 'stop' | 'resume' | 'cancel' | 'reply' | 'archive';
export interface DirectionMessage {
  projectId: string; planId: string; scope: string; agentId: string;
  draftVersion: number; conclusionId?: string; messageId: string; text: string;
}
export interface RuntimeExecutionMeta {
  /** A confirmed final turn retires this disposable node once the driver has stopped. */
  node?:{memberId:string;round:number};
  nodeFinished?:string;
  nodeStopReason?:'failed'|'empty'|'cancelled'|'interrupted';
  nodeReleased?:boolean;
  nodeReleaseError?:string;
  /** Awaiting a delayed stop receipt, distinct from a failed transcript cleanup. */
  nodeStopPending?:true;
  parallelGroupId?:string;
  relay?: boolean;
  workbenchBrief?:boolean;
  workbenchContract?:import('./workbenchDeliveryChecks').WorkbenchDeliveryContract;
  timelineSequenceBase?: number;
  /** A follow-up may reuse the same run. Keep earlier steps in the activity history only. */
  progressTurnStartedAt?: string;
  progressUpdates?: {id:string;at:string;label:string;stage:string;amount:string}[];
  resumeFromRunId?: string;
  blockedInputId?: string;
  reviewWaitInterrupted?:boolean;
  reviewDispatch?: { inputId:string; state:"pending"|"sent"|"failed"; message?:string };
  resultRevision?: import('./resultReply').ResultRevision;
  taskWorkspace?:TaskWorkspaceReceipt;
  /** Exact scoped task inputs included in this execution. Older sessions may have no binding. */
  taskInputIds?:string[];
  /** Direct relay dispatches do not allocate a managed collaboration run. */
  projectInputPin?:CollaborationContext['projectInputPin'];
  preparedInputs?:{id:string;path:string;sha256:string}[];
  initialDirectionMessage?: { id: string; hash: string; length?: number; conclusionId?: string };
  protocol?: string;
  dispatchId: string; runId?: string; acceptedAt?: string; projectId: string; taskId: string; workItemId?: string; attemptId?: string;
  connection: RuntimeConnectionBinding; purpose: 'execution' | 'discussion' | 'review'; planId?: string; scope?: string; reviewSubmissionId?: string;
  collaboration?: RuntimeSubmissionBinding;
  capabilities?: { context: 'new-source-session' | 'resumed-source-session' | 'unknown'; toolEnforcement: 'unverified'; budgetEnforcement: 'soft' | 'source'; usage: 'provider-reported' | 'unknown' };
  submissionReceipts?: { messageId: string; at: string; ok: boolean; kind?: 'result' | 'checkpoint' | 'plan_proposal' | 'blocker'; code?: string; message?: string; resourceId?: string; converter: string; replayed?:boolean }[];
  /** Successful original requests only, committed with their domain mutation. Replays never reread mutable paths. */
  submissionCommands?:Record<string,{fingerprint:string;result:CollaborationResult}>;
  submissionIssue?: { messageId: string; at: string; code: string; message: string; requiresStructuredResult?: boolean };
  /** One durable formatting repair per owned run; an unknown send is never replayed. */
  /** One durable stop reservation after an authorized assembly candidate, never a business acceptance. */
  completionStop?: {state:'reserved'|'unknown'|'stopped';at:string;error?:string};
  /** An evidence correction is sent to the task's own source session, at most once for this run. */
  partialContinuation?: { messageId:string; at:string; state:'reserved'|'sent'|'unknown'|'failed'; error?:string };
  referenceRepair?: {messageId:string;at:string;state:'sending'|'sent'|'unknown'|'failed';error?:string};
  evidenceRepair?: { messageId:string; at:string; state:'reserved'|'sent'|'failed'|'unknown'|'exhausted'; error?:string };
  submissionRepair?: { messageId: string; at: string; state: 'reserved' | 'sent' | 'failed' | 'unknown'; planId: string; authorizationVersion: number; planVersion: number; draftVersion: number; error?: string };
  context: { taskTitle: string; prompt: string; planVersion?: number; capturedAt: string };
  finalReplyId?: string | null;
  /** Public, finished replies preserved before a continuation changes the current result. */
  publicReplyIds?: string[];
  /** Public Agent messages may precede a failed turn. Never promote these to completed replies. */
  relayCheckpointIds?: string[];
  /** Human acknowledgement of this exact conversational reply. */
  confirmedReplyId?: string;
  /** A completed task was reopened. Its previous execution is evidence only. */
  retiredOnReopen?: true;
  directReply?: boolean;
  sequence: number; eventIds: string[]; request?: RuntimeEvent['request'];
  requests?: Record<string, NonNullable<RuntimeEvent['request']>>;
  controlDeliveries?: Record<string,{ projectInputPin?:CollaborationContext['projectInputPin']; fingerprint:string; resultRoundId?:string; status:'sending'|'sent'|'failed'|'unknown'; at:string; sentAt?:string; error?:string; memoryLessons?: CollaborationContext['memoryLessons']; taskAnnotationPins?: CollaborationContext['taskAnnotationPins'] }>;
  controlPending?: RuntimeAction; disconnected?: boolean;
  /** True only after the driver has verified this owned execution stopped. */
  stoppedConfirmed?: boolean;
  /** A new execution carries a frozen handoff brief; it never reuses the predecessor's source ID. */
  predecessorSessionId?: string; handedOffTo?: string; automaticHandoff?: boolean;
  pendingHandoffSubmissionId?: string;
  fallback?: RuntimeFallbackReceipt & { fromAgentId: string; toAgentId: string };
  incident?: AgentIncident;
  usageSamples?: { at: string; tokens: number; delta: number | null }[];
}
export interface RuntimeCommands {
  setTaskSourceDirectory(projectId:string,taskId:string,agentId:string,directory:string,workItemId?:string):Promise<{ok:boolean;message?:string}>;
  restartBlockedTask(sessionId:string,input:import('./blockedTask').BlockedTaskInput):Promise<{ok:boolean;message?:string;sessionId?:string;materialsSaved?:boolean}>;
  replyToResult(input: import('./resultReply').ResultReplyInput): Promise<{ok:boolean;message?:string;sessionId?:string}>;
  resolveProjectAgentConnection(projectId:string,agentId:string):Promise<{ok:boolean;message?:string;binding?:RuntimeConnectionBinding}>;
  bindRuntimeConnection(agentId: string, connection: RuntimeConnectionBinding, guard?: { projectId: string; expectedConnectionId: string }): Promise<{ ok: boolean; message?: string }>;
  runParallelTask(projectId:string, taskId:string, command:import('./parallelTask').ParallelCommand): Promise<{ok:boolean;message?:string;sessionId?:string;groupId?:string}>;
  dispatchProjectTask(projectId: string, taskId: string, agentId: string, itemId?: string, workbenchBrief?:boolean,reference?:string,mode?:import('./taskRouting').DispatchMode): Promise<CommandResult & {sessionId?: string; groupId?:string}>;
  sendDirectionMessage(input: DirectionMessage): Promise<{ ok: boolean; message?: string; sessionId?: string; recovery?: 'retry' | 'reconcile' }>;
  startDiscussion(planId: string, agentId?: string, scope?: string, projectId?: string): Promise<{ ok: boolean; message?: string; sessionId?: string }>;
  startReview(submissionId: string, agentId?: string): Promise<{ ok: boolean; message?: string; sessionId?: string }>;
  controlSession(sessionId: string, action: RuntimeAction, payload?: Record<string, unknown>): Promise<{ ok: boolean; message?: string }>;
  correctResultReferences(sessionId:string):Promise<{ok:boolean;message?:string}>;
  inspectContextRestart(sessionId: string): Promise<import('./runtimeContextRestart').ContextRestart | undefined>;
  restartFreshContext(sessionId: string): Promise<{ ok: boolean; message?: string; sessionId?: string }>;
  handoffSession(sessionId: string, targetAgentId: string, pendingSubmissionId?: string): Promise<CommandResult & {sessionId?: string}>;
  syncRuntime(): Promise<{ ok: boolean; message?: string }>;
  prepareSourceSession(sessionId: string): Promise<{ ok: boolean; message?: string; runId?: string }>;
}
export type RuntimeProjectMutation = (snapshot: Snapshot) => void;
