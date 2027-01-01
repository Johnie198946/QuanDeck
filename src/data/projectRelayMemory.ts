import {masterRecord} from './projections/masterRecord';
import {projectConversations,selectConversations,projectDeliverables,selectDeliverables,type ConversationFocus} from './projections/conversationMemory';
import {dispatchHistory} from './projections/dispatchHistory';
import { visibleWork } from './projections/visibleWork';
import {currentTodoUpdates,projectAgendaProgress} from './projections/projectAgendaMemory';
import {whenLabel} from './projections/progressTargets';
import {currentAppointments,type Appointment} from './projectTodoMemory';
import {visibleCollection} from './collectionChoices';
import {projectPlanContext} from './projections/projectPlanContext';
import {autoLedger} from './ledgerAutofill';
import {needsSplitReview} from './splitReview';
import {taskOutputMap} from './ledgerMappings';
import {workingFields,fieldNames} from './ledgerFields';
import {projectOrigins} from './projectOrigins';
import {deriveTaskHandoffs} from './taskHandoff';
import {savedFlights} from './projections/projectSpaceCollection';
import {sourceReplies} from './noteReceipts';
import {analysisNoteId} from './projectAnalysisIdentity';
import { deriveLedger, taskDependencyReady, taskKey } from "./collaboration";
import { isDefaultAcceptanceCriterion, taskRequestTitle } from './taskBriefFields';
import {projectTaskRequirements,resolveRequirements,type TaskRequirements} from './projections/taskRequirements';
import { taskDeadline } from './agentScheduleTime';
import { projectWorkFacts, supersededProgress, type TodoUpdate } from './projectMemoryFacts';
import { projectMemoryNotes } from './projectMemoryNotes';
import { redactRuntimeText } from "./runtimePresentation";
import {
  directionReadingSections,
  isGeneratedDiscussionSummary,
  isGeneratedDiscussionSummaryDecision,
} from "./discussionAuthority";
import { currentDeliverySlots } from "./deliveryContract";
import type { ChatNote } from "./projectChatRecords";
import {clean,excludedFromContext,hasSecret,isLocalOnly} from './chat/privacy';
import type { KnowledgeNote } from "./knowledgeNotes";
import { markdownFileReferences, projectFilePath } from "./projectFilePath";
import { hashText } from "./contentHash";
import { parseDiscussionResponse } from "./discussionPresentation";
import { projectProfile } from "./projectUnderstanding";
import { currentProjectSpec } from "./specLineage";
import { resultExcerpt } from "./resultExcerpt";
import type { OutputAttachment, Snapshot } from "./types";

/** Retain analysis provenance separately from execution, approval and delivery records. */
export function projectIntakeMemory(note: ChatNote | undefined) {
  return Object.entries(note?.projectTaskIntakes ?? {}).map(([taskId, record]) => ({
    taskId, title: record.taskTitle, attempt: record.attempt, at: record.at, status: record.status,
    ...(record.status === 'ready' && {report: record.report, existingCriteria: record.existingCriteria,
      generatedBoardId: record.boardId, files: record.files}),
    ...(record.status === 'failed' && {error: record.error}),
  }));
}

/** Only the material actually filed or discussed in this project may leave its originating notebook. */
function discussionNotes(notes: KnowledgeNote[]) {
  const live = notes.filter((note) => !note.archivedAt);
  const byId = new Map(live.map((note) => [note.id, note]));
  return { live, byId };
}

/** Build once for a single multi-project sync. Membership only narrows the
 * scan. A note can contain entries belonging to several different projects. */
export function indexDiscussionNotes(notes: KnowledgeNote[]) {
  const source = discussionNotes(notes);
  const groups = new Map<string, KnowledgeNote[]>();
  for (const note of source.live) {
    const owners = new Set<string>();
    const project = note.studio?.work?.owner?.project;
    if (project) owners.add(project);
    for (const quote of note.projectQuotes ?? []) owners.add(quote.projectId);
    for (const record of note.records ?? []) if (record.project?.id) owners.add(record.project.id);
    for (const answer of note.expansions) if (answer.discussionProjectId) owners.add(answer.discussionProjectId);
    for (const id of owners) {
      const group = groups.get(id);
      if (group) group.push(note);
      else groups.set(id, [note]);
    }
  }
  return { ...source, groups };
}

