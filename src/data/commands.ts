import type {WorkdeckDataSource} from './repository';

/** Explicit business operations supported by both desktop IPC and HTTP POST /v1/commands. */
const sharedCommands = [
  'previewDeliveryChange', 'applyDeliveryChange', 'previewDeliveryPublication', 'publishDelivery',
  'resolveSpecMaintenance', 'getQualityCostReport', 'exportTaskRevisions', 'previewTaskRevisions',
  'importTaskRevisions', 'integrate', 'reviewIntegration', 'queryTaskMemory', 'readTaskEvidence',
  'createTaskFromHandoff', 'createProject', 'switchProject', 'updateProject', 'updateProjectPlanning',
  'deleteProject', 'archiveProject', 'restoreProject', 'listArchivedProjects', 'deleteTask',
  'createTaskWithAttachments', 'setTaskAttachments', 'saveTaskOutput', 'deleteTaskOutput',
  'addManualSubtask', 'setTaskOwner', 'collaborate', 'startReview', 'replyToResult', 'summarizeTaskTitle',
  'submitIntake', 'retryIntake', 'resolveSuggestion', 'refreshProjectSummary', 'updateJournal', 'addBlock',
  'updateText', 'deleteBlock', 'saveTaskBrief', 'updateTaskTitle', 'addTaskInput', 'convertTextToTask',
  'dispatch', 'cancelDispatch', 'reconcile', 'retryDispatch', 'handoffSession', 'endTask', 'completeTask',
  'reopenTask', 'resumeAutoFollow', 'linkSession', 'createTaskFromSession', 'setTracked', 'toggleStar',
  'togglePin', 'setDefaultAgent', 'registerAgent', 'scanAgent', 'createIdea', 'ensureTaskPlan',
  'ensureProjectPlan', 'savePlanOutline', 'configureGoalAutomation', 'setDiscussionAgent',
  'recordDiscussionConclusion', 'adoptDiscussionConclusion', 'approvePlan', 'recordPlanConfirmation',
  'recordDiscussionFeedback', 'editPlanLine', 'generateDrafts', 'updateDraft', 'removeDraft',
  'mergeDraftUp', 'indentDraft', 'addDraftsToTasks', 'openLocalPlan', 'resolveConflict', 'setWorkOwner',
  'setWorkStatus', 'dispatchWork', 'applyRevision', 'addCustomAgent', 'updateCustomAgent',
  'removeCustomAgent', 'addPlan', 'addPlanProgress', 'editAgendaPlan', 'completePlanFollowup', 'removePlan',
  'setPlanTimer', 'applyPlanMoves', 'manageNow',
] as const satisfies readonly (keyof WorkdeckDataSource)[];

/** Snapshot/project reads use GET on HTTP. The other operations here require the desktop host. */
const desktopCommands = [
  'readProjectUpdates', 'load', 'listProjects', 'restartBlockedTask', 'setTaskSourceDirectory',
  'dispatchProjectTask', 'runParallelTask', 'resolveProjectAgentConnection', 'bindRuntimeConnection', 'startDiscussion',
  'sendDirectionMessage', 'correctResultReferences', 'controlSession', 'syncRuntime',
  'prepareSourceSession',
] as const;

/** Renderer IPC allowlist consumed by the main process and desktop data source. */
export const BUSINESS_COMMANDS = [...sharedCommands, ...desktopCommands] as const;

/** Execution events belong to the remote backend. The desktop main process owns its local events. */
export const HTTP_COMMANDS = [...sharedCommands, 'applyExecutionEvent'] as const satisfies readonly (keyof WorkdeckDataSource)[];