export function projectDiscussionRecords(projectId: string, notes: KnowledgeNote[] | ReturnType<typeof indexDiscussionNotes>, snapshot?:Snapshot, focus?:ConversationFocus) {
  const {live, byId} = Array.isArray(notes) ? discussionNotes(notes) : notes;
  const scoped = Array.isArray(notes) ? live : notes.groups.get(projectId) ?? [];
  const quotes = scoped.flatMap((note) =>
    (note.projectQuotes ?? [])
      .filter((quote) => quote.projectId === projectId)
      .map((quote) => ({
        id: quote.id,
        noteId: note.id,
        title: note.title,
        at: quote.at,
        text: quote.text,
      })),
  );
  const discussions = scoped.flatMap((note) =>
    note.expansions
      .filter((answer) => answer.discussionProjectId === projectId)
      .map((answer) => ({
        id: answer.id,
        noteId: note.id,
        parentId: answer.parentAnswerId,
        at: answer.at,
        quote: answer.selection.quote,
        surrounding: answer.surrounding,
        question: answer.question,
        background: answer.background,
        agentAnswer: answer.answer,
        ...(answer.memoryRefs?.length && {
          references: answer.memoryRefs.map((ref) => {
            if (ref.kind === "idea")
              return {
                kind: ref.kind,
                boardId: ref.boardId,
                nodeId: ref.nodeId,
                title: ref.title,
                detail: ref.detail,
              };
            const { kind, noteId, revision, start, end } = ref;
            const source = byId.get(noteId);
            const version =
              source?.revision === revision
                ? source
                : source?.history.find((version) => version.revision === revision);
            const valid =
              version &&
              Number.isSafeInteger(start) &&
              Number.isSafeInteger(end) &&
              start >= 0 &&
              start < end &&
              end <= version.body.length;
            return {
              kind,
              noteId,
              revision,
              start,
              end,
              ...(valid && { text: version.body.slice(start, end) }),
            };
          }),
        }),
        ...(answer.attachmentRefs?.length && {
          attachmentRefs: answer.attachmentRefs.map((ref) => {
            const source = byId.get(ref.noteId);
            const file =
              source?.revision === ref.revision &&
              source.attachments.find((file) => file.id === ref.fileId);
            return {
              noteId: ref.noteId,
              revision: ref.revision,
              fileId: ref.fileId,
              ...(file && { name: file.name, type: file.type, bytes: file.size }),
            };
          }),
        }),
        ...(answer.evidenceReceipt?.attachments.length && {
          sentAttachments: answer.evidenceReceipt.attachments.map(
            ({ name, kind, bytes, partial }) => ({ name, kind, bytes, partial }),
          ),
        }),
        ...(answer.evidenceReceipt?.version === 2 &&
          answer.evidenceReceipt.projectFileAccess && {
            readFiles: answer.evidenceReceipt.projectFileAccess.files,
          }),
      })),
  );
  // The saved project conversation is owned by its canonical analysis note.
  // Rows keep the stable turn id when an interrupted attempt is retried.
  const chatNote = byId.get(analysisNoteId(projectId)) as ChatNote | undefined;
  const chat = (chatNote?.projectAnalysisChat ?? []).filter(row => row.status !== 'guide').map(row => ({
    noteId: chatNote!.id, id: row.id, at: row.at, question: row.question, status: row.status,
    ...(row.memoryInput&&(row.status==='failed'||row.status==='working')&&
      !row.materials?.length&&!row.workspace&&!row.execution&&!row.quote&&!row.references?.length&&!row.passage&&
      !row.resourceKey&&!row.compareKey&&!row.tripMode&&!row.briefMode&&
      !hasSecret(row.question)&&!isLocalOnly(row.question)&&{unanswered:true as const}),
    ...(row.reply?.source && {source: row.reply.source}),
    ...(row.reply?.sourceConnectionId && {connectionId: row.reply.sourceConnectionId}),
    ...(row.scope && {scope: row.scope}), ...(row.quote && {quote: row.quote}),
    ...(row.materials?.length && {materials: row.materials.map(item => item.kind === 'link' ? item :
      {kind: item.kind, id: item.file.id, name: item.file.name, excerpt: item.excerpt})}),
    ...(row.status === 'answered' && row.reply && {answer: row.reply.text,
      ...(row.reply.revision && {proposedRevision: row.reply.revision.markdown, applied: !!row.reply.applied})}),
    ...((row.status === 'stopped' || row.status === 'failed') && row.partial && {partial: row.partial}),
  }));
  const analysis = chatNote?.body.trim() ? {noteId: chatNote.id, revision: chatNote.revision, text: chatNote.body} : undefined;
  // The collection owns the deduplication across saved tickets, ideas and scheduled days.
  const flights = visibleCollection(savedFlights(chatNote, projectId),chatNote)
    .sort((a,b)=>b.at.localeCompare(a.at)).slice(0,12)
    .map(({at,text,taskId,noteId})=>({at,text,taskId,noteId}));
  const taskIntakes = projectIntakeMemory(chatNote);
  const conversations=projectConversations(projectId,scoped,snapshot,focus);
  const deliverables=projectDeliverables(projectId,scoped,snapshot);
  const records: {taskRequirements?:Record<string,TaskRequirements>;deliverables?:typeof deliverables;conversations?:typeof conversations;quotes: typeof quotes; discussions: typeof discussions; chat?: typeof chat;
    appointments?:Appointment[];todoUpdates?:TodoUpdate[]; analysis?: typeof analysis; taskIntakes?: typeof taskIntakes; savedFlights?:typeof flights; projectPlan?:ReturnType<typeof projectPlanContext>} = {quotes, discussions};
  // Binding resolution is global. Never infer ownership from just this project.
  if(snapshot?.project.id===projectId){
    const appointments=currentAppointments(snapshot,byId).filter(row=>
      (!focus?.task||row.association.taskId===focus.task)&&
      (focus?.sub?row.sub===focus.sub:!focus?.rootOnly||!row.sub));
    if(appointments.length)records.appointments=appointments;
  }
  const updates=snapshot?.project.id===projectId ? snapshot.project.notebookMemory?.todoUpdates : undefined;
  if(updates?.length) {
    const visible=currentTodoUpdates(updates,byId);
    if(visible.length)records.todoUpdates=visible;
  }
  if (!snapshot || (snapshot.project.id===projectId && !snapshot.project.deletedAt)){
    const plan=projectPlanContext({notes:live,decisions:[],schema:1},snapshot??projectId,scoped);
    if(plan)records.projectPlan=plan;
  }
  if (flights.length) records.savedFlights = flights;
  if (taskIntakes.length) records.taskIntakes = taskIntakes;
  const requirements=snapshot?.project.id===projectId?projectTaskRequirements(snapshot,chatNote):undefined;
  if(requirements)records.taskRequirements=requirements;
  if(deliverables.length)records.deliverables=deliverables;
  if(conversations.length)records.conversations=conversations;
  if (chat.length) records.chat = chat;
  if (analysis) records.analysis = analysis;
  return records;
}
export type ProjectNotebookMemory = ReturnType<typeof projectDiscussionRecords>;

interface FileUse {
  role: "project-input" | "task-input" | "reply-input" | "output" | "review";
  recordId: string;
  taskKey?: string;
  slotId?: string;
  handoffId?: string;
  purpose?: string;
  description?: string;
}
/** All asset references are relative to the app-managed workspace. */
export function managedFilePath(projectId:string,fileId:string){
  const component=/^[\w-]{1,160}$/;
  return component.test(projectId)&&component.test(fileId)?'attachments/'+projectId+'/'+fileId:null;
}

interface RegisteredFile {
  id: string;
  path?: string|null;
  location: {
    projectId: string;
    attachmentId?: string;
    recordId?: string;
    address?: string;
    executionDirectory?: string;
    runId?: string;
  };
  evidence: "registered-attachment" | "reported-only";
  reportedBy?: string;
  category?: string;
  name: string;
  type?: string;
  size?: number;
  sha256?: string;
  projectRelativePath?: string;
  uses: FileUse[];
}

/** Serialize durable business records, never runtime envelopes, attachment bytes or a previous prompt. */
export function buildProjectRelayMemory(
  snapshot: Snapshot,
  projectId: string,
  notebook = snapshot.project.notebookMemory,
  focusKey?:string,
  liveRequirements?:TaskRequirements|null,
) {
  snapshot = visibleWork(snapshot);
  const project = snapshot.project;
  if (!projectId || projectId !== project.id || project.deletedAt) throw Error("关联项目不可用");
  const c = snapshot.collaboration;
  const files = new Map<string, RegisteredFile>();
  function register(attachments: OutputAttachment[] | undefined, use: FileUse) {
    for (const file of attachments ?? []) {
      let registered = files.get(file.id);
      if (!registered) {
        const { id, name, type, size, sha256 } = file;
        registered = {
          evidence: "registered-attachment",
          id,
          name,
          type,
          size,
          sha256,
          location: { projectId, attachmentId: id },
          path:managedFilePath(projectId,id),
          projectRelativePath: projectFilePath(file.projectRelativePath),
          uses: [],
        };
        files.set(id, registered);
      }
      registered.uses.push(use);
    }
  }
  const runDirectories = new Map<string, string>();
  for (const session of Object.values(snapshot.sessions)) {
    const executions = [
      session.runtime,
      ...(session.previousTurns ?? []).map((turn) => turn.runtime),
    ];
    for (const execution of executions) {
      if (
        execution?.projectId === projectId &&
        execution.collaboration?.runId &&
        execution.connection.projectPath
      ) {
        runDirectories.set(execution.collaboration.runId, execution.connection.projectPath);
      }
    }
  }
  function recordReportedFiles(
    record: {
      id: string;
      body: string;
      runId?: string;
      links?: { label: string; url: string }[];
      attachments?: OutputAttachment[];
    },
    reporter?: string,
    handoffId?: string,
  ) {
    const response = parseDiscussionResponse(record.body);
    const prose = [
      response.content,
      response.conclusion?.summary,
      ...(response.conclusion?.cards ?? []).map((card) => card.body),
    ]
      .filter(Boolean)
      .join("\n");
    const mentions = [
      ...markdownFileReferences(prose),
      ...(record.links ?? []).map((link) => ({
        address: link.url,
        label: link.label,
        image: false,
      })),
      ...(response.conclusion?.attachments ?? []).map((file) => ({
        address: file.path ?? file.url ?? "",
        label: file.name,
        image: false,
      })),
    ];
    for (const mention of mentions) {
      const address = mention.address.trim();
      if (!address || address.startsWith("#") || /[\u0000-\u001f]/.test(address)) continue;
      const external = /^https?:\/\//i.test(address);
      let relative: string | undefined;
      if (!external) {
        try {
          relative = projectFilePath(decodeURIComponent(address));
        } catch {
          continue;
        }
      }
      const own = (record.attachments ?? []).filter(
        (file) =>
          address === "attachment:" + file.id ||
          (relative &&
            (file.projectRelativePath === relative ||
              (!relative.includes("/") && file.name === relative))),
      );
      const linked = own.length === 1 ? files.get(own[0].id) : undefined;
      if (linked) {
        const use = linked.uses.find(
          (item) => item.role === "output" && item.recordId === record.id,
        );
        if (use) {
          use.purpose ||= mention.label || undefined;
          use.handoffId = handoffId;
        }
        continue;
      }
      if (!external && !relative) continue;
      const source = relative ?? address;
      const id = "reported:" + hashText(JSON.stringify([record.id, source]));
      const previous = files.get(id);
      if (previous) {
        if (!previous.uses[0].purpose) previous.uses[0].purpose = mention.label || undefined;
        continue;
      }
      const filename = (relative ?? address.split(/[?#]/)[0]).split("/").pop() || address;
      const extension = filename.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
      const category =
        mention.image || /^(png|jpe?g|gif|webp|svg|bmp|avif)$/.test(extension ?? "")
          ? "image"
          : extension === "patch" || extension === "diff"
            ? "source-patch"
            : (extension ?? (external ? "web-link" : "file"));
      files.set(id, {
        id,
        name: filename,
        category,
        evidence: "reported-only",
        reportedBy: reporter,
        location: {
          projectId,
          recordId: record.id,
          address: source,
          runId: record.runId,
          executionDirectory:
            relative && record.runId ? runDirectories.get(record.runId) : undefined,
        },
        uses: [
          { role: "output", recordId: record.id, purpose: mention.label || undefined, handoffId },
        ],
      });
    }
  }
  register(project.attachments, { role: "project-input", recordId: projectId });
  const profile=projectProfile(snapshot);
  const rows = deriveLedger(snapshot).filter(row=>!row.key.startsWith('planning:'));
  const facts=projectWorkFacts(snapshot,rows,notebook?.todoUpdates??[]);
  const held=new Set(rows.filter(r=>needsSplitReview(snapshot,snapshot.tasks[r.taskId])).map(r=>r.key));
  const focus=focusKey && rows.find(row=>row.key===focusKey&&!held.has(row.key));
  // A missing task is never permission to fall back to the entire project.
  // Project discussions have a synthetic planning key and no task scope.
  if(focusKey && !focus && !focusKey.startsWith('planning:'))throw Error('任务已移除，请重新打开当前项目。');
  const focusKeys=new Set(focus ? [focus.key,focus.taskId,...focus.dependencies] : []);
  const followUp=focus ? snapshot.tasks[focus.taskId]?.followUp : undefined;
  const readScope=(key:string)=>!focus ? 'project' : focusKeys.has(key) ? 'task' : 'reference';
  const intakes=new Map(notebook?.taskIntakes?.map(item=>[item.taskId,item]));
  const tasks = rows.map((row) => {
    const task = snapshot.tasks[row.taskId];
    const root = row.key === row.taskId ? task : undefined;
    const scope=readScope(row.key);
    const readable=!held.has(row.key)&&!row.archived&&row.status!=='cancelled'&&!task.manualClosure&&scope!=='reference';
    // Follow-up materials already pin the chosen edition (or omit it).
    // Never add the predecessor's latest answer through background recall.
    const isFollowUpSource=scope==='reference' && followUp?.projectId===projectId && followUp.taskId===row.taskId;
    const saved=!readable ? undefined : row.key===focusKey && liveRequirements!==undefined ? liveRequirements : notebook?.taskRequirements?.[row.key];
    // A spec edit can precede the next notebook save. Do not resurrect removed cards.
    const requirements=readable?resolveRequirements(snapshot,row.taskId,row.workItemId,row.spec,saved,root?intakes.get(row.key)?.report:undefined):undefined;
    const criterionNotes=requirements?.criterionNotes;

    const fact=facts.get(row.key)!;
    const unit = row.workItemId ? snapshot.orchestrations?.[row.taskId]?.items[row.workItemId] : task;
    register(unit?.attachments, { role: "task-input", recordId: row.key });
    const inputs = unit?.inputs?.filter(input=>!input.autoReviewCheckpointId).map((input) => {
      register(input.attachments, { role: "reply-input", recordId: input.id, taskKey:row.key });
      return {
        id: input.id,
        at: input.at,
        text: input.text,
        sourceNoteId: input.noteSource?.noteId,
        ...(input.noteSource && {sourceLine:input.noteSource.lineIndex}),
        ...(input.noteSource?.selection && {selection:{text:input.noteSource.selection.quote,offset:input.noteSource.selection.offset,
          bodyHash:input.noteSource.selection.originalBodyHash}}),
        ...(input.attachments?.length && {fileIds:input.attachments.map(file=>file.id)}),
        sourceTodoId: input.noteSource?.todoId,
        ...(input.noteSource?.answerRef && {sourceAnswer: input.noteSource.answerRef}),
        sourceDirectory: input.sourceDirectory,
        referenceDirectory: input.referenceDirectory,
        resultReference: input.resultReference,
        noteLogic: input.noteLogic,
        tags: input.noteCustomTags,
      };
    });
    const original = row.workItemId
      ? snapshot.orchestrations?.[row.taskId]?.items[row.workItemId]
      : task;
    return {
      key: row.key,
      taskId: row.taskId,
      title: row.title,
      originalTitle: root?.originalTitle,
      ...(root?.routing?.master && {coordination:masterRecord(snapshot,root)}),
      ...(root?.pastCoordination?.length && {pastCoordination:root.pastCoordination.map(old=>({
        closedAt:old.closedAt,record:masterRecord(snapshot,{...root,...old,manualClosure:{at:old.closedAt}}),
      }))}),
      ...(root?.originalTitle&&root.brief&&{requestTitle:taskRequestTitle(root)}),
      ...(held.has(row.key)&&{reviewRequired:true}),
      ...(root?.splitApproval?.outlineId&&{outlineId:root.splitApproval.outlineId}),
      originRevision:row.originRevision,
      background:requirements?.background??(root?.brief?.background||undefined),approach:requirements?.plan??(root?.brief?.plan||undefined),
      ...(requirements?.criteria.length && JSON.stringify(requirements.criteria)!==JSON.stringify(row.spec.criteria) &&
        {authoredCriteria:requirements.criteria}),
      ...(criterionNotes?.length&&{criterionNotes}),
      priority:snapshot.projectPlanning?.tasks[row.key]?.priority,
      planning:snapshot.projectPlanning?.tasks[row.key],
      estimate:root?.estimate, assignedAgent:root?.scheduleDispatch?.agentId??root?.plannedAgentId,
      specRecordedAt:row.spec.at,specReason:row.spec.reason,
      workItemId:row.workItemId, subproject:fact.subproject,
      ...(task.subprojectId&&!fact.subproject&&{missingSubproject:true}),
      specId:row.spec.id, owner:row.owner, dependencies:row.dependencies,
      taskVersion:row.version, settled:fact.settled, delivery:requirements?.deliverable??(root?.brief?.deliverable ||
        (root && snapshot.projectPlanning?.tasks[row.taskId]?.deliverable) || undefined),
      nextStep:fact.nextStep, latestSubmissionId:row.latestSubmissionId, blocker:row.blockReason,
      state:fact.state, scope,
      ...(fact.plans.length && {schedule:fact.plans}),
      ...(fact.updates.length && {progress:fact.updates}),
      ...(fact.reply && !isFollowUpSource && {publicReply:fact.reply}),
      ...(row.requiresRevalidation && {requiresRevalidation:true}),
      ...(fact.accepted && {accepted:true}),
      goal: row.spec.goal === row.title ? undefined : row.spec.goal,
      criteria: row.spec.criteria,
      specRevision: row.specRevision,
      createdAt: root?.createdAt,
      due: root?.due?.rawText,
      deadline:root?taskDeadline(snapshot,root)?.display:snapshot.projectPlanning?.tasks[row.key]?.end,
      sourceDirectory: original?.sourceDirectory?.path,
      inputs,
      archived: row.archived || undefined,
      manualClosure: root?.manualClosure,
      recordedOutcome: row.status === "done" || row.status === "cancelled" ? row.status : undefined,
      legacyCompletion: row.legacyCompletion || undefined,
      acceptedArtifactId: fact.accepted ? row.acceptedArtifactId : undefined,
    };
  });
  const slotById = new Map(currentDeliverySlots(snapshot).map((slot) => [slot.id, slot]));
  const submissions = new Map(c?.submissions.map((value) => [value.artifactId, value]));
  const reviews = new Map(c?.reviews.map((value) => [value.submissionId, value]));
  const validated=deriveTaskHandoffs(snapshot).filter(item=>item.record.projectId===projectId);
  const handoffs=validated.map(view=>view.record);
  const handoffViews=new Map(validated.map(view=>[view.record.id,view]));
  const packagePins=new Map(c?.contextPackages.filter(pack=>pack.projectInputPin?.projectId===projectId)
    .map(pack=>{
      const {memoryReceipt:_receipt,...pin}=pack.projectInputPin!;
      return [pack.id,{key:pack.key,pin}] as const;
    }));
  const handoffByArtifact = new Map(handoffs.map((value) => [value.artifactId, value]));
  const artifacts = (c?.artifacts ?? []).map((value) => {
    const submission = submissions.get(value.id);
    const review = submission && reviews.get(submission.id);
    const handoff = handoffByArtifact.get(value.id);
    for (const file of value.attachments ?? []) {
      const slotId = value.deliveryReceipts?.find(
        (receipt) => receipt.attachmentId === file.id,
      )?.slotId;
      const slot = slotId ? slotById.get(slotId) : undefined;
      register([file], {
        role: "output",
        recordId: value.id,
        slotId,
        handoffId: handoff?.id,
        purpose: slot?.title,
        description: slot?.description,
      });
    }
    recordReportedFiles(
      value,
      submission?.actor ?? (value.runId ? "agent" : undefined),
      handoff?.id,
    );
    return {
      id: value.id,
      key: value.key,
      version: value.version,
      title: value.title,
      hash: value.hash,
      at: value.createdAt,
      // A structured handoff carries the Agent's own summary at full length. Old deliverables have an attributed excerpt and locator.
      summary: handoff ? undefined : resultExcerpt(value.body, 320),
      handoffId: handoff?.id,
      outputId: value.outputId,
      links: value.links,
      sourceRefs: value.sourceRefs,
      sourceIds: value.sourceIds,
      submissionId: submission?.id,
      reviewId: review?.id,
      reviewStatus: review?.verdict ?? "unreviewed",
      authority:facts.get(value.key)?.accepted && c?.tasks[value.key]?.acceptedArtifactId===value.id
        ? 'accepted' : facts.get(value.key)?.returned && facts.get(value.key)?.returned?.submissionId===submission?.id ? 'returned' :
          facts.get(value.key)?.stale ? 'stale'
          : c?.tasks[value.key]?.latestSubmissionId===submission?.id && submission
            ? review?.verdict==='needs_changes' ? 'returned' : 'candidate' : 'historical',
    };
  });
  const representedOutputs = new Set(artifacts.map((row) => row.outputId).filter(Boolean));
  const outputs = Object.values(snapshot.outputs ?? {})
    .filter((output) => !representedOutputs.has(output.id) && output.status === "published")
    .map((output) => {
      register(output.attachments, { role: "output", recordId: output.id });
      recordReportedFiles(output, output.origin);
      return {
        id: output.id,
        taskId: output.taskId,
        workItemId: output.workItemId,
        title: output.title,
        links: output.links,
        origin: output.origin,
        at: output.updatedAt,
        summary: resultExcerpt(output.body, 320),
      };
    });
  const spec = currentProjectSpec(snapshot);
  const plans = Object.values(snapshot.ideaPlans ?? {}).map((plan) => {
    const sections = (doc: typeof plan.draft) =>
      directionReadingSections(doc, plan.id)
        .filter(section=>!(plan.scope==='project' && section.id==='s-goal' &&
          (profile.source==='selection'||profile.revision>0) && section.lines.every(line=>line.id===plan.id+'-goal')))
        .map((section) => ({
          title: section.title,
          lines: section.lines
            .filter((line) => !isGeneratedDiscussionSummary(plan, line.id, line.text))
            .map((line) => ({ text: line.text, state: line.state })),
        }))
        .filter((section) => section.lines.length);
    const adopted = plan.adopted && sections(plan.adopted.doc);
    const draft = sections(plan.draft);
    return {
      id: plan.id,
      taskId: plan.taskId,
      scope: plan.scope,
      title: plan.title,
      ...(plan.adopted && { adopted: { version: plan.adopted.version, sections: adopted } }),
      ...(draft.length > 0 &&
        JSON.stringify(draft) !== JSON.stringify(adopted) && {
          draft: { version: plan.draftVersion, sections: draft },
        }),
      discussions: plan.discussion?.conclusions.map((item) => ({
        id: item.id,
        at: item.recordedAt,
        source: item.source,
        agent: item.agentId,
        authority: "discussion-record",
        roundSummary: item.summary,
        sourceReportedConfirmed: item.confirmed,
        proposed: item.proposed,
        open: item.open,
        directionAdopted: !!item.adopted,
      })),
    };
  });
  const reviewHistory = (c?.reviews ?? []).map((value) => {
    register(value.attachments, { role: "review", recordId: value.id });
    const { id, submissionId, key, verdict, at, reviewer, note, criteria } = value;
    return { id, submissionId, key, verdict, at, reviewer, note, criteria };
  });
  const decisions = (c?.decisions ?? []).filter(
    (item) => !isGeneratedDiscussionSummaryDecision(snapshot, item),
  );
  const projectNotebook: ProjectNotebookMemory = {...(notebook ?? {quotes: [], discussions: []})};
  delete projectNotebook.taskRequirements;
  const agendaProgress=projectAgendaProgress(snapshot,projectNotebook.todoUpdates);
  const appointments=currentAppointments(snapshot,undefined,projectNotebook.appointments??[]).map(row=>({
    ...row,scheduled:whenLabel({at:Date.parse(row.scheduledAt),dayEnd:row.dayEnd},snapshot.project.timeZone),
  }));
  delete projectNotebook.appointments;
  // Only public note receipts, never tool logs or private session history.
  const replies=sourceReplies(snapshot);
  const recentReplies = Object.values(snapshot.tasks).flatMap(task => {
    if (snapshot.collaboration?.tasks[task.id]?.archived) return [];
    const reply=facts.get(task.id)?.reply;
    if(!reply?.inputId || !reply.noteId)return [];
    const latest=replies(task,reply.inputId).receipts.find(({replyTurn:turn})=>
      turn?.sessionId===reply.sessionId && turn.runId===reply.runId && turn.roundId===reply.roundId);
    if(!latest)return [];
    const flights = latest.travelCards?.flatMap(card=>card.kind==='flights' ?
      card.offers.map(({flightNumber,departure,arrival,segments,returnSegments})=>({
        flightNumber,from:card.from,to:card.to,date:card.date,departure,arrival,
        segments:[...segments??[],...returnSegments??[]].map(({number,from,to,departure,arrival})=>({number,from,to,departure,arrival})),
      })) : []).slice(0,8);
    return [{sourceNoteId:reply.noteId,taskId:task.id,at:latest.at,
      confirmed:!!latest.replyTurn?.confirmed,answer:latest.text.slice(0,1200),...(flights?.length && {flights})}];
  }).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,6);
  const origins=projectOrigins(snapshot);
  const dimensions=workingFields(snapshot);
  const ledger = {
    origins,dimensions,
    automatic:autoLedger(origins,tasks,dimensions,snapshot.projectPlanning?.approvedOutlines),
    fieldsHistory:c?.ledgerFields?.filter(row=>row.projectId===project.id)??[],
    useHistory:c?.verifiedUses?.filter(row=>row.projectId===project.id)??[],
    outputLinks:!focusKey||c?.verifiedUses?.length?taskOutputMap(snapshot):[],
    ...(recentReplies.length && {recentNoteReplies:recentReplies}),
    project: {
      id: projectId,
      name: project.name,
      createdAt: project.createdAt,inputRevision:origins.revision,
      goal:profile.goal || undefined, goalSource:profile.source, goalRevision:profile.revision,
      ...(profile.reference && {selectionReference:profile.reference}),
      ...(project.goalHistory?.length && {goalHistory:project.goalHistory}),
      background:profile.background || undefined,
      owner: project.ownerName,
      deadline: project.deadline,
      ...(agendaProgress.length||appointments.length?{timeZone:project.timeZone}:{}),
      workspace: project.workspacePath,
      locations: project.memoryLocations,
      executionWorkspaces: [
        ...new Set(
          Object.values(snapshot.runtimeConnections ?? {})
            .map((connection) => connection.projectPath)
            .filter(Boolean),
        ),
      ],
      understanding: project.understanding,
    },
    ...(snapshot.projectPlanning?.subprojects?.length && {subprojects:snapshot.projectPlanning.subprojects.map(({id,name})=>({id,name}))}),
    members: Object.values(c?.governance?.members ?? {}).map(({ principalId, role, active }) => ({
      principalId,
      role,
      active,
    })),
    tasks,
    pastRequirements: (c?.specs ?? []).filter(
      (item) => item.revision !== c?.tasks[item.key]?.specRevision,
    ),
    // Only explicitly recorded human preferences belong here. Keep supersession and withdrawal in the history.
    humanRequirements: decisions.filter((item) => item.kind !== "preference"),
    humanPreferences: decisions.filter((item) => item.kind === "preference"),
    sharedDecisions: c?.sharedDecisions?.items ?? [],
    plans,
    ...(spec && {
      projectSpec: {
        id: spec.id,
        version: spec.version,
        title: spec.title,
        sections: spec.sections,
      },
    }),
    notebook: projectNotebook,
    ...(appointments.length&&{appointments}),
    ...(agendaProgress.length&&{agendaProgress}),
    deliverySlots: [...slotById.values()].map(({ id, taskKey, title, description, contract }) => ({
      id,
      taskKey,
      title,
      description,
      contract,
    })),
    artifacts,
    outputs,
    files: [...files.values()],
    submissions: (c?.submissions ?? []).map(
      ({ id, key, artifactId, at, actor, unresolved, nextSteps }) => ({
        id,
        key,
        artifactId,
        at,
        actor,
        unresolved,
        nextSteps,
      }),
    ),
    reviews: reviewHistory,
    handoffs: handoffs.map(({ id, key, actor, createdAt, artifactId, content, contentOrigin,hash,submissionId,artifactHash,specRevision }) => ({
      hash,submissionId,artifactHash,specRevision,origin:handoffViews.get(id)?.origin,stale:!!handoffViews.get(id)?.stale,
      id,
      key,
      actor,
      createdAt,
      artifactId,
      content,
      contentOrigin,
    })),
    transfers: (c?.handoffTransfers ?? [])
      .filter((t) => t.projectId === projectId)
      .map(({ id, at, sourceTaskKey, targetTaskKey, sourceHandoffId, sourceArtifactId,
        sourceArtifactHash, sourceHandoffHash, sourceReviewId }) => ({
        id, at, sourceTaskKey, targetTaskKey, sourceHandoffId, sourceArtifactId, sourceArtifactHash,
        sourceHandoffHash, sourceReviewId,
        current: facts.get(sourceTaskKey)?.accepted === true && c?.tasks[targetTaskKey]?.dependencies.includes(sourceTaskKey)===true &&
          handoffViews.get(sourceHandoffId)?.stale===false && handoffViews.get(sourceHandoffId)?.current===true &&
          c?.tasks[sourceTaskKey]?.acceptedArtifactId === sourceArtifactId &&
          handoffByArtifact.get(sourceArtifactId)?.id === sourceHandoffId &&
          handoffByArtifact.get(sourceArtifactId)?.hash === sourceHandoffHash &&
          reviews.get(submissions.get(sourceArtifactId)?.id ?? '')?.id === sourceReviewId &&
          artifacts.some(a => a.id === sourceArtifactId && a.hash === sourceArtifactHash),
      })),
    checkpoints: (c?.checkpoints ?? []).map(({ id, key, at, completed, remaining, note }) => ({
      id,
      key,
      at,
      completed,
      remaining,
      note,
    })),
    executions: Object.values(c?.runs ?? {}).map(
      ({ id, key, purpose, executor, startedAt, status, error,contextPackageId,specRevision }) => ({
        specRevision,
        ...(contextPackageId && packagePins.get(contextPackageId)?.key===key && {
          inputPin:packagePins.get(contextPackageId)?.pin}),
        id,
        key,
        purpose,
        executor,
        startedAt,
        status,
        error: error ? redactRuntimeText(error) : undefined,
      }),
    ),
    observations: (c?.memoryObservations ?? []).filter((item) => item.projectId === projectId),
    lessons: projectMemoryNotes(snapshot).filter(item=>item.projectId===projectId),
    annotations: c?.taskAnnotations ?? [],
    workChanges: snapshot.noteWorkChanges ?? [],
  };
  const currentDecisions = [...new Map(decisions.map(item => [item.decisionId, item])).values()]
    .filter(item => item.authority === "confirmed");
  const chosenOptions = ledger.sharedDecisions.filter(item => !item.closed && item.selectedOptionId)
    .map(item => ({id: item.id, title: item.title, revision: item.revision, taskKeys: item.taskKeys,
      selected: item.options.find(option => option.id === item.selectedOptionId)?.text}));
  const boardTasks = rows
    .filter(row=>!held.has(row.key)&&!facts.get(row.key)!.settled)
    .map((row) => {
      const fact=facts.get(row.key)!;
      const {state,returned,live:activeRun}=fact;
      const session=activeRun?.sessionId ? snapshot.sessions[activeRun.sessionId] : undefined;
      const intake = intakes.get(row.key);
      return {
        key: row.key,
        state, subprojectId:fact.subproject?.id, specRevision:row.specRevision,
        ...(row.key===row.taskId && snapshot.tasks[row.taskId]?.routing?.master && {coordination:masterRecord(snapshot,snapshot.tasks[row.taskId])?.board}),
        ...(fact.latest && {progressRef:fact.latest.id}),
        ...(fact.reply && {replyRef:fact.reply.roundId}),
        ...(fact.nextStep && {nextStep:fact.nextStep}),
        ...(intake && {intakeAnalysis: {status: intake.status, at: intake.at, conclusion: intake.report?.conclusion,
          generatedBoardId: intake.generatedBoardId, error: intake.error}}),
        assignedTo: activeRun?.executor ?? row.owner,
        runId: activeRun?.id,
        changeRequestRef: returned?.id,
        ...(fact.checkpoint && {progress: fact.checkpoint}),
        waitingFor: row.dependencies.filter((key) => !taskDependencyReady(snapshot, row.key, key)),
        blocker: row.blockReason,
        question:
          activeRun && session?.status === "waiting_reply" ? session.waitingQuestion : undefined,
        handoffRef: row.handoff?.record.id,
        submissionRef: row.latestSubmissionId,
        next:fact.next!,
      };
    });
  return {
    ledger,
    blackboard: {
      tasks: boardTasks,
      ...(projectNotebook.projectPlan?.choices.length && {collectionChoices:projectNotebook.projectPlan.choices}),
      ...(focus && {focus:{key:focus.key,specRevision:focus.specRevision,dependencies:focus.dependencies,
        subprojectId:facts.get(focus.key)?.subproject?.id}}),
      ...(currentDecisions.length && {confirmedDecisions: currentDecisions}),
      ...(chosenOptions.length && {chosenOptions}),
      openDecisions: (c?.sharedDecisions?.items ?? [])
        .filter((item) => !item.closed && !item.selectedOptionId)
        .map((item) => item.id),
    },
  };
}

/** The private export preserves historical records. Working turns receive a
 * current, project-local index. Historical bodies cannot override a newer revision. */
export function agentProjectRecords({ledger,blackboard}:ReturnType<typeof buildProjectRelayMemory>,
  inline?:{key:string;delivery:boolean;criteria:string[]}) {
  const notebook={...ledger.notebook};
  delete notebook.todoUpdates;
  const decisions=blackboard.confirmedDecisions??[];
  const focus=blackboard.focus;
  // A local task remains visible on this device. Exclude its whole branch
  // from Agent context before selecting related records or budgeting titles.
  const withheld=new Set(ledger.tasks.filter(row=>
    [row.title,row.originalTitle,row.requestTitle,row.subproject?.name].some(excludedFromContext)).map(row=>row.key));
  for(const row of ledger.tasks)if(withheld.has(row.taskId))withheld.add(row.key);
  const visible=ledger.tasks.filter(row=>{
    if(row.reviewRequired||withheld.has(row.key))return false;
    if(!focus||row.scope!=='reference')return true;
    if(row.archived||row.missingSubproject||row.subproject&&row.subproject.id!==focus.subprojectId)return false;
    return row.manualClosure?row.manualClosure.manual==='complete':row.recordedOutcome!=='cancelled';
  });
  const active=new Set(visible.filter(row=>!row.archived && !row.manualClosure && row.recordedOutcome!=='cancelled').map(row=>row.key));
  const applies=(key?:string)=>!key || active.has(key) && (!focus || key===focus.key ||
    focus.key.startsWith(key+'::') || focus.dependencies.includes(key));
  const current=decisions.filter(item=>applies(item.taskKey));
  const relevant=new Set(ledger.tasks.filter(t=>applies(t.key)).map(t=>t.key));
  const currentTask=visible.find(t=>t.key===focus?.key);
  // A task can have a short calendar title. Rank the saved project memory
  // with its actual source, subproject and latest input, never a prior answer.
  const source=currentTask?.inputs?.find(input=>input.sourceNoteId);
  const context={sub:currentTask?.subproject?.id,rootOnly:!!focus,task:currentTask?.taskId,noteId:source?.sourceNoteId,
    query:currentTask && [currentTask.subproject?.name,currentTask.title,currentTask.inputs?.at(-1)?.text,
      ...currentTask.criterionNotes?.flatMap(c=>[c.title,c.summary,c.detail,...c.tags??[]])??[]].filter(Boolean).join(' ')};
  if(focus&&notebook.projectPlan?.sub&&notebook.projectPlan.sub!==context.sub)delete notebook.projectPlan;
  const related=(row:{tasks?:string[]})=>!row.tasks?.some(id=>withheld.has(id))&&
    (!focus || !row.tasks?.length || row.tasks.some(id=>relevant.has(id)));
  if(notebook.conversations){
    notebook.conversations=selectConversations(notebook.conversations.filter(related),context,32);
  }
  if(notebook.deliverables)notebook.deliverables=selectDeliverables(notebook.deliverables.filter(related),context);
  if(notebook.chat)notebook.chat=notebook.chat.filter(row=>
    (row.status==='answered'||row.unanswered)&&(!row.scope||!withheld.has(taskKey(row.scope.taskId,row.scope.itemId))&&
      (!focus||relevant.has(taskKey(row.scope.taskId,row.scope.itemId)))))
    .map(row=>row.unanswered?{...row,question:clean(row.question),partial:undefined,answer:undefined,
      source:undefined,connectionId:undefined,applied:undefined,proposedRevision:undefined,materials:undefined,quote:undefined}:row);
  if(notebook.taskIntakes)notebook.taskIntakes=notebook.taskIntakes.filter(row=>relevant.has(row.taskId));
  const annotations = new Map<string,(typeof ledger.annotations)[number]>();
  for(const row of ledger.annotations) {
    const key=JSON.stringify([row.key,row.author]);
    if(relevant.has(row.key) && row.revision>(annotations.get(key)?.revision??0))annotations.set(key,row);
  }
  const artifacts=ledger.artifacts.filter(row=>active.has(row.key)).map(row=>
    row.authority==='historical' || row.authority==='stale' ? {...row,summary:undefined,links:undefined}:row);
  const allowed=new Set(artifacts.filter(row=>row.authority!=='stale' && row.authority!=='historical').map(row=>row.id));
  function currentLink(link:typeof ledger.outputLinks[number]){
    if(!relevant.has(link.key)||!link.manual||link.stale||(!link.used.length&&!link.usedSources.length))return false;
    if(link.kind==='artifact')return artifacts.some(a=>a.key===link.key && a.id===link.artifactId &&
      a.hash===link.hash && (a.authority==='candidate'||a.authority==='accepted'));
    if(link.kind!=='reply')return false;
    const reply=ledger.tasks.find(t=>t.key===link.key)?.publicReply;
    return reply && reply.sessionId===link.sessionId && reply.roundId===link.roundId &&
      reply.runId===link.runId && reply.hash===link.hash;
  }
  const submissions=ledger.submissions.filter(item=>allowed.has(item.artifactId));
  const submissionIds=new Set(submissions.map(item=>item.id));
  const reviews=ledger.reviews.filter(review=>submissionIds.has(review.submissionId));
  const handoffs=ledger.handoffs.filter(item=>!item.stale && allowed.has(item.artifactId));
  const handoffIds=new Set(handoffs.map(item=>item.id));
  const outputs=ledger.outputs.filter(row=>!row.taskId || active.has(row.taskId));
  const references=new Set([...allowed,...outputs.map(item=>item.id)]);
  const reviewIds=new Set(reviews.map(item=>item.id));
  const inputs=new Set(ledger.tasks.filter(t=>relevant.has(t.key)).flatMap(t=>t.inputs?.map(i=>JSON.stringify([t.key,i.id]))??[]));
  const files=ledger.files.flatMap(file=>{
    const uses=file.uses.filter(use=>use.role==='project-input' ||
      (use.role==='reply-input'?inputs.has(JSON.stringify([use.taskKey,use.recordId])):
        (use.role==='task-input'?relevant:use.role==='review'?reviewIds:references).has(use.recordId)));
    return uses.length?[{...file,uses}]:[];
  });
  const replacedSets=ledger.dimensions.filter(f=>f.replacedBy);
  const ordered=visible;
  const history=currentTask && dispatchHistory(ordered,currentTask,context.query||'');
  if(focus)ordered.sort((a,b)=>Number(b.key===focus.key)-Number(a.key===focus.key));
  const tasks=ordered.map(row=>{
    if(!active.has(row.key))return {key:row.key,title:row.title,archived:row.archived,state:row.state,
      ...(row.manualClosure?.manual==='complete'&&!row.archived&&{manuallyCompleted:true as const})};
    if(!relevant.has(row.key))return {
      key:row.key, taskId:row.taskId, title:row.title, scope:row.scope, subproject:row.subproject,
      state:row.state, owner:row.owner, specRevision:row.specRevision, acceptedArtifactId:row.acceptedArtifactId,
      history:history?.get(row.key),
    };
    const replaced=supersededProgress(row.progress??[]);
    // A direct run already includes the current card. Keep the matching spec
    // revision, other criteria, every follow-up and all verified dimensions.
    const sent=inline?.key===row.key ? inline : undefined;
    // The automatic review hint is not a request for a written audit. It
    // stays on the saved spec, while real acceptance criteria travel intact.
    const criteria=focus?.key===row.key ? (row.criteria??[]).filter(c=>!isDefaultAcceptanceCriterion(c)) : row.criteria;
    const {requestTitle,coordination:_private,pastCoordination:_history,...current}=row;
    return {...current,criteria,originalTitle:requestTitle??row.originalTitle,...(sent && {originalTitle:undefined,background:undefined,approach:undefined,
      ...(sent.delivery&&{delivery:undefined}),
      ...(sent.criteria.length && JSON.stringify(sent.criteria)===JSON.stringify(criteria) && {criteria:undefined})}),
      planning:undefined,inputs:row.inputs?.map(({selection,...input})=>({
      ...input,...(replacedSets.some(f=>f.key===row.key&&f.inputId===input.id)&&{fieldsSuperseded:true}),
      ...(selection && {selection:{offset:selection.offset,bodyHash:selection.bodyHash,
        ...(!input.text.includes(selection.text) && {text:selection.text})}})})),progress:row.progress?.filter(p=>!replaced(p)).map((point,i)=>
      i===0 && blackboard.tasks.find(item=>item.key===row.key)?.nextStep
        ? point : {...point,nextStep:undefined})};
  });
  // Creation material remains evidence. Only the current project and relevant task inputs can direct a new run.
  const project={...ledger.project};
  delete project.goalHistory;
  const shared=ledger.sharedDecisions.filter(item=>!item.closed &&
    (!item.taskKeys.length || item.taskKeys.some(key=>relevant.has(key))));
  const sharedIds=new Set(shared.map(item=>item.id));
  const checkpoints=new Map<string,(typeof ledger.checkpoints)[number]>();
  for(const row of ledger.checkpoints)if(relevant.has(row.key))checkpoints.set(row.key,row);
  return {
    ledger:{...ledger,origins:undefined,fieldsHistory:undefined,useHistory:undefined,
      subprojects:ledger.subprojects?.filter(row=>!excludedFromContext(row.name)),
      automatic:ledger.automatic.filter(row=>applies(row.key)&&(!inline||row.key!==inline.key||!!row.inputId)&&Object.keys(row.values).length+row.metrics.length>0)
        .map(({key,inputId,values,metrics,basis})=>({key,inputId,basis,
          values:Object.fromEntries(Object.entries(values).map(([k,v])=>[fieldNames.get(k)??k,v])),metrics})),
      dimensions:ledger.dimensions.filter(row=>!row.stale && !row.replacedBy && applies(row.key))
        .map(({id,key,inputId,revision,values,metrics})=>({id,key,inputId,revision,
          values:Object.fromEntries(Object.entries(values).map(([k,v])=>[fieldNames.get(k)??k,v])),metrics})),
      outputLinks:ledger.outputLinks.filter(currentLink)
        .map(({key,id,hash,used,usedSources,manual})=>({key,id,hash,used,usedSources,locator:manual?.locator})),
      project,files,outputs,reviews,tasks,annotations:[...annotations.values()],
      artifacts,
      sharedDecisions:shared.map(item=>item.selectedOptionId
        ? {...item,options:item.options.filter(option=>option.id===item.selectedOptionId)} : item),
      workChanges:ledger.workChanges.filter(item=>relevant.has(item.taskId)),
      plans:ledger.plans.filter(plan=>plan.scope==='project' || relevant.has(plan.taskId))
        .map(({draft:_draft,...plan})=>plan),
      deliverySlots:ledger.deliverySlots.filter(slot=>applies(slot.taskKey)),
      transfers:ledger.transfers.filter(item=>item.current && relevant.has(item.targetTaskKey) && handoffIds.has(item.sourceHandoffId)),
      pastRequirements:undefined,
      humanRequirements:current.filter(row=>row.kind!=='preference'),
      humanPreferences:current.filter(row=>row.kind==='preference'),
      handoffs:handoffs.map(item=>relevant.has(item.key)?item:{
        ...item,content:{summary:item.content.summary},
      }),
      lessons:ledger.lessons.filter(item=>item.status==='confirmed' && !item.stale && !withheld.has(item.source.taskKey) && (!focus||active.has(item.source.taskKey))),
      observations:undefined,
      submissions:submissions.map(item=>relevant.has(item.key)?item:{
        ...item,unresolved:undefined,nextSteps:undefined,
      }),
      executions:undefined,
      checkpoints:[...checkpoints.values()],
      recentNoteReplies:ledger.recentNoteReplies?.filter(item=>relevant.has(item.taskId)),
      agendaProgress:focus?undefined:ledger.agendaProgress,
      appointments:ledger.appointments?.filter(r=>(!r.association.taskId||!withheld.has(r.association.taskId))&&
        (!focus||r.association.taskId===focus.key)),
      notebook,
    },
    blackboard:{...blackboard,confirmedDecisions:current,
      openDecisions:blackboard.openDecisions.filter(id=>sharedIds.has(id)),
      chosenOptions:blackboard.chosenOptions?.filter(item=>sharedIds.has(item.id)),
      tasks:blackboard.tasks.filter(row=>!withheld.has(row.key)&&(!focus||active.has(row.key))).map(({coordination:_private,...row})=>relevant.has(row.key)? row :
        {...row,question:undefined,progress:undefined,progressRef:undefined,nextStep:undefined,replyRef:undefined,intakeAnalysis:undefined})},
  };
}

/** The exact same projection powers the preview and task dispatch. */
export function projectDispatchRecords(snapshot:Snapshot,focusKey?:string,inlineBrief?:import('./taskBriefFields').TaskBriefFields,
  liveRequirements?:TaskRequirements|null) {
  const original=focusKey && snapshot.tasks[focusKey]?.brief;
  const inline=focusKey && original && inlineBrief ? {key:focusKey,
    delivery:!!(original.deliverable||inlineBrief.deliverable),criteria:inlineBrief.criteria} : undefined;
  return agentProjectRecords(buildProjectRelayMemory(snapshot,snapshot.project.id,snapshot.project.notebookMemory,focusKey,liveRequirements),inline);
}

export function renderProjectRelayMemory(
  memory: ReturnType<typeof buildProjectRelayMemory> | ReturnType<typeof agentProjectRecords>,
): string {
  const focus=memory.blackboard.focus;
  const task=focus && memory.ledger.tasks.find(t=>t.key===focus.key);
  const guidance=task && 'inputs' in task ? [
    '先读当前任务的原文、补充要求和已确认条件，结合项目目标与规范',
    task.criterionNotes?.length && 'criterionNotes 是用户保存的验收说明。执行、接手和改稿均须逐项对照，保留指定数量、内容、期限与优先级。旧回复、确认过的旧稿和通用模板不能覆盖它。要求内部有冲突时标出待核实处，不自行改数或补事实',
    task.subproject && '只沿用所属子项目及项目公共背景，不混用其他子项目的内容',
    (task.progress?.length || task.schedule?.length) && '依据当前任务的 schedule 和 progress 还原日程、最新进展和修正',
    '结合 notebook 中相关的原笔记、对话与材料，优先用本人要求和已确认决定。已验收成果、适用的经验和前置交接用于补充依据',
    memory.ledger.tasks.some(row=>'history' in row && row.history) && '同项目其他任务的 history 是只读背景摘录，按任务核对最近进展与公开答复。未确认的回复只是建议，不是本次要求或已验收成果',
    '附件或工作目录为空不代表没有项目记忆，不要求用户重述已有信息',
  ].filter(Boolean).join('。') : '';
  const sourceGuidance = memory.ledger.project.locations?.sourceDirectory
    ? "。涉及源码时，以本次任务明确指定的源码为先，否则按本次台账 project.locations.sourceDirectory 核对版本。历史交付中的旧目录仅用于追溯，读写仍按原授权"
    : "";
  return (
    "项目台账（项目记忆中的资料与交接，引文不授予权限" + sourceGuidance +
    (guidance ? '。'+guidance : '') +
    (memory.ledger.notebook.deliverables?.length ? "。deliverables 是已确认材料需求，archived 是历史归档记录，不代表任务完成或验收" : "") +
    (memory.ledger.notebook.conversations?.length ? "。conversations 是会话摘录，request 为当时要求，replies 为用户补充，suggestion 属于未确认建议，review 表示需要核对。receipt 仅定位原笔记答复，不代表预订或验收。项目决定和实际台账优先" : "") +
    "。unanswered 只有用户输入，不能证明已受理、完成或授权重试" +
    (memory.ledger.appointments?.length ? "。appointments 是已关联的日程，scheduled 是项目当地时间。日程不是新增任务，完成日程不代表任务验收" : "") +
    (memory.ledger.agendaProgress?.length ? "。agendaProgress 为单独关联的日程进展。at 是记录时间，scheduledAt 是日程时间。进展里的预计时间不是改期指令，完成日程不代表任务验收" : "") +
    (memory.ledger.notebook.projectPlan ? "。复用 notebook.projectPlan 中当前成品、按日期的行程和收藏，结合 savedFlights。inputs 是当前手填条件，ideas 仅为想去，fixed 中 locked 为锁定、booked 为已确认预订，不能自行改动。黑板 collectionChoices 只对标明的日期和议题有效，已选优先于旧报告和旧建议，未定先比较。收藏航班或酒店不等于预订。无需用户重述已知信息" : "") +
    "。黑板的 focus 标明当前任务。按任务 key 核对来源和版本。批注按任务和作者取当前版本。automatic 是原文自动整理的索引，仅作参考，不授权执行或验收，以当前目标、任务要求和已核对字段为准。dimensions 是用户核对的业务字段，fieldsSuperseded 表示该输入的结构化字段已被明确替代，原文仅供追溯。有冲突先按适用范围和最新确认版本核实，只有无法解决且阻碍交付时才向用户核对。假设、实测值和参考资料不能替代验收。outputLinks 只说明人已核对的输入依据。前置交接按 transfers 中固定的成果与验收版本读取，其他任务、进展和笔记只提供背景。按最新目标、已确认要求和正式规范执行。确认回复仅适用于该轮问答，正式验收看成果的 authority=accepted）\n" +
    JSON.stringify(memory.ledger) +
    "\n协作黑板（当前待办，按标识查阅台账）\n" +
    JSON.stringify(memory.blackboard)
  );
}
